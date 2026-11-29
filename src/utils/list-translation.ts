// Turning Claude's translation of a List into a new List in another language. Pure: no models, so the
// backfill script can use it too.
import type { Types } from "mongoose";
import type { IList, IListValue, ITranslationSkip } from "@models/tenthings/list";
import type { ListLocalization, ListTranslation, LocalizationReview } from "@root/connections/claude";
import { BotLanguage } from "@tenthings/languages";
import { fitsLetterRule, LetterRule } from "./letter-lists";
import { normalizeListName, standardizeTerms } from "./list-names";
import { removeAllButLetters } from "./string-helpers";

export const MIN_TRANSLATED_VALUES = 10;

/** The `translationSkips` language meaning the List can't be translated into any language. */
export const EVERY_LANGUAGE = "*";

export type TranslationSource = Pick<
  IList,
  | "_id"
  | "name"
  | "description"
  | "language"
  | "categories"
  | "difficulty"
  | "frequency"
  | "source"
  | "sourceChecked"
  | "isDynamic"
  | "creator"
  | "starred"
  | "values"
  | "translationOf"
  | "translationSkips"
>;

export type TranslatedList = Pick<
  IList,
  | "name"
  | "search"
  | "description"
  | "language"
  | "categories"
  | "difficulty"
  | "frequency"
  | "source"
  | "sourceChecked"
  | "isDynamic"
  | "creator"
  | "starred"
  | "enabled"
  | "date"
  | "modifyDate"
  | "translationOf"
> & { values: IListValue[] };

const isLink = (blurb = "") => blurb.substring(0, 4) === "http";

/** The original a List belongs with: itself, unless it's a translation. */
export const rootOf = (list: Pick<IList, "_id" | "translationOf">): Types.ObjectId => list.translationOf ?? list._id;

/**
 * The bot languages a translation group still lacks: every one except the original's, those the group already
 * has (in `existing`, enabled or not) and those Claude said the List doesn't work in.
 */
export const targetLanguages = (
  rootLanguage: string,
  existing: string[],
  skips: ITranslationSkip[] = [],
): BotLanguage[] => {
  if (skips.some(({ language }) => language === EVERY_LANGUAGE)) return [];
  const taken = new Set([rootLanguage, ...existing, ...skips.map(({ language }) => language)]);
  return Object.values(BotLanguage).filter((language) => !taken.has(language));
};

export type BuiltList = { list: TranslatedList } | { skip: string };

/** The List's name in the house style, or why it's no good: a letter list's name must keep its count. */
const listName = (name: string, language: string, rule?: LetterRule | null): { name: string } | { skip: string } => {
  const normalized = normalizeListName(name ?? "", language);
  if (!normalized) return { skip: "no name" };
  if (rule && !normalized.includes(String(rule.min))) return { skip: `"${normalized}" lost its letter count` };
  return { name: normalized };
};

/** Everything but the answers is the original's, apart from what Claude wrote. */
const newList = (
  source: TranslationSource,
  { name, description, language }: { name: string; description: string; language: string },
  values: IListValue[],
  now: Date,
): TranslatedList => ({
  name,
  search: removeAllButLetters(name),
  description: description?.trim() ? standardizeTerms(description.trim()) : "",
  language: language as IList["language"],
  categories: [...source.categories],
  difficulty: source.difficulty,
  frequency: source.frequency,
  source: source.source,
  sourceChecked: source.sourceChecked,
  isDynamic: source.isDynamic,
  creator: source.creator,
  starred: source.starred,
  enabled: true,
  date: now,
  modifyDate: now,
  translationOf: rootOf(source),
  values,
});

/**
 * The new List for one language of Claude's translation, or why it can't be one. Every answer must come back,
 * once, and the List must still have at least 10 different answers. For a letter list (`rule`), translated
 * answers that no longer have the right number of letters are left out.
 */
