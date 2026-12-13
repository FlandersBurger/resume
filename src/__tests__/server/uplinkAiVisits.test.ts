// AI visits: page fetches by AI tools are reported to Uplink after the response; nothing else is.
import express from "express";
import { AddressInfo } from "net";
import { Server } from "http";
import { isReportedPath, uplinkAiVisits } from "@root/uplinkAiVisits";

let server: Server;
let base: string;
const realFetch = global.fetch;
const fetchMock = jest.fn();

beforeAll(async () => {
  const app = express();
  app.use(uplinkAiVisits);
  app.use((_req, res) => res.send("ok"));
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => {
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      resolve();
    });
  });
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  process.env.UPLINK_API_KEY = "upl_test";
  process.env.UPLINK_HOST = "https://uplink.test/";
  fetchMock.mockReset().mockResolvedValue(new Response(null, { status: 202 }));
  global.fetch = fetchMock as unknown as typeof fetch;
});

afterEach(() => {
  global.fetch = realFetch;
  delete process.env.UPLINK_HOST;
});

const visit = async (path: string, userAgent: string) => {
  const res = await realFetch(`${base}${path}`, { headers: { "user-agent": userAgent } });
  await res.text();
  await new Promise((resolve) => setTimeout(resolve, 20));
};

const CLAUDE =
  "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)";

describe("uplinkAiVisits", () => {
  it("reports an AI tool's page fetch with its path and user agent only", async () => {
    await visit("/tenthings?secret=1", CLAUDE);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://uplink.test/api/v1/ai-visits");
    expect(init.headers.Authorization).toBe("Bearer upl_test");
    expect(JSON.parse(init.body)).toEqual({ path: "/tenthings", user_agent: CLAUDE });
  });

  it("ignores people", async () => {
    await visit("/tenthings", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does nothing without the site's key", async () => {
    delete process.env.UPLINK_API_KEY;
    await visit("/", CLAUDE);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("swallows Uplink being down", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    await visit("/", CLAUDE);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("isReportedPath", () => {
  it.each(["/", "/tenthings", "/robots.txt", "/llms.txt", "/sitemap.xml", "/llms/index.md"])("reports %s", (path) =>
    expect(isReportedPath(path)).toBe(true),
  );
  it.each(["/api/users", "/bots/tenthings", "/uplink", "/assets/index.js", "/favicon.ico", "/llms/x.txt"])(
    "skips %s",
    (path) => expect(isReportedPath(path)).toBe(false),
  );
});
