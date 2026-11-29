import { Types } from "mongoose";

const mockList = {
  findById: jest.fn(),
  distinct: jest.fn(),
  exists: jest.fn(),
  create: jest.fn(),
  updateOne: jest.fn(),
};
const mockClaude = {
  checkTranslatable: jest.fn(),
  translateList: jest.fn(),
  localizeList: jest.fn(),
  reviewLocalization: jest.fn(),
};
const mockFindDuplicate = jest.fn();

jest.mock("@models/index", () => ({ List: mockList }));
jest.mock("@root/connections/claude", () => mockClaude);
jest.mock("@tenthings/lists", () => ({ findDuplicate: mockFindDuplicate, invalidateListPool: jest.fn() }));

import { translateIntoBotLanguages, translationSummary } from "@tenthings/translations";

const rootId = new Types.ObjectId();
const original = (overrides: object = {}) => ({
  _id: rootId,
  name: "Planets",
  description: "",
  language: "EN",
  categories: ["science"],
  isDynamic: true,
  enabled: true,
  starred: true,
  values: Array.from({ length: 10 }, (_, i) => ({ value: `Answer ${i}`, blurb: "" })),
  ...overrides,
});
const lean = (value: unknown) => ({ lean: () => Promise.resolve(value) });

const translation = (language: string, overrides: object = {}) => ({
  language,
  skip: false,
  reason: "",
  name: `Planets ${language}`,
  description: "",
  values: Array.from({ length: 10 }, (_, i) => ({ index: i, value: `${language} ${i}`, blurb: "" })),
  ...overrides,
});

beforeEach(() => {
  jest.resetAllMocks();
  mockList.distinct.mockResolvedValue([]);
  mockList.exists.mockResolvedValue(null);
  mockList.create.mockImplementation((list) => Promise.resolve({ _id: new Types.ObjectId(), ...list }));
  mockFindDuplicate.mockResolvedValue(null);
  mockClaude.checkTranslatable.mockResolvedValue({ translatable: true, reason: "", needsLookup: false, cost: 0.001 });
  mockClaude.translateList.mockImplementation((_list, languages: string[], { lookup } = {}) =>
    Promise.resolve({
      translations: languages.map((language) => translation(language)),
      cost: 0.01,
      lookedUp: lookup ? languages : [],
    }),
  );
});

it("translates into every bot language the group lacks", async () => {
  mockList.findById.mockReturnValue(lean(original()));
  mockList.distinct.mockResolvedValue(["NL", "FR"]);

  const result = await translateIntoBotLanguages(rootId);

  const asked: string[] = mockClaude.translateList.mock.calls[0][1];
  expect(asked).toHaveLength(10);
  expect(asked).not.toEqual(expect.arrayContaining(["EN", "NL", "FR"]));
  expect(mockList.create).toHaveBeenCalledTimes(10);
  expect(mockList.create.mock.calls[0][0]).toMatchObject({ translationOf: rootId, starred: true });
  expect(result.created).toHaveLength(10);
  expect(mockClaude.translateList.mock.calls[0][2]).toEqual({ lookup: false });
  expect(result.cost).toBeCloseTo(0.011);
});

it("ignores a late 'can't be translated' for a List that already has translations", async () => {
  mockList.findById.mockReturnValue(lean(original()));
  mockList.distinct.mockResolvedValue(["NL"]);
  mockClaude.checkTranslatable.mockResolvedValue({ translatable: false, reason: "puns", needsLookup: false, cost: 0 });

  const result = await translateIntoBotLanguages(rootId);

  expect(result.created).toHaveLength(11);
  expect(mockList.updateOne).not.toHaveBeenCalledWith(
    { _id: rootId },
    expect.objectContaining({ $push: expect.anything() }),
  );
});

it("looks up official names when the check says so", async () => {
  mockList.findById.mockReturnValue(lean(original()));
  mockClaude.checkTranslatable.mockResolvedValue({ translatable: true, reason: "", needsLookup: true, cost: 0 });

  const result = await translateIntoBotLanguages(rootId);

  expect(mockClaude.translateList.mock.calls[0][2]).toEqual({ lookup: true });
  expect(result.lookedUp).toHaveLength(12);
  expect(translationSummary(result)).toContain("(names looked up: AR, DE,");
});

it("does nothing for a List that isn't starred", async () => {
  mockList.findById.mockReturnValue(lean(original({ starred: false })));

  const result = await translateIntoBotLanguages(rootId);

  expect(result.ignored).toBe("not starred");
  expect(mockClaude.checkTranslatable).not.toHaveBeenCalled();
  expect(mockClaude.translateList).not.toHaveBeenCalled();
});

