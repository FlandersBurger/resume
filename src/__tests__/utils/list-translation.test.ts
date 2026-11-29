import { Types } from "mongoose";
import type { ListLocalization, ListTranslation } from "@root/connections/claude";
import {
  applyReview,
  buildLocalizedList,
  buildTranslatedList,
  EVERY_LANGUAGE,
  rootOf,
  targetLanguages,
  TranslationSource,
} from "@utils/list-translation";

const creator = new Types.ObjectId();
const rootId = new Types.ObjectId();

const source = (overrides: Partial<TranslationSource> = {}): TranslationSource => ({
  _id: rootId,
  name: "Planets",
  description: "In order from the Sun.",
  language: "EN" as TranslationSource["language"],
  categories: ["science"],
  difficulty: 1,
  frequency: 3,
  source: "https://en.wikipedia.org/wiki/Planet",
  sourceChecked: true,
  isDynamic: true,
  creator,
  starred: true,
  values: Array.from({ length: 12 }, (_, i) => ({
    value: `Answer ${i}`,
    blurb: i === 0 ? "https://example.com/picture.jpg" : i === 1 ? "" : `Fact ${i}`,
    creator,
    date: "",
  })),
  ...overrides,
});

const translation = (overrides: Partial<ListTranslation> = {}): ListTranslation => ({
  language: "NL",
  skip: false,
  reason: "",
  name: "Planeten",
  description: "Op volgorde vanaf de zon.",
  values: Array.from({ length: 12 }, (_, i) => ({ index: i, value: `Antwoord ${i}`, blurb: `Feit ${i}` })),
  ...overrides,
});

describe("targetLanguages", () => {
  it("is every bot language but the original's", () => {
    const languages = targetLanguages("EN", []);
    expect(languages).toHaveLength(12);
    expect(languages).not.toContain("EN");
    expect(languages).toContain("NL");
  });

  it("leaves out languages the group has and Claude skipped", () => {
    const languages = targetLanguages("EN", ["NL", "FR"], [{ language: "JA", reason: "puns" }]);
    expect(languages).toHaveLength(9);
    expect(languages).not.toEqual(expect.arrayContaining(["NL", "FR", "JA"]));
  });

  it("is empty for a List that can't be translated at all", () => {
    expect(targetLanguages("EN", [], [{ language: EVERY_LANGUAGE, reason: "lyrics" }])).toEqual([]);
  });

  it("never includes languages the bot doesn't speak", () => {
    expect(targetLanguages("EN", [])).not.toContain("IT");
  });
});

describe("rootOf", () => {
  it("is the original for a translation and the List itself otherwise", () => {
    expect(rootOf({ _id: new Types.ObjectId(), translationOf: rootId })).toBe(rootId);
    expect(rootOf({ _id: rootId })).toBe(rootId);
  });
});

