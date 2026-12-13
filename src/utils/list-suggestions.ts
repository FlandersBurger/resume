import { removeAllButLetters } from "./string-helpers";

/** Lowercase words without accents or punctuation, padded with spaces so " word " matches whole words only. */
const words = (text: string) =>
  ` ${text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()} `;

/**
 * The answers a text gives away: each one that appears in it as whole words, ignoring case, accents and
 * punctuation. Answers shorter than 3 letters are skipped, since they'd match ordinary words.
 */
export const answersIn = (text: string, answers: string[]): string[] => {
  const haystack = words(text);
  return answers.filter((answer) => {
    const needle = words(answer);
    return needle.replace(/ /g, "").length >= 3 && haystack.includes(needle);
  });
};

/** The answers a description gives away, leaving out those the list's name already shows players. */
export const answersGivenAway = (description: string, name: string, answers: string[]): string[] => {
  const shown = new Set(answersIn(name, answers));
  return answersIn(
    description,
    answers.filter((answer) => !shown.has(answer)),
  );
};

export interface Suggestion {
  value: string;
  reason: string;
  /** A URL backing the suggestion, or "" when Claude didn't search for it. */
  source: string;
}

export interface AddSuggestion extends Suggestion {
  /** Blurb for the new answer, or "". */
  blurb: string;
}

export interface FixSuggestion extends Suggestion {
  to: string;
}

/** A blurb for an existing answer that has none; `value` is that answer. */
export interface BlurbSuggestion extends Suggestion {
  blurb: string;
}

export interface SettingSuggestion<T> {
  to: T;
  reason: string;
}

export interface ListSuggestions {
  add: AddSuggestion[];
  remove: Suggestion[];
  fix: FixSuggestion[];
  blurbs: BlurbSuggestion[];
  name: SettingSuggestion<string> | null;
  description: SettingSuggestion<string> | null;
  /** A page listing the answers, for a list without a source. */
  source: SettingSuggestion<string> | null;
  categories: SettingSuggestion<string[]> | null;
  /** 0 easy, 1 medium, 2 hard. */
  difficulty: SettingSuggestion<number> | null;
  /** 0 changes frequently, 1 yearly, 2 rarely, 3 never. */
  frequency: SettingSuggestion<number> | null;
  /** Anything worth knowing that isn't a change, e.g. which image source fits the blurbs. */
  note: string;
}

export const DIFFICULTIES = ["Easy", "Medium", "Hard"];
export const FREQUENCIES = ["Changes frequently", "Changes yearly", "Rarely changes", "Never changes"];

