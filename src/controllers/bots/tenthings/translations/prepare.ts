// Working out a starred List's new languages with Claude, without saving anything. No models are imported, so the
// dry-run script can use it without starting the bots.

import type { ITranslationSkip } from "@models/tenthings/list";
import * as Claude from "@root/connections/claude";
import { BotLanguage } from "@tenthings/languages";
import { fitsLetterRule, LETTER_LANGUAGES, letterRule } from "@utils/letter-lists";
import {
  applyReview,
  buildLocalizedList,
  buildTranslatedList,
  EVERY_LANGUAGE,
  TranslatedList,
  TranslationSource,
} from "@utils/list-translation";
import { removeAllButLetters } from "@utils/string-helpers";

export interface PreparedTranslations {
  /**
   * The Lists to make, one per language. A localized one says which answers were dropped for their letter count,
   * and which the review added or took out.
   */
  built: {
    language: string;
    list: TranslatedList;
    dropped?: string[];
    added?: string[];
    removed?: { value: string; reason: string }[];
  }[];
  /** Languages left out, and why. */
  skipped: { language: string; reason: string }[];
  /** The skips to remember on the original, so those languages are never asked again. */
  newSkips: ITranslationSkip[];
  /** Whether the List was written afresh per language (a letter list) rather than translated. */
  localized: boolean;
  lookedUp: string[];
  cost: number;
}

const removedWithReasons = (removed: string[], { wrong }: Claude.LocalizationReview) =>
  removed.map((value) => ({
    value,
    reason: wrong.find((w) => removeAllButLetters(w.value) === removeAllButLetters(value))?.reason ?? "",
  }));

/**
 * Translates `root` into `targets`. A List whose name sets a letter count is written afresh in each language
 * (only those counted letter by letter) when Claude says its answers change between languages, and then reviewed
 * for missing and wrong answers, each language on its own; otherwise it's
 * translated, and answers whose count changed are left out. Only Claude's own judgement, and languages a letter
 * list can never be localized into, go in `newSkips`: a translation that came back broken is tried again next time.
 */
export const prepareTranslations = async (
  root: TranslationSource,
  targets: BotLanguage[],
  hasTranslations: boolean,
): Promise<PreparedTranslations> => {
  const result: PreparedTranslations = {
    built: [],
    skipped: [],
    newSkips: [],
    localized: false,
    lookedUp: [],
    cost: 0,
  };
  const source: Claude.ListForTranslation = {
    name: root.name,
    description: root.description,
    language: root.language,
    categories: root.categories,
    values: root.values.map(({ value, blurb }) => ({ value, blurb })),
  };
  const skip = (language: string, reason: string, remember: boolean) => {
    result.skipped.push({ language, reason });
    if (remember) result.newSkips.push({ language, reason });
  };

  // The check is cheap and also says whether official names need looking up, so it runs every time. Whether the
  // List can be translated at all is only taken the first time: one with translations or skips is past that.
  const check = await Claude.checkTranslatable(source);
  result.cost += check.cost;
  if (!check.translatable && !hasTranslations && !root.translationSkips?.length) {
    skip("all", check.reason || "can't be translated", false);
    result.newSkips.push({ language: EVERY_LANGUAGE, reason: check.reason || "can't be translated" });
    return result;
  }

  const rule = letterRule(root.name);
  if (rule && check.localize) {
    result.localized = true;
    const letterTargets = targets.filter((language) => LETTER_LANGUAGES.includes(language));
    for (const language of targets)
      if (!letterTargets.includes(language)) skip(language, "letters aren't counted one by one", true);
    if (!letterTargets.length) return result;
    const { localizations, cost } = await Claude.localizeList(source, letterTargets, rule);
    result.cost += cost;
    for (const language of letterTargets) {
      const localization = localizations.find((l) => l.language === language);
      if (!localization) {
        skip(language, "not returned", false);
        continue;
      }
      if (localization.skip) {
        skip(language, localization.reason || "Claude skipped it", true);
        continue;
      }
      // Answers with the wrong count are taken out before the review, so it judges only what could be kept.
      const misfits = localization.values.filter(({ value }) => !fitsLetterRule(value, rule)).map(({ value }) => value);
      const fitting = {
        ...localization,
        values: localization.values.filter(({ value }) => fitsLetterRule(value, rule)),
      };
      const review = await Claude.reviewLocalization(source, fitting, rule, misfits);
      result.cost += review.cost;
      const { localization: reviewed, added, removed } = applyReview(fitting, review);
      const built = buildLocalizedList(root, reviewed, rule);
      const dropped = [...new Set([...misfits, ...(built.dropped ?? [])])];
      if ("skip" in built) skip(language, built.skip, false);
      else
        result.built.push({
          language,
          list: built.list,
          dropped,
          added: added.filter((value) => fitsLetterRule(value, rule)),
          removed: removedWithReasons(removed, review),
        });
    }
    return result;
  }

  const { translations, cost, lookedUp } = await Claude.translateList(source, targets, { lookup: check.needsLookup });
  result.cost += cost;
  result.lookedUp = lookedUp;
  for (const language of targets) {
    const translation = translations.find((t) => t.language === language);
    if (!translation) {
      skip(language, "not returned", false);
      continue;
    }
    const built = buildTranslatedList(root, translation, undefined, rule);
    if ("skip" in built) skip(language, built.skip, translation.skip);
    else result.built.push({ language, list: built.list });
  }
  return result;
};