describe("buildTranslatedList", () => {
  it("makes a starred List in the new language, linked to the original", () => {
    const result = buildTranslatedList(source(), translation());
    if (!("list" in result)) throw new Error(result.skip);
    const { list } = result;
    expect(list).toMatchObject({
      name: "Planeten",
      search: "planeten",
      description: "Op volgorde vanaf de zon.",
      language: "NL",
      categories: ["science"],
      difficulty: 1,
      frequency: 3,
      source: "https://en.wikipedia.org/wiki/Planet",
      starred: true,
      enabled: true,
      translationOf: rootId,
      creator,
    });
    expect(list).not.toHaveProperty("highQuality");
    expect(list.values).toHaveLength(12);
    expect(list.values[2]).toMatchObject({ value: "Antwoord 2", blurb: "Feit 2", creator });
  });

  it("keeps link blurbs as they are and leaves empty blurbs empty", () => {
    const result = buildTranslatedList(source(), translation());
    if (!("list" in result)) throw new Error(result.skip);
    expect(result.list.values[0].blurb).toBe("https://example.com/picture.jpg");
    expect(result.list.values[1].blurb).toBe("");
  });

  it("keeps a blurb Claude dropped as it was", () => {
    const dropped = translation().values.map((v) => ({ ...v, blurb: v.index === 2 ? "" : v.blurb }));
    const result = buildTranslatedList(source(), translation({ values: dropped }));
    if (!("list" in result)) throw new Error(result.skip);
    expect(result.list.values[2].blurb).toBe("Fact 2");
  });

  it("skips a language where most blurbs were dropped", () => {
    const folded = translation().values.map((v) => ({ ...v, value: `${v.value} ${v.blurb}`, blurb: "" }));
    expect(buildTranslatedList(source(), translation({ values: folded }))).toEqual({
      skip: "10 of 10 blurbs dropped",
    });
  });

  it("skips a language where an answer has its blurb run into it", () => {
    const merged = translation().values.map((v) => (v.index === 4 ? { ...v, value: "Joe | Biden", blurb: "" } : v));
    expect(buildTranslatedList(source(), translation({ values: merged }))).toEqual({
      skip: "answer 4 (Answer 4) has its blurb in it",
    });
  });

  it("copies an unstarred original's star state", () => {
    const result = buildTranslatedList(source({ starred: false }), translation());
    expect("list" in result && result.list.starred).toBe(false);
  });

  it("skips a language Claude skipped", () => {
    expect(buildTranslatedList(source(), translation({ skip: true, reason: "puns" }))).toEqual({ skip: "puns" });
  });

  it("skips when an answer is missing or blank", () => {
    const values = translation().values;
    expect(buildTranslatedList(source(), translation({ values: values.slice(1) }))).toHaveProperty("skip");
    const blank = values.map((v, i) => (i === 3 ? { ...v, value: " " } : v));
    expect(buildTranslatedList(source(), translation({ values: blank }))).toHaveProperty("skip");
  });

  it("merges answers that translate to the same thing, but never goes under 10", () => {
    const twoSame = translation().values.map((v, i) => (i === 11 ? { ...v, value: "Antwoord 10" } : v));
    const merged = buildTranslatedList(source(), translation({ values: twoSame }));
    expect("list" in merged && merged.list.values).toHaveLength(11);

    const threeSame = twoSame.map((v, i) => (i >= 8 ? { ...v, value: "antwoord 8" } : v));
    expect(buildTranslatedList(source(), translation({ values: threeSame }))).toEqual({
      skip: "only 9 different answers once translated",
    });
  });

  it("puts the name in the house style", () => {
    const result = buildTranslatedList(source(), translation({ name: "  Tom Cruise  –  Films " }));
    expect("list" in result && result.list.name).toBe("Tom Cruise - Films");
  });
});

