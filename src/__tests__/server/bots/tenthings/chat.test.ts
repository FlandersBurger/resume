// The chat renderer: the same HTML on every chat Platform, with each Platform's buttons and
// media where they differ. Messages are collected by a fake Platform instead of being sent.
jest.mock("@root/db", () => {
  const mongoose = jest.requireActual("mongoose");
  return { __esModule: true, default: { master: mongoose.createConnection() } };
});
jest.mock("@tenthings/providers/web", () => ({ web: {} }));
jest.mock("@tenthings/providers/telegram", () => ({ telegram: {} }));
jest.mock("@tenthings/providers/discord", () => ({ discord: {} }));
jest.mock("@root/queue", () => ({ __esModule: true, default: {} }));
jest.mock("@root/i18n", () => ({ __esModule: true, default: jest.fn((_, key: string) => key) }));

import { Types } from "mongoose";
import db from "@root/db";
import { Player } from "@models/index";
import { IGame } from "@models/tenthings/game";
import { IPlayer } from "@models/tenthings/player";
import i18n from "@root/i18n";
import { DAILY_AD_CYCLE } from "@tenthings/dailyAds";
import {
  ChatPlatform,
  createChatProvider,
  endOfDayMessage,
  listStatusMessage,
  skippedListMessage,
} from "@tenthings/providers/chat";
import { KeyboardDef } from "@tenthings/keyboards";
import { MEMORY_MONGO_TIMEOUT, openOnMemoryMongo } from "../../../helpers/memoryMongo";

let stop: () => Promise<void>;

beforeAll(async () => {
  ({ stop } = await openOnMemoryMongo(db.master));
}, MEMORY_MONGO_TIMEOUT);

afterAll(async () => {
  await stop?.();
});

type Sent = { html?: string; keyboard?: KeyboardDef; media?: string };

/** A Platform that records what it's asked to send; Telegram-like unless overridden. */
const fakePlatform = (overrides: Partial<ChatPlatform> = {}) => {
  const sent: Sent[] = [];
  const platform: ChatPlatform = {
    type: "telegram",
    keyboardConverter: (def) => def,
    send: (_game, html) => sent.push({ html }),
    sendKeyboard: (_game, html, keyboard) => sent.push({ html, keyboard }),
    sendMedia: (_game, media) => sent.push({ media }),
    buttonsOnRoundMessages: false,
    linkPreviews: true,
    promoteDiscord: true,
    ...overrides,
  };
  return { sent, provider: createChatProvider(platform) };
};
const discordLike = {
  type: "discord",
  buttonsOnRoundMessages: true,
  linkPreviews: false,
  promoteDiscord: false,
} as const;

const ann = { _id: new Types.ObjectId(), first_name: "Ann", scoreDaily: 12 } as unknown as IPlayer;

/** A Game mid-Round on "Planets": Mercury guessed by Ann, Venus still open. */
const makeGame = (provider: IGame["provider"]) =>
  ({
    _id: new Types.ObjectId(),
    provider,
    hints: 0,
    streak: { count: 1 },
    disabledCategories: [],
    settings: { language: "EN" },
    list: {
      _id: new Types.ObjectId(),
      name: "Planets",
      answers: 2,
      categories: ["science"],
      creator: { username: "laurent" },
      values: [{ value: "Mercury", guesser: ann, blurb: "https://example.com/mercury.png" }, { value: "Venus" }],
    },
  }) as unknown as IGame;

const buttonActions = (keyboard?: KeyboardDef) => keyboard?.flat().map(({ action }) => action);

describe("a new Round", () => {
  it("is a plain message where buttons don't go on Round messages", () => {
    const { sent, provider } = fakePlatform();
    provider.newRound(makeGame(provider), makeGame(provider).list);
    expect(sent).toHaveLength(1);
    expect(sent[0].keyboard).toBeUndefined();
    expect(sent[0].html).toContain("<b>Planets</b> (2)");
  });

  it("carries Hint and Skip buttons on Discord, with the same HTML", () => {
    const telegram = fakePlatform();
    const discord = fakePlatform(discordLike);
    telegram.provider.newRound(makeGame(telegram.provider), makeGame(telegram.provider).list);
    discord.provider.newRound(makeGame(discord.provider), makeGame(discord.provider).list);
    expect(buttonActions(discord.sent[0].keyboard)).toEqual(["hint", "skip"]);
    expect(discord.sent[0].html).toBe(telegram.sent[0].html);
  });
});

