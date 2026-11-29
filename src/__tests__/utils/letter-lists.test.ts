import { describeLetterRule, fitsLetterRule, letterCount, letterRule } from "@utils/letter-lists";

describe("letterRule", () => {
  it("reads the count a name leads with", () => {
    expect(letterRule("5-Letter Body Parts")).toEqual({ min: 5, max: 5 });
    expect(letterRule("3 Letter words starting with J")).toEqual({ min: 3, max: 3 });
    expect(letterRule("10+ Letter Elements")).toEqual({ min: 10, max: Infinity });
    expect(letterRule("≥ 12-Letter Country Names")).toEqual({ min: 12, max: Infinity });
    expect(letterRule("K-pop Boy Groups with 3 Letters")).toEqual({ min: 3, max: 3 });
  });

  it("is null for a name about letters in another way", () => {
    expect(letterRule("Elements with 1-letter symbols")).toBeNull();
    expect(letterRule("Words that start and end with the same 2 letters")).toBeNull();
    expect(letterRule("Country names containing the letter 'Z'")).toBeNull();
    expect(letterRule("Planets")).toBeNull();
  });
});

describe("letterCount", () => {
  it("counts letters only, an accented one as one, in any alphabet", () => {
    expect(letterCount("Côte d'Ivoire")).toBe(11);
    expect(letterCount("W.A.S.P")).toBe(4);
    expect(letterCount("Timor-Leste")).toBe(10);
    expect(letterCount("Côte".normalize("NFD"))).toBe(4);
    expect(letterCount("Россия")).toBe(6);
    expect(letterCount("Straße")).toBe(6);
  });

  it("fits a rule with or without an upper bound", () => {
    expect(fitsLetterRule("Chile", { min: 5, max: 5 })).toBe(true);
    expect(fitsLetterRule("Shoulder", { min: 7, max: 7 })).toBe(false);
    expect(fitsLetterRule("Liechtenstein", { min: 12, max: Infinity })).toBe(true);
    expect(describeLetterRule({ min: 12, max: Infinity })).toBe("at least 12 letters");
    expect(describeLetterRule({ min: 1, max: 1 })).toBe("exactly 1 letter");
  });
});
