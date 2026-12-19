import { QueryableRequest, Request, Response, Router } from "express";
import { Types, FlattenMaps, HydratedDocument } from "mongoose";
import moment from "moment";

import bot from "@root/connections/telegram";
import GoodReads from "@root/connections/goodreads";
import { tmdbLookup } from "@root/connections/moviedb";
import YouTube from "@root/connections/youtube";
import Wikipedia from "@root/connections/wikipedia";
import * as Claude from "@root/connections/claude";
import { checkLink } from "@root/connections/link-check";
import { canUseClaude } from "@api/tenthings/claude-access";
import { newVideoBlurbs } from "@utils/video-blurbs";
import { runVet } from "@tenthings/vetting";
import { normalizeListName, standardizeTerms } from "@utils/list-names";
import { SupportedLanguage } from "@tenthings/languages";
import MediaWiki from "@root/connections/mediawiki";
import { wikiFor } from "@utils/fandom-wikis";
import { BlurbSource, pickLocalBlurbs, relatedListsFilter, relatedScope } from "@utils/local-blurbs";
// const Spotify = require('@/controllers/connections/spotify');
// const spotify = new Spotify();
// spotify.init();

import { IList, IListValue } from "@models/tenthings/list";
import { GameRound, List, User } from "@models/index";
import { accentInsensitivePattern, parseSymbols, removeAllButLetters } from "@utils/string-helpers";
import { findDuplicate, getList, getRandomList, invalidateListPool, mergeLists } from "@tenthings/lists";
import {
  listMetricsFields,
  playedRounds,
  pipelineUpdateOptions,
  refreshScoreUpdate,
  roundTally,
  RoundTally,
} from "@models/tenthings/listMetrics";
import { queueListTranslation } from "@tenthings/translations/queue";
import { rootOf } from "@utils/list-translation";
import { curateListKeyboard } from "@tenthings/providers/telegram/keyboards";
import { every } from "lodash";
import { telegram } from "@tenthings/providers/telegram";

export const tenthingsListsRoute = Router();

/** A Fandom wiki's address, when a list's source is a page on one. */
const fandomSource = (source?: string) => {
  const match = source?.match(/^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)*\.fandom\.com(?=\/|$)/i);
  return match?.[0];
};

/** Translation links are only set by the translation worker, never by an editor saving a List. */
const dropTranslationFields = (body: Partial<IList> | undefined) => {
  delete body?.translationOf;
  delete body?.translationSkips;
};

/**
 * Checks the source in a list being saved, when it changed, and records whether the check got through. Only
 * the server sets `sourceChecked`. Sends the refusal and returns false when the link can't be used.
 */
const acceptSource = async (body: Partial<IList> | undefined, stored: string | undefined, res: Response) => {
  if (!body) return true;
  delete body.sourceChecked;
  if (body.source === undefined) return true;
  const source = typeof body.source === "string" ? body.source.trim() : "";
  body.source = source;
  if (!source || source === (stored ?? "")) return true;
  const check = await checkLink(source);
  if (!check.ok) {
    res.status(400).json({ error: check.error });
    return false;
  }
  body.sourceChecked = check.checked;
  return true;
};

/** Whether a link would be accepted as a source, so the editor can say so before saving. */
tenthingsListsRoute.post("/source-check", async (req: Request, res: Response) => {
  if (!res.locals.isAuthorized) res.sendStatus(401);
  else if (typeof req.body?.url !== "string" || !req.body.url.trim()) res.status(400).json({ error: "No link given." });
  else res.json(await checkLink(req.body.url.trim()));
});

// Any write to the Lists makes the in-memory List pool stale, once the write is done.
tenthingsListsRoute.use((req, res, next) => {
  if (req.method !== "GET") res.on("finish", invalidateListPool);
  next();
});

const MIN_LIST_VALUES = 10;

/** A newly starred List is translated into the other bot languages in the background; saving never waits on it. */
const queueTranslation = (list: Pick<IList, "_id" | "translationOf">) =>
  queueListTranslation(rootOf(list)).catch((error) => console.error("Queueing a List translation failed", error));

const VIRTUAL_SORT_FIELDS = new Set(["likeRatio", "upvotes", "downvotes", "answers", "playRatio", "quality"]);