it("works on the original when given a translation", async () => {
  const translationId = new Types.ObjectId();
  mockList.findById.mockImplementation((id) =>
    lean(String(id) === String(translationId) ? original({ _id: translationId, translationOf: rootId }) : original()),
  );
  mockList.distinct.mockResolvedValue(["AR", "DE", "ES", "FR", "HI", "ID", "JA", "KO", "NL", "PT", "RU", "TL"]);

  const result = await translateIntoBotLanguages(translationId);

  expect(mockList.distinct).toHaveBeenCalledWith("language", { translationOf: rootId });
  expect(result.ignored).toBe("nothing left to translate");
  expect(mockList.create).not.toHaveBeenCalled();
});

it("stops after the check for a List that can't be translated, and remembers it", async () => {
  mockList.findById.mockReturnValue(lean(original()));
  mockClaude.checkTranslatable.mockResolvedValue({ translatable: false, reason: "lyrics", cost: 0.001 });

  const result = await translateIntoBotLanguages(rootId);

  expect(mockClaude.translateList).not.toHaveBeenCalled();
  expect(mockList.updateOne).toHaveBeenCalledWith(
    { _id: rootId },
    { $push: { translationSkips: { $each: [{ language: "*", reason: "lyrics" }] } } },
  );
  expect(result.skipped).toEqual([{ language: "all", reason: "lyrics" }]);
});

it("never asks again about a List already found untranslatable", async () => {
  mockList.findById.mockReturnValue(lean(original({ translationSkips: [{ language: "*", reason: "lyrics" }] })));

  const result = await translateIntoBotLanguages(rootId);

  expect(result.ignored).toBe("nothing left to translate");
  expect(mockClaude.checkTranslatable).not.toHaveBeenCalled();
});

it("leaves out remembered skips and remembers Claude's new ones, but not broken answers", async () => {
  mockList.findById.mockReturnValue(lean(original({ translationSkips: [{ language: "JA", reason: "puns" }] })));
  mockClaude.translateList.mockImplementation((_list, languages: string[]) =>
    Promise.resolve({
      translations: languages.map((language) =>
        language === "KO"
          ? translation(language, { skip: true, reason: "means nothing there" })
          : language === "DE"
            ? translation(language, { values: [] })
            : translation(language),
      ),
      cost: 0.01,
      lookedUp: [],
    }),
  );

  const result = await translateIntoBotLanguages(rootId);

  expect(mockClaude.translateList.mock.calls[0][1]).not.toContain("JA");
  expect(mockList.create).toHaveBeenCalledTimes(9);
  expect(result.skipped.map(({ language }) => language).sort()).toEqual(["DE", "KO"]);
  expect(mockList.updateOne).toHaveBeenCalledWith(
    { _id: rootId },
    { $push: { translationSkips: { $each: [{ language: "KO", reason: "means nothing there" }] } } },
  );
});

it("skips a language where the translated name is taken or the List appeared meanwhile", async () => {
  mockList.findById.mockReturnValue(lean(original()));
  mockFindDuplicate.mockImplementation((name: string) =>
    Promise.resolve(name === "Planets NL" ? { _id: new Types.ObjectId(), name: "Planeten" } : null),
  );
  mockList.exists.mockImplementation(({ language }) => Promise.resolve(language === "FR" ? { _id: 1 } : null));

  const result = await translateIntoBotLanguages(rootId);

  expect(mockList.create).toHaveBeenCalledTimes(10);
  expect(result.skipped).toEqual(
    expect.arrayContaining([
      { language: "NL", reason: '"Planeten" exists' },
      { language: "FR", reason: "already translated" },
    ]),
  );
  expect(mockList.updateOne).not.toHaveBeenCalledWith(
    { _id: rootId },
    expect.objectContaining({ $push: expect.anything() }),
  );
});

it("sums up a run for the admin", () => {
  expect(
    translationSummary({
      name: "Rock & Roll <3",
      created: [
        { language: "NL", name: "x" },
        { language: "FR", name: "y" },
      ],
      skipped: [{ language: "JA", reason: '"x" exists' }],
      cost: 0.0084,
    }),
  ).toBe('🌐 <b>Rock &amp; Roll &lt;3</b> → 2 languages: NL, FR\nSkipped: JA ("x" exists)\nCost: $0.008');
});

