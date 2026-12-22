import http from "./http";
import type { ListSuggestions, SuggestionCheck } from "@utils/list-suggestions";

export interface TenThingsList {
  _id: string;
  name: string;
  description?: string;
  /** Where the true answers live; checked by the server when saved. */
  source?: string;
  /** False when the source's site turned the check away or didn't answer. */
  sourceChecked?: boolean;
  language: string;
  categories: string[];
  answers: number;
  creator: { _id: string; username: string };
  values: TenThingsValue[];
  isDynamic?: boolean;
  starred?: boolean;
  date?: string;
  modifyDate?: string;
  plays?: number;
  playRatio?: number;
  completedRounds?: number;
  skippedRounds?: number;
  upvotes?: number;
  downvotes?: number;
  likeRatio?: number;
  bans?: number;
  skips?: number;
  picks?: number;
  hints?: number;
  score?: number;
  lowQuality?: boolean;
  highQuality?: boolean;
  calculatedDifficulty?: number;
  difficulty?: number;
  frequency?: number;
}

export interface TenThingsValue {
  _id?: string;
  value: string;
  maskedValue?: string;
  blurb?: string;
  blurbType?: string;
  guesser?: { username?: string; first_name?: string };
  creator?: { _id: string; username: string };
  date?: string;
  modifyDate?: string;
}

export interface Language {
  code: string;
  name: string;
  native: string;
}

export interface GetListsOptions {
  limit?: number;
  page?: number;
  sortBy?: string;
  orderBy?: string;
  language?: string[];
  categories?: string[];
  languageNot?: string[];
  categoriesNot?: string[];
  quality?: string[];
  /** "starred" and/or "unstarred". */
  starred?: string[];
  /** Difficulty indexes as strings, or "none". */
  difficulty?: string[];
  /** Frequency indexes as strings, or "none". */
  frequency?: string[];
  /** "enabled" and/or "disabled". */
  enabled?: string[];
  search?: string;
  name?: string;
  creator?: string;
}

export async function getLists(options: GetListsOptions = {}) {
  const params = new URLSearchParams();
  if (options.limit) params.append("limit", String(options.limit));
  if (options.page) params.append("page", String(options.page));
  if (options.sortBy) params.append("sort_by", options.sortBy);
  if (options.orderBy) params.append("order_by", options.orderBy);
  if (options.language?.length) params.append("language", options.language.join(","));
  if (options.categories?.length) params.append("categories", options.categories.join(","));
  if (options.languageNot?.length) params.append("!language", options.languageNot.join(","));
  if (options.categoriesNot?.length) params.append("!categories", options.categoriesNot.join(","));
  if (options.quality?.length) params.append("quality", options.quality.join(","));
  if (options.starred?.length) params.append("starred", options.starred.join(","));
  if (options.difficulty?.length) params.append("difficulty", options.difficulty.join(","));
  if (options.frequency?.length) params.append("frequency", options.frequency.join(","));
  if (options.enabled?.length) params.append("enabled", options.enabled.join(","));
  if (options.search) params.append("search", options.search);
  if (options.name) params.append("name", options.name);
  if (options.creator) params.append("creator", options.creator);
  const { data } = await http.get<{ result: TenThingsList[]; count: number; nextPage: number }>(
    `/api/tenthings/lists?${params}`,
  );
  return { lists: data.result, count: data.count };
}

export async function getList(id: string) {
  const { data } = await http.get<TenThingsList>(`/api/tenthings/lists/${id}`);
  return data;
}

export async function createList(userId: string, list: Partial<TenThingsList>) {
  // Strip out temporary IDs from values array before sending to API
  const cleanList = {
    ...list,
    values: (list.values || []).map(({ _id, ...value }) => {
      // Only include _id if it's a valid 24-char ObjectId, otherwise let API generate it
      if (_id && typeof _id === "string" && /^[0-9a-f]{24}$/.test(_id)) {
        return { _id, ...value };
      }
      return value;
    }),
  };
  delete cleanList._id; // Ensure _id is not sent for new list
  const { data } = await http.post<TenThingsList>("/api/tenthings/lists", { user: userId, list: cleanList });
  return data;
}

export async function updateList(list: TenThingsList) {
  const { data } = await http.put<TenThingsList>(`/api/tenthings/lists/${list._id}`, list);
  return data;
}

