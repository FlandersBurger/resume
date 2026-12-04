// The ad under the end-of-day scoreboard. Each chat walks through a fixed cycle, one step a day
// from its own starting point, so no ad shows twice in a row and every chat sees them all.

import i18n from "@root/i18n";
import { getDiscordPromo } from "@tenthings/messages";
import { escapeHtml } from "@utils/string-helpers";

/**
 * SimpleGameNet's games, by their own names: never name the games they're inspired by. Tipsy Island
 * has an ad of its own, so it isn't featured here too.
 */
export const SGN_GAMES = [
  { slug: "apothecary", name: "Apothecary" },
  { slug: "art-arena", name: "Art Arena" },
  { slug: "artisan", name: "Artisan" },
  { slug: "ascend", name: "Ascend" },
  { slug: "backgammon", name: "Backgammon" },
  { slug: "bailout", name: "Bailout" },
  { slug: "bazaar", name: "Bazaar" },
  { slug: "canasta", name: "Canasta" },
  { slug: "checkers", name: "Checkers" },
  { slug: "chess", name: "Chess" },
  { slug: "codebreaker", name: "Codebreaker" },
  { slug: "common-thread", name: "Common Thread" },
  { slug: "connectaline", name: "Connect A Line" },
  { slug: "courtship", name: "Courtship" },
  { slug: "cribbage", name: "Cribbage" },
  { slug: "dawn-of-tribes", name: "Dawn of Tribes" },
  { slug: "dethroned", name: "Dethroned" },
  { slug: "devilsbones", name: "Devil's Bones" },
  { slug: "dice", name: "Dice" },
  { slug: "double-trouble", name: "Double Trouble" },
  { slug: "dreadnought", name: "Dreadnought" },
  { slug: "faultline", name: "Fault Line" },
  { slug: "flea-market", name: "Flea Market" },
  { slug: "fog-of-war", name: "Fog of War" },
  { slug: "garbage", name: "Garbage" },
  { slug: "go", name: "Go" },
  { slug: "hearts", name: "Hearts" },
  { slug: "hex", name: "Hex" },
  { slug: "hexagraph", name: "Hexagraph" },
  { slug: "ichi", name: "Ichi" },
  { slug: "keeping-up", name: "Keeping Up" },
  { slug: "kiln-glaze", name: "Kiln & Glaze" },
  { slug: "ludo", name: "Ludo" },
  { slug: "mancala", name: "Mancala" },
  { slug: "manille", name: "Manille" },
  { slug: "marble-sumo", name: "Marble Sumo" },
  { slug: "milestones", name: "Milestones" },
  { slug: "night-shift", name: "Night Shift" },
  { slug: "no-mans-land", name: "No Man's Land" },
  { slug: "odd-brush-out", name: "Odd Brush Out" },
  { slug: "oh-hell", name: "Oh Hell" },
  { slug: "overflow", name: "Overflow" },
  { slug: "paradox", name: "Paradox" },
  { slug: "pass-the-buck", name: "Pass the Buck" },
  { slug: "perudo", name: "Perudo" },
  { slug: "photo-finish", name: "Photo Finish" },
  { slug: "poppyfield", name: "Poppyfield" },
  { slug: "regifted", name: "Regifted" },
  { slug: "reversi", name: "Reversi" },
  { slug: "roadie", name: "Roadie" },
  { slug: "roustabout", name: "Roustabout" },
  { slug: "royal-favor", name: "Royal Favor" },
  { slug: "rummy-tiles", name: "Rummy Tiles" },
  { slug: "safe-house", name: "Safe House" },
  { slug: "seven-spirits", name: "Seven Spirits" },
  { slug: "silk-spice", name: "Silk & Spice" },
  { slug: "smokescreen", name: "Smokescreen" },
  { slug: "spoil-the-broth", name: "Spoil the Broth" },
  { slug: "stockpile", name: "Stockpile" },
  { slug: "tic-tac-tourney", name: "Tic-Tac-Tourney" },
  { slug: "trailblazers", name: "Trailblazers" },
  { slug: "ultimatettt", name: "Ultimate TTT" },
  { slug: "wordclash", name: "WordClash" },
];