const VIRTUAL_ADD_FIELDS = {
  answers: { $size: { $ifNull: ["$values", []] } },
  upvotes: listMetricsFields.upvotes,
  downvotes: listMetricsFields.downvotes,
  likeRatio: listMetricsFields.likeRatio,
  playRatio: listMetricsFields.playRatio,
  // Combined tri-state used by the quality column/filter: -1 low, 0 neutral, 1 high.
  quality: {
    $cond: [{ $eq: ["$lowQuality", true] }, -1, { $cond: [{ $eq: ["$highQuality", true] }, 1, 0] }],
  },
};

// Attach completed/skipped round counts (from GameRound history) to each list.
const withRoundCounts = async <T extends { _id: Types.ObjectId }>(lists: T[]) => {
  const tallies = await GameRound.aggregate<RoundTally<Types.ObjectId>>([
    { $match: playedRounds({ listId: { $in: lists.map((list) => list._id) } }) },
    roundTally("$listId"),
  ]);
  const roundCountMap = new Map(
    tallies.map(({ _id, completed, skipped }) => [String(_id), { completedRounds: completed, skippedRounds: skipped }]),
  );
  return lists.map((list) => ({
    ...list,
    ...(roundCountMap.get(String(list._id)) ?? { completedRounds: 0, skippedRounds: 0 }),
  }));
};

export const DEFAULT_PAGE_LIMIT = 50;
export const MAX_PAGE_LIMIT = 200;

/**
 * A page never holds more than MAX_PAGE_LIMIT Lists. Without a cap, a request with no limit loaded every List,
 * values and all, into memory: a scanner hitting the bare URL ran the server out of heap twice (2026-12-19).
 */
const pageLimit = (raw: string | undefined) => {
  const requested = parseInt(raw ?? "");
  return requested > 0 ? Math.min(requested, MAX_PAGE_LIMIT) : DEFAULT_PAGE_LIMIT;
};

tenthingsListsRoute.get("/", async (req: QueryableRequest, res: Response) => {
  const authorized = !!res.locals.isAuthorized;
  const page = Math.max(parseInt(req.query.page ?? 1) || 1, 1);
  const limit = pageLimit(req.query.limit);
  const skip = limit * (page - 1);
  const sortBy = req.query.sort_by ?? "date";
  const sortDir: 1 | -1 = req.query.order_by === "asc" || req.query.order_by === "1" ? 1 : -1;
  const query = parseQuery(req.query);
  const count = await List.countDocuments(query);

  let lists: FlattenMaps<IList>[];

  if (sortBy === "random" || VIRTUAL_SORT_FIELDS.has(sortBy)) {
    // Aggregate to sort by computed virtual field (or sample at random), then hydrate with populate
    const sortedIds = await List.aggregate<{ _id: Types.ObjectId }>([
      { $match: query },
      ...(sortBy === "random"
        ? [{ $sample: { size: limit } }]
        : [
            { $addFields: VIRTUAL_ADD_FIELDS },
            { $sort: { [sortBy]: sortDir } },
            ...(skip ? [{ $skip: skip }] : []),
            { $limit: limit },
          ]),
      { $project: { _id: 1 } },
    ]);
    const ids = sortedIds.map((d) => d._id);
    const hydrated = await List.find({ _id: { $in: ids } })
      .populate(authorized ? "creator" : "", authorized ? "_id username displayName" : "")
      .populate(authorized ? "values.creator" : "", authorized ? "_id username displayName" : "")
      .lean({ virtuals: true });
    // Restore aggregation order (find $in does not preserve it)
    const byId = new Map(hydrated.map((h) => [String(h._id), h]));
    lists = ids.map((id) => byId.get(String(id))!).filter(Boolean);
  } else {
    lists = await List.find(query)
      .limit(limit)
      .skip(skip)
      .sort({ [sortBy]: sortDir })
      .populate(authorized ? "creator" : "", authorized ? "_id username displayName" : "")
      .populate(authorized ? "values.creator" : "", authorized ? "_id username displayName" : "")
      .lean({ virtuals: true });
  }

  const listsWithRoundCounts = await withRoundCounts(lists);

  const result = authorized
    ? listsWithRoundCounts
    : listsWithRoundCounts.map(({ creator: _c, values: _v, ...rest }) => rest);
  res.json({ result, nextPage: page + 1, count });
});

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const duplicateError = (name: string) => ({ error: `There's already a list called "${name}" in this language.` });

