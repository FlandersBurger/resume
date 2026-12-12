// The Karaoke API against real models on a throwaway MongoDB. YouTube oEmbed is faked.
jest.mock("@root/db", () => {
  const mongoose = jest.requireActual("mongoose");
  return { __esModule: true, default: { master: mongoose.createConnection() } };
});
jest.mock("@root/connections/youtube", () => ({
  __esModule: true,
  default: { getVideoTitle: jest.fn(async () => "Nena - 99 Luftballons (Karaoke Version)") },
}));
jest.mock("@root/queue", () => ({ __esModule: true, default: {}, publish: jest.fn(async () => {}) }));

import express from "express";
import { AddressInfo } from "net";
import { Server } from "http";
import { Types } from "mongoose";
import db from "@root/db";
import { publish } from "@root/queue";
import KaraokeRoomModels from "@models/karaoke/room";
import KaraokeSongModels from "@models/karaoke/song";

const KaraokeRoom = KaraokeRoomModels();
const KaraokeSong = KaraokeSongModels();
import { karaokeRoute } from "@api/karaoke";
import { MEMORY_MONGO_TIMEOUT, openOnMemoryMongo } from "../helpers/memoryMongo";

const HOST = new Types.ObjectId();
const OTHER = new Types.ObjectId();
let signedIn: Types.ObjectId | null = HOST;
let siteOwner = false;

let stop: () => Promise<void>;
let server: Server;
let base: string;
const realFetch = global.fetch;
/** oEmbed answers by video id: a title, or an HTTP status. */
let oembed: Record<string, string | number> = {};

