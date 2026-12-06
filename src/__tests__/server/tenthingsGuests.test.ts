// Guests on the Ten Things web routes, against real Users on a throwaway MongoDB: who may sign in
// as a guest, from where, what a guest keeps, and what a guest may do once signed in.
const mockQueueGuess = jest.fn();
const mockDispatch = jest.fn();
const mockRedis = new Map<string, number>();
jest.mock("@root/db", () => {
  const mongoose = jest.requireActual("mongoose");
  return { __esModule: true, default: { master: mongoose.createConnection() } };
});
jest.mock("@root/queue", () => ({
  __esModule: true,
  default: {
    get: async (key: string) => (mockRedis.has(key) ? String(mockRedis.get(key)) : null),
    incr: async (key: string) => {
      mockRedis.set(key, (mockRedis.get(key) ?? 0) + 1);
      return mockRedis.get(key);
    },
    expire: async () => true,
    del: async (key: string) => mockRedis.delete(key),
  },
}));
jest.mock("@root/controllers/bots/tenthings/guesses", () => ({ queueGuess: mockQueueGuess }));
jest.mock("@tenthings/engine/queue", () => ({ dispatch: mockDispatch }));
jest.mock("@tenthings/players", () => ({ getPlayerName: (player: { username: string }) => player.username }));
jest.mock("@tenthings/providers/web/games", () => ({
  getWebGame: async () => ({ _id: "game1" }),
  toWebGameView: () => ({}),
}));
jest.mock("@tenthings/providers/web", () => ({
  convertWebUserToPlayer: async (_game: unknown, user: { _id: unknown; username: string }) => ({
    _id: `player-${user._id}`,
    username: user.username,
  }),
}));

import express from "express";
import bcrypt from "bcryptjs";
import { AddressInfo } from "net";
import { Server } from "http";
import db from "@root/db";
import { User } from "@models/index";
import auth from "@root/auth";
import guestCors from "@root/guestCors";
import { tenthingsWebBotRoute } from "@api/tenthings/web";
import { issueToken } from "@root/tokens";
import { MAX_FAILURES } from "@tenthings/providers/web/guests";
import { MEMORY_MONGO_TIMEOUT, openOnMemoryMongo } from "../helpers/memoryMongo";

const GUEST_SITE = "https://www.cosmicforce.dev";
const OTHER_SITE = "https://elsewhere.example";

let stop: () => Promise<void>;
let server: Server;
let base: string;
const nodeEnv = process.env.NODE_ENV;