/**
 * Lists in the same language about the same subject (the part before the last " - "), so the editor can
 * point a creator at a list they could add to instead of starting a duplicate.
 */
tenthingsListsRoute.get("/similar", async (req: Request, res: Response) => {
  const name = normalizeListName(String(req.query.name ?? ""));
  const language = String(req.query.language ?? "") as SupportedLanguage;
  if (!name || !language) {
    res.json({ lists: [], duplicate: null });
    return;
  }
  const at = name.lastIndexOf(" - ");
  const subject = at >= 0 ? name.slice(0, at) : name;
  const exclude = Types.ObjectId.isValid(String(req.query.exclude)) ? String(req.query.exclude) : undefined;
  const [lists, duplicate] = await Promise.all([
    List.find({
      language,
      enabled: true,
      name: { $regex: `^${escapeRegex(subject)}( - |$)`, $options: "i" },
      ...(exclude && { _id: { $ne: exclude } }),
    })
      .sort({ plays: -1 })
      .limit(6)
      .select("_id name")
      .lean(),
    findDuplicate(name, language, exclude),
  ]);
  res.json({ lists, duplicate });
});

tenthingsListsRoute.post("/random", async (_: Request, res: Response) => {
  if (!res.locals.isAuthorized) res.sendStatus(401);
  else {
    const list = await getRandomList({ starred: true });
    if (!list) res.sendStatus(404);
    else res.json(list);
  }
});

tenthingsListsRoute.get("/:id", async (req: Request<{ id: string }>, res: Response) => {
  const authorized = !!res.locals.isAuthorized;
  if (req.params.id === "names") {
    if (!authorized) return res.sendStatus(401);
    const listNames = await List.find({}).select("_id name").lean();
    return res.json(listNames);
  }
  const found = await getList(new Types.ObjectId(req.params.id));
  if (!found) return res.sendStatus(404);
  const [list] = await withRoundCounts([found]);
  if (!authorized) {
    const { values: _v, creator: _c, ...publicList } = list as any;
    return res.json(publicList);
  }
  return res.json(list);
});

tenthingsListsRoute.get("/claude/status", (_req: Request, res: Response) => {
  res.json({ enabled: canUseClaude(res) });
});

/** Vets a list and answers with suggestions reconciled against it. Nothing is saved. */
const sendVet = async (res: Response, vetted: Claude.ListForVet, instruction: unknown) => {
  try {
    const { suggestions, cost } = await runVet(vetted, String(instruction ?? ""));
    res.json({ suggestions, cost });
  } catch (error) {
    console.error(error);
    res.status(502).json({ error: error instanceof Error ? error.message : "Claude couldn't vet this list." });
  }
};

/** A list that isn't saved yet, as the editor holds it: Claude fills it from its name. */
tenthingsListsRoute.post("/claude", async (req: Request, res: Response) => {
  if (!canUseClaude(res)) {
    res.sendStatus(401);
    return;
  }
  const list = req.body?.list ?? {};
  const name = typeof list.name === "string" ? list.name.trim().slice(0, 200) : "";
  if (!name || typeof list.language !== "string") {
    res.status(400).json({ error: "Give the list a name and a language first." });
    return;
  }
  const strings = (items: unknown, max: number) =>
    (Array.isArray(items) ? items : []).filter((item): item is string => typeof item === "string").slice(0, max);
  const vetted: Claude.ListForVet = {
    name,
    description: typeof list.description === "string" ? list.description.slice(0, 1000) : "",
    source: typeof list.source === "string" ? list.source.slice(0, 500) : "",
    language: list.language,
    categories: strings(list.categories, 20),
    difficulty: typeof list.difficulty === "number" ? list.difficulty : undefined,
    frequency: typeof list.frequency === "number" ? list.frequency : undefined,
    values: (Array.isArray(list.values) ? list.values : [])
      .filter((v: { value?: unknown }) => typeof v?.value === "string" && v.value.trim())
      .slice(0, 200)
      .map(({ value, blurb }: { value: string; blurb?: unknown }) => ({
        value,
        blurb: typeof blurb === "string" ? blurb : "",
      })),
  };
  await sendVet(res, vetted, req.body?.instruction);
});

