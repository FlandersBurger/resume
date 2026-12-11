// Server-side reader for the Uplink CMS, adapted from Uplink's Next.js site kit (lib/uplink.ts) to Express.
// Next's fetch cache is replaced by a small in-memory cache keyed by URL and tagged the same way,
// so the /api/revalidate webhook can drop exactly what changed.
// When Uplink is unavailable, getUplinkJson answers from the backup committed under uplink-backup/.
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  answerFromSnapshot,
  BACKUP_FORMAT_VERSION,
  type BackupSnapshot,
  type LiveFailure,
  shouldServeBackup,
} from "@root/uplinkFallback";

export type UplinkErrorKind = "config" | "not_found" | "offline" | "server" | "network";

export class UplinkError extends Error {
  readonly kind: UplinkErrorKind;
  /** HTTP status, or 0 when no response was received. */
  readonly status: number;
  readonly code: string | undefined;

  constructor(message: string, kind: UplinkErrorKind, status: number, code?: string) {
    super(message);
    this.name = "UplinkError";
    this.kind = kind;
    this.status = status;
    this.code = code;
  }
}

export const isUplinkConfigError = (error: unknown): error is UplinkError =>
  error instanceof UplinkError && error.kind === "config";

/** Sent as Uplink-Site-Kit so Uplink knows which helper generation the site reads it with. */
export const SITE_KIT_GENERATION = 1;

/** Safety net when a webhook is missed: cached answers are refetched after an hour. */
const FALLBACK_REVALIDATE_MS = 3600 * 1000;

export interface UplinkRequestOptions {
  searchParams?: Record<string, string | number | boolean | null | undefined>;
  /** Skip the cache entirely (the uptime check must read Uplink live). */
  noCache?: boolean;
}

// Must stay in step with the tags Uplink sends in its webhooks (same scheme as the Next.js kit).
export function uplinkCacheTags(pathname: string, searchParams?: UplinkRequestOptions["searchParams"]): string[] {
  const tags = ["uplink"];
  const slug = searchParams?.slug;
  const parentId = searchParams?.parent_id;

  if (pathname.includes("/media")) tags.push("uplink:media");
  else if (pathname.includes("/documents")) tags.push("uplink:documents");
  else if (pathname.includes("/settings")) tags.push("uplink:settings");
  else if (pathname.includes("/business-info")) tags.push("uplink:business-info");
  else if (pathname.includes("/integrations")) tags.push("uplink:integrations", "uplink:content");
  else if (pathname.endsWith("/agency")) tags.push("uplink:agency");
  else if (pathname.endsWith("/theme")) tags.push("uplink:theme");
  else if (pathname.endsWith("/seo")) tags.push("uplink:seo", "uplink:content", "uplink:business-info");
  else if (pathname.endsWith("/forms")) tags.push("uplink:forms");
  else if (pathname.includes("/reviews")) tags.push("uplink:reviews");
  else if (pathname.endsWith("/announcements")) tags.push("uplink:announcements");
  else {
    tags.push("uplink:content");
    if (slug) tags.push("uplink:content:" + String(slug));
    if (parentId) tags.push("uplink:list:" + String(parentId));
  }
  return tags;
}

type CacheEntry = { expires: number; tags: string[]; value: unknown };
const cache = new Map<string, CacheEntry>();

/** Drops every cached answer carrying any of these tags; returns how many were dropped. */
export function expireUplinkTags(tags: string[]): number {
  const wanted = new Set(tags);
  let dropped = 0;
  for (const [key, entry] of cache) {
    if (entry.tags.some((tag) => wanted.has(tag))) {
      cache.delete(key);
      dropped += 1;
    }
  }
  return dropped;
}

const kindForStatus = (status: number): UplinkErrorKind => {
  if (status === 401 || status === 403) return "config";
  if (status === 404) return "not_found";
  if (status === 423) return "offline";
  return "server";
};

/**
 * Reads Uplink, and answers from the repository backup (uplink-backup/, written by
 * `npm run uplink:backup`) when Uplink can't be reached, answers 5xx, or was switched Offline.
 * A wrong key, a 404 or a bad request is still thrown: the backup never hides a mistake.
 */
export async function getUplinkJson<T>(pathname: string, options: UplinkRequestOptions = {}): Promise<T> {
  try {
    return await getLiveUplinkJson<T>(pathname, options, "uplink=" + SITE_KIT_GENERATION + "; fallback=1");
  } catch (error) {
    const failure = liveFailure(error);
    if (!failure || !shouldServeBackup(failure)) throw error;

    const snapshot = await loadUplinkBackup();
    if (!snapshot) throw error;

    const answer = answerFromSnapshot(snapshot, pathname, options.searchParams);
    if (answer.kind === "not-found") {
      throw new UplinkError("Not found in the Uplink backup: " + pathname, "not_found", 404, "not_found");
    }
    if (answer.kind !== "ok") throw error;

    if (!warnedBackup) {
      warnedBackup = true;
      console.warn(
        "[uplink] " +
          (error instanceof Error ? error.message : "Uplink unavailable") +
          " (serving the repository backup, data as of " +
          snapshot.manifest.dataAsOf +
          ")",
      );
    }
    return answer.body as T;
  }
}

let warnedBackup = false;