beforeAll(async () => {
  ({ stop } = await openOnMemoryMongo(db.master));
  await KaraokeRoom.init();
  await KaraokeSong.init();
  const app = express();
  app.use(express.json());
  app.use((_, res, next) => {
    res.locals.isAuthorized = !!signedIn;
    res.locals.user = signedIn ? { _id: signedIn } : undefined;
    res.locals.isOwner = siteOwner;
    next();
  });
  app.use("/api/karaoke", karaokeRoute);
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => {
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/karaoke`;
      resolve();
    });
  });
  jest.spyOn(global, "fetch").mockImplementation(async (input, init) => {
    const url = String(input);
    if (!url.startsWith("https://www.youtube.com/oembed")) return realFetch(input, init);
    const id = decodeURIComponent(url).match(/v=([\w-]{11})/)![1];
    const answer = oembed[id] ?? 404;
    return typeof answer === "number"
      ? new Response("", { status: answer })
      : new Response(JSON.stringify({ title: answer }), { status: 200 });
  });
}, MEMORY_MONGO_TIMEOUT);

afterAll(async () => {
  jest.restoreAllMocks();
  await new Promise((resolve) => server.close(resolve));
  await stop?.();
});

beforeEach(async () => {
  signedIn = HOST;
  siteOwner = false;
  oembed = { aaaaaaaaaaa: "Song A", bbbbbbbbbbb: "Song B", ccccccccccc: "Song C", nnnnnnnnnnn: 401 };
  (publish as jest.Mock).mockClear();
  await KaraokeRoom.deleteMany({});
  await KaraokeSong.deleteMany({});
});

const call = async (method: string, path: string, body?: object) => {
  const res = await realFetch(`${base}${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
};

const ANN = "client-ann-0001";
const BOB = "client-bob-0001";

const newRoom = async () => (await call("POST", "/rooms")).body.code as string;
const add = (code: string, video: string, clientId = ANN, singer = "Ann") =>
  call("POST", `/rooms/${code}/queue`, { url: `https://youtu.be/${video}`, clientId, singer });

describe("hosting", () => {
  it("needs a login", async () => {
    signedIn = null;
    expect((await call("POST", "/rooms")).status).toBe(401);
  });

  it("keeps one active party per host, resumable from any device", async () => {
    const first = await newRoom();
    expect((await call("GET", "/rooms/mine")).body.code).toBe(first);
    const second = await newRoom();
    expect(second).not.toBe(first);
    expect((await call("GET", "/rooms/mine")).body.code).toBe(second);
    expect((await call("GET", `/rooms/${first}`)).status).toBe(404);
  });

  it("tells the owner they're the host, and nobody else", async () => {
    const code = await newRoom();
    expect((await call("GET", `/rooms/${code}`)).body.isHost).toBe(true);
    signedIn = OTHER;
    expect((await call("GET", `/rooms/${code}`)).body.isHost).toBe(false);
    signedIn = null;
    expect((await call("GET", `/rooms/${code.toLowerCase()}`)).body.isHost).toBe(false);
  });
});

describe("adding songs", () => {
  it("announces the first song straight away and records it in the catalog", async () => {
    const code = await newRoom();
    signedIn = null;
    const { status, body } = await add(code, "aaaaaaaaaaa");
    expect(status).toBe(200);
    expect(body.phase).toBe("interlude");
    expect(body.current).toMatchObject({ videoId: "aaaaaaaaaaa", title: "Song A", singer: "Ann" });
    expect(body.queue).toHaveLength(0);
    expect(publish).toHaveBeenCalledWith("karaoke_room", expect.objectContaining({ code }));
    expect(await KaraokeSong.findOne({ videoId: "aaaaaaaaaaa" }).lean()).toMatchObject({
      title: "Song A",
      timesQueued: 1,
      timesPlayed: 0,
    });
  });

  it("turns away videos YouTube won't play elsewhere, and non-links", async () => {
    const code = await newRoom();
    const blocked = await add(code, "nnnnnnnnnnn");
    expect(blocked.status).toBe(422);
    // With the title from the Data API, since oEmbed won't give it, so the guest can look for another upload
    expect(blocked.body).toMatchObject({ reason: "notEmbeddable", title: "Nena - 99 Luftballons (Karaoke Version)" });
    expect((await add(code, "zzzzzzzzzzz")).status).toBe(422);
    const notLink = await call("POST", `/rooms/${code}/queue`, {
      url: "bohemian rhapsody",
      clientId: ANN,
      singer: "Ann",
    });
    expect(notLink.status).toBe(400);
  });

  it("takes turns under round-robin", async () => {
    const code = await newRoom();
    await call("PATCH", `/rooms/${code}/settings`, { order: "roundRobin" });
    await add(code, "aaaaaaaaaaa"); // becomes current
    await add(code, "bbbbbbbbbbb");
    await add(code, "ccccccccccc");
    const { body } = await add(code, "aaaaaaaaaaa", BOB, "Bob");
    expect(body.queue.map((e: { singer: string }) => e.singer)).toEqual(["Bob", "Ann", "Ann"]);
  });

  it("caps songs waiting per guest when the host sets a limit", async () => {
    const code = await newRoom();
    await call("PATCH", `/rooms/${code}/settings`, { maxPerSinger: 1 });
    signedIn = null;
    await add(code, "aaaaaaaaaaa"); // current, not waiting
    expect((await add(code, "bbbbbbbbbbb")).status).toBe(200);
    expect((await add(code, "ccccccccccc")).status).toBe(429);
    expect((await add(code, "ccccccccccc", BOB, "Bob")).status).toBe(200);
  });
});

describe("permissions", () => {
  it("lets guests remove their own songs but not others'", async () => {
    const code = await newRoom();
    signedIn = null;
    await add(code, "aaaaaaaaaaa");
    const { body } = await add(code, "bbbbbbbbbbb");
    const id = body.queue[0]._id;
    expect((await call("DELETE", `/rooms/${code}/queue/${id}?clientId=${BOB}`)).status).toBe(403);
    expect((await call("DELETE", `/rooms/${code}/queue/${id}?clientId=${ANN}`)).status).toBe(200);
  });

  it("only lets the host change settings and reorder", async () => {
    const code = await newRoom();
    await add(code, "aaaaaaaaaaa");
    await add(code, "bbbbbbbbbbb");
    const { body } = await add(code, "ccccccccccc", BOB, "Bob");
    signedIn = null;
    expect((await call("PATCH", `/rooms/${code}/settings`, { tts: true })).status).toBe(403);
    const move = { clientId: BOB, position: 0 };
    expect((await call("PATCH", `/rooms/${code}/queue/${body.queue[1]._id}`, move)).status).toBe(403);
    signedIn = HOST;
    const moved = await call("PATCH", `/rooms/${code}/queue/${body.queue[1]._id}`, move);
    expect(moved.body.queue.map((e: { singer: string }) => e.singer)).toEqual(["Bob", "Ann"]);
  });

  it("lets guests skip anyone only when the host allows it", async () => {
    const code = await newRoom();
    await add(code, "aaaaaaaaaaa", BOB, "Bob");
    signedIn = null;
    expect((await call("POST", `/rooms/${code}/control`, { action: "skip", clientId: ANN })).status).toBe(403);
    signedIn = HOST;
    await call("PATCH", `/rooms/${code}/settings`, { guestsControlAll: true });
    signedIn = null;
    const { body } = await call("POST", `/rooms/${code}/control`, { action: "skip", clientId: ANN });
    expect(body.phase).toBe("idle");
    expect(body.played[0]).toMatchObject({ singer: "Bob", skipped: true });
  });
});

describe("playback", () => {
  it("runs interlude, song, next interlude, and counts a finished song as sung", async () => {
    const code = await newRoom();
    const first = (await add(code, "aaaaaaaaaaa")).body.current._id;
    await add(code, "bbbbbbbbbbb", BOB, "Bob");

    // Only the singer who's up (or the host) can say they're ready
    signedIn = null;
    expect(
      (await call("POST", `/rooms/${code}/control`, { action: "ready", clientId: BOB, entryId: first })).status,
    ).toBe(403);
    let { body } = await call("POST", `/rooms/${code}/control`, { action: "ready", clientId: ANN, entryId: first });
    expect(body.phase).toBe("playing");

    signedIn = HOST;
    ({ body } = await call("POST", `/rooms/${code}/control`, { action: "ended", entryId: first }));
    expect(body.phase).toBe("interlude");
    expect(body.current.singer).toBe("Bob");
    expect((await KaraokeSong.findOne({ videoId: "aaaaaaaaaaa" }).lean())!.timesPlayed).toBe(1);

    // A second TV reporting the same ending does nothing
    ({ body } = await call("POST", `/rooms/${code}/control`, { action: "ended", entryId: first }));
    expect(body.current.singer).toBe("Bob");
  });

  it("doesn't count a song skipped early as sung, and tells the singer when one won't play", async () => {
    const code = await newRoom();
    const id = (await add(code, "aaaaaaaaaaa")).body.current._id;
    await call("POST", `/rooms/${code}/control`, { action: "start", entryId: id });
    const { body } = await call("POST", `/rooms/${code}/control`, { action: "error", entryId: id });
    expect(body.phase).toBe("idle");
    expect((await KaraokeSong.findOne({ videoId: "aaaaaaaaaaa" }).lean())!.timesPlayed).toBe(0);
    expect(publish).toHaveBeenCalledWith("karaoke_notice", expect.objectContaining({ code, clientId: ANN }));
  });

  it("pauses and resumes, shifting the start so a reloaded TV seeks to the right spot", async () => {
    const code = await newRoom();
    const id = (await add(code, "aaaaaaaaaaa")).body.current._id;
    const started = (await call("POST", `/rooms/${code}/control`, { action: "start", entryId: id })).body.startedAt;
    expect((await call("POST", `/rooms/${code}/control`, { action: "pause" })).body).toMatchObject({
      phase: "paused",
      pausedPhase: "playing",
    });
    await new Promise((r) => setTimeout(r, 50));
    const { body } = await call("POST", `/rooms/${code}/control`, { action: "resume" });
    expect(body.phase).toBe("playing");
    expect(Date.parse(body.startedAt)).toBeGreaterThan(Date.parse(started));
  });
});

describe("catalog search", () => {
  it("matches every word of the title, most sung first", async () => {
    await KaraokeSong.create([
      { videoId: "aaaaaaaaaaa", title: "Queen - Bohemian Rhapsody (Karaoke)", timesPlayed: 2 },
      { videoId: "bbbbbbbbbbb", title: "Queen - Don't Stop Me Now (Karaoke)", timesPlayed: 9 },
      { videoId: "ccccccccccc", title: "ABBA - Dancing Queen", timesPlayed: 1 },
    ]);
    const { body } = await call("GET", "/songs?q=queen karaoke");
    expect(body.map((s: { videoId: string }) => s.videoId)).toEqual(["bbbbbbbbbbb", "aaaaaaaaaaa"]);
    expect((await call("GET", "/songs?q=(")).status).toBe(200);
  });
});

describe("catalog vetting", () => {
  const seed = () =>
    KaraokeSong.collection.insertMany([
      // Saved before vetting existed: no status
      { videoId: "aaaaaaaaaaa", title: "Song A (Karaoke)", timesQueued: 5, timesPlayed: 0 },
      { videoId: "bbbbbbbbbbb", title: "Song B", timesQueued: 1, timesPlayed: 0, status: "approved" },
      { videoId: "ccccccccccc", title: "Song C", timesQueued: 9, timesPlayed: 0, status: "hidden" },
    ]);

  it("is for the site owner only", async () => {
    expect((await call("GET", "/admin/songs")).status).toBe(403);
    expect((await call("PATCH", "/admin/songs/aaaaaaaaaaa", { status: "approved" })).status).toBe(403);
    expect((await call("POST", "/admin/songs/status", { videoIds: [], status: "approved" })).status).toBe(403);
  });

  it("lists songs by status, songs without one as new, with the counts", async () => {
    siteOwner = true;
    await seed();
    const { body } = await call("GET", "/admin/songs?status=new");
    expect(body.songs.map((s: { videoId: string; status: string }) => [s.videoId, s.status])).toEqual([
      ["aaaaaaaaaaa", "new"],
    ]);
    expect(body.counts).toEqual({ new: 1, approved: 1, hidden: 1 });
    expect((await call("GET", "/admin/songs?status=bogus")).status).toBe(400);
  });

  it("keeps hidden songs out of guests' search", async () => {
    await seed();
    const { body } = await call("GET", "/songs");
    expect(body.map((s: { videoId: string }) => s.videoId).sort()).toEqual(["aaaaaaaaaaa", "bbbbbbbbbbb"]);
  });

  it("queues an approved song under its vetted title, and never overwrites it", async () => {
    siteOwner = true;
    await seed();
    const fixed = await call("PATCH", "/admin/songs/aaaaaaaaaaa", { title: "  Artist -  Song A ", status: "approved" });
    expect(fixed.body).toMatchObject({ title: "Artist - Song A", status: "approved" });

    const code = await newRoom();
    const { body } = await add(code, "aaaaaaaaaaa");
    expect(body.current.title).toBe("Artist - Song A");
    expect(await KaraokeSong.findOne({ videoId: "aaaaaaaaaaa" }).lean()).toMatchObject({
      title: "Artist - Song A",
      timesQueued: 6,
    });
  });

  it("approves many at once", async () => {
    siteOwner = true;
    await seed();
    const { body } = await call("POST", "/admin/songs/status", {
      videoIds: ["aaaaaaaaaaa", "ccccccccccc"],
      status: "approved",
    });
    expect(body.modified).toBe(2);
    expect((await call("GET", "/admin/songs?status=approved")).body.counts).toEqual({ new: 0, approved: 3, hidden: 0 });
  });

  it("refuses a blank title", async () => {
    siteOwner = true;
    await seed();
    expect((await call("PATCH", "/admin/songs/aaaaaaaaaaa", { title: "  " })).status).toBe(400);
    expect((await call("PATCH", "/admin/songs/zzzzzzzzzzz", { status: "hidden" })).status).toBe(404);
  });
});