tenthingsListsRoute.post("/:id/claude", async (req: Request<{ id: string }>, res: Response) => {
  if (!canUseClaude(res)) {
    res.sendStatus(401);
    return;
  }
  const list = await List.findOne({ _id: req.params.id }).lean();
  if (!list) {
    res.sendStatus(404);
    return;
  }
  await sendVet(
    res,
    { ...list, values: list.values.map(({ value, blurb }) => ({ value, blurb })) },
    req.body?.instruction,
  );
});

const VIDEO_OWNER_ONLY = "Only the site owner can add YouTube videos";

/** Answers 403 and returns true when someone other than the owner brings in a YouTube blurb `stored` didn't have. */
const refuseNewVideos = (res: Response, stored: Partial<IListValue>[], incoming: unknown): boolean => {
  if (res.locals.isOwner || !Array.isArray(incoming)) return false;
  const added = newVideoBlurbs(stored, incoming as Partial<IListValue>[]);
  if (!added.length) return false;
  res.status(403).json({ error: `${VIDEO_OWNER_ONLY} (${added.map(({ value }) => value).join(", ")}).` });
  return true;
};

/** Gives the list's blurb-less answers the picture or video related lists use for them; returns how many. */
const fillFromRelatedLists = async (list: HydratedDocument<IList>, source: BlurbSource): Promise<number> => {
  const empty = list.values.filter(({ blurb }) => !blurb);
  const filter = relatedListsFilter(
    relatedScope(list, source),
    empty.map(({ value }) => value.trim()),
  );
  if (!filter) return 0;
  const others = await List.find({ ...filter, _id: { $ne: list._id } })
    .select("values.value values.blurb")
    .lean<{ values: { value: string; blurb?: string }[] }[]>();
  const picks = pickLocalBlurbs(
    empty.map(({ value }) => value),
    others.flatMap(({ values }) => values),
    source,
  );
  let filled = 0;
  for (const value of empty) {
    const blurb = picks.get(value.value);
    if (!blurb) continue;
    value.blurb = blurb;
    value.modifyDate = new Date();
    filled++;
  }
  return filled;
};

