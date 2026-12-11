import { Request, Response, Router } from "express";
import { Readable } from "stream";
import type { ReadableStream as WebReadableStream } from "stream/web";
import { existsSync } from "fs";
import path from "path";
import { findBackupMediaFile, getLiveUplinkJson, UPLINK_BACKUP_DIR, UplinkError } from "@root/uplink";
import { getPageSeo, seoForClient } from "@root/uplinkHead";
import { MOTION_SCRIPT } from "@root/uplinkMotion";
import { getIntegrations, inlineScript, integrationsLoader } from "@root/uplinkIntegrations";
import {
  getBusinessInfo,
  getListItems,
  optionalText,
  readUplink,
  SiteImage,
  text,
  toSiteImage,
} from "@root/uplinkSite";

// Everything the site shows, read from Uplink. Adapted from Uplink's Next.js kit
// (media and font routes, theme preview) to Express, plus the site's own content endpoints.
export const uplinkSiteRoute = Router();

const NO_STORE = "no-store";
/** Content endpoints: browsers revalidate quickly so an edit in Uplink shows on the next visit. */
const SHORT = "public, max-age=60";

const fail = (res: Response, error: unknown) => {
  const status = error instanceof UplinkError && error.kind === "not_found" ? 404 : 502;
  res.setHeader("Cache-Control", NO_STORE);
  res.status(status).json({ error: status === 404 ? "Not found" : "Uplink could not be reached" });
};

// --- Site-wide content: business info, text, navigation and the small lists ---

export type SiteData = Awaited<ReturnType<typeof getSiteData>>;

export async function getSiteData() {
  const [business, copy, nav, languages, doodles, subjects, hobbies, quizzes, integrations, legal] = await Promise.all([
    getBusinessInfo(),
    getListItems("site-copy"),
    getListItems("nav-links"),
    getListItems("languages"),
    getListItems("doodles"),
    getListItems("contact-subjects"),
    getListItems("hobbies"),
    getListItems("quizzes"),
    readUplink<{ data: { footer_credit?: { href?: unknown } | null } }>("/api/v1/integrations").catch(() => null),
    readUplink<{ data: { slug?: unknown; title?: unknown; nav_label?: unknown }[] }>("/api/v1/legal").catch(() => null),
  ]);

  const textMap: Record<string, { text: string; link?: string }> = {};
  for (const item of copy) {
    const key = text(item.key);
    if (key) textMap[key] = { text: text(item.text), link: optionalText(item.link) };
  }

  return {
    business: {
      name: business.name ?? "",
      tagline: business.tagline ?? "",
      logomark: toSiteImage(business.logomark),
      email: business.email,
      phone: business.phone,
      serviceArea: business.service_area ?? "",
      social: (business.social ?? []).map(({ platform, label, href }) => ({ platform, label, href })),
    },
    text: textMap,
    nav: nav.map((item) => ({ group: text(item.group), label: text(item.label), path: text(item.path) })),
    languages: languages.map((item) => ({
      name: text(item.name),
      englishName: text(item.schema_name) || text(item.name),
      link: optionalText(item.link),
      level: text(item.level),
      printOrder: typeof item.print_order === "number" ? item.print_order : 0,
    })),
    doodles: doodles.map((item) => ({
      section: text(item.section),
      label: text(item.label),
      description: text(item.description),
      icon: text(item.icon),
      path: text(item.path),
    })),
    contactSubjects: subjects.map((item) => ({ name: text(item.name), icon: text(item.icon), text: text(item.text) })),
    hobbies: hobbies.map((item) => ({ name: text(item.name), icon: text(item.icon) })),
    quizzes: quizzes.map((item) => ({
      slug: text(item.slug),
      title: text(item.title),
      description: text(item.description),
    })),
    // Published legal pages, in Uplink's footer order; each is served at /{slug} (Search & sharing's legal path).
    legal: (Array.isArray(legal?.data) ? legal.data : [])
      .filter((page) => typeof page.slug === "string" && /^[a-z0-9-]+$/.test(page.slug))
      .map((page) => ({ label: optionalText(page.nav_label) ?? text(page.title), path: "/" + String(page.slug) })),
    // Uplink decides whether the "Powered by Uplink" credit shows (required on the Free plan).
    credit: integrations?.data?.footer_credit?.href === "/uplink",
  };
}

uplinkSiteRoute.get("/api/site", async (_req: Request, res: Response) => {
  try {
    const data = await getSiteData();
    res.setHeader("Cache-Control", SHORT);
    res.json(data);
  } catch (error) {
    fail(res, error);
  }
});

