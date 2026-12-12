import { NextFunction, Request, Response, Router } from "express";
import mongoose, { Types } from "mongoose";

// Straight from the model files: the models index loads every Ten Things model and its connections
import KaraokeRoomModels, { IKaraokeEntry, IKaraokeRoom, IKaraokeSettings } from "@models/karaoke/room";
import KaraokeSongModels, { KARAOKE_SONG_STATUSES, KaraokeSongStatus } from "@models/karaoke/song";
import { publish } from "@root/queue";
import youtube from "@root/connections/youtube";
import {
  generateRoomCode,
  INTERLUDE_MAX_SECONDS,
  insertIndex,
  normalizeRoomCode,
  parseYouTubeId,
  PLAYED_AFTER_MS,
  queuedBy,
  roundRobin,
  SINGER_NAME_MAX,
} from "@utils/karaoke";

export const karaokeRoute = Router();

const KaraokeRoom = KaraokeRoomModels();
const KaraokeSong = KaraokeSongModels();

/** Redis topic for room state; server.ts relays it to the room's WebSocket subscribers. */
export const KARAOKE_ROOM_TOPIC = "karaoke_room";
/** Redis topic for a message to one guest, such as "your video wouldn't play". */
export const KARAOKE_NOTICE_TOPIC = "karaoke_notice";
export const karaokeChannel = (code: string) => `karaoke:${code}`;

const PLAYED_KEPT = 100;
const SAVE_ATTEMPTS = 5;

type RoomDoc = mongoose.HydratedDocument<IKaraokeRoom>;

class KaraokeError extends Error {
  constructor(
    public status: number,
    message: string,
    /** Sent along with the message, for the client to act on. */
    public details?: object,
  ) {
    super(message);
  }
}

/** Express 5 forwards rejections; this turns the expected ones into their status and message. */
const handle =
  (fn: (req: Request, res: Response) => Promise<void>) => async (req: Request, res: Response, next: NextFunction) => {
    try {
      await fn(req, res);
    } catch (error) {
      if (error instanceof KaraokeError) res.status(error.status).json({ message: error.message, ...error.details });
      else next(error);
    }
  };

const requireLogin = (res: Response) => {
  if (!res.locals.isAuthorized || !res.locals.user) throw new KaraokeError(401, "Log in to host a party.");
  return res.locals.user._id as Types.ObjectId;
};

const isOwner = (room: IKaraokeRoom, res: Response) =>
  !!res.locals.user && String(room.owner) === String(res.locals.user._id);

const readCode = (req: Request) => {
  const code = normalizeRoomCode(String(req.params.code ?? ""));
  if (!code) throw new KaraokeError(404, "No party with that code.");
  return code;
};

const readClientId = (value: unknown) => {
  if (typeof value !== "string" || !/^[A-Za-z0-9-]{8,64}$/.test(value))
    throw new KaraokeError(400, "Missing clientId.");
  return value;
};

const readSinger = (value: unknown) => {
  const singer = typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
  if (!singer) throw new KaraokeError(400, "Who's singing?");
  return singer.slice(0, SINGER_NAME_MAX);
};

const plain = (entry: IKaraokeEntry): IKaraokeEntry => ({
  _id: entry._id,
  videoId: entry.videoId,
  title: entry.title,
  singer: entry.singer,
  clientId: entry.clientId,
  addedAt: entry.addedAt,
});

/** The room as every device sees it. `now` lets clients correct for their clock when counting down. */
export const roomView = (room: IKaraokeRoom) => ({
  code: room.code,
  active: room.active,
  settings: room.settings,
  phase: room.phase,
  pausedPhase: room.pausedPhase ?? null,
  current: room.current ? plain(room.current) : null,
  interludeEndsAt: room.interludeEndsAt ?? null,
  startedAt: room.startedAt ?? null,
  pausedAt: room.pausedAt ?? null,
  queue: room.queue.map(plain),
  played: room.played.slice(-50).map((p) => ({ ...plain(p), playedAt: p.playedAt, skipped: p.skipped })),
  now: new Date(),
});

/** The queue with the song on now in front: its singer has had their turn this round. */
const lineup = (room: IKaraokeRoom) => [...(room.current ? [plain(room.current)] : []), ...room.queue.map(plain)];

// ---- State machine ----

