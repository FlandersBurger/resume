// List reviews against real models on a throwaway MongoDB: which Lists come up, what's queued, and closing them.
const mockVet = jest.fn();
const mockCheck = jest.fn();
jest.mock("@root/db", () => {
  const mongoose = jest.requireActual("mongoose");
  return { __esModule: true, default: { master: mongoose.createConnection() } };
});
jest.mock("@tenthings/providers/web", () => ({ web: {} }));
jest.mock("@tenthings/providers/telegram", () => ({ telegram: {} }));
jest.mock("@tenthings/providers/discord", () => ({ discord: {} }));
jest.mock("@root/queue", () => ({ __esModule: true, default: {} }));
jest.mock("@root/connections/claude", () => ({ isConfigured: () => true, vetList: mockVet, checkVet: mockCheck }));
jest.mock("@root/connections/link-check", () => ({ checkLink: async () => ({ ok: true }) }));
jest.mock("@root/connections/source-page", () => ({ readSource: jest.fn() }));

import express from "express";
import { AddressInfo } from "net";
import { Server } from "http";
import moment from "moment";
import { Types } from "mongoose";
import db from "@root/db";
import { List, ListReview } from "@models/index";
import { tenthingsReviewsRoute } from "@api/tenthings/reviews";
import { countDueLists, findDueLists, MAX_PENDING_REVIEWS, prepareReviews, runDailyReviews } from "@tenthings/reviews";
import { MEMORY_MONGO_TIMEOUT, openOnMemoryMongo } from "../helpers/memoryMongo";

let stop: () => Promise<void>;
let server: Server;
let base: string;
let admin = true;
let userId = "owner";

beforeAll(async () => {
  process.env.CLAUDE_OWNER_ID = "owner";
  ({ stop } = await openOnMemoryMongo(db.master));
  const app = express();
  app.use(express.json());
  app.use((_, res, next) => {
    res.locals.isAdmin = admin;
    res.locals.isAuthorized = true;
    res.locals.user = { _id: userId };
    next();
  });
  app.use("/reviews", tenthingsReviewsRoute);
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => {
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/reviews`;
      resolve();
    });
  });
}, MEMORY_MONGO_TIMEOUT);

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await stop?.();
});

// Only Date is faked: Mongo and fetch need the rest.
const REAL_TIMERS = [
  "hrtime",
  "nextTick",
  "performance",
  "queueMicrotask",
  "setImmediate",
  "clearImmediate",
  "setInterval",
  "clearInterval",
  "setTimeout",
  "clearTimeout",
] as const;

const item = (value: string, extra: object = {}) => ({ value, reason: "r", source: "", ...extra });
const suggestions = {
  add: [item("New one", { blurb: "" })],
  remove: [],
  fix: [],
  blurbs: [],
  name: null,
  description: null,
  source: null,
  categories: null,
  difficulty: null,
  frequency: null,
  note: "",
};

beforeEach(async () => {
  admin = true;
  userId = "owner";
  delete process.env.LIST_REVIEWS_PER_DAY;
  jest.spyOn(console, "error").mockImplementation(() => undefined);
  mockVet.mockReset().mockResolvedValue({ suggestions, cost: 0.02 });
  mockCheck.mockReset().mockResolvedValue({
    english: { name: "Soups", description: "" },
    checks: [{ key: "add:New one", english: "A soup", verdict: "agree", reason: "known" }],
    cost: 0.05,
  });
  // Outside every award window, so only the cadence counts.
  jest.useFakeTimers({ now: new Date("2026-06-15T12:00:00Z"), doNotFake: [...REAL_TIMERS] });
  await db.master.db!.dropDatabase();
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const ago = (n: number, unit: moment.unitOfTime.DurationConstructor) => moment().subtract(n, unit).toDate();
const addList = async (name: string, extra: object = {}) => {
  const list = new List({
    name,
    language: "EN",
    categories: ["food"],
    frequency: 0,
    modifyDate: ago(4, "months"),
    values: Array.from({ length: 10 }, (_, i) => ({ value: `Answer ${i}`, blurb: "" })),
    ...extra,
  });
  return list.save();
};
const names = async (limit = 10) => (await findDueLists(limit)).map(({ list }) => list.name);
const put = (id: unknown, status: string) =>
  fetch(`${base}/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status }),
  });

