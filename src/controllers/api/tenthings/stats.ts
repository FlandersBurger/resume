import { Router, Request, Response } from "express";
import { responseCache } from "@root/responseCache";

export const tenthingsStatsRoute = Router();

// Stats move slowly and are the same for every visitor; each one aggregates a whole collection, so a burst of
// requests (a scanner walking the API, a busy stats page) would otherwise run every query again each time.
// After five minutes an answer is refreshed in the background while visitors keep getting the previous one, so
// nobody waits on a query unless the answer is over a day old.
tenthingsStatsRoute.use(responseCache(5 * 60 * 1000, { staleMs: 24 * 60 * 60 * 1000 }));

import { Types } from "mongoose";
import { Game, GameRound, List, Stats } from "@root/models";
import {
  getListMetrics,
  listMetricsFields,
  playedRounds,
  RANKED_MIN_ACTUAL_PLAYS,
  roundTally,
  RoundTally,
} from "@models/tenthings/listMetrics";

tenthingsStatsRoute.get("/total", async (_: Request, res: Response) => {
  // From collection metadata: countDocuments({}) reads every List to count them.
  const total = await List.estimatedDocumentCount();
  res.json(total);
});

tenthingsStatsRoute.get("/languages", async (_: Request, res: Response) => {
  // Read from the { language, date } index alone; with no filter to go on, Mongo would otherwise scan the Lists.
  const languages = await List.aggregate([
    { $group: { _id: { language: "$language", year: { $year: "$date" } }, count: { $sum: 1 } } },
  ]).hint({ language: 1, date: 1 });
  res.json(languages);
});

tenthingsStatsRoute.get("/categories", async (req: Request, res: Response) => {
  const languageParam = req.query.language as string | undefined;
  const categoriesParam = req.query.categories as string | undefined;
  const creatorParam = req.query.creator as string | undefined;
  const languages = languageParam ? languageParam.split(",").filter(Boolean) : [];
  const categories = categoriesParam ? categoriesParam.split(",").filter(Boolean) : [];

  const match: Record<string, unknown> = {};
  if (languages.length) match.language = { $in: languages };
  if (categories.length) match.categories = { $in: categories };
  if (creatorParam) match.creator = new Types.ObjectId(creatorParam);

  const pipeline = [
    ...(Object.keys(match).length ? [{ $match: match }] : []),
    { $project: { categories: 1 } },
    { $unwind: "$categories" },
    { $group: { _id: "$categories", count: { $sum: 1 } } },
  ];

  const result = await List.aggregate(pipeline);
  res.json(result);
});

// const stats = await Stats.aggregate([
//   {
//     $addFields: {
//       createdAt: { $toDate: "$date" },
//     },
//   },
//   { $project: { year: { $year: "$createdAt" }, month: { $month: "$createdAt" } } },
//   {
//     $group: {
//       _id: { year: "$year", month: "$month" },
//       uniquePlayers: { $avg: "$uniquePlayers" },
//     },
//   },
// ]);
// res.json(stats);
tenthingsStatsRoute.get("/play", async (_: Request, res: Response) => {
  const stats = await Stats.find({ base: false }).lean();
  const sanitizedStats = stats
    .map((s) => {
      return { ...s, date: new Date(s.date) };
    })
    .reduce((result: { [key: string]: { uniquePlayers: number[]; listsPlayed: number[] } }, s) => {
      const month = `${s.date.getFullYear()}-${s.date.getMonth() + 1}`;
      if (!result[month]) {
        result[month] = {
          uniquePlayers: [],
          listsPlayed: [],
        };
      }
      if (s.uniquePlayers) result[month].uniquePlayers.push(s.uniquePlayers);
      if (s.listsPlayed) result[month].listsPlayed.push(s.listsPlayed);
      return result;
    }, {});
  res.json(
    Object.keys(sanitizedStats).map((key: string) => {
      return {
        month: parseInt(key.split("-")[1]),
        year: parseInt(key.split("-")[0]),
        uniquePlayers:
          sanitizedStats[key].uniquePlayers.reduce((a, b) => a + b, 0) / sanitizedStats[key].uniquePlayers.length,
        listsPlayed:
          sanitizedStats[key].listsPlayed.reduce((a, b) => a + b, 0) / sanitizedStats[key].listsPlayed.length,
      };
    }),
  );
});

tenthingsStatsRoute.get("/games", async (_: Request, res: Response) => {
  const games = await Game.aggregate([
    { $match: { date: { $ne: null }, "settings.language": { $ne: null } } },
    { $project: { "settings.language": 1, year: { $year: "$date" } } },
    {
      $group: {
        _id: { language: "$settings.language", year: "$year" },
        count: { $sum: 1 },
      },
    },
  ]);
  res.json(games);
});

type RankRow = { _id?: string; name: string; value: number };

