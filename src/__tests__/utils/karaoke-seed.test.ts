import { durationSeconds, pickSeedSongs, seedRejection, SeedVideo } from "@utils/karaoke-seed";

const video = (id: string, title: string, views: number, overrides: Partial<SeedVideo> = {}): SeedVideo => ({
  id,
  snippet: { title, channelTitle: "Stingray Karaoke", liveBroadcastContent: "none" },
  status: { embeddable: true, privacyStatus: "public" },
  statistics: { viewCount: String(views) },
  contentDetails: { duration: "PT3M30S" },
  ...overrides,
});

describe("durationSeconds", () => {
  it.each([
    ["PT3M30S", 210],
    ["PT1H", 3600],
    ["PT45S", 45],
    ["P1DT1S", 86401],
    ["nonsense", 0],
  ])("reads %p as %p seconds", (iso, seconds) => {
    expect(durationSeconds(iso)).toBe(seconds);
  });
});

describe("seedRejection", () => {
  const ok = video("a", "Nena - 99 Luftballons (Karaoke Version)", 10);

  it("keeps a public, embeddable karaoke track of song length", () => {
    expect(seedRejection(ok, "CA")).toBeNull();
  });

  it.each<[string, SeedVideo]>([
    ["not embeddable", { ...ok, status: { embeddable: false, privacyStatus: "public" } }],
    ["not public", { ...ok, status: { embeddable: true, privacyStatus: "unlisted" } }],
    ["not a karaoke track", { ...ok, snippet: { ...ok.snippet, title: "The Holiday Singing Cast Is Back" } }],
    ["too short or too long", { ...ok, contentDetails: { duration: "PT40S" } }],
    ["too short or too long", { ...ok, contentDetails: { duration: "PT1H2M" } }],
    ["blocked in CA", { ...ok, contentDetails: { duration: "PT3M", regionRestriction: { blocked: ["CA"] } } }],
    ["blocked in CA", { ...ok, contentDetails: { duration: "PT3M", regionRestriction: { allowed: ["US"] } } }],
  ])("rejects it as %p", (reason, rejected) => {
    expect(seedRejection(rejected, "CA")).toBe(reason);
  });
});

describe("pickSeedSongs", () => {
  it("keeps each song's most-viewed upload, most viewed first, up to the limit", () => {
    const picked = pickSeedSongs(
      [
        video("a", "Nena - 99 Luftballons (Karaoke Version)", 100),
        video("b", "99 Luftballons - Nena | Karaoke Version | KaraFun", 500),
        video("c", "Queen - Bohemian Rhapsody (Karaoke Version)", 300),
        video("d", "ABBA - Waterloo (Karaoke Version)", 50),
        video("e", "Queen - Don't Stop Me Now (Karaoke Version)", 9000, {
          status: { embeddable: false, privacyStatus: "public" },
        }),
      ],
      "CA",
      2,
    );
    expect(picked.map(({ videoId }) => videoId)).toEqual(["b", "c"]);
  });
});