tenthingsListsRoute.post("/:id/blurbs/:type", async (req: Request<{ id: string; type: string }>, res: Response) => {
  if (!res.locals.isAuthorized) res.sendStatus(401);
  else if (req.params.type === "musicvideos" && !res.locals.isOwner) {
    res.status(403).json({ error: `${VIDEO_OWNER_ONLY}.` });
  } else {
    let list = await List.findOne({ _id: req.params.id });
    // Anyone can pull from the wiki assigned to the list or its Fandom source; only admins can type in another.
    const wikiUrl =
      list && req.params.type === "fandom"
        ? res.locals.isAdmin && req.body?.wikiUrl
          ? String(req.body.wikiUrl)
          : (wikiFor(list)?.url ?? fandomSource(list.source))
        : undefined;
    if (list && req.params.type === "fandom" && !wikiUrl) {
      res.status(res.locals.isAdmin ? 400 : 403).json({ error: "No wiki is assigned to this list." });
      return;
    }
    // Related lists first: one query, and only what they don't have goes out to the source.
    const local = list ? await fillFromRelatedLists(list, req.params.type as BlurbSource) : 0;
    res.setHeader("X-Local-Blurbs", String(local));
    if (list && wikiUrl) {
      let images: Map<string, string>;
      try {
        images = await MediaWiki.getImages(
          wikiUrl,
          list.values.filter(({ blurb }) => !blurb).map(({ value }) => value),
        );
      } catch (error) {
        res.status(400).json({ error: error instanceof Error ? error.message : "Couldn't read that wiki." });
        return;
      }
      let changed = local > 0;
      for (const value of list.values) {
        const image = !value.blurb && images.get(value.value.trim());
        if (image) {
          value.blurb = image;
          value.modifyDate = new Date();
          changed = true;
        }
      }
      if (!list.source && req.body?.wikiUrl && fandomSource(wikiUrl)) {
        list.source = wikiUrl;
        list.sourceChecked = true; // the wiki just answered
        changed = true;
      }
      if (changed) await list.save();
      const freshList = await getList(list._id);
      if (freshList) res.json(freshList);
      else res.sendStatus(404);
    } else if (list) {
      let changed = local > 0;
      const tmdb = tmdbLookup(list.name, list.language);
      for (let value of list.values) {
        if (!value.blurb) {
          let blurbUrl;
          switch (req.params.type) {
            case "movies":
              blurbUrl = await tmdb.poster(value.value, "movie");
              break;
            case "tv":
              blurbUrl = await tmdb.poster(value.value, "tv");
              break;
            case "actors":
              blurbUrl = await tmdb.person(value.value);
              break;
            case "books":
              const author = list.name.indexOf("Written by ") === 0 ? list.name.substring(11) : "";
              const goodreadsAuthor = author ? await GoodReads.getAuthor(author) : "";
              blurbUrl = await GoodReads.getBook(value.value, goodreadsAuthor);
              break;
            case "musicvideos":
              const artist = list.name.substring(0, list.name.indexOf(" - ")).replace(/\s/, "+");
              blurbUrl = await YouTube.getMusicVideo(value.value, artist);
              break;
            case "wiki":
              blurbUrl = await Wikipedia.getImage(value.value);
              break;
            default:
              break;
          }
          if (blurbUrl) {
            value.blurb = blurbUrl;
            changed = true;
          }
        }
      }
      if (changed) {
        try {
          await list.save();
        } catch (error) {
          bot.notifyAdmin(`Error saving ${list.name} ${list._id}`);
          console.error(error);
        }
      }
      const freshList = await getList(new Types.ObjectId(req.params.id));
      if (freshList) res.json(freshList);
      else res.sendStatus(404);
    } else {
      res.sendStatus(404);
    }
  }
});

tenthingsListsRoute.get("/:id/report/:user", async (req: Request<{ id: string; user: string }>, res: Response) => {
  if (!res.locals.isAuthorized) res.sendStatus(401);
  else {
    const list = await List.findOne({ _id: req.params.id });
    if (!list) res.sendStatus(404);
    else {
      const user = await User.findOne({ _id: req.params.user });
      if (!user) res.sendStatus(400);
      else bot.notifyAdmins("Check: " + list.name + " reported by " + user.username);
    }
  }
});

tenthingsListsRoute.put("/:id", async (req: Request<{ id: string }>, res: Response) => {
  if (!res.locals.isAuthorized) res.sendStatus(401);
  else {
    const yesterday = moment().subtract(1, "days");
    const list = await List.findOne({ _id: req.params.id });
    if (!list) res.sendStatus(404);
    else if (refuseNewVideos(res, list.values, req.body.values)) return;
    else {
      const previousModifyDate = moment(list.modifyDate);
      list.values.filter(({ creator }) => !creator).forEach((value) => (value.creator = list.creator));

      const existingValuesById = new Map(list.values.map((v) => [String(v._id), v]));
      const now = new Date();
      (req.body.values || []).forEach((incoming: IListValue) => {
        const existing = existingValuesById.get(String(incoming._id));
        if (!existing) {
          incoming.date = incoming.date || now.toISOString();
          incoming.modifyDate = now;
        } else if (existing.value !== incoming.value || existing.blurb !== incoming.blurb) {
          incoming.modifyDate = now;
        }
      });

      dropTranslationFields(req.body);
      if (!(await acceptSource(req.body, list.source, res))) return;
      const previousName = list.name;
      const wasStarred = list.starred;
      Object.assign(list, req.body);
      list.name = normalizeListName(list.name, list.language);
      if (list.description) list.description = standardizeTerms(list.description);
      // Only a rename is checked, so lists that were already duplicates can still be edited.
      if (
        list.name.toLowerCase() !== previousName.toLowerCase() &&
        (await findDuplicate(list.name, list.language, list._id))
      ) {
        res.status(400).json(duplicateError(list.name));
        return;
      }
      if (list.values.length < MIN_LIST_VALUES) {
        res.status(400).json({ error: `A list must have at least ${MIN_LIST_VALUES} values.` });
        return;
      }
      if (list.values.some(({ value }) => !value?.trim())) {
        res.status(400).json({ error: "Answers cannot be blank." });
        return;
      }
      list.modifyDate = now;
      try {
        await list.validate();
        await list.save();
      } catch (error) {
        res.status(400).json({ error: error instanceof Error ? error.message : "Failed to save list." });
        return;
      }
      if (!wasStarred && list.starred) queueTranslation(list);
      const updatedList = await getList(new Types.ObjectId(req.params.id));
      if (!updatedList) res.sendStatus(404);
      else {
        if (previousModifyDate < yesterday && !res.locals.isAdmin) {
          bot.notifyAdmins(
            `<u>List Updated</u>\nUpdated by <i>${res.locals.user?.username}</i>\n${telegram.listMessage(updatedList)}`,
            curateListKeyboard(list),
          );
        }
        res.json(updatedList);
      }
    }
  }
});