// Mirrors the stat IDs used by the keyboard (mostskipped, leastskipped, etc.)
// sortField refers to a computed field added by the aggregation pipeline below
const LIST_STAT_CONFIG: Record<string, { sortField: string; dir: 1 | -1 }> = {
  mostplayed: { sortField: "actualPlays", dir: -1 },
  mostskipped: { sortField: "skipRatio", dir: -1 },
  mosthinted: { sortField: "hintRatio", dir: -1 },
  mostbanned: { sortField: "bans", dir: -1 },
  mostliked: { sortField: "likeRatio", dir: -1 },
  leastliked: { sortField: "likeRatio", dir: 1 },
  mostupvoted: { sortField: "upvotes", dir: -1 },
  mostdownvoted: { sortField: "downvotes", dir: -1 },
};

// Stats that require counting the votes array — run the full aggregation pipeline.
// All other stats use a lean find() which avoids loading votes entirely.
const VOTE_STATS = new Set(["mostliked", "leastliked", "mostupvoted", "mostdownvoted"]);

tenthingsStatsRoute.get("/list-rankings/:stat", async (req: Request<{ stat: string }>, res: Response) => {
  const config = LIST_STAT_CONFIG[req.params.stat];
  if (!config) {
    res.status(404).json({ error: "Unknown stat" });
    return;
  }

  const languageParam = req.query.language as string | undefined;
  const categoriesParam = req.query.categories as string | undefined;
  const creatorParam = req.query.creator as string | undefined;
  const languages = languageParam ? languageParam.split(",").filter(Boolean) : [];
  const categories = categoriesParam ? categoriesParam.split(",").filter(Boolean) : [];

  // plays bounds actual plays from above, so this prefilter is safe; actual plays are checked below
  const match: Record<string, unknown> = { plays: { $gte: RANKED_MIN_ACTUAL_PLAYS } };
  if (languages.length) match.language = { $in: languages };
  if (categories.length) match.categories = { $in: categories };
  if (creatorParam) match.creator = new Types.ObjectId(creatorParam);

  const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : 0);
  let rows: RankRow[];

  if (!VOTE_STATS.has(req.params.stat)) {
    // Fast path: only the fields we need, no votes array. Without a categories or creator filter these come from
    // the { plays, language, skips, hints, bans, name, _id } index alone, not the Lists themselves. The hint is
    // needed: with a language filter Mongo's planner picked { language, starred } in production and read 8k Lists
    // (10 s instead of 17 ms). Neither categories nor creator has an index, so no filter has a better choice.
    const lists = await List.find(match)
      .select("_id name plays skips hints bans")
      .hint({ plays: -1, language: 1, skips: 1, hints: 1, bans: 1, name: 1, _id: 1 })
      .lean();
    const valid = lists.filter((l) => getListMetrics(l).actualPlays >= RANKED_MIN_ACTUAL_PLAYS);

    const valueOf = (l: (typeof valid)[number]): number => {
      const { actualPlays, difficulty } = getListMetrics(l);
      switch (req.params.stat) {
        case "mostplayed":
          return actualPlays;
        case "mostskipped":
          return pct(l.skips, actualPlays);
        case "mosthinted":
          return pct(difficulty, 1);
        default:
          return l.bans ?? 0; // mostbanned / leastbanned
      }
    };

    rows = valid
      .map((l) => ({ _id: String(l._id), name: l.name, value: valueOf(l) }))
      .sort((a, b) => (a.value - b.value) * config.dir)
      .slice(0, 10);
  } else {
    // Slow path: needs votes array to count up/downvotes
    const results = await List.aggregate([
      { $match: match },
      { $project: { name: 1, plays: 1, skips: 1, votes: 1 } },
      {
        $addFields: {
          actualPlays: listMetricsFields.actualPlays,
          upvotes: listMetricsFields.upvotes,
          downvotes: listMetricsFields.downvotes,
          likeRatio: { $multiply: [listMetricsFields.likeRatio, 100] }, // shown as a percentage
        },
      },
      { $match: { actualPlays: { $gte: RANKED_MIN_ACTUAL_PLAYS } } },
      { $sort: { [config.sortField]: config.dir } },
      { $limit: 10 },
      { $project: { _id: 1, name: 1, value: { $round: [`$${config.sortField}`, 1] } } },
    ]);

    rows = results.map((r) => ({ _id: String(r._id), name: r.name, value: r.value }));
  }

  res.json(rows);
});

tenthingsStatsRoute.get("/skip-rate-trend", async (_: Request, res: Response) => {
  const result = await GameRound.aggregate<RoundTally<{ year: number; month: number }>>([
    { $match: playedRounds({ playedAt: { $gt: new Date(0) } }) },
    roundTally({ year: { $year: "$playedAt" }, month: { $month: "$playedAt" } }),
    { $sort: { "_id.year": 1, "_id.month": 1 } },
  ]);
  res.json(
    result.map((r) => ({
      year: r._id.year,
      month: r._id.month,
      skipRate: r.total > 0 ? Math.round((r.skipped / r.total) * 1000) / 10 : 0,
      total: r.total,
    })),
  );
});