// --- Résumé: jobs and skills (Experience, Skills and the printed résumé) ---

const asArray = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : []);

export async function getResume() {
  const [jobs, skills] = await Promise.all([getListItems("jobs"), getListItems("skills")]);
  return {
    jobs: jobs.map((job) => ({
      code: text(job.code),
      company: text(job.company),
      title: text(job.title),
      logo: toSiteImage(job.logo),
      story: text(job.story),
      startDate: text(job.start_date),
      endDate: optionalText(job.end_date),
      projects: asArray<{ name: string; url?: string; description?: string; tldr?: string; skills?: string[] }>(
        job.projects,
      ),
      responsibilities: asArray<{ name: string; description: string }>(job.responsibilities),
    })),
    skills: skills.map((skill) => ({
      code: text(skill.code),
      name: text(skill.name),
      kind: text(skill.kind),
      category: text(skill.category),
      enabled: skill.enabled === true,
      onResume: skill.on_resume === true,
      percentage: typeof skill.percentage === "number" ? skill.percentage : 0,
      description: text(skill.description),
      tldr: text(skill.tldr),
      logo: toSiteImage(skill.logo),
    })),
  };
}

uplinkSiteRoute.get("/api/site/resume", async (_req: Request, res: Response) => {
  try {
    const data = await getResume();
    res.setHeader("Cache-Control", SHORT);
    res.json(data);
  } catch (error) {
    fail(res, error);
  }
});

// --- Hobbies with their photos ---

uplinkSiteRoute.get("/api/site/hobbies", async (_req: Request, res: Response) => {
  try {
    const [hobbies, photos] = await Promise.all([getListItems("hobbies"), getListItems("hobby-photos")]);
    const data = hobbies.map((hobby) => ({
      name: text(hobby.name),
      icon: text(hobby.icon),
      photos: photos
        .filter((photo) => text(photo.hobby) === text(hobby.name))
        .map((photo) => ({ name: text(photo.name), link: optionalText(photo.link), photo: toSiteImage(photo.photo) }))
        .filter((photo): photo is { name: string; link: string | undefined; photo: SiteImage } => !!photo.photo),
    }));
    res.setHeader("Cache-Control", SHORT);
    res.json(data.filter((hobby) => hobby.photos.length > 0));
  } catch (error) {
    fail(res, error);
  }
});

// --- Quizzes ---

uplinkSiteRoute.get("/api/site/quiz/:slug", async (req: Request, res: Response) => {
  try {
    const slug = String(req.params.slug);
    const [quizzes, items] = await Promise.all([getListItems("quizzes"), getListItems("quiz-items")]);
    const quiz = quizzes.find((item) => text(item.slug) === slug);
    if (!quiz) {
      res.setHeader("Cache-Control", NO_STORE);
      res.sendStatus(404);
      return;
    }
    res.setHeader("Cache-Control", SHORT);
    res.json({
      slug,
      title: text(quiz.title),
      description: text(quiz.description),
      items: items
        .filter((item) => text(item.quiz) === slug)
        .map((item) => ({
          answer: text(item.answer),
          aliases: asArray<unknown>(item.aliases).filter((alias): alias is string => typeof alias === "string"),
          photo: toSiteImage(item.photo),
          credit: item.credit && typeof item.credit === "object" ? item.credit : null,
        }))
        .filter((item) => item.photo),
    });
  } catch (error) {
    fail(res, error);
  }
});

// --- Legal pages ---

uplinkSiteRoute.get("/api/site/legal/:slug", async (req: Request, res: Response) => {
  try {
    const body = await readUplink<{
      data: { title: string; body_html: string; effective_date: string | null };
    }>("/api/v1/legal", { slug: String(req.params.slug) });
    res.setHeader("Cache-Control", SHORT);
    res.json({ title: body.data.title, html: body.data.body_html, effectiveDate: body.data.effective_date });
  } catch (error) {
    fail(res, error);
  }
});

// --- Search & sharing for client-side navigation (the first page load gets it in the HTML) ---

uplinkSiteRoute.get("/api/site/seo", async (req: Request, res: Response) => {
  const seo = await getPageSeo(String(req.query.path ?? "/"));
  res.setHeader("Cache-Control", SHORT);
  res.json(seo ? seoForClient(seo) : null);
});

// --- Images, from Uplink through this site's own origin (the key stays on the server) ---