describe("a guessed Answer with an image Blurb", () => {
  it("hides the image link in the message where links preview", () => {
    const { sent, provider } = fakePlatform();
    const game = makeGame(provider);
    provider.guessed(game, ann, game.list.values[0], 3, "100%");
    expect(sent).toHaveLength(1);
    expect(sent[0].html).toContain('<a href="https://example.com/mercury.png">&#8204;</a>');
    expect(sent[0].html).toContain("<u>9 + point (100%)</u>");
  });

  it("sends the image as media where links don't preview", () => {
    const { sent, provider } = fakePlatform(discordLike);
    const game = makeGame(provider);
    provider.guessed(game, ann, game.list.values[0], 3, "100%");
    expect(sent[0].html).not.toContain("<a href");
    expect(sent[1]).toEqual({ media: "https://example.com/mercury.png" });
  });
});

describe("Pity Answers", () => {
  const bob = { _id: new Types.ObjectId(), first_name: "Bob", scoreDaily: 5 } as unknown as IPlayer;
  const withExtras = (provider: IGame["provider"]) => {
    const game = makeGame(provider);
    game.list.extras = [
      { value: "Pluto", guesser: bob, blurb: "Demoted in 2006" },
      { value: "Ceres", blurb: "Never shown" },
    ];
    return game;
  };

  it("are announced with their Blurb, a pity point and the open hints", () => {
    const { sent, provider } = fakePlatform();
    const game = withExtras(provider);
    provider.pityGuessed(game, bob, game.list.extras![0], 1);
    expect(sent).toHaveLength(1);
    expect(sent[0].html).toContain("<b>pityGuessed</b>");
    expect(sent[0].html).toContain("<i>Demoted in 2006</i>");
    expect(sent[0].html).toContain("<u>4 + point (pity)</u>");
    expect(sent[0].html).toContain("<b>Planets</b>\n\t2: ");
  });

  it("send an image Blurb as media where links don't preview", () => {
    const { sent, provider } = fakePlatform(discordLike);
    const game = withExtras(provider);
    const extra = { value: "Pluto", guesser: bob, blurb: "https://example.com/pluto.png" };
    provider.pityGuessed(game, bob, extra, 1);
    expect(sent[0].html).not.toContain("<a href");
    expect(sent[1]).toEqual({ media: "https://example.com/pluto.png" });
  });

  it("are listed under the List once guessed, and the others aren't", () => {
    const game = withExtras({} as IGame["provider"]);
    for (const html of [listStatusMessage(game), skippedListMessage(game)]) {
      expect(html).toMatch(/<i>sentences\.alsoCorrect<\/i>\n\t☆ Pluto - <i>Bob<\/i>\n$/);
      expect(html).not.toContain("Ceres");
    }
  });

  it("are listed on the round card once the Round is over", () => {
    const game = withExtras({} as IGame["provider"]);
    game.list.values[1].guesser = ann;
    const html = listStatusMessage(game);
    expect(html).toContain("2. Venus - Ann\n☆ Pluto - Bob\n");
    expect(html).toContain("👥 1");
    expect(html).not.toContain("Ceres");
  });

  it("add nothing to a List without any", () => {
    expect(listStatusMessage(makeGame({} as IGame["provider"]))).not.toContain("alsoCorrect");
  });
});