describe("letter lists", () => {
  const rule = { min: 5, max: 5 };
  const letterSource = (overrides: Partial<TranslationSource> = {}) =>
    source({ name: "5-Letter Body Parts", description: "", ...overrides });
  const words = ["Hoofd", "Benen", "Neus", "Tenen", "Hiel", "Nagel", "Kaken", "Darm", "Lever", "Longen"];

  it("leaves out translated answers whose count changed", () => {
    const values = Array.from({ length: 12 }, (_, i) => ({
      index: i,
      value: i < 2 ? "Wenkbrauw" : `Woor${"abcdefghijkl"[i]}`,
      blurb: `Feit ${i}`,
    }));
    const built = buildTranslatedList(
      letterSource(),
      translation({ name: "Lichaamsdelen met 5 letters", values }),
      undefined,
      rule,
    );
    expect("list" in built && built.list.values.map(({ value }) => value)).not.toContain("Wenkbrauw");
    expect("list" in built && built.list.values).toHaveLength(10);
  });

  it("skips a translation whose name lost its count", () => {
    const built = buildTranslatedList(letterSource(), translation({ name: "Lichaamsdelen" }), undefined, rule);
    expect(built).toEqual({ skip: '"Lichaamsdelen" lost its letter count' });
  });

  const localization = (values: string[], overrides: Partial<ListLocalization> = {}): ListLocalization => ({
    language: "NL",
    skip: false,
    reason: "",
    name: "Lichaamsdelen met 5 letters",
    description: "",
    values: values.map((value) => ({ value, blurb: `Over ${value}` })),
    ...overrides,
  });

  it("keeps the answers that fit, once each, and names those that don't", () => {
    const now = new Date("2026-11-29");
    const built = buildLocalizedList(
      letterSource(),
      localization([
        ...words,
        "Wangen",
        "Romp",
        "Tanden",
        "Knie",
        "Heup",
        "Polsen",
        "Hoofd",
        "Borst",
        "Duim",
        "Vinger",
        "Tepel",
        "Hals",
        "Ogen",
        "Oksel",
        "Navel",
        "Teen",
        "Mond",
      ]),
      rule,
      now,
    );
    if (!("list" in built)) throw new Error(built.skip);
    expect(built.list.name).toBe("Lichaamsdelen met 5 letters");
    expect(built.list.values.map(({ value }) => value)).toEqual([
      "Hoofd",
      "Benen",
      "Tenen",
      "Nagel",
      "Kaken",
      "Lever",
      "Borst",
      "Tepel",
      "Oksel",
      "Navel",
    ]);
    expect(built.dropped).toContain("Longen");
    expect(built.dropped).toContain("Neus");
    expect(built.list).toMatchObject({ language: "NL", starred: true, translationOf: rootId, categories: ["science"] });
    expect(built.list.values[0]).toMatchObject({ blurb: "Over Hoofd", creator, modifyDate: now });
  });

  it("skips a language with fewer than 10 that fit, or that Claude skipped", () => {
    expect(buildLocalizedList(letterSource(), localization(words), rule)).toMatchObject({
      skip: "only 6 answers with the right number of letters",
    });
    expect(buildLocalizedList(letterSource(), localization([], { skip: true, reason: "too few" }), rule)).toEqual({
      skip: "too few",
    });
  });

  it("never keeps a link Claude made up", () => {
    const many = ["Hoofd", "Benen", "Tenen", "Nagel", "Kaken", "Lever", "Borst", "Oksel", "Navel", "Tepel"];
    const built = buildLocalizedList(
      letterSource(),
      localization(many, { values: many.map((value) => ({ value, blurb: "https://example.com/x.jpg" })) }),
      rule,
    );
    expect("list" in built && built.list.values.every(({ blurb }) => blurb === "")).toBe(true);
  });
});

describe("applyReview", () => {
  const localization = (values: string[]): ListLocalization => ({
    language: "NL",
    skip: false,
    reason: "",
    name: "Landen met 5 letters",
    description: "",
    values: values.map((value) => ({ value, blurb: "" })),
  });

  it("takes out the wrong answers and adds the missing ones that aren't there yet", () => {
    const {
      localization: reviewed,
      added,
      removed,
    } = applyReview(localization(["Chili", "Japan", "Siam"]), {
      missing: [
        { value: "Polen", blurb: "" },
        { value: "chili", blurb: "" },
        { value: "Polen", blurb: "" },
        { value: " ", blurb: "" },
      ],
      wrong: [{ value: "siam", reason: "not a country now" }],
    });
    expect(reviewed.values.map(({ value }) => value)).toEqual(["Chili", "Japan", "Polen"]);
    expect(added).toEqual(["Polen"]);
    expect(removed).toEqual(["Siam"]);
  });

  it("never adds back an answer it took out", () => {
    const { localization: reviewed } = applyReview(localization(["Chili"]), {
      missing: [{ value: "Siam", blurb: "" }],
      wrong: [{ value: "Siam", reason: "" }],
    });
    expect(reviewed.values.map(({ value }) => value)).toEqual(["Chili"]);
  });
});
