// Translating a starred List into every bot language it isn't in yet, without making duplicates.

import { Types } from "mongoose";
import { List } from "@models/index";
import { ITranslationSkip } from "@models/tenthings/list";
import { pipelineUpdateOptions, refreshScoreUpdate } from "@models/tenthings/listMetrics";
import { findDuplicate, invalidateListPool } from "@tenthings/lists";
import { SupportedLanguage } from "@tenthings/languages";
import { targetLanguages } from "@utils/list-translation";
import { prepareTranslations } from "./prepare";

export interface TranslationResult {
  name: string;
  /** The languages a List was made in, with its new name. */
  created: { language: string; name: string }[];
  /** Languages left out, and why. */
  skipped: { language: string; reason: string }[];
  /** Why nothing was tried, when nothing was. */
  ignored?: string;
  /** The languages whose names were looked up on the web. */
  lookedUp?: string[];
  /** Whether it was a letter list, written afresh in each language. */
  localized?: boolean;
  cost: number;
}

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The admin's summary of one List's translation. */
export const translationSummary = ({ name, created, skipped, cost, lookedUp, localized }: TranslationResult) =>
  [
    `🌐 <b>${escapeHtml(name)}</b> → ${created.length} ${created.length === 1 ? "language" : "languages"}` +
      (created.length ? `: ${created.map(({ language }) => language).join(", ")}` : ""),
    ...(skipped.length
      ? [`Skipped: ${skipped.map(({ language, reason }) => `${language} (${escapeHtml(reason)})`).join(", ")}`]
      : []),
    `Cost: $${cost.toFixed(3)}` +
      (lookedUp?.length ? ` (names looked up: ${lookedUp.join(", ")})` : "") +
      (localized ? " (letter list: new answers per language)" : ""),
  ].join("\n");

/**
 * Translates a starred original List into every bot language its group lacks. A language is left out when the
 * group already has it, when Claude said the List doesn't work in it (remembered in `translationSkips`, so it's
 * never asked again), or when a List with the translated name already exists there.
 */
export const translateIntoBotLanguages = async (listId: Types.ObjectId | string): Promise<TranslationResult> => {
  const found = await List.findById(listId).lean();
  const root = found?.translationOf ? await List.findById(found.translationOf).lean() : found;
  const result: TranslationResult = { name: root?.name ?? String(listId), created: [], skipped: [], cost: 0 };
  if (!root) return { ...result, ignored: "not found" };
  if (!root.enabled || !root.starred) return { ...result, ignored: "not starred" };

  const existing: string[] = await List.distinct("language", { translationOf: root._id });
  const targets = targetLanguages(root.language, existing, root.translationSkips);
  if (!targets.length) return { ...result, ignored: "nothing left to translate" };

  const remember = (skips: ITranslationSkip[]) =>
    skips.length ? List.updateOne({ _id: root._id }, { $push: { translationSkips: { $each: skips } } }) : null;

  const prepared = await prepareTranslations(root, targets, existing.length > 0);
  result.cost = prepared.cost;
  result.lookedUp = prepared.lookedUp;
  result.localized = prepared.localized;
  result.skipped.push(...prepared.skipped);
  for (const { language: target, list } of prepared.built) {
    // Every bot language is a supported language.
    const language = target as unknown as SupportedLanguage;
    // Checked again right before writing, in case the List got this language meanwhile.
    if (await List.exists({ translationOf: root._id, language })) {
      result.skipped.push({ language, reason: "already translated" });
      continue;
    }
    const duplicate = await findDuplicate(list.name, language);
    if (duplicate) {
      result.skipped.push({ language, reason: `"${duplicate.name}" exists` });
      continue;
    }
    const created = await List.create(list);
    await List.updateOne({ _id: created._id }, refreshScoreUpdate, pipelineUpdateOptions);
    result.created.push({ language, name: list.name });
  }
  await remember(prepared.newSkips);
  if (result.created.length) invalidateListPool();
  return result;
};