describe("which lists are due", () => {
  test("past their cadence, most played first", async () => {
    await addList("Quarterly", { plays: 5 });
    await addList("Yearly", { frequency: 1, modifyDate: ago(13, "months"), plays: 9 });
    await addList("Fresh quarterly", { modifyDate: ago(2, "months") });
    await addList("Fresh yearly", { frequency: 1 });
    await addList("Rarely", { frequency: 2, modifyDate: ago(5, "years") });
    await addList("Disabled", { enabled: false });
    await addList("Translation", { translationOf: new Types.ObjectId() });
    await addList("Just reviewed", { reviewedDate: ago(1, "months") });
    await addList("Reviewed long ago", { reviewedDate: ago(4, "months"), plays: 1 });
    expect(await names()).toEqual(["Yearly", "Quarterly", "Reviewed long ago"]);
    expect(await names(1)).toEqual(["Yearly"]);
    expect(await countDueLists()).toBe(3);
  });

  test("not while waiting for review, nor right after Claude couldn't vet them", async () => {
    const [waiting, failed, failedLongAgo] = await Promise.all(["Waiting", "Failed", "Retry"].map((n) => addList(n)));
    await ListReview.create({ list: waiting._id });
    await ListReview.create({ list: failed._id, status: "failed", date: ago(3, "days") });
    await ListReview.create({ list: failedLongAgo._id, status: "failed", date: ago(40, "days") });
    expect(await names()).toEqual(["Retry"]);
  });

  test("award lists first, once, right after the ceremony", async () => {
    jest.setSystemTime(new Date("2026-03-15T12:00:00Z"));
    await addList("Overdue", { plays: 100 });
    await addList("Best Picture", {
      categories: ["movies", "movies.awards"],
      frequency: 1,
      modifyDate: ago(1, "months"),
    });
    await addList("Winners 1990", { categories: ["movies.awards"], frequency: 3 });
    await addList("Best Actor", { categories: ["movies.awards"], frequency: 1, reviewedDate: ago(1, "days") });
    const due = await findDueLists(10);
    expect(due.map(({ list, reason }) => [list.name, reason])).toEqual([
      ["Best Picture", "Oscars"],
      ["Overdue", "Changes frequently"],
    ]);
  });
});

describe("preparing reviews", () => {
  test("a list the owner reads isn't checked again", async () => {
    await addList("Frites", { language: "FR" });
    await prepareReviews(3);
    expect(mockCheck).not.toHaveBeenCalled();
    const review = (await ListReview.findOne().lean())!;
    expect(review).toMatchObject({ status: "pending", reason: "Changes frequently", cost: 0.02, suggestions });
    expect(review.checks).toBeUndefined();
  });

  test("any other list gets English and a second opinion", async () => {
    await addList("Soto daerah", { language: "ID" });
    await prepareReviews(3);
    expect(mockCheck).toHaveBeenCalledWith(expect.objectContaining({ name: "Soto daerah" }), [
      { key: "add:New one", text: expect.stringContaining("New one") },
    ]);
    const review = (await ListReview.findOne().lean())!;
    expect(review.english).toEqual({ name: "Soups", description: "" });
    expect(review.checks).toHaveLength(1);
    expect(review.cost).toBeCloseTo(0.07);
  });

  test("without its second opinion, the review still waits, with nothing confirmed", async () => {
    mockCheck.mockRejectedValue(new Error("overloaded"));
    await addList("Soto daerah", { language: "ID" });
    await prepareReviews(1);
    expect(await ListReview.findOne().lean()).toMatchObject({
      status: "pending",
      checks: [],
      error: "No second opinion: overloaded",
    });
  });

  test("a list Claude can't vet is remembered, and the others go on", async () => {
    mockVet.mockRejectedValueOnce(new Error("declined"));
    await addList("A <b>", { plays: 2 });
    await addList("B", { plays: 1 });
    const message = await runDailyReviews();
    expect(await ListReview.countDocuments({ status: "failed" })).toBe(1);
    expect(message).toContain("- A &lt;b&gt;: couldn't be vetted (declined)");
    expect(message).toMatch(/>B<\/a> \(EN\): 1 to add/);
    expect(message).toContain("1 waiting for review");
  });

  test("three a day by default, and none once enough are waiting", async () => {
    for (let i = 0; i < 5; i++) await addList(`List ${i}`);
    await runDailyReviews();
    expect(mockVet).toHaveBeenCalledTimes(3);
    await ListReview.insertMany(
      Array.from({ length: MAX_PENDING_REVIEWS - 3 }, () => ({ list: new Types.ObjectId() })),
    );
    expect(await runDailyReviews()).toBeUndefined();
    expect(mockVet).toHaveBeenCalledTimes(3);
  });

  test("says nothing when there's nothing to review", async () => {
    expect(await runDailyReviews()).toBeUndefined();
  });
});

