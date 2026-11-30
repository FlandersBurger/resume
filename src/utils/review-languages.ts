/** The languages the owner reads. Suggestions for a List in any other are explained in English and double-checked. */
const READABLE_LANGUAGES = ["EN", "NL", "FR"];

export const isReadable = (language: string) => READABLE_LANGUAGES.includes(language);