beforeAll(async () => {
  process.env.SECRET = "test-secret";
  process.env.NODE_ENV = "production";
  ({ stop } = await openOnMemoryMongo(db.master));
  const app = express();
  app.use(express.json());
  app.use("/api/tenthings/web", guestCors);
  app.use(auth);
  app.use("/api/tenthings/web", tenthingsWebBotRoute);
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => {
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/tenthings/web`;
      resolve();
    });
  });
}, MEMORY_MONGO_TIMEOUT);

afterAll(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await stop?.();
  process.env.NODE_ENV = nodeEnv;
});

beforeEach(async () => {
  await User.deleteMany({});
  mockRedis.clear();
  mockQueueGuess.mockReset();
  mockDispatch.mockReset();
});

const signIn = (body: object, origin: string | null = GUEST_SITE) =>
  fetch(`${base}/guest`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(origin && { Origin: origin }) },
    body: JSON.stringify(body),
  });

const post = (path: string, token: string, origin: string | null = GUEST_SITE) =>
  fetch(`${base}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Auth": token, ...(origin && { Origin: origin }) },
    body: JSON.stringify({ answer: "Mars" }),
  });

describe("signing in as a guest", () => {
  it("creates a guest that keeps only its name, its secret's hash and timestamps", async () => {
    const res = await signIn({ name: "  Star   Gazer ", secret: "hunter22" });
    expect(res.status).toBe(200);
    expect(typeof (await res.json())).toBe("string");
    const stored = await User.collection.findOne({});
    expect(Object.keys(stored!).sort()).toEqual([
      "__v",
      "_id",
      "createdAt",
      "guest",
      "password",
      "updatedAt",
      "username",
    ]);
    expect(stored).toMatchObject({ username: "Star Gazer", guest: true });
    expect(await bcrypt.compare("hunter22", stored!.password)).toBe(true);
  });

  it("signs back in to the same guest from anywhere, whatever the name's case", async () => {
    await signIn({ name: "Comet", secret: "hunter22" });
    const again = await signIn({ name: "COMET", secret: "hunter22" });
    expect(again.status).toBe(200);
    const res = await post("/1/answer", await again.json());
    expect(res.status).toBe(200);
    expect(await User.countDocuments()).toBe(1);
  });

  it("refuses a wrong secret, then locks the name after too many", async () => {
    await signIn({ name: "Comet", secret: "hunter22" });
    for (let i = 1; i < MAX_FAILURES; i++)
      expect((await signIn({ name: "comet", secret: "wrong-one" })).status).toBe(401);
    expect((await signIn({ name: "comet", secret: "wrong-one" })).status).toBe(429);
    expect((await signIn({ name: "Comet", secret: "hunter22" })).status).toBe(429);
  });

  it("never hands out a registered User's name", async () => {
    await User.create({ username: "Laurent", uid: "firebase-uid" });
    expect((await signIn({ name: "laurent", secret: "hunter22" })).status).toBe(409);
  });

  it("refuses a banned guest", async () => {
    await signIn({ name: "Comet", secret: "hunter22" });
    await User.updateOne({ username: "Comet" }, { banned: true });
    expect((await signIn({ name: "Comet", secret: "hunter22" })).status).toBe(403);
  });

  it.each([
    ["a name too short", { name: "A", secret: "hunter22" }],
    ["a name with symbols", { name: "a.b/c", secret: "hunter22" }],
    ["a regex in the name", { name: ".*", secret: "hunter22" }],
    ["a secret too short", { name: "Comet", secret: "12345" }],
    ["no secret", { name: "Comet" }],
  ])("refuses %s", async (_, body) => {
    expect((await signIn(body)).status).toBe(400);
  });

  it.each([
    ["no Origin", null],
    ["an origin off the list", OTHER_SITE],
  ])("refuses a request with %s", async (_, origin) => {
    expect((await signIn({ name: "Comet", secret: "hunter22" }, origin)).status).toBe(403);
    expect(await User.countDocuments()).toBe(0);
  });
});

describe("CORS", () => {
  it("lets a guest origin in, exposing the renewed token", async () => {
    const res = await fetch(`${base}/1`, {
      method: "OPTIONS",
      headers: { Origin: GUEST_SITE, "Access-Control-Request-Method": "POST" },
    });
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe(GUEST_SITE);
    expect(res.headers.get("access-control-allow-headers")).toContain("X-Auth");
    expect(res.headers.get("access-control-expose-headers")).toBe("X-Auth-Renewed");
  });

  it("gives other origins no CORS headers", async () => {
    const res = await fetch(`${base}/1`, { headers: { Origin: OTHER_SITE } });
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("playing as a guest", () => {
  let token: string;
  beforeEach(async () => {
    token = await (await signIn({ name: "Comet", secret: "hunter22" })).json();
  });

  it("may guess, hint and skip from a guest origin", async () => {
    expect((await post("/1/answer", token)).status).toBe(200);
    expect(mockQueueGuess).toHaveBeenCalledWith(
      { _id: "game1" },
      expect.objectContaining({ username: "Comet" }),
      "Mars",
    );
    expect((await post("/1/hint", token)).status).toBe(200);
    expect((await post("/1/skip", token)).status).toBe(200);
    expect(mockDispatch.mock.calls.map(([action]) => action.type)).toEqual(["hint", "skip"]);
  });

  it.each([
    ["no Origin", null],
    ["an origin off the list", OTHER_SITE],
  ])("may not play with %s", async (_, origin) => {
    expect((await post("/1/answer", token, origin)).status).toBe(403);
    expect(mockQueueGuess).not.toHaveBeenCalled();
  });

  it("is a guest, never an authorized User", async () => {
    const locals: Record<string, unknown> = {};
    await auth({ headers: { "x-auth": token } } as never, { locals, setHeader: () => {} } as never, () => {});
    expect(locals).toMatchObject({ isGuest: true, isAuthorized: false, isAdmin: false });
  });
});

it("lets a registered User play from anywhere", async () => {
  const user = await User.create({ username: "Laurent", uid: "firebase-uid" });
  expect((await post("/1/answer", issueToken(user.id), null)).status).toBe(200);
});

it("refuses an anonymous player", async () => {
  const res = await fetch(`${base}/1/answer`, { method: "POST", headers: { Origin: GUEST_SITE } });
  expect(res.status).toBe(401);
});
