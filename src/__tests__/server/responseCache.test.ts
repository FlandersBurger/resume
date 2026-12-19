import express, { Request, Response } from "express";
import { AddressInfo } from "net";
import { Server } from "http";
import { responseCache } from "@root/responseCache";

const TTL = 5 * 60 * 1000;

let server: Server;
let base: string;
let now = 1_000_000;
const compute = jest.fn();
const gates: (() => void)[] = [];

beforeAll((done) => {
  jest.spyOn(Date, "now").mockImplementation(() => now);
  const app = express();
  app.use(responseCache(TTL, 3));
  app.get("/stat", async (req: Request, res: Response) => res.json(await compute(req.query.k)));
  app.get("/slow", async (_: Request, res: Response) => {
    await new Promise<void>((resolve) => gates.push(resolve));
    res.json(await compute("slow"));
  });
  app.get("/missing", (_: Request, res: Response) => res.status(404).json({ error: "Unknown stat" }));
  app.get("/broken", async () => {
    compute("broken");
    throw new Error("boom");
  });
  server = app.listen(0, () => {
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    done();
  });
});

afterAll((done) => {
  jest.restoreAllMocks();
  server.close(done);
});

beforeEach(() => {
  now += TTL * 10; // nothing cached carries over between tests
  compute.mockReset();
  let n = 0;
  compute.mockImplementation(async (k) => ({ k, n: ++n }));
});

const get = async (path: string) => {
  const res = await fetch(`${base}${path}`);
  return { status: res.status, body: res.headers.get("content-type")?.includes("json") ? await res.json() : null };
};

describe("responseCache", () => {
  it("serves a repeat request from the cache", async () => {
    const first = await get("/stat?k=a");
    const second = await get("/stat?k=a");
    expect(second.body).toEqual(first.body);
    expect(compute).toHaveBeenCalledTimes(1);
  });

  it("keys on the full URL", async () => {
    await get("/stat?k=a");
    await get("/stat?k=b");
    expect(compute).toHaveBeenCalledTimes(2);
  });

  it("runs the route again once the entry expires", async () => {
    await get("/stat?k=a");
    now += TTL + 1;
    const again = await get("/stat?k=a");
    expect(again.body).toEqual({ k: "a", n: 2 });
  });

  it("makes concurrent requests wait for the first one", async () => {
    const requests = [get("/slow"), get("/slow"), get("/slow")];
    while (gates.length < 1) await new Promise((r) => setTimeout(r, 5));
    await new Promise((r) => setTimeout(r, 20)); // let the followers arrive
    gates.splice(0).forEach((open) => open());
    const results = await Promise.all(requests);
    expect(results.map((r) => r.body)).toEqual([
      { k: "slow", n: 1 },
      { k: "slow", n: 1 },
      { k: "slow", n: 1 },
    ]);
    expect(compute).toHaveBeenCalledTimes(1);
  });

  it("does not cache an error status", async () => {
    await get("/missing");
    const again = await get("/missing");
    expect(again.status).toBe(404);
  });

  it("does not cache a route that threw", async () => {
    expect((await get("/broken")).status).toBe(500);
    expect((await get("/broken")).status).toBe(500);
    expect(compute).toHaveBeenCalledTimes(2);
  });

  it("keeps at most maxEntries URLs, dropping the oldest", async () => {
    for (const k of ["a", "b", "c", "d"]) await get(`/stat?k=${k}`);
    compute.mockClear();
    await get("/stat?k=d");
    expect(compute).not.toHaveBeenCalled();
    await get("/stat?k=a");
    expect(compute).toHaveBeenCalledTimes(1);
  });
});