tenthingsListsRoute.post("/", async (req: Request, res: Response) => {
  if (!res.locals.isAuthorized) res.sendStatus(401);
  else if ((req.body.list.values?.length ?? 0) < MIN_LIST_VALUES) {
    res.status(400).json({ error: `A list must have at least ${MIN_LIST_VALUES} values.` });
  } else if (req.body.list.values.some(({ value }: IListValue) => !value?.trim())) {
    res.status(400).json({ error: "Answers cannot be blank." });
  } else {
    const yesterday = moment().subtract(1, "days");
    const previousModifyDate = moment(req.body.list.modifyDate);
    req.body.list.modifyDate = new Date();
    req.body.list.name = normalizeListName(req.body.list.name ?? "", req.body.list.language);
    if (typeof req.body.list.description === "string")
      req.body.list.description = standardizeTerms(req.body.list.description);
    req.body.list.search = removeAllButLetters(req.body.list.name);
    const stored = req.body.list._id
      ? await List.findById(req.body.list._id).select("name source starred values._id values.blurb").lean()
      : null;
    if (refuseNewVideos(res, stored?.values ?? [], req.body.list.values)) return;
    dropTranslationFields(req.body.list);
    if (!(await acceptSource(req.body.list, stored?.source, res))) return;
    if (
      stored?.name.toLowerCase() !== req.body.list.name.toLowerCase() &&
      (await findDuplicate(req.body.list.name, req.body.list.language, req.body.list._id))
    ) {
      res.status(400).json(duplicateError(req.body.list.name));
      return;
    }
    // The editor never holds the List's votes, so the score is recomputed in Mongo after saving.
    delete req.body.list.score;
    req.body.list.values
      .filter(({ creator }: { creator: Types.ObjectId }) => !creator)
      .forEach((value: IListValue) => (value.creator = req.body.list.creator));

    const list = await List.findByIdAndUpdate(
      req.body.list._id ? req.body.list._id : new Types.ObjectId(),
      req.body.list,
      { returnDocument: "after", upsert: true },
    );
    if (list) await List.updateOne({ _id: list._id }, refreshScoreUpdate, pipelineUpdateOptions);
    if (list?.starred && !stored?.starred) queueTranslation(list);

    const updatedList = await getList(list._id);
    if (!updatedList) res.sendStatus(404);
    else if (!list) res.sendStatus(500);
    else {
      if (!req.body.list._id) {
        bot.notifyAdmins(`<u>List Created</u>\n${telegram.listMessage(updatedList)}`, curateListKeyboard(updatedList));
      } else if (previousModifyDate < yesterday && !res.locals.isAdmin) {
        bot.notifyAdmins(
          `<u>List Updated</u>\nUpdated by <i>${res.locals.user?.username}</i>\n${telegram.listMessage(updatedList)}`,
          curateListKeyboard(list),
        );
      }
      res.json(updatedList);
    }
  }
});