describe("rating the List", () => {
  it("asks for a vote in its own message", () => {
    const { sent, provider } = fakePlatform();
    provider.rateList(makeGame(provider));
    expect(buttonActions(sent[0].keyboard)).toEqual(["vote", "vote"]);
  });

  it("puts the vote buttons on the end-of-Round stats on Discord", async () => {
    const { sent, provider } = fakePlatform(discordLike);
    const game = makeGame(provider);
    await Player.create({ game: game._id, first_name: "Ann", scoreDaily: 12 });
    await provider.endOfRound(game, { ...game.list, plays: 1 } as never);
    provider.rateList(game);
    expect(sent).toHaveLength(1);
    expect(buttonActions(sent[0].keyboard)).toEqual(["vote", "vote"]);
    expect(sent[0].html).toContain("Ann - 12");
  });
});

describe("the List status", () => {
  it("shows guessers and hints in full", () => {
    const html = listStatusMessage(makeGame({} as IGame["provider"]));
    expect(html).toContain("\t1: Mercury - <i>Ann</i>\n");
    expect(html).toMatch(/\t<b>2:<\/b> <b>[^<]+<\/b>\n/);
  });

  it("shows only the open hints when short", () => {
    const html = listStatusMessage(makeGame({} as IGame["provider"]), false);
    expect(html).not.toContain("Mercury");
    expect(html).toMatch(/^<b>Planets<\/b>\n\t2: \S+\n$/);
  });

  it("escapes the symbols hints keep, for the HTML chats", () => {
    const game = makeGame({} as IGame["provider"]);
    game.list.values[1].value = "AT&T <Mobility>";
    for (const html of [listStatusMessage(game), listStatusMessage(game, false)]) {
      expect(html).toContain("&amp;");
      expect(html).not.toMatch(/&(?!amp;|lt;|gt;|num;)/);
      expect(html).not.toContain("<Mobility");
    }
  });
});

describe("the end of the day", () => {
  it("shows the Daily scores it's given, since the Players' are reset by then", () => {
    const { sent, provider } = fakePlatform();
    provider.endOfDay(makeGame(provider), {
      scores: [
        { name: "Ann", score: 30 },
        { name: "Bob", score: 10 },
      ],
      winners: [{ name: "Ann" }],
      score: 30,
    });
    expect(sent[0].html).toContain("\t1: Ann - 30\n\t2: Bob - 10\n");
    expect(sent[0].html).toContain("<b>Ann won with 30 points!</b>");
  });

  it("leaves out the winner line on a day nobody won", () => {
    const { sent, provider } = fakePlatform();
    provider.endOfDay(makeGame(provider), { scores: [], winners: [], score: 0 });
    expect(sent[0].html).not.toContain("won with");
  });

  describe("with the ads translated", () => {
    const telegram = { type: "telegram", promoteDiscord: true } as const;
    const result = { scores: [{ name: "Ann", score: 30 }], winners: [{ name: "Ann" }], score: 30 };
    const endsWithAd = (html: string) => /\n\n\[sentences\.\w+Promo\]$/.test(html);
    beforeEach(() => jest.mocked(i18n).mockImplementation((_, key: string) => `[${key}]`));
    afterEach(() => jest.mocked(i18n).mockImplementation((_, key: string) => key));

    it("puts the day's ad under the winners, one blank line apart", () => {
      const game = makeGame({} as IGame["provider"]);
      const messages = DAILY_AD_CYCLE.map((_, i) => endOfDayMessage(game, result, telegram, 20_000 + i));
      const withGame = messages.find((html) => html.includes("[sentences.sgnGamePromo]"));
      expect(withGame).toMatch(/\t1: Ann - 30\n\n<b>Ann won with 30 points!<\/b>\n\n\[sentences\.sgnGamePromo\]$/);
      // Every day but the one without an ad.
      expect(messages.filter(endsWithAd)).toHaveLength(DAILY_AD_CYCLE.length - 1);
    });

    it("keeps one blank line before the ad on a day nobody won", () => {
      const game = makeGame({} as IGame["provider"]);
      const messages = DAILY_AD_CYCLE.map((_, i) =>
        endOfDayMessage(game, { scores: [], winners: [], score: 0 }, telegram, 20_000 + i),
      );
      for (const html of messages) expect(html).not.toContain("\n\n\n");
      expect(messages.some(endsWithAd)).toBe(true);
    });
  });
});