describe("letter lists", () => {
  const letterList = () =>
    original({
      name: "5-Letter Body Parts",
      values: Array.from({ length: 10 }, (_, i) => ({ value: `Body${"abcdefghij"[i]}`, blurb: "" })),
    });
  const localization = (language: string) => ({
    language,
    skip: false,
    reason: "",
    name: `Body parts 5 ${language}`,
    description: "",
    values: Array.from({ length: 12 }, (_, i) => ({ value: `${language}xx${"abcdefghijkl"[i]}`, blurb: "" })),
  });

  beforeEach(() => {
    mockClaude.localizeList.mockImplementation((_list, languages: string[]) =>
      Promise.resolve({ localizations: languages.map(localization), cost: 0.2 }),
    );
    mockClaude.reviewLocalization.mockResolvedValue({ missing: [], wrong: [], cost: 0.05 });
  });

  it("writes it afresh in the languages counted letter by letter, and remembers the rest", async () => {
    mockList.findById.mockReturnValue(lean(letterList()));
    mockClaude.checkTranslatable.mockResolvedValue({
      translatable: true,
      reason: "",
      needsLookup: false,
      localize: true,
      cost: 0.001,
    });

    const result = await translateIntoBotLanguages(rootId);

    expect(mockClaude.translateList).not.toHaveBeenCalled();
    expect(mockClaude.localizeList.mock.calls[0][1]).toEqual(["DE", "ES", "FR", "ID", "NL", "PT", "RU", "TL"]);
    expect(mockClaude.localizeList.mock.calls[0][2]).toEqual({ min: 5, max: 5 });
    expect(result.created).toHaveLength(8);
    expect(result.localized).toBe(true);
    expect(mockClaude.reviewLocalization).toHaveBeenCalledTimes(8);
    expect(result.cost).toBeCloseTo(0.001 + 0.2 + 8 * 0.05);
    expect(mockList.updateOne).toHaveBeenCalledWith(
      { _id: rootId },
      {
        $push: {
          translationSkips: {
            $each: ["AR", "HI", "JA", "KO"].map((language) => ({
              language,
              reason: "letters aren't counted one by one",
            })),
          },
        },
      },
    );
  });

  it("translates a letter list of names as usual, leaving out answers whose count changed", async () => {
    mockList.findById.mockReturnValue(lean(letterList()));
    mockClaude.checkTranslatable.mockResolvedValue({
      translatable: true,
      reason: "",
      needsLookup: false,
      localize: false,
      cost: 0.001,
    });
    mockClaude.translateList.mockImplementation((_list, languages: string[]) =>
      Promise.resolve({
        translations: languages.map((language) =>
          translation(language, {
            name: `Body 5 ${language}`,
            values: Array.from({ length: 10 }, (_, i) => ({
              index: i,
              value: language === "JA" && i === 0 ? "ボディ" : `Body${"abcdefghij"[i]}`,
              blurb: "",
            })),
          }),
        ),
        cost: 0.01,
        lookedUp: [],
      }),
    );

    const result = await translateIntoBotLanguages(rootId);

    expect(mockClaude.localizeList).not.toHaveBeenCalled();
    expect(result.created).toHaveLength(11);
    expect(result.skipped).toEqual([{ language: "JA", reason: "only 9 fitting answers once translated" }]);
  });
});

it("adds what the review found missing and takes out what it found wrong, counting each again", async () => {
  mockList.findById.mockReturnValue(
    lean(
      original({
        name: "5-Letter Body Parts",
        values: Array.from({ length: 10 }, (_, i) => ({ value: `Body${i}`, blurb: "" })),
      }),
    ),
  );
  mockClaude.checkTranslatable.mockResolvedValue({
    translatable: true,
    reason: "",
    needsLookup: false,
    localize: true,
    cost: 0,
  });
  const nl = ["Hoofd", "Benen", "Tenen", "Nagel", "Kaken", "Lever", "Borst", "Oksel", "Longen", "Hiel", "Navel"];
  mockClaude.localizeList.mockImplementation((_list, languages: string[]) =>
    Promise.resolve({
      localizations: languages.map((language) => ({
        language,
        skip: false,
        reason: "",
        name: `Lichaamsdelen met 5 letters ${language}`,
        description: "",
        values: nl.map((value) => ({ value, blurb: "" })),
      })),
      cost: 0,
    }),
  );
  mockClaude.reviewLocalization.mockResolvedValue({
    missing: [
      { value: "Tepel", blurb: "" },
      { value: "Wangen", blurb: "" },
      { value: "Lippe", blurb: "" },
    ],
    wrong: [{ value: "navel", reason: "same as another" }],
    cost: 0,
  });

  await translateIntoBotLanguages(rootId);

  // The review never sees the answers already dropped for their count.
  const reviewed = mockClaude.reviewLocalization.mock.calls[0][1].values.map(({ value }: { value: string }) => value);
  expect(reviewed).not.toContain("Longen");
  expect(mockClaude.reviewLocalization.mock.calls[0][3]).toEqual(["Longen", "Hiel"]);
  const nlList = mockList.create.mock.calls.find(([list]) => list.language === "NL")[0];
  expect(nlList.values.map(({ value }: { value: string }) => value)).toEqual([
    "Hoofd",
    "Benen",
    "Tenen",
    "Nagel",
    "Kaken",
    "Lever",
    "Borst",
    "Oksel",
    "Tepel",
    "Lippe",
  ]);
});