/** Announce the next song, or go idle when there isn't one. */
const advance = (room: RoomDoc, now: Date) => {
  const next = room.queue.shift();
  room.current = next ? plain(next) : null;
  room.phase = next ? "interlude" : "idle";
  room.pausedPhase = undefined;
  room.interludeEndsAt = next ? new Date(now.getTime() + room.settings.interludeSeconds * 1000) : null;
  room.startedAt = null;
  room.pausedAt = null;
};

/** Move `current` to the played list; returns whether it counts as sung for the catalog. */
const finishCurrent = (room: RoomDoc, now: Date, skipped: boolean) => {
  const current = room.current;
  if (!current) return false;
  const wasPlaying = room.phase === "playing" || (room.phase === "paused" && room.pausedPhase === "playing");
  const until = room.phase === "paused" && room.pausedAt ? room.pausedAt : now;
  const elapsed = room.startedAt ? until.getTime() - room.startedAt.getTime() : 0;
  const sung = wasPlaying && (!skipped || elapsed >= PLAYED_AFTER_MS);
  room.played.push({ ...plain(current), playedAt: now, skipped });
  if (room.played.length > PLAYED_KEPT) room.played.splice(0, room.played.length - PLAYED_KEPT);
  return sung;
};

/**
 * Loads the active room, applies `change`, and saves; a concurrent save makes it reload and try
 * again. Then every device in the room gets the new state. `change` may return work to run once
 * the save has stuck (catalog updates), so a retry doesn't count anything twice.
 */
const mutateRoom = async (
  code: string,
  change: (room: RoomDoc, now: Date) => void | (() => Promise<unknown>) | Promise<void | (() => Promise<unknown>)>,
): Promise<RoomDoc> => {
  for (let attempt = 1; ; attempt++) {
    const room = await KaraokeRoom.findOne({ code, active: true });
    if (!room) throw new KaraokeError(404, "This party has ended.");
    const now = new Date();
    const after = await change(room, now);
    room.lastActivityAt = now;
    try {
      await room.save();
    } catch (error) {
      if (error instanceof mongoose.Error.VersionError && attempt < SAVE_ATTEMPTS) continue;
      throw error;
    }
    if (after) await after().catch((err) => console.error("Karaoke follow-up failed", err));
    await publish(KARAOKE_ROOM_TOPIC, roomView(room));
    return room;
  }
};

const send = (res: Response, room: IKaraokeRoom) => res.json({ ...roomView(room), isHost: isOwner(room, res) });

const markSung = (videoId: string, now: Date) => () =>
  KaraokeSong.updateOne({ videoId }, { $inc: { timesPlayed: 1 }, $set: { lastSungAt: now } });

// ---- YouTube ----

/**
 * The video's title from YouTube oEmbed, which also says whether it can play outside YouTube:
 * 401 when the owner turned embedding off, 404/400 for a missing or private video.
 */
