// Server-side reader for the Uplink CMS, adapted from Uplink's Next.js site kit (lib/uplink.ts) to Express.
// Next's fetch cache is replaced by a small in-memory cache keyed by URL and tagged the same way,
// so the /api/revalidate webhook can drop exactly what changed.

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

export async function getUplinkJson<T>(pathname: string, options: UplinkRequestOptions = {}): Promise<T> {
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
    "Uplink-Site-Kit": "uplink=" + SITE_KIT_GENERATION,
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
