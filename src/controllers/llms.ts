import { Router, Request, Response } from "express";
import fs from "fs";
import path from "path";
import { readUplink } from "@root/uplinkSite";
export const llmsRoute = Router();

// /llms.txt and /llms/{page}.md come from Uplink → Search & sharing (the kit's app/llms.txt and
// app/llms/[...path] routes): the plain-text index AI tools read (llmstxt.org) and one short page
// for each entry in it. When the AI tools switch in Uplink is off, Uplink answers null and so does
// the site (404). Read through readUplink, so the repository backup answers while Uplink is away;
// only when neither can, the hand-written resources/llms.txt is served.

const FALLBACK_FILE = path.join(__dirname, "..", "..", "resources", "llms.txt");
/** /llms/home.md, /llms/index.md (the home page), a nested /llms/a/b.md — nothing else. */
const PAGE_MD = /^\/llms((?:\/[a-z0-9]+(?:-[a-z0-9]+)*)+)\.md$/;

type LlmsText = { kind: "text"; text: string } | { kind: "none" } | { kind: "unreachable" };

export async function readLlmsText(pagePath: string | null): Promise<LlmsText> {
  try {
    const body = await readUplink<{ data: unknown }>(
      "/api/v1/seo",
      pagePath === null ? { format: "llms" } : { format: "page_md", path: pagePath },
    );
    return typeof body?.data === "string" ? { kind: "text", text: body.data } : { kind: "none" };
  } catch {
    return { kind: "unreachable" };
  }
}

/** The page an /llms/….md file describes: /llms/index.md is the home page "/". */
export function pagePathOf(requestPath: string): string | null {
  const match = PAGE_MD.exec(requestPath);
  if (!match) return null;
  return match[1] === "/index" ? "/" : match[1];
}

const send = (res: Response, type: string, text: string) => {
  res.type(type);
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.send(text);
};

llmsRoute.get("/llms.txt", async (_req: Request, res: Response) => {
  const answer = await readLlmsText(null);
  if (answer.kind === "text") return send(res, "text/plain; charset=utf-8", answer.text);
  if (answer.kind === "unreachable" && fs.existsSync(FALLBACK_FILE)) {
    return send(res, "text/plain; charset=utf-8", fs.readFileSync(FALLBACK_FILE, "utf8"));
  }
  res.status(404).type("text/plain").send("Not found");
});

llmsRoute.get("/llms/{*splat}", async (req: Request, res: Response) => {
  const pagePath = pagePathOf(req.path);
  const answer = pagePath === null ? null : await readLlmsText(pagePath);
  if (answer?.kind === "text") return send(res, "text/markdown; charset=utf-8", answer.text);
  res.status(404).type("text/plain").send("Not found");
});