export const fetchVideoTitle = async (videoId: string): Promise<string> => {
  const watch = `https://www.youtube.com/watch?v=${videoId}`;
  let response: globalThis.Response;
  try {
    response = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watch)}`, {
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw new KaraokeError(502, "Couldn't reach YouTube. Try again.");
  }
  if (response.status === 401 || response.status === 403) {
    // oEmbed won't even give the title then; it lets the guest search for another upload of the song
    const title = await youtube.getVideoTitle(videoId).catch(() => null);
    throw new KaraokeError(422, "That video can't be played outside YouTube. Try another version.", {
      reason: "notEmbeddable",
      title,
    });
  }
  if (!response.ok) throw new KaraokeError(422, "Couldn't find that video. Is it private?");
  const { title } = (await response.json()) as { title?: string };
  return (title || "Untitled").slice(0, 200);
};

// ---- Hosting ----

karaokeRoute.post(
  "/rooms",
  handle(async (_req, res) => {
    const owner = requireLogin(res);
    await KaraokeRoom.updateMany({ owner, active: true }, { $set: { active: false } });
    for (let attempt = 0; attempt < 10; attempt++) {
      try {
        const room = await KaraokeRoom.create({ code: generateRoomCode(), owner });
        send(res, room);
        return;
      } catch (error) {
        if ((error as { code?: number }).code !== 11000) throw error; // code taken; draw another
      }
    }
    throw new KaraokeError(503, "Couldn't find a free code. Try again.");
  }),
);

karaokeRoute.get(
  "/rooms/mine",
  handle(async (_req, res) => {
    const owner = requireLogin(res);
    const room = await KaraokeRoom.findOne({ owner, active: true });
    if (!room) throw new KaraokeError(404, "No party running.");
    send(res, room);
  }),
);

karaokeRoute.get(
  "/rooms/:code",
  handle(async (req, res) => {
    const room = await KaraokeRoom.findOne({ code: readCode(req), active: true });
    if (!room) throw new KaraokeError(404, "No party with that code.");
    send(res, room);
  }),
);

karaokeRoute.post(
  "/rooms/:code/close",
  handle(async (req, res) => {
    const code = readCode(req);
    const room = await mutateRoom(code, (room) => {
      if (!isOwner(room, res)) throw new KaraokeError(403, "Only the host can end the party.");
      room.active = false;
    });
    send(res, room);
  }),
);

const SETTINGS_RULES: { [K in keyof IKaraokeSettings]: (value: unknown) => IKaraokeSettings[K] | undefined } = {
  order: (v) => (v === "fifo" || v === "roundRobin" ? v : undefined),
  interludeSeconds: (v) =>
    typeof v === "number" && Number.isFinite(v)
      ? Math.min(INTERLUDE_MAX_SECONDS, Math.max(0, Math.round(v)))
      : undefined,
  tts: (v) => (typeof v === "boolean" ? v : undefined),
  guestsEditOwn: (v) => (typeof v === "boolean" ? v : undefined),
  guestsControlAll: (v) => (typeof v === "boolean" ? v : undefined),
  maxPerSinger: (v) =>
    typeof v === "number" && Number.isFinite(v) ? Math.min(20, Math.max(0, Math.round(v))) : undefined,
};

karaokeRoute.patch(
  "/rooms/:code/settings",
  handle(async (req, res) => {
    const room = await mutateRoom(readCode(req), (room) => {
      if (!isOwner(room, res)) throw new KaraokeError(403, "Only the host can change settings.");
      const wasOrder = room.settings.order;
      for (const key of Object.keys(SETTINGS_RULES) as (keyof IKaraokeSettings)[]) {
        const value = SETTINGS_RULES[key](req.body?.[key]);
        if (value !== undefined) (room.settings as unknown as Record<string, unknown>)[key] = value;
      }
      if (wasOrder !== "roundRobin" && room.settings.order === "roundRobin") {
        const ordered = roundRobin(lineup(room)).slice(room.current ? 1 : 0);
        room.queue.splice(0, room.queue.length, ...ordered);
      }
    });
    send(res, room);
  }),
);

// ---- Queue ----

karaokeRoute.post(
  "/rooms/:code/queue",
  handle(async (req, res) => {
    const code = readCode(req);
    const clientId = readClientId(req.body?.clientId);
    const singer = readSinger(req.body?.singer);
    const videoId = parseYouTubeId(String(req.body?.url ?? ""));
    if (!videoId) throw new KaraokeError(400, "That isn't a YouTube link.");
    const fetched = await fetchVideoTitle(videoId); // also turns away videos that can't be embedded
    const known = await KaraokeSong.findOne({ videoId }, { title: 1, status: 1 }).lean();
    const title = known?.status === "approved" ? known.title : fetched;

    const room = await mutateRoom(code, (room, now) => {
      const cap = room.settings.maxPerSinger;
      if (cap > 0 && !isOwner(room, res) && queuedBy(room.queue, clientId) >= cap)
        throw new KaraokeError(429, `You already have ${cap} song${cap === 1 ? "" : "s"} waiting.`);
      const entry = { _id: new Types.ObjectId(), videoId, title, singer, clientId, addedAt: now };
      const index = insertIndex(lineup(room), clientId, room.settings.order) - (room.current ? 1 : 0);
      room.queue.splice(index, 0, entry);
      if (room.phase === "idle") advance(room, now);
      return () =>
        KaraokeSong.updateOne(
          { videoId },
          // The title only on insert: the owner may have fixed it while vetting
          { $inc: { timesQueued: 1 }, $setOnInsert: { title, timesPlayed: 0, status: "new" } },
          { upsert: true },
        );
    });
    send(res, room);
  }),
);

/** Whether this request may remove or edit `entry`. */
const mayEdit = (room: IKaraokeRoom, res: Response, entry: IKaraokeEntry, clientId: unknown) =>
  isOwner(room, res) ||
  room.settings.guestsControlAll ||
  (room.settings.guestsEditOwn && typeof clientId === "string" && entry.clientId === clientId);

const findQueued = (room: RoomDoc, id: string) => {
  const index = room.queue.findIndex((entry) => String(entry._id) === id);
  if (index < 0) throw new KaraokeError(404, "That song isn't in the queue anymore.");
  return index;
};

karaokeRoute.delete(
  "/rooms/:code/queue/:id",
  handle(async (req, res) => {
    const room = await mutateRoom(readCode(req), (room) => {
      const index = findQueued(room, String(req.params.id));
      if (!mayEdit(room, res, room.queue[index], req.query.clientId))
        throw new KaraokeError(403, "You can't remove that song.");
      room.queue.splice(index, 1);
    });
    send(res, room);
  }),
);

karaokeRoute.patch(
  "/rooms/:code/queue/:id",
  handle(async (req, res) => {
    const room = await mutateRoom(readCode(req), (room) => {
      const index = findQueued(room, String(req.params.id));
      const entry = room.queue[index];
      if (req.body?.singer !== undefined) {
        if (!mayEdit(room, res, entry, req.body?.clientId)) throw new KaraokeError(403, "You can't edit that song.");
        entry.singer = readSinger(req.body.singer);
      }
      if (req.body?.position !== undefined) {
        if (!isOwner(room, res)) throw new KaraokeError(403, "Only the host can reorder the queue.");
        const position = Number(req.body.position);
        if (!Number.isInteger(position)) throw new KaraokeError(400, "Bad position.");
        const [moved] = room.queue.splice(index, 1).map(plain);
        room.queue.splice(Math.min(Math.max(position, 0), room.queue.length), 0, moved);
      }
    });
    send(res, room);
  }),
);

// ---- Playback ----

type Action = "start" | "ready" | "ended" | "error" | "skip" | "pause" | "resume";
const ACTIONS: Action[] = ["start", "ready", "ended", "error", "skip", "pause", "resume"];

karaokeRoute.post(
  "/rooms/:code/control",
  handle(async (req, res) => {
    const action = req.body?.action as Action;
    if (!ACTIONS.includes(action)) throw new KaraokeError(400, "Unknown action.");
    const entryId = req.body?.entryId ? String(req.body.entryId) : null;
    const clientId = req.body?.clientId;
    let notice: { clientId: string; message: string } | null = null;

    const room = await mutateRoom(readCode(req), (room, now) => {
      const host = isOwner(room, res);
      const current = room.current;
      // Actions about a song name it, so a second TV or a double tap can't skip the next one too
      const onCurrent = !!current && (!entryId || String(current._id) === entryId);
      const ownCurrent = !!current && typeof clientId === "string" && current.clientId === clientId;
      const forbid = () => {
        throw new KaraokeError(403, "Only the host can do that.");
      };

      switch (action) {
        case "start":
        case "ready":
          if (!(host || (action === "ready" && ownCurrent))) forbid();
          if (room.phase !== "interlude" || !onCurrent) return;
          room.phase = "playing";
          room.startedAt = now;
          room.interludeEndsAt = null;
          return;
        case "ended":
        case "error": {
          if (!host) forbid();
          if (!onCurrent || room.phase === "idle" || room.phase === "interlude") return;
          const sung = finishCurrent(room, now, action === "error");
          if (action === "error")
            notice = { clientId: current!.clientId, message: `"${current!.title}" wouldn't play, so it was skipped.` };
          advance(room, now);
          return sung ? markSung(current!.videoId, now) : undefined;
        }
        case "skip": {
          if (!(host || room.settings.guestsControlAll || (room.settings.guestsEditOwn && ownCurrent))) forbid();
          if (!onCurrent) return;
          const sung = finishCurrent(room, now, true);
          advance(room, now);
          return sung ? markSung(current!.videoId, now) : undefined;
        }
        case "pause":
          if (!(host || room.settings.guestsControlAll)) forbid();
          if (room.phase !== "playing" && room.phase !== "interlude") return;
          room.pausedPhase = room.phase;
          room.phase = "paused";
          room.pausedAt = now;
          return;
        case "resume":
          if (!(host || room.settings.guestsControlAll)) forbid();
          if (room.phase !== "paused") return;
          if (room.pausedPhase === "playing" && room.startedAt && room.pausedAt) {
            room.startedAt = new Date(room.startedAt.getTime() + now.getTime() - room.pausedAt.getTime());
            room.phase = "playing";
          } else {
            room.phase = "interlude";
            room.interludeEndsAt = new Date(now.getTime() + room.settings.interludeSeconds * 1000);
          }
          room.pausedPhase = undefined;
          room.pausedAt = null;
          return;
      }
    });
    if (notice) await publish(KARAOKE_NOTICE_TOPIC, { code: room.code, ...(notice as object) });
    send(res, room);
  }),
);

