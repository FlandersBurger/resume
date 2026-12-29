const store = new Map<string, number>();
const incr = jest.fn(async (key: string) => {
  const count = (store.get(key) ?? 0) + 1;
  store.set(key, count);
  return count;
});
const expire = jest.fn(async () => true);
jest.mock("@root/queue", () => ({ __esModule: true, default: { incr, expire } }));

const notifyAdmin = jest.fn();
jest.mock("@root/connections/telegram", () => ({ __esModule: true, default: { notifyAdmin } }));

const exists = jest.fn(async (): Promise<{ _id: string } | null> => null);
jest.mock("@models/index", () => ({ Player: { exists } }));

import { mayCreateGame, NEW_GAMES_PER_DAY } from "@tenthings/providers/telegram/newGameLimit";

describe("mayCreateGame", () => {
  beforeEach(() => {
    store.clear();
    jest.clearAllMocks();
    exists.mockResolvedValue(null);
  });

  it("lets an account start a few games a day, then turns it away", async () => {
    for (let i = 0; i < NEW_GAMES_PER_DAY; i++) expect(await mayCreateGame(42)).toBe(true);
    expect(await mayCreateGame(42)).toBe(false);
    expect(await mayCreateGame(42)).toBe(false);
  });

  it("lets accounts that have answered before start as many games as they like", async () => {
    exists.mockResolvedValue({ _id: "player" });
    for (let i = 0; i < NEW_GAMES_PER_DAY + 5; i++) expect(await mayCreateGame(42)).toBe(true);
    expect(exists).toHaveBeenCalledWith({ id: 42, answers: { $gt: 0 } });
    expect(notifyAdmin).not.toHaveBeenCalled();
  });

  it("only looks up past answers once an account is over the limit", async () => {
    for (let i = 0; i < NEW_GAMES_PER_DAY; i++) await mayCreateGame(42);
    expect(exists).not.toHaveBeenCalled();
  });

  it("counts each account separately", async () => {
    for (let i = 0; i <= NEW_GAMES_PER_DAY; i++) await mayCreateGame(42);
    expect(await mayCreateGame(43)).toBe(true);
  });

  it("starts the day's window on the first game only", async () => {
    await mayCreateGame(42);
    await mayCreateGame(42);
    expect(expire).toHaveBeenCalledTimes(1);
    expect(expire).toHaveBeenCalledWith("tenthings:newGames:42", 24 * 60 * 60);
  });

  it("tells the admin once, the first time an account goes over", async () => {
    for (let i = 0; i < NEW_GAMES_PER_DAY + 5; i++) await mayCreateGame(42);
    expect(notifyAdmin).toHaveBeenCalledTimes(1);
    expect(notifyAdmin).toHaveBeenCalledWith(expect.stringContaining("42"));
  });

  it("never limits the anonymous group admin, who stands in for many people", async () => {
    for (let i = 0; i < NEW_GAMES_PER_DAY + 5; i++) expect(await mayCreateGame(1087968824)).toBe(true);
    expect(incr).not.toHaveBeenCalled();
  });

  it("lets the game through when Redis is down", async () => {
    incr.mockRejectedValueOnce(new Error("connection refused"));
    jest.spyOn(console, "error").mockImplementation(() => {});
    expect(await mayCreateGame(42)).toBe(true);
  });
});