const MEDIA_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FORWARDED_PARAMS = ["v", "w", "h", "q", "original", "poster", "pt"];
const FORWARDED_REQUEST_HEADERS = ["accept", "range", "if-none-match"];
const PASSED_RESPONSE_HEADERS = [
  "content-type",
  "content-length",
  "content-range",
  "accept-ranges",
  "cache-control",
  "etag",
  "vary",
  "content-disposition",
];

const uplinkHost = () => process.env.UPLINK_HOST || "https://www.uplinkcms.com";

const uplinkHeaders = (apiKey: string) => {
  const headers = new Headers({ Authorization: "Bearer " + apiKey });
  const bypass = process.env.UPLINK_PROTECTION_BYPASS;
  if (bypass) headers.set("x-vercel-protection-bypass", bypass);
  return headers;
};

const pipeBody = (body: globalThis.Response["body"], res: Response) => {
  if (!body) {
    res.end();
    return;
  }
  Readable.fromWeb(body as unknown as WebReadableStream).pipe(res);
};

/** Sends the backed-up original of this image version; false when the backup doesn't hold it. */
async function serveBackupMedia(id: string, version: string, res: Response): Promise<boolean> {
  const file = await findBackupMediaFile(id, Number(version));
  if (!file) return false;
  // Short-lived: once Uplink is back, the resized copy should replace this original.
  res.setHeader("Cache-Control", "public, max-age=300");
  res.setHeader("CDN-Cache-Control", NO_STORE);
  await new Promise<void>((resolve) => res.sendFile(file, () => resolve()));
  return true;
}

async function serveMedia(req: Request, res: Response) {
  const id = String(req.params.id);
  const version = typeof req.query.v === "string" ? req.query.v : "";
  if (!MEDIA_ID.test(id) || !/^[0-9]+$/.test(version)) {
    res.setHeader("Cache-Control", NO_STORE);
    res.sendStatus(404);
    return;
  }
  const apiKey = process.env.UPLINK_API_KEY;
  if (!apiKey) {
    res.setHeader("Cache-Control", NO_STORE);
    res.status(500).send("UPLINK_API_KEY must be set");
    return;
  }

  const upstream = new URL("/api/v1/media/" + id + "/image", uplinkHost());
  for (const name of FORWARDED_PARAMS) {
    const value = req.query[name];
    if (typeof value === "string") upstream.searchParams.set(name, value);
  }
  const headers = uplinkHeaders(apiKey);
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = req.headers[name];
    if (typeof value === "string") headers.set(name, value);
  }

  let upstreamRes: globalThis.Response;
  try {
    // A redirect would drop the key on the way, so none is followed.
    upstreamRes = await fetch(upstream, { headers, redirect: "manual" });
  } catch {
    if (await serveBackupMedia(id, version, res)) return;
    res.setHeader("Cache-Control", NO_STORE);
    res.status(502).send("Uplink could not be reached");
    return;
  }

  const cacheControl = upstreamRes.headers.get("cache-control") ?? "";
  // A private image must never reach a route that answers anyone.
  if (/\bprivate\b/.test(cacheControl)) {
    await upstreamRes.body?.cancel();
    res.setHeader("Cache-Control", NO_STORE);
    res.sendStatus(404);
    return;
  }
  if (upstreamRes.status !== 200 && upstreamRes.status !== 206 && upstreamRes.status !== 304) {
    await upstreamRes.body?.cancel();
    // Uplink down or switched Offline: the repository backup's copy stands in.
    if ((upstreamRes.status >= 500 || upstreamRes.status === 423) && (await serveBackupMedia(id, version, res))) {
      return;
    }
    res.setHeader("Cache-Control", NO_STORE);
    // 404: replaced or unpublished. 423: switched Offline in Uplink.
    res.sendStatus(upstreamRes.status >= 500 || upstreamRes.status < 400 ? 502 : upstreamRes.status);
    return;
  }

  for (const name of PASSED_RESPONSE_HEADERS) {
    const value = upstreamRes.headers.get(name);
    if (value) res.setHeader(name, value);
  }
  // nginx (or any CDN in front) may keep a complete, public, versioned file.
  if (upstreamRes.status === 200 && /\bpublic\b/.test(cacheControl) && /\bimmutable\b/.test(cacheControl)) {
    res.setHeader("CDN-Cache-Control", cacheControl);
  }
  const fileName = upstreamRes.headers.get("x-uplink-file-name");
  if (fileName && /^[^/\\?#]+$/.test(fileName)) {
    const query = req.originalUrl.includes("?") ? req.originalUrl.slice(req.originalUrl.indexOf("?")) : "";
    res.setHeader("Link", "</api/media/" + id + "/" + encodeURIComponent(fileName) + query + '>; rel="canonical"');
  }
  res.status(upstreamRes.status);
  if (upstreamRes.status === 304) {
    res.end();
    return;
  }
  pipeBody(upstreamRes.body, res);
}