// ---- Catalog ----

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const titleFilter = (words: string[]) => ({
  $and: words.map((w) => ({ title: { $regex: escapeRegex(w), $options: "i" } })),
});

karaokeRoute.get(
  "/songs",
  handle(async (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
    const words = q.split(/\s+/).filter(Boolean);
    const filter = {
      status: { $ne: "hidden" as KaraokeSongStatus },
      ...(words.length ? titleFilter(words) : {}),
    };
    const songs = await KaraokeSong.find(filter, { videoId: 1, title: 1, timesPlayed: 1, timesQueued: 1, _id: 0 })
      .sort({ timesPlayed: -1, timesQueued: -1, views: -1 })
      .limit(20)
      .lean();
    res.json(songs);
  }),
);

// ---- Vetting (site owner only) ----

const VET_PAGE = 50;
const TITLE_MAX = 200;

const requireSiteOwner = (res: Response) => {
  if (!res.locals.isOwner) throw new KaraokeError(403, "Only the site owner can vet songs.");
};

const readStatus = (value: unknown): KaraokeSongStatus => {
  if (!KARAOKE_SONG_STATUSES.includes(value as KaraokeSongStatus)) throw new KaraokeError(400, "Unknown status.");
  return value as KaraokeSongStatus;
};

/** Songs saved before vetting existed have no status: they count as new. */
const statusFilter = (status: KaraokeSongStatus) =>
  status === "new" ? { status: { $nin: ["approved", "hidden"] as KaraokeSongStatus[] } } : { status };