/** Whether the server would save `url` as a list's source, and if not, why. */
export async function checkSource(url: string) {
  const { data } = await http.post<{ ok: true; checked: boolean } | { ok: false; error: string }>(
    "/api/tenthings/lists/source-check",
    { url },
  );
  return data;
}

export async function deleteList(id: string) {
  await http.delete(`/api/tenthings/lists/${id}`);
}

/**
 * Fills the list's empty blurbs, from related lists first and then the source. `wikiUrl` is any page on the
 * wiki to pull images from, for the "fandom" type. `fromRelated` is how many came from other lists.
 */
export async function getBlurbs(id: string, type: string, wikiUrl?: string) {
  const url = `/api/tenthings/lists/${id}/blurbs/${type}`;
  const res = wikiUrl ? await http.post(url, { wikiUrl }) : await http.post(url);
  return { list: res.data as TenThingsList, fromRelated: Number(res.headers?.["x-local-blurbs"] ?? 0) };
}

/** Saves only the given fields; the server leaves the rest of the list as it is. */
export async function updateListFields(id: string, fields: Partial<Omit<TenThingsList, "_id">>) {
  const { data } = await http.put<TenThingsList>(`/api/tenthings/lists/${id}`, fields);
  return data;
}

/** Merges the lists into the oldest one, deletes the others and returns the merged list. */
export async function mergeLists(ids: string[]) {
  const { data } = await http.post<TenThingsList>("/api/tenthings/lists/merge", { lists: ids });
  return data;
}

export async function getRandomList() {
  const { data } = await http.post<TenThingsList>("/api/tenthings/lists/random");
  return data;
}

export interface SimilarLists {
  /** Lists in the same language about the same subject (the part of the name before the last " - "). */
  lists: { _id: string; name: string }[];
  /** A list with exactly this name, ignoring case and accents: saving under it is refused. */
  duplicate: { _id: string; name: string } | null;
}

/** `exclude` is the list being edited, so it isn't reported as its own duplicate. */
export async function getSimilarLists(name: string, language: string, exclude?: string) {
  const params = new URLSearchParams({ name, language });
  if (exclude) params.append("exclude", exclude);
  const { data } = await http.get<SimilarLists>(`/api/tenthings/lists/similar?${params}`);
  return data;
}

/** An existing list whose name matches what's being typed. */
export interface ListNameMatch {
  _id: string;
  name: string;
  language: string;
}

export async function searchLists(name: string) {
  const { data } = await http.get<ListNameMatch[]>(`/api/tenthings/search/list-names/${encodeURIComponent(name)}`);
  return data;
}

export interface CategoryOption {
  value: string;
  label: string;
  subcategories?: CategoryOption[];
}

export async function getCategories() {
  const { data } = await http.get<CategoryOption[]>("/api/tenthings/categories");
  return data;
}

export async function getLanguages() {
  const { data } = await http.get<Language[]>("/api/tenthings/languages");
  return data;
}

export async function getPause() {
  const { data } = await http.get<boolean>("/api/tenthings/pause");
  return data;
}

export async function togglePause() {
  const { data } = await http.post<boolean>("/api/tenthings/pause");
  return data;
}

export async function getQueue() {
  const { data } = await http.get<string>("/bots/tenthings/queue");
  return data;
}

export interface MyGame {
  _id: string;
  telegramChatId?: number;
  platform: string;
  lastPlayDate?: string;
}

export async function getMyGames() {
  const { data } = await http.get<MyGame[]>("/api/tenthings/games/mine");
  return data;
}

export async function getGame(id: string) {
  const { data } = await http.get(`/api/tenthings/games/${id}`);
  return data;
}

export async function updateGameCategory(gameId: string, category: string) {
  const { data } = await http.post(`/api/tenthings/games/${gameId}/category/${encodeURIComponent(category)}`);
  return data;
}

export async function updateGameSettings(gameId: string, settings: any) {
  const { data } = await http.put(`/api/tenthings/games/${gameId}/settings`, settings);
  return data;
}

export async function getListTotal() {
  const { data } = await http.get<number>("/api/tenthings/stats/total");
  return data;
}

export async function getPlayStats() {
  const { data } = await http.get("/api/tenthings/stats/play");
  return data;
}

export async function getListLanguageStats() {
  const { data } = await http.get("/api/tenthings/stats/languages");
  return data as { _id: { language: string; year: number }; count: number }[];
}

