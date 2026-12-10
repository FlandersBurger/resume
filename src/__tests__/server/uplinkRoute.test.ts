// Uplink's site routes: the signed revalidate webhook, the uptime status and the studio page.
import express from "express";
import { AddressInfo } from "net";
import { Server } from "http";
import { uplinkRoute, uplinkSignature } from "@root/controllers/uplink";

let server: Server;
let base: string;
const realFetch = global.fetch;

beforeAll(async () => {
  const app = express();
  app.use(uplinkRoute);
  app.use(express.json());
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => {
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      resolve();
    });
  });
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  process.env.UPLINK_WEBHOOK_SECRET = "whsec_test";
});

const post = (body: string, headers: Record<string, string>) =>
  realFetch(`${base}/api/revalidate`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body,
  });

describe("POST /api/revalidate", () => {
  it("accepts a correctly signed delivery", async () => {
    const body = JSON.stringify({ event: "content.updated", tags: ["uplink:content"] });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const res = await post(body, {
      "x-uplink-timestamp": timestamp,
      "x-uplink-signature": "v1=" + uplinkSignature("whsec_test", timestamp, body),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ revalidated: 1, event: "content.updated" });
  });

  it("rejects a bad signature", async () => {
    const body = JSON.stringify({ tags: ["uplink"] });
    const timestamp = String(Math.floor(Date.now() / 1000));
    const res = await post(body, { "x-uplink-timestamp": timestamp, "x-uplink-signature": "v1=deadbeef" });
    expect(res.status).toBe(401);
  });

  it("rejects a stale timestamp", async () => {
    const body = JSON.stringify({ tags: ["uplink"] });
    const timestamp = String(Math.floor(Date.now() / 1000) - 3600);
    const res = await post(body, {
      "x-uplink-timestamp": timestamp,
      "x-uplink-signature": "v1=" + uplinkSignature("whsec_test", timestamp, body),
    });
    expect(res.status).toBe(401);
  });

  it("answers 503 without a secret", async () => {
    delete process.env.UPLINK_WEBHOOK_SECRET;
    const res = await post("{}", {});
    expect(res.status).toBe(503);
  });
});

describe("GET /api/uplink-status", () => {
  it("reports a missing key", async () => {
    const key = process.env.UPLINK_API_KEY;
    delete process.env.UPLINK_API_KEY;
    try {
      const res = await realFetch(`${base}/api/uplink-status`);
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ uplink: "failing", reason: "missing_key" });
    } finally {
      if (key) process.env.UPLINK_API_KEY = key;
    }
  });
});

describe("GET /uplink", () => {
  it("frames the studio and stays out of search", async () => {
    const res = await realFetch(`${base}/uplink`);
    expect(res.status).toBe(200);
    expect(res.headers.get("x-robots-tag")).toContain("noindex");
    expect(await res.text()).toContain('<iframe title="Uplink" src="https://www.uplinkcms.com"');
  });
});
