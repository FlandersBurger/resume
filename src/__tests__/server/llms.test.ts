// /llms.txt and /llms/{page}.md, served from Uplink → Search & sharing.
import express from "express";
import { AddressInfo } from "net";
import { Server } from "http";
import { getUplinkJson } from "@root/uplink";
import { forgetUplinkAnswers } from "@root/uplinkSite";
import { llmsRoute, pagePathOf } from "@root/controllers/llms";

jest.mock("@root/uplink", () => ({ getUplinkJson: jest.fn() }));
const mockGet = getUplinkJson as jest.MockedFunction<typeof getUplinkJson>;

let server: Server;
let base: string;

beforeAll(async () => {
  const app = express();
  app.use(llmsRoute);
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => {
      base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      resolve();
    });
  });
});

afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

beforeEach(() => {
  mockGet.mockReset();
  forgetUplinkAnswers();
});

describe("pagePathOf", () => {
  it("maps each .md file to the page it describes", () => {
    expect(pagePathOf("/llms/home.md")).toBe("/home");
    expect(pagePathOf("/llms/index.md")).toBe("/");
    expect(pagePathOf("/llms/blog/first-post.md")).toBe("/blog/first-post");
  });

  it("refuses anything that isn't a plain page path", () => {
    for (const bad of [
      "/llms/home",
      "/llms/.md",
      "/llms/../secret.md",
      "/llms/Home.md",
      "/llms/a%2Fb.md",
      "/llms/a_b.md",
    ]) {
      expect(pagePathOf(bad)).toBeNull();
    }
  });
});

describe("/llms.txt", () => {
  it("serves Uplink's index as plain text", async () => {
    mockGet.mockResolvedValue({ data: "# Laurent Debacker\n" });
    const res = await fetch(`${base}/llms.txt`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/^text\/plain/);
    expect(await res.text()).toBe("# Laurent Debacker\n");
    expect(mockGet).toHaveBeenCalledWith("/api/v1/seo", { searchParams: { format: "llms" } });
  });

  it("is not found when AI tools are switched off in Uplink", async () => {
    mockGet.mockResolvedValue({ data: null });
    expect((await fetch(`${base}/llms.txt`)).status).toBe(404);
  });

  it("falls back to the hand-written file when Uplink can't answer", async () => {
    mockGet.mockRejectedValue(new Error("down"));
    const res = await fetch(`${base}/llms.txt`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("# Laurent Debacker");
  });
});

describe("/llms/{page}.md", () => {
  it("serves one page as markdown", async () => {
    mockGet.mockResolvedValue({ data: "# Home\n" });
    const res = await fetch(`${base}/llms/home.md`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toMatch(/^text\/markdown/);
    expect(await res.text()).toBe("# Home\n");
    expect(mockGet).toHaveBeenCalledWith("/api/v1/seo", { searchParams: { format: "page_md", path: "/home" } });
  });

  it("is not found for a page Uplink doesn't know, a bad path, or Uplink away", async () => {
    mockGet.mockResolvedValueOnce({ data: null });
    expect((await fetch(`${base}/llms/tenthings.md`)).status).toBe(404);
    expect((await fetch(`${base}/llms/home.txt`)).status).toBe(404);
    mockGet.mockRejectedValueOnce(new Error("down"));
    expect((await fetch(`${base}/llms/skills.md`)).status).toBe(404);
    expect(mockGet).toHaveBeenCalledTimes(2);
  });
});