export async function getGameStats() {
  const { data } = await http.get("/api/tenthings/stats/games");
  return data as { _id: { language: string; year: number }; count: number }[];
}

export async function getListCategoryStats(
  options: { language?: string[]; categories?: string[]; creator?: string } = {},
) {
  const params = new URLSearchParams();
  if (options.language?.length) params.append("language", options.language.join(","));
  if (options.categories?.length) params.append("categories", options.categories.join(","));
  if (options.creator) params.append("creator", options.creator);
  const query = params.toString();
  const { data } = await http.get(`/api/tenthings/stats/categories${query ? `?${query}` : ""}`);
  return data as { _id: string; count: number }[];
}

export type RankRow = { _id?: string; name: string; value: number };

export const LIST_STAT_KEYS = [
  "mostplayed",
  "mostskipped",
  "mosthinted",
  "mostliked",
  "leastliked",
  "mostbanned",
  "mostupvoted",
  "mostdownvoted",
] as const;

export type ListStatKey = (typeof LIST_STAT_KEYS)[number];

export async function getSkipRateTrend() {
  const { data } = await http.get<{ year: number; month: number; skipRate: number; total: number }[]>(
    "/api/tenthings/stats/skip-rate-trend",
  );
  return data;
}

export type SkipPoints = {
  /** Skipped Rounds by how many Answers had been found. */
  byAnswers: { answers: number; rounds: number }[];
  /** The Lists most often skipped with 7 or more Answers found. */
  lateSkips: RankRow[];
};

export async function getSkipPoints() {
  const { data } = await http.get<SkipPoints>("/api/tenthings/stats/skip-points");
  return data;
}

/** Lists ranked by the median seconds a completed Round takes. */
export async function getRoundDurations() {
  const { data } = await http.get<{ fastest: RankRow[]; slowest: RankRow[] }>("/api/tenthings/stats/round-durations");
  return data;
}

/** Played Rounds by weekday (1 = Sunday … 7 = Saturday) and hour, in `timezone`. */
export type ActivityRow = { day: number; hour: number; rounds: number };

export async function getActivity(timezone: string) {
  const { data } = await http.get<ActivityRow[]>(`/api/tenthings/stats/activity?tz=${encodeURIComponent(timezone)}`);
  return data;
}

export async function getLowQualityLists() {
  const { data } = await http.get<RankRow[]>("/api/tenthings/stats/low-quality");
  return data;
}

export interface SassEntry {
  _id: string;
  label: string;
  triggers: string[];
  requiresBotMention: boolean;
  responses: string[];
  enabled: boolean;
  order: number;
  date?: string;
  modifyDate?: string;
}

export async function getSass() {
  const { data } = await http.get<SassEntry[]>("/api/tenthings/sass");
  return data;
}

export async function createSass(entry: Partial<SassEntry>) {
  const { data } = await http.post<SassEntry>("/api/tenthings/sass", entry);
  return data;
}

export async function updateSass(entry: SassEntry) {
  const { data } = await http.put<SassEntry>(`/api/tenthings/sass/${entry._id}`, entry);
  return data;
}

export async function deleteSass(id: string) {
  await http.delete(`/api/tenthings/sass/${id}`);
}