uplinkSiteRoute.get("/api/media/:id", serveMedia);
// The file name is only for people and search engines: the id decides which file is sent.
uplinkSiteRoute.get("/api/media/:id/:name", serveMedia);

// --- Theme fonts, served from this site's own origin ---

const FONT_FILE = /^[a-f0-9]{64}\.woff2$/;
const IMMUTABLE = "public, max-age=31536000, immutable";

uplinkSiteRoute.get("/api/uplink-fonts/:file", async (req: Request, res: Response) => {
  const file = String(req.params.file);
  const apiKey = process.env.UPLINK_API_KEY;
  if (!FONT_FILE.test(file) || !apiKey) {
    res.setHeader("Cache-Control", NO_STORE);
    res.sendStatus(404);
    return;
  }
  let upstreamRes: globalThis.Response | null = null;
  try {
    upstreamRes = await fetch(new URL("/api/v1/theme/fonts/" + file, uplinkHost()), {
      headers: uplinkHeaders(apiKey),
      redirect: "manual",
    });
  } catch {
    upstreamRes = null;
  }
  if (!upstreamRes || upstreamRes.status !== 200 || !upstreamRes.body) {
    await upstreamRes?.body?.cancel();
    // A font file is named by its hash, so the backup's copy is the same file.
    const backupFont = path.join(UPLINK_BACKUP_DIR, "..", "public", "uplink-backup", "fonts", file);
    if (existsSync(backupFont)) {
      res.setHeader("Content-Type", "font/woff2");
      res.setHeader("Cache-Control", IMMUTABLE);
      res.sendFile(backupFont);
      return;
    }
    res.setHeader("Cache-Control", NO_STORE);
    res.sendStatus(502);
    return;
  }
  res.setHeader("Content-Type", "font/woff2");
  res.setHeader("Cache-Control", IMMUTABLE);
  res.setHeader("CDN-Cache-Control", IMMUTABLE);
  pipeBody(upstreamRes.body, res);
});

// --- Theme previews: a theme someone is trying out in Uplink, for their browser only ---

const PREVIEW_TOKEN = /^uthp_[A-Za-z0-9_-]{43}$/;

uplinkSiteRoute.get("/api/uplink-theme-preview", async (req: Request, res: Response) => {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("CDN-Cache-Control", NO_STORE);
  const token = typeof req.query.token === "string" ? req.query.token : "";
  if (!PREVIEW_TOKEN.test(token)) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  try {
    const body = await getLiveUplinkJson<{
      data?: { css?: unknown; preview?: { label?: unknown; expires_at?: unknown } };
    }>("/api/v1/theme", { searchParams: { preview: token }, noCache: true });
    const data = body.data ?? {};
    res.json({
      css: typeof data.css === "string" ? data.css : "",
      label: typeof data.preview?.label === "string" ? data.preview.label : null,
      expires_at: typeof data.preview?.expires_at === "string" ? data.preview.expires_at : null,
    });
  } catch (error) {
    const ended = error instanceof UplinkError && error.kind === "not_found";
    res
      .status(ended ? 404 : 502)
      .json({ error: ended ? "This theme preview has ended." : "The theme preview could not be loaded." });
  }
});

// --- Entrance animations script (inert while motion is off in Uplink) ---

uplinkSiteRoute.get("/api/uplink-motion.js", (_req: Request, res: Response) => {
  res.type("application/javascript");
  res.setHeader("Cache-Control", "public, max-age=3600");
  res.send(MOTION_SCRIPT);
});

// --- Analytics tags from Uplink → Integrations (see src/uplinkIntegrations.ts) ---

const INTEGRATIONS_CACHE = "public, max-age=300";

uplinkSiteRoute.get("/api/uplink-integrations.js", async (_req: Request, res: Response) => {
  res.type("application/javascript");
  res.setHeader("Cache-Control", INTEGRATIONS_CACHE);
  res.send(integrationsLoader(await getIntegrations()));
});

uplinkSiteRoute.get("/api/uplink-integrations/:id.js", async (req: Request, res: Response) => {
  const code = inlineScript(await getIntegrations(), String(req.params.id));
  if (code === null) {
    res.sendStatus(404);
    return;
  }
  res.type("application/javascript");
  res.setHeader("Cache-Control", INTEGRATIONS_CACHE);
  res.send(code);
});