/** Only the failures that can mean "Uplink is unavailable" (see shouldServeBackup). */
function liveFailure(error: unknown): LiveFailure | null {
  if (!(error instanceof UplinkError)) return null;
  if (error.kind === "network") return { kind: "network" };
  if (error.status > 0) return { kind: "http", status: error.status, code: error.code };
  return null;
}

/** Folder holding the backup JSON; overridable for tests. */
export const UPLINK_BACKUP_DIR = path.join(__dirname, "..", "uplink-backup");

const BACKUP_FILES = {
  manifest: "manifest.json",
  content: "content.json",
  schemas: "schemas.json",
  media: "media.json",
  documents: "documents.json",
  settings: "settings.json",
  businessInfo: "business-info.json",
  legal: "legal.json",
  integrations: "integrations.json",
  theme: "theme.json",
  seo: "seo.json",
  agency: "agency.json",
} as const;

let backup: Promise<BackupSnapshot | null> | null = null;

/** The committed backup, or null when there is none (or it is in a format this code can't read). */
export function loadUplinkBackup(dir: string = UPLINK_BACKUP_DIR): Promise<BackupSnapshot | null> {
  backup ??= (async () => {
    const entries = await Promise.all(
      Object.entries(BACKUP_FILES).map(
        async ([key, file]) => [key, JSON.parse(await readFile(path.join(dir, file), "utf8"))] as const,
      ),
    );
    const snapshot = Object.fromEntries(entries) as unknown as BackupSnapshot;
    if (snapshot.manifest.formatVersion !== BACKUP_FORMAT_VERSION || snapshot.manifest.dataAsOf === null) return null;
    return snapshot;
  })().catch(() => null);
  return backup;
}

const BACKUP_FILE = /^public\/uplink-backup\/media\/[A-Za-z0-9._-]+$/;

/**
 * The backed-up copy of a public image at exactly this version, as an absolute path,
 * or null when the backup doesn't hold it. Served by /api/media while Uplink is unavailable.
 */
export async function findBackupMediaFile(id: string, version: number): Promise<string | null> {
  const snapshot = await loadUplinkBackup();
  const asset = snapshot?.media.find((media) => media.id === id);
  const file = asset?.backup_path;
  if (!asset || asset.is_private || asset.version !== version || !file || !BACKUP_FILE.test(file)) return null;
  return path.join(UPLINK_BACKUP_DIR, "..", file);
}

/** Test hook: forget the loaded backup so the next read loads it again. */
export const forgetUplinkBackup = () => {
  backup = null;
  warnedBackup = false;
};

/** Reads Uplink only, never the backup: for checks that must see Uplink's real state. */
export async function getLiveUplinkJson<T>(
  pathname: string,
  options: UplinkRequestOptions = {},
  siteKit = "uplink=" + SITE_KIT_GENERATION,
): Promise<T> {
  // Uplink's address is built in; UPLINK_HOST only overrides it (a preview or local Uplink).
  const host = process.env.UPLINK_HOST || "https://www.uplinkcms.com";
  const apiKey = process.env.UPLINK_API_KEY;
  if (!apiKey) {
    throw new UplinkError("Missing UPLINK_API_KEY. Add it to the server's .env file.", "config", 0);
  }

  const url = new URL(pathname, host.endsWith("/") ? host : host + "/");
  for (const [key, value] of Object.entries(options.searchParams ?? {})) {
    if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
  }

  const cacheKey = url.toString();
  if (!options.noCache) {
    const hit = cache.get(cacheKey);
    if (hit && hit.expires > Date.now()) return hit.value as T;
  }

  const headers: Record<string, string> = {
    Authorization: "Bearer " + apiKey,
    Accept: "application/json",
    "Uplink-Site-Kit": siteKit,
  };
  const bypass = process.env.UPLINK_PROTECTION_BYPASS;
  if (bypass) headers["x-vercel-protection-bypass"] = bypass;

  let response: globalThis.Response;
  try {
    // Never follow a redirect: a cross-origin one drops the Authorization header and the 401 looks like "nothing published".
    response = await fetch(url, { headers, redirect: "manual" });
  } catch (cause) {
    throw new UplinkError(
      "Could not reach Uplink at " + url.origin + ": " + (cause instanceof Error ? cause.message : String(cause)),
      "network",
      0,
    );
  }

  if (response.status >= 300 && response.status < 400) {
    const location = response.headers.get("location");
    const target = location ? new URL(location, url).origin : null;
    throw new UplinkError(
      target
        ? "UPLINK_HOST redirects to " + target + ". Set UPLINK_HOST to " + target + "."
        : "UPLINK_HOST (" + url.origin + ") answered with a redirect. Set it to the exact Uplink host.",
      "config",
      response.status,
    );
  }

  if (!response.ok) {
    let detail = response.statusText;
    let code: string | undefined;
    try {
      const body = (await response.json()) as { error?: string; code?: string };
      if (body.error) detail = body.error;
      code = body.code;
    } catch {
      // Not JSON: the status line is all there is.
    }
    throw new UplinkError(
      "Uplink API error " + response.status + " for " + url.pathname + ": " + detail,
      kindForStatus(response.status),
      response.status,
      code,
    );
  }

  const value = (await response.json()) as T;
  if (!options.noCache) {
    cache.set(cacheKey, {
      expires: Date.now() + FALLBACK_REVALIDATE_MS,
      tags: uplinkCacheTags(pathname, options.searchParams),
      value,
    });
  }
  return value;
}