export interface MinigameRow {
  _id: string;
  answer: string;
  language: string;
  categories: string[];
  lists: string[];
  listCount: number;
  draws: number;
  solves: number;
  skips: number;
  hints: number;
  /** Solves out of solves plus skips; null before either happened. */
  solveRate: number | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface MinigameDetail extends Omit<MinigameRow, "lists" | "listCount" | "solveRate"> {
  /** The Lists it comes from; `_id` is missing when no List has that name any more. */
  lists: { _id?: string; name: string; categories: string[]; starred?: boolean }[];
  /** Games showing it right now. */
  inPlay: number;
}

export interface MinigameQuery {
  search?: string;
  language?: string[];
  categories?: string[];
  sortBy?: string;
  orderBy?: "asc" | "desc";
  page?: number;
  limit?: number;
}

export type MinigameTop = { _id: string; answer: string; language: string; value: number };

export interface MinigameStats {
  total: number;
  draws: number;
  solves: number;
  skips: number;
  hints: number;
  /** Minigames drawn at least once since draws were counted. */
  played: number;
  newThisWeek: number;
  avgLists: number;
  /** Games with a Minigame showing right now. */
  inPlay: number;
  languages: { _id: string; count: number }[];
  categories: { _id: string; count: number }[];
  /** `_id` is the lower bound of a bucket of list counts, or "51+". */
  listCounts: { _id: number | string; count: number }[];
  mostDrawn: MinigameTop[];
  mostSkipped: MinigameTop[];
  mostHinted: MinigameTop[];
  /** Lowest solve rate among those answered or skipped at least 5 times; `value` is the rate. */
  hardest: MinigameTop[];
}

export async function getMinigames(query: MinigameQuery = {}) {
  const params = new URLSearchParams();
  if (query.search) params.append("search", query.search);
  if (query.language?.length) params.append("language", query.language.join(","));
  if (query.categories?.length) params.append("categories", query.categories.join(","));
  if (query.sortBy) params.append("sort_by", query.sortBy);
  if (query.orderBy) params.append("order_by", query.orderBy);
  if (query.page) params.append("page", String(query.page));
  if (query.limit) params.append("limit", String(query.limit));
  const { data } = await http.get<{ result: MinigameRow[]; count: number }>(`/api/tenthings/minigames?${params}`);
  return data;
}

export async function getMinigame(id: string) {
  const { data } = await http.get<MinigameDetail>(`/api/tenthings/minigames/${id}`);
  return data;
}

export async function getMinigameStats() {
  const { data } = await http.get<MinigameStats>("/api/tenthings/minigames/stats");
  return data;
}

export async function getListRanking(
  stat: ListStatKey,
  options: { language?: string[]; categories?: string[]; creator?: string } = {},
) {
  const params = new URLSearchParams();
  if (options.language?.length) params.append("language", options.language.join(","));
  if (options.categories?.length) params.append("categories", options.categories.join(","));
  if (options.creator) params.append("creator", options.creator);
  const query = params.toString();
  const { data } = await http.get<RankRow[]>(`/api/tenthings/stats/list-rankings/${stat}${query ? `?${query}` : ""}`);
  return data;
}

let claudeStatus: Promise<boolean> | undefined;

/** Whether the signed-in user may ask Claude to review lists; asked once per page load. */
export function getClaudeEnabled() {
  claudeStatus ??= http
    .get<{ enabled: boolean }>("/api/tenthings/lists/claude/status")
    .then(({ data }) => data.enabled)
    .catch(() => {
      claudeStatus = undefined;
      return false;
    });
  return claudeStatus;
}

/**
 * Claude's vetting of a list (answers, blurbs, settings), not yet applied, and what the run cost in dollars.
 * A saved list is vetted as stored; a new one is sent as the editor holds it, and Claude fills it.
 */
export async function vetList(list: TenThingsList, instruction?: string) {
  const isNew = list._id === "new";
  const { data } = await http.post<{ suggestions: ListSuggestions; cost: number }>(
    isNew ? "/api/tenthings/lists/claude" : `/api/tenthings/lists/${list._id}/claude`,
    isNew ? { list, instruction } : { instruction },
  );
  return data;
}

/** A list that was due for a refresh, vetted by Claude and waiting for an admin. */
export interface ListReview {
  _id: string;
  /** Why it came up, e.g. "Changes yearly" or "Oscars". */
  reason: string;
  list: TenThingsList;
  suggestions: ListSuggestions;
  /** Both only for a list in a language the owner doesn't read. */
  english?: { name: string; description: string };
  checks?: SuggestionCheck[];
  /** Why there's no second opinion. */
  error?: string;
  cost: number;
  date: string;
}

export async function getReviews() {
  const { data } = await http.get<{ reviews: ListReview[]; due: number }>("/api/tenthings/reviews");
  return data;
}

/** Has Claude vet the next list that's due. */
export async function vetNextReview() {
  const { data } = await http.post<ListReview>("/api/tenthings/reviews/next");
  return data;
}

export async function vetReviewAgain(id: string, instruction?: string) {
  const { data } = await http.post<ListReview>(`/api/tenthings/reviews/${id}/vet`, { instruction });
  return data;
}

/** Closes a review, once what was picked has been saved to the list. */
export async function closeReview(id: string, status: "applied" | "dismissed") {
  await http.put(`/api/tenthings/reviews/${id}`, { status });
}