/** Names for a few ranked Lists. Reads those Lists (no index covers _id with name), so keep `ids` short. */
const listNames = async (ids: Types.ObjectId[]) => {
  const lists = await List.find({ _id: { $in: ids } })
    .select("name")
    .lean();
  return new Map(lists.map((l) => [String(l._id), l.name ?? ""]));
};

/** A skip with this many Answers already found was close to the end: the List's last Answers are the problem. */
export const LATE_SKIP_MIN_ANSWERS = 7;

// When players give up on a Round: how many Answers had been found when it was skipped, and which Lists are most
// often skipped close to the end.
tenthingsStatsRoute.get("/skip-points", async (_: Request, res: Response) => {
  const [byAnswers, lateByList] = await Promise.all([
    GameRound.aggregate<{ _id: number; count: number }>([
      { $match: { outcome: "skipped" } },
      { $group: { _id: "$answersRevealed", count: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
    GameRound.aggregate<{ _id: Types.ObjectId; count: number }>([
      { $match: { outcome: "skipped", answersRevealed: { $gte: LATE_SKIP_MIN_ANSWERS } } },
      { $group: { _id: "$listId", count: { $sum: 1 } } },
      { $sort: { count: -1, _id: 1 } },
      { $limit: 10 },
    ]),
  ]);
  const names = await listNames(lateByList.map((r) => r._id));
  res.json({
    byAnswers: byAnswers.map((r) => ({ answers: r._id, rounds: r.count })),
    lateSkips: lateByList.map((r) => ({ _id: String(r._id), name: names.get(String(r._id)) ?? "", value: r.count })),
  });
});

/** A List needs this many timed, completed Rounds before its time to complete is ranked. */
export const RANKED_MIN_TIMED_ROUNDS = 20;

// How long Lists take to complete: the median, since a Round left open overnight would swamp an average.
// Only Rounds recorded with a start time count (startedAt, recorded since October 2026).
tenthingsStatsRoute.get("/round-durations", async (_: Request, res: Response) => {
  const timed = await GameRound.aggregate<{ _id: Types.ObjectId; seconds: number }>([
    { $match: { outcome: "completed", startedAt: { $gt: new Date(0) } } },
    {
      $group: {
        _id: "$listId",
        rounds: { $sum: 1 },
        ms: { $median: { input: { $subtract: ["$playedAt", "$startedAt"] }, method: "approximate" } },
      },
    },
    { $match: { rounds: { $gte: RANKED_MIN_TIMED_ROUNDS } } },
    { $project: { seconds: { $round: [{ $divide: ["$ms", 1000] }, 0] } } },
    { $sort: { seconds: 1, _id: 1 } },
  ]);
  const fastest = timed.slice(0, 10);
  const slowest = timed.slice(-10).reverse();
  const names = await listNames([...fastest, ...slowest].map((r) => r._id));
  const toRows = (rows: typeof timed): RankRow[] =>
    rows.map((r) => ({ _id: String(r._id), name: names.get(String(r._id)) ?? "", value: r.seconds }));
  res.json({ fastest: toRows(fastest), slowest: toRows(slowest) });
});

// Played Rounds by weekday (1 = Sunday … 7 = Saturday, as Mongo's $dayOfWeek) and hour, in the asker's time zone.
tenthingsStatsRoute.get("/activity", async (req: Request, res: Response) => {
  const timezone = (req.query.tz as string | undefined) || "UTC";
  try {
    new Intl.DateTimeFormat("en", { timeZone: timezone }); // throws on a zone that doesn't exist
  } catch {
    res.status(400).json({ error: "Unknown time zone" });
    return;
  }
  const result = await GameRound.aggregate<{ _id: { day: number; hour: number }; count: number }>([
    { $match: playedRounds({ playedAt: { $gt: new Date(0) } }) },
    {
      $group: {
        _id: {
          day: { $dayOfWeek: { date: "$playedAt", timezone } },
          hour: { $hour: { date: "$playedAt", timezone } },
        },
        count: { $sum: 1 },
      },
    },
  ]);
  res.json(result.map((r) => ({ day: r._id.day, hour: r._id.hour, rounds: r.count })));
});

tenthingsStatsRoute.get("/low-quality", async (_: Request, res: Response) => {
  const lowQualityLists = await List.find({ lowQuality: true }).select("name").lean();
  if (!lowQualityLists.length) return res.json([]);
  const ids = lowQualityLists.map((l) => l._id);
  const skipRates = await GameRound.aggregate<RoundTally<Types.ObjectId>>([
    { $match: playedRounds({ listId: { $in: ids } }) },
    roundTally("$listId"),
  ]);
  const rateMap = new Map(skipRates.map((r) => [String(r._id), Math.round((r.skipped / r.total) * 100)]));
  const rows = lowQualityLists
    .map((l) => ({ _id: String(l._id), name: l.name ?? "", value: rateMap.get(String(l._id)) ?? 0 }))
    .sort((a, b) => b.value - a.value);
  return res.json(rows);
});