describe("the reviews API", () => {
  test("is for admins, and only the owner spends money", async () => {
    userId = "another admin";
    expect((await fetch(base)).status).toBe(200);
    expect((await fetch(`${base}/next`, { method: "POST" })).status).toBe(401);
    expect((await fetch(`${base}/${new Types.ObjectId()}/vet`, { method: "POST" })).status).toBe(401);
    expect(mockVet).not.toHaveBeenCalled();
    admin = false;
    expect((await fetch(base)).status).toBe(401);
  });

  test("lines suggestions up with the list as it is now, and drops reviews of deleted lists", async () => {
    const list = await addList("Frites");
    await prepareReviews(1);
    await ListReview.create({ list: new Types.ObjectId() });
    await List.updateOne({ _id: list._id }, { $push: { values: { value: "new one", blurb: "" } } });
    const { reviews, due } = await (await fetch(base)).json();
    expect(reviews).toHaveLength(1);
    expect(reviews[0].list.name).toBe("Frites");
    expect(reviews[0].suggestions.add).toEqual([]);
    expect(due).toBe(0);
    expect(await ListReview.countDocuments()).toBe(1);
  });

  test.each(["applied", "dismissed"])("%s: the list is fresh again without counting as edited", async (status) => {
    const list = await addList("Frites");
    const [{ review }] = await prepareReviews(1);
    expect((await put(review._id, status)).status).toBe(200);
    expect(await ListReview.findById(review._id).lean()).toMatchObject({ status, decidedDate: expect.any(Date) });
    const saved = (await List.findById(list._id).lean())!;
    expect(saved.modifyDate).toEqual(list.modifyDate);
    expect(await countDueLists()).toBe(0);
    expect((await put(review._id, status)).status).toBe(404);
    expect((await put("nonsense", status)).status).toBe(404);
    expect((await put(review._id, "pending")).status).toBe(400);
  });

  test("vetting again replaces the suggestions and adds up the cost", async () => {
    await addList("Soto daerah", { language: "ID" });
    const [{ review }] = await prepareReviews(1);
    mockCheck.mockRejectedValueOnce(new Error("overloaded"));
    const again = await fetch(`${base}/${review._id}/vet`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ instruction: "only idols" }),
    });
    const body = await again.json();
    expect(mockVet.mock.calls[1][2]).toMatch(/last edited in February 2026.* Search the web .* only idols$/);
    expect(body.checks).toEqual([]);
    expect(body.english).toBeUndefined();
    expect(body.cost).toBeCloseTo(0.09);
  });

  test("vets the next one on request", async () => {
    await addList("Frites");
    const next = () => fetch(`${base}/next`, { method: "POST" });
    expect((await (await next()).json()).list.name).toBe("Frites");
    expect((await next()).status).toBe(404);
  });
});