tenthingsListsRoute.post("/merge", async (req: Request, res: Response) => {
  if (!res.locals.isAdmin) res.sendStatus(401);
  else {
    const lists: Array<IList> = await List.find({ _id: { $in: req.body.lists } })
      .sort({ date: 1 })
      .lean();
    if (!every(lists, (list) => lists[0].language === list.language)) {
      res.sendStatus(400);
      return;
    }
    let mergedList: IList = lists[0];
    for (let i = 1; i < lists.length; i++) {
      mergedList = await mergeLists(mergedList, lists[i]);
    }
    await List.findOneAndUpdate({ _id: mergedList._id }, mergedList, { overwrite: true });
    await List.deleteMany({ _id: { $in: req.body.lists.filter((id: string) => id !== mergedList._id.toString()) } });
    const updatedList = await getList(mergedList._id);
    if (!updatedList) res.sendStatus(500);
    else {
      res.json(updatedList);
      bot.notifyAdmins(
        `<u>Lists Merged</u>\nUpdated by <i>${res.locals.user?.username}</i>\n${lists.reduce((result, list) => `${result} - ${parseSymbols(list.name)}\n`, "")}<b>→</b> ${telegram.listMessage(updatedList)}`,
        curateListKeyboard(updatedList),
      );
    }
  }
});

tenthingsListsRoute.delete("/:id", async (req: Request<{ id: string }>, res: Response) => {
  if (!res.locals.isAuthorized) res.sendStatus(401);
  else {
    const list = await List.findOne({ _id: req.params.id });
    if (list) {
      if (res.locals.isAdmin || res.locals.user?._id.equals(list.creator.toString())) {
        await List.findByIdAndDelete({ _id: req.params.id });
        bot.notifyAdmins(
          list.values
            .sort((a, b) => (a.value < b.value ? -1 : 1))
            .reduce(
              (message, item) => `${message}- ${item.value}\n`,
              `<b>${list.name}</b>\ndeleted by ${res.locals.user!.username}\n`,
            ),
        );
        res.sendStatus(200);
      } else {
        bot.notifyAdmins(
          `Unauthorized deletion (not an admin nor the creator):\n<b>${list.name}</b> by ${res.locals.user!.username} (${
            res.locals.user!._id
          })\nIf it persists -> Block them at https://belgocanadian.com/tenthings-admin`,
        );
        res.sendStatus(200);
      }
    }
  }
});

tenthingsListsRoute.post("/:id/values", async (req: Request<{ id: string }>, res: Response) => {
  if (!res.locals.isAuthorized) res.sendStatus(401);
  else {
    const list = await List.findOne({ _id: req.params.id });
    if (!list) res.sendStatus(404);
    else if (list.values.some(({ value }) => value === req.body.value)) res.sendStatus(400);
    else if (refuseNewVideos(res, [], [req.body])) return;
    else {
      const now = new Date();
      list.values.push({ ...req.body, creator: res.locals.user!._id, date: now.toISOString(), modifyDate: now });
      list.modifyDate = new Date();
      await list.save();
      const updatedList = await List.findOne({ _id: req.params.id }).lean({ virtuals: true });
      if (!updatedList) res.sendStatus(500);
      else {
        if (moment(list.modifyDate).diff(list.date, "days") > 1) {
          bot.notifyAdmins(`<u>Value added to "${updatedList.name}"</u>\n<b>${req.body.value}</b>`);
        }
        res.json(updatedList.values[updatedList.values.length - 1]);
      }
    }
  }
});

tenthingsListsRoute.put(
  "/:id/values/:valueId",
  async (req: Request<{ id: string; valueId: string }>, res: Response) => {
    if (!res.locals.isAuthorized) res.sendStatus(401);
    else {
      const list = await List.findOne({ _id: req.params.id });
      if (!list) res.sendStatus(404);
      else {
        const value = list.values.find(({ _id }) => _id!.toString() === req.params.valueId);
        if (!value) res.sendStatus(404);
        else if (value.creator !== res.locals.user?._id && !res.locals.isAdmin) res.sendStatus(401);
        else if (refuseNewVideos(res, [value], [{ ...req.body, _id: value._id, value: value.value }])) return;
        else {
          if (moment(list.modifyDate).diff(list.date, "days") > 1) {
            bot.notifyAdmins(
              `<u>Value changed in "${list.name}"</u>\n<b>${value.value}</b> -> <b>${req.body.value}</b>`,
            );
          }
          Object.assign(value, req.body);
          value.modifyDate = new Date();
          list.modifyDate = new Date();
          await list.save();
          const updatedList = await List.findOne({ _id: req.params.id }).lean({ virtuals: true });
          if (!updatedList) res.sendStatus(500);
          else res.json(updatedList.values.find(({ _id }) => _id!.toString() === req.params.valueId));
        }
      }
    }
  },
);

