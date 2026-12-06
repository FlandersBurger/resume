// Only the site owner can add YouTube videos to lists; admins and creators keep the ones already there.
import { Types } from "mongoose";

const mockQueue = jest.fn();
const mockFindOne = jest.fn();
const mockFindDuplicate = jest.fn();

jest.mock("@tenthings/translations/queue", () => ({ queueListTranslation: mockQueue }));
jest.mock("@models/index", () => ({ List: { findOne: mockFindOne }, GameRound: {}, User: {} }));
jest.mock("@root/connections/telegram", () => ({ __esModule: true, default: { notifyAdmins: jest.fn() } }));
jest.mock("@root/connections/goodreads", () => ({ __esModule: true, default: {} }));
jest.mock("@root/connections/moviedb", () => ({ tmdbLookup: jest.fn() }));
jest.mock("@root/connections/youtube", () => ({ __esModule: true, default: {} }));
jest.mock("@root/connections/wikipedia", () => ({ __esModule: true, default: {} }));
jest.mock("@root/connections/mediawiki", () => ({ __esModule: true, default: {} }));
jest.mock("@root/connections/claude", () => ({ isConfigured: () => false }));
jest.mock("@root/connections/link-check", () => ({ checkLink: jest.fn() }));
jest.mock("@root/connections/source-page", () => ({ readSource: jest.fn() }));
jest.mock("@tenthings/lists", () => ({
  findDuplicate: mockFindDuplicate,
  getList: jest.fn((id) => Promise.resolve({ _id: id })),
  getRandomList: jest.fn(),
  invalidateListPool: jest.fn(),
  mergeLists: jest.fn(),
}));
jest.mock("@tenthings/providers/telegram/keyboards", () => ({ curateListKeyboard: jest.fn() }));
jest.mock("@tenthings/providers/telegram", () => ({ telegram: { listMessage: jest.fn() } }));

import express from "express";
import { AddressInfo } from "net";
import { Server } from "http";
import { tenthingsListsRoute } from "@api/tenthings/lists";

let server: Server;
let base: string;
let owner = false;

beforeAll((done) => {
  const app = express();
  app.use(express.json());
  app.use((_, res, next) => {
    res.locals.isAuthorized = true;
    res.locals.isAdmin = true;
    res.locals.isOwner = owner;
    res.locals.user = { _id: new Types.ObjectId(), username: "someone" };
    next();
  });
  app.use("/lists", tenthingsListsRoute);
  server = app.listen(0, () => {
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    done();
  });
});

afterAll((done) => {
  server.close(done);
});

const VIDEO = "https://www.youtube.com/watch?v=abc";
const id = new Types.ObjectId();
const values = () =>
  Array.from({ length: 10 }, (_, i) => ({
    _id: new Types.ObjectId(),
    value: `Answer ${i}`,
    blurb: i === 0 ? VIDEO : "",
  }));
const stored = (vals = values()) => ({
  _id: id,
  name: "Songs",
  language: "EN",
  starred: false,
  date: new Date(),
  modifyDate: new Date(),
  values: vals,
  validate: jest.fn(),
  save: jest.fn(),
});

const send = (method: string, path: string, body: object) =>
  fetch(`${base}/lists/${id}${path}`, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
const json = (vals: { _id: Types.ObjectId; value: string; blurb: string }[]) =>
  vals.map((v) => ({ ...v, _id: String(v._id) }));

beforeEach(() => {
  jest.clearAllMocks();
  owner = false;
  mockQueue.mockResolvedValue({});
  mockFindDuplicate.mockResolvedValue(null);
});

it("refuses an admin who isn't the owner putting a video on an answer", async () => {
  const list = stored();
  mockFindOne.mockResolvedValue(list);
  const edited = json(list.values);
  edited[1].blurb = "https://youtu.be/new";

  const response = await send("PUT", "", { values: edited });

  expect(response.status).toBe(403);
  expect((await response.json()).error).toBe("Only the site owner can add YouTube videos (Answer 1).");
  expect(list.save).not.toHaveBeenCalled();
});

it("saves a list whose videos were already there", async () => {
  const list = stored();
  mockFindOne.mockResolvedValue(list);
  const edited = json(list.values);
  edited[1].value = "Renamed";

  const response = await send("PUT", "", { values: edited });

  expect(response.status).toBe(200);
  expect(list.save).toHaveBeenCalled();
});

it("lets the owner add a video", async () => {
  owner = true;
  const list = stored();
  mockFindOne.mockResolvedValue(list);
  const edited = json(list.values);
  edited[1].blurb = "https://youtu.be/new";

  expect((await send("PUT", "", { values: edited })).status).toBe(200);
  expect(list.save).toHaveBeenCalled();
});

it("refuses a new answer with a video", async () => {
  const list = stored();
  mockFindOne.mockResolvedValue(list);

  const response = await send("POST", "/values", { value: "New", blurb: VIDEO });

  expect(response.status).toBe(403);
  expect(list.save).not.toHaveBeenCalled();
});

it("refuses filling music videos from YouTube", async () => {
  const response = await send("POST", "/blurbs/musicvideos", {});

  expect(response.status).toBe(403);
  expect(mockFindOne).not.toHaveBeenCalled();
});
