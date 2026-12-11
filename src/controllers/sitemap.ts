import { Router, Request, Response } from "express";
import { readUplink } from "@root/uplinkSite";
import { escapeHtml } from "@root/uplinkHead";
export const sitemapRoute = Router();

// /sitemap.xml and /robots.txt come from Uplink → Search & sharing (the kit's app/sitemap.ts and
// app/robots.ts): every page, post and legal page there, and its robots rules, including the AI tools
// switch. What follows is only the fallback for when neither Uplink nor its backup can answer.

const BASE_URL = "https://belgocanadian.com";

const FALLBACK_PAGES = [
  "/home",
  "/experience",
  "/skills",
  "/hobbies",
  "/contact",
  "/doodles",
  "/posts",
  "/tenthings",
  "/google",
  "/logos",
  "/movies",
  "/flags",
  "/animals",
  "/skeletons",
  "/policy",
  "/terms",
];

const FALLBACK_ROBOTS = `User-agent: *\nAllow: /\nDisallow: /uplink\n\nSitemap: ${BASE_URL}/sitemap.xml\n`;

type SitemapEntry = { url: string; lastModified: string | null };

async function sitemapEntries(): Promise<SitemapEntry[]> {
  try {
    const body = await readUplink<{ data: { url: unknown; last_modified: unknown }[] }>("/api/v1/seo", {
      format: "sitemap",
    });
    if (Array.isArray(body?.data)) {
      return body.data
        .filter((entry) => typeof entry.url === "string")
        .map((entry) => ({
          url: entry.url as string,
          lastModified: typeof entry.last_modified === "string" ? entry.last_modified : null,
        }));
    }
  } catch {
    // Fall through to the site's own list.
  }
  return FALLBACK_PAGES.map((path) => ({ url: BASE_URL + path, lastModified: null }));
}

export function sitemapXml(entries: SitemapEntry[]): string {
  const urls = entries
    .map(
      (entry) =>
        `  <url>\n    <loc>${escapeHtml(entry.url)}</loc>\n` +
        (entry.lastModified ? `    <lastmod>${escapeHtml(entry.lastModified)}</lastmod>\n` : "") +
        `  </url>`,
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

sitemapRoute.get("/sitemap.xml", async (_req: Request, res: Response) => {
  res.setHeader("Content-Type", "application/xml");
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.send(sitemapXml(await sitemapEntries()));
});

sitemapRoute.get("/robots.txt", async (_req: Request, res: Response) => {
  let text = FALLBACK_ROBOTS;
  try {
    const body = await readUplink<{ data: { text?: unknown } | null }>("/api/v1/seo", { format: "robots" });
    if (typeof body?.data?.text === "string" && body.data.text) text = body.data.text;
  } catch {
    // The fallback above.
  }
  res.type("text/plain");
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.send(text);
});
