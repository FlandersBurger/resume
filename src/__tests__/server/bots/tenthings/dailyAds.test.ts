jest.mock("@root/i18n", () => ({
  __esModule: true,
  default: jest.fn((_: string, key: string, params = {}) => `${key} ${JSON.stringify(params)}`),
}));

import { readFileSync } from "fs";
import i18n from "@root/i18n";
import { join } from "path";
import { DAILY_AD_CYCLE, SGN_GAMES, dailyAdMessage, pickDailyAd } from "@tenthings/dailyAds";

const DAY = 20_000;
const days = (seed: number, count: number, promoteDiscord = true) =>
  Array.from({ length: count }, (_, i) => pickDailyAd(DAY + i, seed, promoteDiscord));

describe("the end-of-day ad", () => {
  it.each([true, false])("never shows the same ad two days running (Discord promo: %s)", (promoteDiscord) => {
    for (const seed of [0, 1, 7, 12_345]) {
      const ads = days(seed, 100, promoteDiscord).map(({ ad }) => ad);
      ads.slice(1).forEach((ad, i) => expect(ad).not.toBe(ads[i]));
    }
  });

  it("features a SimpleGameNet game every other day", () => {
    const ads = days(3, DAILY_AD_CYCLE.length * 10);
    expect(ads.filter(({ ad }) => ad === "sgnGame")).toHaveLength(DAILY_AD_CYCLE.length * 5);
  });

  it("gets through every SimpleGameNet game", () => {
    const picks = days(5, SGN_GAMES.length * 2).flatMap(({ game }) => (game ? [game.slug] : []));
    expect(new Set(picks).size).toBe(SGN_GAMES.length);
  });

  it("doesn't promote Discord where it can't", () => {
    expect(days(0, 50, false).map(({ ad }) => ad)).not.toContain("discord");
    expect(days(0, 50, true).map(({ ad }) => ad)).toContain("discord");
  });

  it("shows different chats different ads on the same day", () => {
    const ads = new Set([0, 1, 2, 3].map((seed) => pickDailyAd(DAY, seed, true).ad));
    expect(ads.size).toBeGreaterThan(1);
  });

  it("links to the featured game, tagged with the platform it was sent on", () => {
    const day = days(0, DAILY_AD_CYCLE.length).findIndex(({ ad }) => ad === "sgnGame") + DAY;
    const { game } = pickDailyAd(day, 0, true);
    const message = dailyAdMessage("en", { platform: "discord", seed: 0, promoteDiscord: false, day });
    expect(message).toContain("sentences.sgnGamePromo");
    expect(message).toContain(`"game":${JSON.stringify(game!.name)}`);
    expect(message).toContain(`sgnGames.${game!.slug}`);
    expect(message).toContain(
      `https://simplegamenet.com/?game=${game!.slug}&utm_source=tenthings-discord&utm_campaign=eod`,
    );
  });

  it("doesn't feature Tipsy Island, which has an ad of its own", () => {
    expect(SGN_GAMES.map(({ slug }) => slug)).not.toContain("tipsy-island");
  });

  it("escapes game names for the HTML chats", () => {
    const day = DAY + days(0, SGN_GAMES.length * 2).findIndex(({ game }) => game?.name.includes("&"));
    const { game } = pickDailyAd(day, 0, true);
    const message = dailyAdMessage("en", { platform: "telegram", seed: 0, promoteDiscord: true, day });
    expect(message).toContain(JSON.stringify(game!.name.replaceAll("&", "&amp;")));
  });

  it("shows no ad rather than a translation key that hasn't been translated yet", () => {
    jest.mocked(i18n).mockImplementation((_, key) => key);
    try {
      for (let day = DAY; day < DAY + DAILY_AD_CYCLE.length; day++) {
        const message = dailyAdMessage("en", { platform: "telegram", seed: 0, promoteDiscord: false, day });
        expect(message).toBe("");
      }
    } finally {
      jest.mocked(i18n).mockImplementation((_, key: string, params = {}) => `${key} ${JSON.stringify(params)}`);
    }
  });

  it("has every ad and tagline in the master translations", () => {
    const strings = JSON.parse(
      readFileSync(join(__dirname, "../../../../../data/locales/master/translation.json"), "utf8"),
    );
    for (const key of ["sgnGamePromo", "tipsyIslandPromo", "donatePromo"])
      expect(strings.sentences[key]).toEqual(expect.any(String));
    for (const { slug } of SGN_GAMES) expect(strings.sgnGames[slug]).toEqual(expect.any(String));
  });
});
