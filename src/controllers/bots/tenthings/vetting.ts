// Running a vet: Claude's suggestions for a List, reconciled against it. Nothing is saved.

import * as Claude from "@root/connections/claude";
import { checkLink } from "@root/connections/link-check";
import { readSource } from "@root/connections/source-page";
import categories from "@tenthings/categories";
import { ListSuggestions, reconcileSuggestions } from "@utils/list-suggestions";

export const validCategories = Object.entries(categories).flatMap(([category, subcategories]) => [
  category,
  ...subcategories.map((subcategory) => `${category}.${subcategory}`),
]);

export const runVet = async (
  list: Claude.ListForVet,
  instruction = "",
): Promise<{ suggestions: ListSuggestions; cost: number; sourceText?: string }> => {
  // The page is read here, never taken from a request; a page that can't be read is simply left out.
  const sourceText = list.source ? await readSource(list.source) : undefined;
  const { suggestions, cost } = await Claude.vetList({ ...list, sourceText }, validCategories, instruction.trim());
  const reconciled = reconcileSuggestions(suggestions, list, validCategories);
  // Claude only suggests links it found, but a page can still be gone or blocked from the server.
  if (reconciled.source && !(await checkLink(reconciled.source.to)).ok) reconciled.source = null;
  return { suggestions: reconciled, cost, sourceText };
};
