// Lists whose name sets how many letters each answer has ("5-Letter Body Parts", "≥ 12-Letter Country Names",
// "K-pop Boy Groups with 3 Letters"). Pure, so scripts can use it too.
import { BotLanguage } from "@tenthings/languages";

/** How many letters an answer may have. `max` is Infinity for "10+" and "≥ 12". */
export interface LetterRule {
  min: number;
  max: number;
}

// The count must lead the name, or end it as "with N Letters": "Elements with 1-letter symbols" and "… 10 letters
// at most" are about something else.
const LEADING = /^(≥\s*)?(\d+)(\+)?[- ]letters?\b/i;
const TRAILING = /\bwith (\d+) letters$/i;

/** The letter count a List's name sets, or null when it sets none. */
export const letterRule = (name: string): LetterRule | null => {
  const leading = name.trim().match(LEADING);
  if (leading) {
    const count = Number(leading[2]);
    return { min: count, max: leading[1] || leading[3] ? Infinity : count };
  }
  const trailing = name.trim().match(TRAILING);
  return trailing ? { min: Number(trailing[1]), max: Number(trailing[1]) } : null;
};

/**
 * The letters in an answer, the way the English lists count them: spaces, hyphens, apostrophes, dots and digits
 * don't count, and an accented letter counts as one ("Côte d'Ivoire" has 11).
 */
export const letterCount = (answer: string): number => (answer.normalize("NFC").match(/\p{L}/gu) ?? []).length;

export const fitsLetterRule = (answer: string, { min, max }: LetterRule) => {
  const count = letterCount(answer);
  return count >= min && count <= max;
};

export const describeLetterRule = ({ min, max }: LetterRule) =>
  max === Infinity ? `at least ${min} letters` : `exactly ${min} ${min === 1 ? "letter" : "letters"}`;

/**
 * The bot languages whose alphabet is counted letter by letter. Kana, Hangul blocks, Devanagari and Arabic (whose
 * short vowels aren't written) don't count the way the English lists do, so letter lists aren't localized into them.
 */
export const LETTER_LANGUAGES: BotLanguage[] = [
  BotLanguage.DE,
  BotLanguage.EN,
  BotLanguage.ES,
  BotLanguage.FR,
  BotLanguage.ID,
  BotLanguage.NL,
  BotLanguage.PT,
  BotLanguage.RU,
  BotLanguage.TL,
];
