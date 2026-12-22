// The stats routes against real models on a throwaway MongoDB, with the profiler on: each one must answer from an
// index alone. A List averages 15 KB in production, so a stats route that reads the Lists themselves pushes the
// game's own data out of Mongo's cache.
jest.mock("@root/db", () => {
  const mongoose = jest.requireActual("mongoose");
  return { __esModule: true, default: { master: mongoose.createConnection() } };
});
// The Game model loads the bot providers; the stats routes never use them.
jest.mock("@tenthings/providers/web", () => ({ web: {} }));
jest.mock("@tenthings/providers/telegram", () => ({ telegram: {} }));
jest.mock("@tenthings/providers/discord", () => ({ discord: {} }));

import express from "express";
import { AddressInfo } from "net";
import { Server } from "http";
import { Types } from "mongoose";
import db from "@root/db";
import { GameRound, List } from "@models/index";
import { tenthingsStatsRoute } from "@api/tenthings/stats";
import { MEMORY_MONGO_TIMEOUT, openOnMemoryMongo } from "../helpers/memoryMongo";

let stop: () => Promise<void>;
let server: Server;
let base: string;

const planets = new Types.ObjectId();
const rivers = new Types.ObjectId();
const rivieren = new Types.ObjectId();

beforeAll(async () => {
  ({ stop } = await openOnMemoryMongo(db.master));
  await Promise.all([List.init(), GameRound.init()]); // the schema's indexes, as autoIndex builds them in production
  await List.collection.insertMany([
    {
      _id: planets,
      name: "Planets",
      language: "EN",
      date: new Date("2024-03-01"),
      plays: 300,
      skips: 50,
      hints: 600,
      bans: 2,
      lowQuality: false,
      categories: ["science"],
    },
    {
      _id: rivers,
      name: "Rivers",
      language: "EN",
      date: new Date("2025-06-01"),
      plays: 200,
      skips: 150,
      hints: 60,
      bans: 9,
      lowQuality: true,
    },
    {
      _id: rivieren,
      name: "Rivieren",
      language: "NL",
      date: new Date("2025-07-01"),
      plays: 400,
      skips: 0,
      hints: 0,
      bans: 0,
      lowQuality: false,
      categories: ["geography"],
    },
    { name: "New", language: "EN", date: new Date("2025-08-01"), plays: 3, skips: 0, lowQuality: false },
  ]);
  const gameId = new Types.ObjectId();
  const round = (listId: Types.ObjectId, outcome: string, playedAt: string, answersRevealed = 10) => ({
    gameId,
    listId,
    outcome,
    answersRevealed,
    playedAt: new Date(playedAt),
  });
  /** A completed Round that started `seconds` before it ended, on Monday 4 August 2025 at noon UTC. */
  const timedRound = (listId: Types.ObjectId, seconds: number) => {
    const playedAt = new Date("2025-08-04T12:00:00Z");
    return {
      gameId,
      listId,
      outcome: "completed",
      answersRevealed: 10,
      startedAt: new Date(+playedAt - seconds * 1000),
      playedAt,
    };
  };
  await GameRound.collection.insertMany([
    round(rivers, "skipped", "2025-06-10", 0),
    round(rivers, "skipped", "2025-06-11", 8),
    round(rivers, "completed", "2025-07-01"),
    round(planets, "completed", "2025-07-02"),
    round(planets, "banned", "2025-07-03", 9),
    ...Array.from({ length: 20 }, (_, i) => timedRound(planets, 60 + i)), // median 69 s, the lower middle one
    ...Array.from({ length: 20 }, () => timedRound(rivieren, 300)),
    ...Array.from({ length: 19 }, () => timedRound(new Types.ObjectId(), 1)), // too few Rounds to rank
  ]);
  await db.master.db!.command({ profile: 2 });

  const app = express();
  app.use("/stats", tenthingsStatsRoute);
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, MEMORY_MONGO_TIMEOUT);

afterAll(async () => {
  await new Promise((resolve) => server?.close(resolve));
  await stop?.();
});

type Profiled = { ns: string; docsExamined?: number; planSummary?: string; command?: Record<string, unknown> };

/** Requests `path`, and returns its body with every query it ran against the Lists and Rounds. */
const profile = async (path: string) => {
  const since = new Date();
  const body = await (await fetch(`${base}${path}`)).json();
  const queries = await db.master
    .db!.collection<Profiled>("system.profile")
    .find({ ts: { $gte: since }, ns: { $in: [/\.lists$/, /\.tenthingsrounds$/] } })
    .toArray();
  return { body, queries };
};

const expectNoDocumentsRead = (queries: Profiled[]) => {
  expect(queries.length).toBeGreaterThan(0);
  for (const q of queries)
    expect({ planSummary: q.planSummary, docsExamined: q.docsExamined ?? 0 }).toEqual({
      planSummary: q.planSummary,
      docsExamined: 0,
    });
};

/** The Rounds come from an index alone; the few ranked Lists are read for their names. */
const expectNoRoundsRead = (queries: Profiled[]) => {
  expectNoDocumentsRead(queries.filter((q) => q.ns.endsWith(".tenthingsrounds")));
  for (const q of queries.filter((q) => q.ns.endsWith(".lists"))) expect(q.docsExamined ?? 0).toBeLessThanOrEqual(20);
};

describe("stats routes read indexes, not documents", () => {
  it("/total", async () => {
    const { body, queries } = await profile("/stats/total");
    expect(body).toBe(4);
    expectNoDocumentsRead(queries);
  });

  it("/languages", async () => {
    const { body, queries } = await profile("/stats/languages");
    const counts = Object.fromEntries(body.map((r: any) => [`${r._id.language}-${r._id.year}`, r.count]));
    expect(counts).toEqual({ "EN-2024": 1, "EN-2025": 2, "NL-2025": 1 });
    expectNoDocumentsRead(queries);
  });

  it("/list-rankings by plays", async () => {
    const { body, queries } = await profile("/stats/list-rankings/mostskipped");
    expect(body.map((r: any) => [r.name, r.value])).toEqual([
      ["Planets", 20],
      ["Rivieren", 0],
    ]);
    expect(body[0]._id).toBe(String(planets));
    expectNoDocumentsRead(queries);
  });

  it("/list-rankings by plays, in one language", async () => {
    const { body, queries } = await profile("/stats/list-rankings/mostplayed?language=EN");
    expect(body.map((r: any) => [r.name, r.value])).toEqual([["Planets", 250]]);
    expectNoDocumentsRead(queries);
  });

  it("/list-rankings by plays, in one category (no index covers categories, so this one reads Lists)", async () => {
    const { body } = await profile("/stats/list-rankings/mostplayed?categories=geography");
    expect(body.map((r: any) => [r.name, r.value])).toEqual([["Rivieren", 400]]);
  });

  it("/skip-rate-trend", async () => {
    const { body, queries } = await profile("/stats/skip-rate-trend");
    expect(body).toEqual([
      { year: 2025, month: 6, skipRate: 100, total: 2 },
      { year: 2025, month: 7, skipRate: 0, total: 2 },
      { year: 2025, month: 8, skipRate: 0, total: 59 },
    ]);
    expectNoDocumentsRead(queries);
  });

  it("/skip-points", async () => {
    const { body, queries } = await profile("/stats/skip-points");
    expect(body.byAnswers).toEqual([
      { answers: 0, rounds: 1 },
      { answers: 8, rounds: 1 },
    ]);
    expect(body.lateSkips).toEqual([{ _id: String(rivers), name: "Rivers", value: 1 }]);
    expectNoRoundsRead(queries);
  });

  it("/round-durations", async () => {
    const { body, queries } = await profile("/stats/round-durations");
    const rows = (r: any[]) => r.map(({ name, value }) => [name, value]);
    expect(rows(body.fastest)).toEqual([
      ["Planets", 69],
      ["Rivieren", 300],
    ]);
    expect(rows(body.slowest)).toEqual([
      ["Rivieren", 300],
      ["Planets", 69],
    ]);
    expectNoRoundsRead(queries);
  });

  it("/activity, in the asker's time zone", async () => {
    const { body, queries } = await profile("/stats/activity?tz=America/Toronto");
    const total = body.reduce((sum: number, r: any) => sum + r.rounds, 0);
    expect(total).toBe(63); // every played Round, not the Ban
    // Monday (2) noon UTC is 8 am in Toronto in August.
    expect(body).toContainEqual({ day: 2, hour: 8, rounds: 59 });
    expectNoDocumentsRead(queries);
  });

  it("/activity refuses a time zone that doesn't exist", async () => {
    const res = await fetch(`${base}/stats/activity?tz=Mars/Olympus`);
    expect(res.status).toBe(400);
  });

  it("/low-quality", async () => {
    const { body, queries } = await profile("/stats/low-quality");
    expect(body).toEqual([{ _id: String(rivers), name: "Rivers", value: 67 }]);
    expectNoDocumentsRead(queries);
  });
});