export const buildTranslatedList = (
  source: TranslationSource,
  translation: ListTranslation,
  now = new Date(),
  rule?: LetterRule | null,
): BuiltList => {
  if (translation.skip) return { skip: translation.reason || "Claude skipped it" };
  const named = listName(translation.name, translation.language, rule);
  if ("skip" in named) return named;
  const { name } = named;

  const byIndex = new Map(translation.values.map((value) => [value.index, value]));
  if (byIndex.size !== translation.values.length) return { skip: "an answer came back twice" };
  // Claude dropping most of a list's blurbs means it misread the list (it once folded each surname blurb into
  // its first-name answer), so the answers can't be trusted either. One dropped here and there is put back.
  const textBlurbs = source.values.filter(({ blurb }) => blurb?.trim() && !isLink(blurb));
  const dropped = textBlurbs.filter((original) => {
    const translated = byIndex.get(source.values.indexOf(original));
    return !translated?.blurb?.trim();
  });
  if (textBlurbs.length >= 4 && dropped.length > textBlurbs.length / 2)
    return { skip: `${dropped.length} of ${textBlurbs.length} blurbs dropped` };

  const seen = new Set<string>();
  const values: IListValue[] = [];
  for (const [index, original] of source.values.entries()) {
    const translated = byIndex.get(index);
    const value = translated?.value?.trim();
    if (!value) return { skip: `answer ${index} (${original.value}) is missing` };
    // An answer with its blurb run into it ("Joe | Biden"): the whole language is untrustworthy.
    if (value.includes("|") && !original.value.includes("|"))
      return { skip: `answer ${index} (${original.value}) has its blurb in it` };
    const key = removeAllButLetters(value);
    if (seen.has(key) || (rule && !fitsLetterRule(value, rule))) continue;
    seen.add(key);
    const blurb = original.blurb?.trim() ?? "";
    values.push({
      value,
      // A blurb Claude dropped (a rank, a letter, a surname) is kept as it was rather than lost.
      blurb: isLink(blurb) ? blurb : blurb ? translated?.blurb?.trim() || blurb : "",
      creator: original.creator,
      date: now.toISOString(),
      modifyDate: now,
    });
  }
  if (values.length < MIN_TRANSLATED_VALUES)
    return { skip: `only ${values.length} ${rule ? "fitting" : "different"} answers once translated` };
  return { list: newList(source, { ...translation, name }, values, now) };
};

/**
 * The new List for one language of a letter list Claude wrote afresh (localizeList), or why it can't be one.
 * Each answer's letters are counted here, not taken on trust: one that doesn't fit the rule, or repeats another,
 * is left out, and the List needs at least 10 left. `dropped` names the answers left out for their count.
 */
export const buildLocalizedList = (
  source: TranslationSource,
  localization: ListLocalization,
  rule: LetterRule,
  now = new Date(),
): BuiltList & { dropped?: string[] } => {
  if (localization.skip) return { skip: localization.reason || "Claude skipped it" };
  const named = listName(localization.name, localization.language, rule);
  if ("skip" in named) return named;

  const seen = new Set<string>();
  const dropped: string[] = [];
  const values: IListValue[] = [];
  for (const { value: raw, blurb: rawBlurb } of localization.values) {
    const value = raw?.trim();
    if (!value) continue;
    if (!fitsLetterRule(value, rule)) {
      dropped.push(value);
      continue;
    }
    const key = removeAllButLetters(value);
    if (seen.has(key)) continue;
    seen.add(key);
    const blurb = rawBlurb?.trim() ?? "";
    values.push({
      value,
      // Claude writes text blurbs only; a link it made up would be a broken picture.
      blurb: isLink(blurb) ? "" : blurb,
      creator: source.creator,
      date: now.toISOString(),
      modifyDate: now,
    });
  }
  if (values.length < MIN_TRANSLATED_VALUES)
    return { skip: `only ${values.length} answers with the right number of letters`, dropped };
  return { list: newList(source, { ...localization, name: named.name }, values, now), dropped };
};

/**
 * A localized letter list with Claude's review applied: answers it found wrong are taken out and those it found
 * missing are added (each still counted by buildLocalizedList). Matching ignores case, accents and punctuation.
 */
export const applyReview = (
  localization: ListLocalization,
  review: LocalizationReview,
): { localization: ListLocalization; added: string[]; removed: string[] } => {
  const wrong = new Set(review.wrong.map(({ value }) => removeAllButLetters(value)));
  const kept = localization.values.filter(({ value }) => !wrong.has(removeAllButLetters(value)));
  const have = new Set(kept.map(({ value }) => removeAllButLetters(value)));
  const added = review.missing.filter(({ value }) => {
    const key = removeAllButLetters(value);
    if (!value.trim() || have.has(key) || wrong.has(key)) return false;
    have.add(key);
    return true;
  });
  return {
    localization: { ...localization, values: [...kept, ...added] },
    added: added.map(({ value }) => value),
    removed: localization.values.filter((value) => !kept.includes(value)).map(({ value }) => value),
  };
};
