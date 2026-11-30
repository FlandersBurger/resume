// List reviews: every day Claude vets a few Lists that are due for a refresh, and the admins pick what to apply on
// the Review page. Nothing here changes a List's content.

import moment from "moment";
import type { QueryFilter } from "mongoose";
import * as Claude from "@root/connections/claude";
import { List, ListReview } from "@models/index";
import type { IList } from "@models/tenthings/list";
import type { IListReview } from "@models/tenthings/listReview";
import { runVet } from "@tenthings/vetting";
import { isReadable } from "@utils/review-languages";
import { checkableSuggestions, FREQUENCIES } from "@utils/list-suggestions";

/** Small calendar of recurring award shows, whose Lists go to the front of the line. Air dates are approximate. */
const AWARD_EVENTS: { name: string; month: number; day: number; categoryMatch: RegExp }[] = [
  { name: "Golden Globes", month: 0, day: 5, categoryMatch: /movies\.awards|television\.awards/ },
  { name: "Grammys", month: 1, day: 1, categoryMatch: /music\.awards/ },
  { name: "Oscars", month: 2, day: 10, categoryMatch: /movies\.awards/ },
  { name: "Emmys", month: 8, day: 15, categoryMatch: /television\.awards/ },
];
const AWARD_EVENT_WINDOW_DAYS = 21;

/** How long a "Changes frequently" (0) or "Changes yearly" (1) List stays fresh. The other frequencies always do. */
const CADENCE: Record<number, [number, moment.unitOfTime.DurationConstructor]> = {
  0: [3, "months"],
  1: [1, "years"],
};
const NEVER_CHANGES = 3;

/** A List Claude couldn't vet isn't tried again for this long. */
const FAILED_COOLDOWN_DAYS = 30;
/** Once this many reviews are waiting, the daily job stops adding to them. */
export const MAX_PENDING_REVIEWS = 20;

const reviewsPerDay = () => Number(process.env.LIST_REVIEWS_PER_DAY ?? 3) || 0;

/** Neither edited nor reviewed since `date`. */
const untouchedSince = (date: Date) => ({ modifyDate: { $lt: date }, reviewedDate: { $not: { $gte: date } } });

/**
 * The Lists that could be reviewed next. Translations are left out: what changes is reviewed on their original.
 * So are Lists already waiting for review, or that Claude recently couldn't vet.
 */
const candidates = async (): Promise<QueryFilter<IList>> => ({
  enabled: true,
  translationOf: null,
  _id: {
    $nin: await ListReview.distinct("list", {
      $or: [
        { status: "pending" },
        { status: "failed", date: { $gte: moment().subtract(FAILED_COOLDOWN_DAYS, "days").toDate() } },
      ],
    }),
  },
});

const overdue = (): QueryFilter<IList> => ({
  $or: Object.entries(CADENCE).map(([frequency, [amount, unit]]) => ({
    frequency: Number(frequency),
    ...untouchedSince(moment().subtract(amount, unit).toDate()),
  })),
});

/** How many Lists are due for a refresh and not waiting for review yet. */
export const countDueLists = async () => List.countDocuments({ $and: [await candidates(), overdue()] });

/** The next Lists to review: those whose award show just aired, then the overdue ones, most played first. */
export const findDueLists = async (limit: number): Promise<{ list: IList; reason: string }[]> => {
  if (limit <= 0) return [];
  const base = await candidates();
  const due: { list: IList; reason: string }[] = [];
  const add = async (filter: QueryFilter<IList>, reason: (list: IList) => string) => {
    if (due.length >= limit) return;
    const lists = await List.find({ $and: [base, { _id: { $nin: due.map(({ list }) => list._id) } }, filter] })
      .sort({ plays: -1 })
      .limit(limit - due.length)
      .lean<IList[]>();
    due.push(...lists.map((list) => ({ list, reason: reason(list) })));
  };
  for (const { name, month, day, categoryMatch } of AWARD_EVENTS) {
    const aired = moment({ year: moment().year(), month, day });
    const daysSince = moment().diff(aired, "days", true);
    if (daysSince < 0 || daysSince > AWARD_EVENT_WINDOW_DAYS) continue;
    await add(
      { categories: categoryMatch, frequency: { $ne: NEVER_CHANGES }, ...untouchedSince(aired.toDate()) },
      () => name,
    );
  }
  await add(overdue(), ({ frequency }) => FREQUENCIES[frequency]);
  return due;
};

type Vetted = Pick<IListReview, "suggestions" | "english" | "checks" | "error" | "cost">;