export interface VettedList {
  name: string;
  description?: string;
  source?: string;
  categories: string[];
  difficulty?: number;
  frequency?: number;
  values: { value: string; blurb?: string }[];
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((item) => b.includes(item));

/**
 * Lines Claude's suggestions up with the list as it is, dropping anything that wouldn't change it or can't
 * apply: additions already on it (or repeated), removals, fixes and blurbs naming no existing answer (matched
 * the way guesses are), fixes onto another answer, blurbs for answers that already have one, categories that
 * don't exist, settings equal to the current ones, a description that names one of the answers, and a source
 * that isn't a link or would replace the creator's.
 */
export const reconcileSuggestions = (
  suggestions: Partial<ListSuggestions>,
  list: VettedList,
  validCategories: string[],
): ListSuggestions => {
  // Answers are shown to Claude as "answer | blurb", and it sometimes copies that into a new answer.
  const usesBars = list.values.some(({ value }) => value.includes("|"));
  const answerOnly = (text: string) => (usesBars ? text : text.split(" | ")[0]).trim();
  const byKey = new Map(list.values.map((v) => [removeAllButLetters(v.value), v]));
  const seen = new Set(byKey.keys());
  const touched = new Set<string>();

  const pointAtExisting = <T extends Suggestion>(items: T[] = []) =>
    items.flatMap((item) => {
      const existing = byKey.get(removeAllButLetters(item.value));
      if (!existing || touched.has(existing.value)) return [];
      touched.add(existing.value);
      return [{ ...item, value: existing.value }];
    });

  const remove = pointAtExisting(suggestions.remove);
  const fix = pointAtExisting(suggestions.fix)
    .map((item) => ({ ...item, to: answerOnly(item.to) }))
    .filter(({ value, to }) => {
      const target = removeAllButLetters(to);
      if (!to.trim() || to === value) return false;
      // Renaming onto a different existing answer would duplicate it.
      return target === removeAllButLetters(value) || !seen.has(target);
    });
  fix.forEach(({ to }) => seen.add(removeAllButLetters(to)));

  const removed = new Set(remove.map(({ value }) => value));
  const blurbs = (suggestions.blurbs ?? []).flatMap((item) => {
    const existing = byKey.get(removeAllButLetters(item.value));
    if (!existing || existing.blurb || removed.has(existing.value) || !item.blurb.trim()) return [];
    return [{ ...item, value: existing.value }];
  });

  const add = (suggestions.add ?? [])
    .map((item) => ({ ...item, value: answerOnly(item.value) }))
    .filter(({ value }) => {
      const key = removeAllButLetters(value);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });

  const valid = new Set(validCategories);
  // A list with a subcategory ("music.kpop") also has its category ("music"), as when an editor ticks one.
  const suggestedCategories = suggestions.categories?.to.filter((c) => valid.has(c));
  const categories = suggestedCategories
    ?.flatMap((c) => [c.split(".")[0], c])
    .filter((c, i, all) => valid.has(c) && all.indexOf(c) === i);
  // When Claude kept the categories as they are, the only change is the parents added here, which its reason won't say.
  const categoriesReason =
    suggestedCategories && sameSet(suggestedCategories, list.categories)
      ? "Adds the category of a subcategory the list has."
      : suggestions.categories?.reason;
  const setting = <T>(s: SettingSuggestion<T> | null | undefined, ok: (to: T) => boolean) => (s && ok(s.to) ? s : null);
  // Players read the description while they guess, so one that names an answer the list will have is no good.
  const answers = [
    ...list.values.map(({ value }) => value).filter((value) => !removed.has(value)),
    ...add.map(({ value }) => value),
    ...fix.map(({ to }) => to),
  ];

  return {
    add,
    remove,
    fix,
    blurbs: blurbs.filter((b, i) => blurbs.findIndex(({ value }) => value === b.value) === i),
    name: setting(suggestions.name, (to) => !!to.trim() && to.trim() !== list.name),
    description: setting(
      suggestions.description,
      (to) => !!to.trim() && to.trim() !== (list.description ?? "") && !answersGivenAway(to, list.name, answers).length,
    ),
    source: setting(suggestions.source, (to) => !list.source && /^https?:\/\/\S+$/i.test(to.trim())),
    categories:
      suggestions.categories && categories?.length && !sameSet(categories, list.categories)
        ? { ...suggestions.categories, to: categories, reason: categoriesReason ?? "" }
        : null,
    difficulty: setting(suggestions.difficulty, (to) => DIFFICULTIES[to] != null && to !== list.difficulty),
    frequency: setting(suggestions.frequency, (to) => FREQUENCIES[to] != null && to !== list.frequency),
    note: suggestions.note ?? "",
  };
};

export type PickedSuggestions = Pick<ListSuggestions, "add" | "remove" | "fix" | "blurbs"> &
  Partial<Pick<ListSuggestions, "name" | "description" | "source" | "categories" | "difficulty" | "frequency">>;

/** The list after applying the chosen suggestions; fixes and blurbs keep the rest of the answer as it was. */
export const applySuggestions = <V extends { value: string; blurb?: string }, L extends { values: V[] }>(
  list: L,
  picked: PickedSuggestions,
  newValue: (value: string, blurb: string) => V,
): L => {
  const removed = new Set(picked.remove.map(({ value }) => value));
  const renamed = new Map(picked.fix.map(({ value, to }) => [value, to]));
  const blurbs = new Map(picked.blurbs.map(({ value, blurb }) => [value, blurb]));
  const values = [
    ...list.values
      .filter(({ value }) => !removed.has(value))
      .map((v) => ({
        ...v,
        ...(blurbs.has(v.value) ? { blurb: blurbs.get(v.value) } : {}),
        ...(renamed.has(v.value) ? { value: renamed.get(v.value) } : {}),
      })),
    ...picked.add.map(({ value, blurb }) => newValue(value, blurb)),
  ];
  return {
    ...list,
    values,
    ...(picked.name ? { name: picked.name.to } : {}),
    ...(picked.description ? { description: picked.description.to } : {}),
    ...(picked.source ? { source: picked.source.to.trim() } : {}),
    ...(picked.categories ? { categories: picked.categories.to } : {}),
    ...(picked.difficulty ? { difficulty: picked.difficulty.to } : {}),
    ...(picked.frequency ? { frequency: picked.frequency.to } : {}),
  };
};

export type ItemKind = "add" | "remove" | "fix" | "blurbs";
export type SettingKind = "name" | "description" | "source" | "categories" | "difficulty" | "frequency";

const SETTING_KINDS: SettingKind[] = ["name", "description", "source", "categories", "difficulty", "frequency"];

/** Names one suggestion of a vet: an answer's by its kind and value, a setting's by its kind. */
export const suggestionKey = (kind: ItemKind | SettingKind, value?: string): string =>
  value === undefined ? kind : `${kind}:${value}`;

/** A second opinion on one suggestion, for an editor who doesn't read the list's language. */
export interface SuggestionCheck {
  /** The suggestion's suggestionKey. */
  key: string;
  /** What the suggestion says, in English. */
  english: string;
  verdict: "agree" | "unsure" | "disagree";
  reason: string;
}

/** The suggestions that take knowing the list's language to judge, each put in words. */
export const checkableSuggestions = (s: ListSuggestions): { key: string; text: string }[] => {
  const why = ({ reason, source = "" }: { reason: string; source?: string }) =>
    (reason ? ` Why: ${reason}` : "") + (source ? ` Source: ${source}` : "");
  return [
    // Categories, difficulty and frequency read the same whatever the list's language.
    ...(["name", "description", "source"] as const).flatMap((kind) => {
      const setting = s[kind];
      return setting ? [{ key: suggestionKey(kind), text: `Set the ${kind} to: ${setting.to}${why(setting)}` }] : [];
    }),
    ...s.add.map((item) => ({
      key: suggestionKey("add", item.value),
      text: `Add the answer: ${item.value}.${item.blurb ? ` Blurb: ${item.blurb}` : ""}${why(item)}`,
    })),
    ...s.remove.map((item) => ({
      key: suggestionKey("remove", item.value),
      text: `Remove the answer: ${item.value}.${why(item)}`,
    })),
    ...s.fix.map((item) => ({
      key: suggestionKey("fix", item.value),
      text: `Rename the answer: ${item.value} to ${item.to}.${why(item)}`,
    })),
    ...s.blurbs.map((item) => ({
      key: suggestionKey("blurbs", item.value),
      text: `Give the answer ${item.value} the blurb: ${item.blurb}`,
    })),
  ];
};

/**
 * The suggestions that start ticked: everything but removals, which never happen unless picked. For an editor who
 * doesn't read the list's language (`checks` given), what takes the language also needs a second opinion that agrees.
 */
export const defaultPicks = (s: ListSuggestions, checks?: SuggestionCheck[]): Set<string> => {
  const agreed = new Set(checks?.filter(({ verdict }) => verdict === "agree").map(({ key }) => key));
  const checkable = new Set(checks ? checkableSuggestions(s).map(({ key }) => key) : []);
  return new Set(
    [
      ...SETTING_KINDS.filter((kind) => s[kind]).map((kind) => suggestionKey(kind)),
      ...(["add", "fix", "blurbs"] as const).flatMap((kind) => s[kind].map(({ value }) => suggestionKey(kind, value))),
    ].filter((key) => !checkable.has(key) || agreed.has(key)),
  );
};

/** The ticked suggestions, ready for applySuggestions. */
export const pickSuggestions = (s: ListSuggestions, picked: Set<string>): PickedSuggestions => {
  const items = <T extends Suggestion>(kind: ItemKind, all: T[]) =>
    all.filter(({ value }) => picked.has(suggestionKey(kind, value)));
  return {
    add: items("add", s.add),
    remove: items("remove", s.remove),
    fix: items("fix", s.fix),
    blurbs: items("blurbs", s.blurbs),
    ...Object.fromEntries(SETTING_KINDS.filter((kind) => picked.has(kind) && s[kind]).map((kind) => [kind, s[kind]])),
  };
};
