/**
 * Uplink Analytics: AI tools reading this site (the kit's lib/uplink-ai-visits.ts, for Express).
 *
 * ChatGPT, Claude, Perplexity and other AI tools fetch pages themselves and never run
 * JavaScript, so the visitor script can't count them. uplinkAiVisits tells Uplink which page an
 * AI tool fetched, after the page is answered, and does nothing at all for anyone else. It sends
 * the path and the user agent, never a query string, cookie or IP address. Uplink counts it only
 * while Uplink Analytics is on (Uplink → Integrations) and shows it in Visitors → Traffic.
 */
import { NextFunction, Request, Response } from "express";

/** A quick, broad test; Uplink names each tool precisely. */
const AI_AGENT_HINT =
  /gptbot|chatgpt-user|oai-searchbot|claude|anthropic|perplexity|mistralai|duckassist|meta-external|cloudvertex|applebot-extended|amazonbot|youbot|bytespider|ccbot|cohere|diffbot|timpibot/i;

/** The files AI tools read to learn about the site: reported although they have an extension. */
const AI_FILES = new Set(["/robots.txt", "/llms.txt", "/sitemap.xml"]);

/** Pages only: the kit's proxy matcher leaves out the API, the bots, the /uplink studio and static files. */
export const isReportedPath = (path: string): boolean => {
  if (AI_FILES.has(path)) return true;
  if (/^\/(api|bots|uplink)(\/|$)/.test(path)) return false;
  // /llms/{page}.md is the page's own text for AI tools; any other extension is a static file.
  if (/^\/llms\/.+\.md$/.test(path)) return true;
  return !/\.[a-z0-9]+$/i.test(path);
};

export function reportAiVisit(path: string, userAgent: string): Promise<void> | null {
  if (!AI_AGENT_HINT.test(userAgent)) return null;
  const apiKey = process.env.UPLINK_API_KEY;
  if (!apiKey) return null;
  const host = process.env.UPLINK_HOST || "https://www.uplinkcms.com";
  return fetch(host.replace(/\/+$/, "") + "/api/v1/ai-visits", {
    method: "POST",
    headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({ path, user_agent: userAgent.slice(0, 512) }),
    signal: AbortSignal.timeout(3000),
  }).then(
    () => undefined,
    () => undefined,
  );
}

/** Express middleware: reports an AI tool's page fetch once the response has gone out. */
export const uplinkAiVisits = (req: Request, res: Response, next: NextFunction) => {
  if ((req.method === "GET" || req.method === "HEAD") && isReportedPath(req.path)) {
    const userAgent = req.get("user-agent") || "";
    if (AI_AGENT_HINT.test(userAgent)) res.once("finish", () => void reportAiVisit(req.path, userAgent));
  }
  next();
};
