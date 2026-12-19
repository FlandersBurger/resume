// GET /lists never returns an unbounded page: a request with no limit once loaded every List into memory.
const mockFind = jest.fn();
const mockAggregate = jest.fn();
const mockCount = jest.fn();
const mockRoundAggregate = jest.fn();
const chain = { limit: jest.fn(), skip: jest.fn(), sort: jest.fn(), populate: jest.fn(), lean: jest.fn() };

jest.mock("@models/index", () => ({
  List: { find: mockFind, aggregate: mockAggregate, countDocuments: mockCount },
  GameRound: { aggregate: mockRoundAggregate },
  User: {},
}));
jest.mock("@tenthings/translations/queue", () => ({ queueListTranslation: jest.fn() }));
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
  findDuplicate: jest.fn(),
  getList: jest.fn(),
  getRandomList: jest.fn(),
  invalidateListPool: jest.fn(),
  mergeLists: jest.fn(),
}));
jest.mock("@tenthings/providers/telegram/keyboards", () => ({ curateListKeyboard: jest.fn() }));
jest.mock("@tenthings/providers/telegram", () => ({ telegram: { listMessage: jest.fn() } }));

import express from "express";
import { AddressInfo } from "net";
import { Server } from "http";
import { tenthingsListsRoute, DEFAULT_PAGE_LIMIT, MAX_PAGE_LIMIT } from "@api/tenthings/lists";

let server: Server;
let base: string;

beforeAll((done) => {
  const app = express();
  app.use("/lists", tenthingsListsRoute);
  server = app.listen(0, () => {
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    done();
  });
});

afterAll((done) => {
  server.close(done);
});

beforeEach(() => {
  jest.clearAllMocks();
  chain.limit.mockReturnValue(chain);
  chain.skip.mockReturnValue(chain);
  chain.sort.mockReturnValue(chain);
  chain.populate.mockReturnValue(chain);
  chain.lean.mockResolvedValue([]);
  mockFind.mockReturnValue(chain);
  mockAggregate.mockResolvedValue([]);
  mockCount.mockResolvedValue(0);
  mockRoundAggregate.mockResolvedValue([]);
});

const get = async (query: string) => {
  const res = await fetch(`${base}/lists${query}`);
  expect(res.status).toBe(200);
};

describe("GET /lists page size", () => {
  it.each([
    ["no limit", "", DEFAULT_PAGE_LIMIT],
    ["limit=0", "?limit=0", DEFAULT_PAGE_LIMIT],
    ["a junk limit", "?limit=abc", DEFAULT_PAGE_LIMIT],
    ["a negative limit", "?limit=-5", DEFAULT_PAGE_LIMIT],
    ["a huge limit", "?limit=100000", MAX_PAGE_LIMIT],
    ["a normal limit", "?limit=10", 10],
  ])("caps the find for %s", async (_, query, expected) => {
    await get(query);
    expect(chain.limit).toHaveBeenCalledWith(expected);
  });

  it("skips whole pages of the capped size", async () => {
    await get("?limit=100000&page=3");
    expect(chain.skip).toHaveBeenCalledWith(MAX_PAGE_LIMIT * 2);
  });

  it("treats a junk page as the first page", async () => {
    await get("?page=-2");
    expect(chain.skip).toHaveBeenCalledWith(0);
  });

  it("caps a sort on a computed field", async () => {
    await get("?sort_by=quality");
    expect(mockAggregate.mock.calls[0][0]).toContainEqual({ $limit: DEFAULT_PAGE_LIMIT });
  });

  it("caps a random sample", async () => {
    await get("?sort_by=random&limit=100000");
    expect(mockAggregate.mock.calls[0][0]).toContainEqual({ $sample: { size: MAX_PAGE_LIMIT } });
  });
});