/** Left to itself, Claude checks a List against what it remembers; a refresh is about what happened since. */
export const refreshInstruction = ({ modifyDate }: Pick<IList, "modifyDate">, ask = "") =>
  [
    `today is ${moment().format("D MMMM YYYY")} and this list was last edited in ${moment(modifyDate).format("MMMM YYYY")}.`,
    "Search the web for what has changed since then before you answer, and bring the list up to date.",
    "If its answers hardly ever change any more (a group that broke up, a show that ended), say so with the frequency.",
    ask.trim(),
  ]
    .filter(Boolean)
    .join(" ");

/** Vets a List and, when the owner doesn't read its language, has the suggestions explained and checked. */
export const vetForReview = async (list: IList, instruction?: string): Promise<Vetted> => {
  const forVet: Claude.ListForVet = {
    name: list.name,
    description: list.description,
    source: list.source,
    language: list.language,
    categories: list.categories,
    difficulty: list.difficulty,
    frequency: list.frequency,
    values: list.values.map(({ value, blurb }) => ({ value, blurb })),
  };
  const { suggestions, cost, sourceText } = await runVet(forVet, refreshInstruction(list, instruction));
  if (isReadable(list.language)) return { suggestions, cost };
  try {
    const check = await Claude.checkVet({ ...forVet, sourceText }, checkableSuggestions(suggestions));
    return { suggestions, english: check.english, checks: check.checks, cost: cost + check.cost };
  } catch (error) {
    // Still worth reviewing: nothing that needs the language starts ticked.
    console.error(error);
    const message = error instanceof Error ? error.message : "unknown error";
    return { suggestions, checks: [], cost, error: `No second opinion: ${message}` };
  }
};

export interface PreparedReview {
  review: IListReview;
  list: Pick<IList, "name" | "language">;
}

/** Vets the next `count` due Lists, one at a time, and queues each for the admins. */
export const prepareReviews = async (count: number): Promise<PreparedReview[]> => {
  const prepared: PreparedReview[] = [];
  for (const { list, reason } of await findDueLists(count)) {
    let vetted: Vetted & { status: "pending" | "failed" };
    try {
      vetted = { ...(await vetForReview(list)), status: "pending" };
    } catch (error) {
      console.error(error);
      vetted = { status: "failed", cost: 0, error: error instanceof Error ? error.message : "Claude couldn't vet it." };
    }
    const review = await ListReview.create({ list: list._id, reason, ...vetted });
    prepared.push({ review: review.toObject(), list });
  }
  return prepared;
};

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** "2 to add, 1 to fix", or "looks fine". */
const summarize = ({ suggestions: s }: IListReview) => {
  if (!s) return "";
  const settings = [s.name, s.description, s.source, s.categories, s.difficulty, s.frequency].filter(Boolean).length;
  const parts = [
    s.add.length && `${s.add.length} to add`,
    s.remove.length && `${s.remove.length} to remove`,
    s.fix.length && `${s.fix.length} to fix`,
    s.blurbs.length && `${s.blurbs.length} blurb${s.blurbs.length === 1 ? "" : "s"}`,
    settings && `${settings} setting${settings === 1 ? "" : "s"}`,
  ].filter(Boolean);
  return parts.join(", ") || "looks fine";
};

const REVIEW_URL = "https://belgocanadian.com/tenthings-review";

/** The admins' daily notice: the Lists that were just vetted, and how many are waiting in all. */
export const reviewsMessage = (prepared: PreparedReview[], pending: number) =>
  [
    "📋 <b>Due for a refresh</b>",
    ...prepared.map(({ review, list }) =>
      review.status === "failed"
        ? `- ${escapeHtml(list.name)}: couldn't be vetted (${escapeHtml(review.error ?? "")})`
        : `- <a href="${REVIEW_URL}?review=${review._id}">${escapeHtml(list.name)}</a> (${list.language}): ${summarize(review)}`,
    ),
    `\n<a href="${REVIEW_URL}">${pending} waiting for review</a>`,
  ].join("\n");

/** The daily run. Returns the notice for the admins, or nothing when no List was vetted: none is
 * due, or enough are waiting already. */
export const runDailyReviews = async (): Promise<string | undefined> => {
  if (!Claude.isConfigured()) return;
  const pending = await ListReview.countDocuments({ status: "pending" });
  const prepared = await prepareReviews(Math.min(reviewsPerDay(), MAX_PENDING_REVIEWS - pending));
  const waiting = pending + prepared.filter(({ review }) => review.status === "pending").length;
  if (!prepared.length) return;
  return reviewsMessage(prepared, waiting);
};