tenthingsListsRoute.delete(
  "/:id/values/:valueId",
  async (req: Request<{ id: string; valueId: string }>, res: Response) => {
    if (!res.locals.isAuthorized) res.sendStatus(401);
    else {
      const list = await List.findOne({ _id: req.params.id });
      if (!list) res.sendStatus(404);
      else {
        const value = list.values.find(({ _id }) => _id!.toString() === req.params.valueId);
        if (!value) res.sendStatus(404);
        else if (value.creator !== res.locals.user?._id && !res.locals.isAdmin) res.sendStatus(401);
        else if (list.values.length <= MIN_LIST_VALUES) {
          res.status(400).json({ error: `A list must have at least ${MIN_LIST_VALUES} values.` });
        } else {
          await List.findByIdAndUpdate(req.params.id, { $pull: { values: { _id: req.params.valueId } } }).exec();
          res.sendStatus(200);
        }
      }
    }
  },
);

// search and quality both filter via $or — combine rather than clobber if both are present at once.
const mergeOrClause = (params: Record<string, unknown>, orClauses: Record<string, unknown>[]) => {
  if (Array.isArray(params.$and)) {
    params.$and.push({ $or: orClauses });
  } else if (params.$or) {
    params.$and = [{ $or: params.$or }, { $or: orClauses }];
    delete params.$or;
  } else {
    params.$or = orClauses;
  }
};

const parseQuery = (query: { [key: string]: string }) => {
  return Object.keys(query).reduce<Record<string, unknown>>((params, key) => {
    switch (key) {
      case "search":
        if (query[key]) {
          mergeOrClause(params, [
            { $text: { $search: `"${query[key]}"` } },
            { name: { $regex: accentInsensitivePattern(query[key]), $options: "i" } },
          ]);
        }
        break;
      case "quality": {
        const states = query[key].split(",").filter(Boolean);
        const clauses: Record<string, unknown>[] = [];
        if (states.includes("high")) clauses.push({ highQuality: true });
        if (states.includes("low")) clauses.push({ lowQuality: true });
        if (states.includes("neutral")) clauses.push({ lowQuality: { $ne: true }, highQuality: { $ne: true } });
        if (clauses.length) mergeOrClause(params, clauses);
        break;
      }
      // Two-state flags: picking one state narrows, picking both (or neither) doesn't.
      case "starred":
      case "enabled": {
        const states = query[key].split(",").filter(Boolean);
        const on = key === "starred" ? "starred" : "enabled";
        const off = key === "starred" ? "unstarred" : "disabled";
        if (states.includes(on) !== states.includes(off)) {
          Object.assign(params, { [key]: states.includes(on) ? true : { $ne: true } });
        }
        break;
      }
      // Indexes into DIFFICULTIES / FREQUENCIES; "none" is a List without one set.
      case "difficulty":
      case "frequency": {
        const levels = query[key]
          .split(",")
          .filter(Boolean)
          .map((v) => (v === "none" ? null : Number(v)))
          .filter((v) => v === null || Number.isInteger(v));
        // Match by rounding: some older Lists hold a fractional difficulty such as 1.66.
        if (levels.length) {
          mergeOrClause(
            params,
            levels.map((v) => ({ [key]: v === null ? null : { $gte: v - 0.5, $lt: v + 0.5 } })),
          );
        }
        break;
      }
      case "name":
        Object.assign(params, { name: { $regex: accentInsensitivePattern(query[key]), $options: "i" } });
        break;
      case "creator":
        Object.assign(params, { creator: new Types.ObjectId(query[key]) });
        break;
      case "categories":
      case "language":
        const values = query[key].split(",");
        Object.assign(params, { [key]: { $in: values } });
        break;
      case "!categories":
      case "!language":
        const notValues = query[key].split(",");
        Object.assign(params, { [key.replace("!", "")]: { $nin: notValues } });
        break;
      default:
        break;
    }
    return params;
  }, {});
};
