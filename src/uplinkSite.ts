// What the site shows, read from Uplink: lists, Business info, theme and Search & sharing.
// Everything here goes through getUplinkJson's tagged cache; on top of that the last good
// answer per call is kept, so a brief Uplink outage keeps serving what was there before.
import { getUplinkJson, UplinkRequestOptions } from "@root/uplink";

const lastGood = new Map<string, unknown>();

export async function readUplink<T>(pathname: string, searchParams?: UplinkRequestOptions["searchParams"]): Promise<T> {
  const key = pathname + "?" + JSON.stringify(searchParams ?? {});
  try {
    const value = await getUplinkJson<T>(pathname, { searchParams });
    lastGood.set(key, value);
    return value;
  } catch (error) {
    if (lastGood.has(key)) return lastGood.get(key) as T;
    throw error;
  }
}

/** Test hook: forget every remembered answer. */
export const forgetUplinkAnswers = () => lastGood.clear();

// --- Images ---

export interface SiteImage {
  /** This site's own image route: /api/media/{id}/{name}?v={version}. */
  src: string;
  width: number | null;
  height: number | null;
  alt: string;
  blur: string | null;
  /** SVG and GIF are sent as uploaded: no resized copies. */
  fixed: boolean;
}

type MediaField = {
  image_url?: unknown;
  width?: unknown;
  height?: unknown;
  altText?: unknown;
  alt_text?: unknown;
  blur_data_url?: unknown;
  file_name?: unknown;
  mime_type?: unknown;
};

const UPLINK_IMAGE_PATH = /\/api\/v1\/media\/([0-9a-f-]{36})\/image$/i;
const str = (value: unknown): string | null => (typeof value === "string" && value ? value : null);
const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** A media field (or Business info image) as this site serves it; null when it has nothing that may be shown. */
export function toSiteImage(value: unknown): SiteImage | null {
  if (!value || typeof value !== "object") return null;
  const media = value as MediaField;
  const imageUrl = str(media.image_url);
  if (!imageUrl) return null;
  let parsed: URL;
  try {
    parsed = new URL(imageUrl, "http://site.invalid");
  } catch {
    return null;
  }
  const match = UPLINK_IMAGE_PATH.exec(parsed.pathname);
  const version = parsed.searchParams.get("v");
  if (!match || !version) return null;
  const fileName = str(media.file_name);
  return {
    src:
      "/api/media/" +
      match[1] +
      (fileName ? "/" + encodeURIComponent(fileName) : "") +
      "?v=" +
      encodeURIComponent(version),
    width: num(media.width),
    height: num(media.height),
    alt: str(media.altText) ?? str(media.alt_text) ?? "",
    blur: str(media.blur_data_url),
    fixed: /^image\/(svg\+xml|gif)$/.test(str(media.mime_type) ?? ""),
  };
}

// --- Lists ---

type ContentItem = {
  id: string;
  slug: string;
  sort_order: number | null;
  fields: Record<string, unknown> | null;
};

/** The published items of one list, in their Uplink order; an empty array when the list is not published. */
export async function getListItems(slug: string): Promise<Record<string, unknown>[]> {
  const lists = await readUplink<{ data: ContentItem[] }>("/api/v1/content", { type: "list" });
  const list = lists.data.find((item) => item.slug === slug);
  if (!list) return [];
  const items = await readUplink<{ data: ContentItem[] }>("/api/v1/content", { parent_id: list.id });
  return items.data
    .slice()
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
    .map((item) => item.fields ?? {});
}

export const text = (value: unknown): string => (typeof value === "string" ? value : "");
export const optionalText = (value: unknown): string | undefined =>
  typeof value === "string" && value ? value : undefined;

// --- Business info ---

export type BusinessInfo = {
  name: string | null;
  tagline: string | null;
  logomark: unknown;
  favicon: unknown;
  email: { display: string; href: string } | null;
  phone: { display: string; href: string } | null;
  service_area: string | null;
  social: { platform: string; label: string; href: string }[];
};

export async function getBusinessInfo(): Promise<BusinessInfo> {
  const body = await readUplink<{ data: BusinessInfo }>("/api/v1/business-info");
  return body.data;
}