export type DailyAd = "sgnGame" | "discord" | "donate" | "tipsy" | "none";

/** Every other day features one of SimpleGameNet's games. */
export const DAILY_AD_CYCLE: DailyAd[] = [
  "sgnGame",
  "discord",
  "sgnGame",
  "donate",
  "sgnGame",
  "tipsy",
  "sgnGame",
  "none",
];

const GAMES_PER_CYCLE = DAILY_AD_CYCLE.filter((ad) => ad === "sgnGame").length;

/**
 * The ad for `day` (days since the epoch) in the chat with `seed`. The chats that can't be sent
 * the Discord ad (Discord itself) get no ad that day.
 */
export const pickDailyAd = (day: number, seed: number, promoteDiscord: boolean) => {
  const step = day + seed;
  const slot = step % DAILY_AD_CYCLE.length;
  const ad = DAILY_AD_CYCLE[slot];
  if (ad === "discord" && !promoteDiscord) return { ad: "none" as const };
  if (ad !== "sgnGame") return { ad };
  // Each cycle features the next few games, so a chat gets through all of them.
  const cycle = Math.floor(step / DAILY_AD_CYCLE.length);
  const nth = DAILY_AD_CYCLE.slice(0, slot).filter((a) => a === "sgnGame").length;
  return { ad, game: SGN_GAMES[(cycle * GAMES_PER_CYCLE + nth + seed) % SGN_GAMES.length] };
};

/** `url` with `params`, then the tags SimpleGameNet's landing stats count visits and sign-ups by. */
export const tracked = (url: string, platform: string, params: Record<string, string> = {}) => {
  const link = new URL(url);
  for (const [key, value] of Object.entries({ ...params, utm_source: `tenthings-${platform}`, utm_campaign: "eod" }))
    link.searchParams.set(key, value);
  return link.toString();
};

const SGN_URL = "https://simplegamenet.com/";
const TIPSY_ISLAND_URL = "https://www.tipsy-island.com/";
const PAYPAL_URL = "https://paypal.me/tenthingsgame";

/** A chat's seed: its Game id, so neighbouring chats don't all show the same ad. */
export const adSeed = (gameId: string) => parseInt(gameId.slice(-6), 16) || 0;

/** A translation, or "" while it hasn't reached this language or English yet (i18n gives back the key). */
const translated = (language: string, key: string, params = {}) => {
  const text = i18n(language, key, params);
  return text === key ? "" : text;
};

export const dailyAdMessage = (
  language: string,
  {
    platform,
    seed,
    promoteDiscord,
    day = Math.floor(Date.now() / 86_400_000),
  }: {
    platform: string;
    seed: number;
    promoteDiscord: boolean;
    day?: number;
  },
) => {
  const pick = pickDailyAd(day, seed, promoteDiscord);
  switch (pick.ad) {
    case "sgnGame": {
      const line = translated(language, `sgnGames.${pick.game!.slug}`);
      if (!line) return "";
      return translated(language, "sentences.sgnGamePromo", {
        // Lands on that game: its own landing page and link preview, or its lobby dialog.
        url: tracked(SGN_URL, platform, { game: pick.game!.slug }),
        game: escapeHtml(pick.game!.name),
        line: escapeHtml(line),
      });
    }
    case "tipsy":
      return translated(language, "sentences.tipsyIslandPromo", { url: tracked(TIPSY_ISLAND_URL, platform) });
    case "donate":
      return translated(language, "sentences.donatePromo", { url: PAYPAL_URL });
    case "discord":
      return getDiscordPromo(language);
    default:
      return "";
  }
};