karaokeRoute.get(
  "/admin/songs",
  handle(async (req, res) => {
    requireSiteOwner(res);
    const status = readStatus(req.query.status ?? "new");
    const q = typeof req.query.q === "string" ? req.query.q.trim().slice(0, 100) : "";
    const words = q.split(/\s+/).filter(Boolean);
    const skip = Math.max(0, Number(req.query.skip) || 0);
    const filter = { ...statusFilter(status), ...(words.length ? titleFilter(words) : {}) };
    const [songs, total, counts] = await Promise.all([
      KaraokeSong.find(filter, { _id: 0, __v: 0 })
        .sort({ timesQueued: -1, timesPlayed: -1, views: -1, _id: 1 })
        .skip(skip)
        .limit(VET_PAGE)
        .lean(),
      KaraokeSong.countDocuments(filter),
      Promise.all(KARAOKE_SONG_STATUSES.map((s) => KaraokeSong.countDocuments(statusFilter(s)))),
    ]);
    res.json({
      songs: songs.map((song) => ({ ...song, status: song.status ?? "new" })),
      total,
      counts: Object.fromEntries(KARAOKE_SONG_STATUSES.map((s, i) => [s, counts[i]])),
    });
  }),
);

karaokeRoute.patch(
  "/admin/songs/:videoId",
  handle(async (req, res) => {
    requireSiteOwner(res);
    const change: { title?: string; status?: KaraokeSongStatus } = {};
    if (req.body?.status !== undefined) change.status = readStatus(req.body.status);
    if (req.body?.title !== undefined) {
      const title = String(req.body.title).trim().replace(/\s+/g, " ").slice(0, TITLE_MAX);
      if (!title) throw new KaraokeError(400, "A song needs a title.");
      change.title = title;
    }
    const song = await KaraokeSong.findOneAndUpdate({ videoId: String(req.params.videoId) }, change, {
      returnDocument: "after",
      projection: { _id: 0, __v: 0 },
    }).lean();
    if (!song) throw new KaraokeError(404, "No such song.");
    res.json({ ...song, status: song.status ?? "new" });
  }),
);

/** Sets the status of many songs at once, like "Approve all on this page". */
karaokeRoute.post(
  "/admin/songs/status",
  handle(async (req, res) => {
    requireSiteOwner(res);
    const status = readStatus(req.body?.status);
    const ids = Array.isArray(req.body?.videoIds) ? req.body.videoIds.map(String).slice(0, VET_PAGE * 4) : [];
    const { modifiedCount } = await KaraokeSong.updateMany({ videoId: { $in: ids } }, { $set: { status } });
    res.json({ modified: modifiedCount });
  }),
);
