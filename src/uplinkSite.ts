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
  id?: unknown;
  version?: unknown;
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
const BACKUP_MEDIA_PATH = "/uplink-backup/media/";
const MEDIA_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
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
  // Read from the repository backup, image_url is the local copy; id and version still name the asset,
  // so the image keeps its usual /api/media URL (which serves that copy while Uplink is away).
  const fromBackup = !match && parsed.pathname.startsWith(BACKUP_MEDIA_PATH);
  const id = match ? match[1] : fromBackup ? str(media.id) : null;
  const version = match ? parsed.searchParams.get("v") : fromBackup ? String(num(media.version) ?? "") : null;
  if (!id || !MEDIA_ID.test(id) || !version) return null;
  const fileName = str(media.file_name);
  return {
    src:
      "/api/media/" + id + (fileName ? "/" + encodeURIComponent(fileName) : "") + "?v=" + encodeURIComponent(version),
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
  const fields = items.data
    .slice()
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
    .map((item) => item.fields ?? {});
  return fields.some((item) => Object.values(item).some(isUnexpandedMedia)) ? expandMedia(fields) : fields;
}

type MediaAsset = { storage_path?: unknown; url?: unknown };

/**
 * A media field Uplink sent bare ({ path, url } with no image_url). It does that for every image
 * of a list holding too many of them (the 361 quiz pictures), so the site looks them up itself.
 */
const isUnexpandedMedia = (value: unknown): value is { path: string } =>
  !!value &&
  typeof value === "object" &&
  typeof (value as { path?: unknown }).path === "string" &&
  !("image_url" in value);

async function expandMedia(items: Record<string, unknown>[]): Promise<Record<string, unknown>[]> {
  const media = await readUplink<{ data: MediaAsset[] }>("/api/v1/media");
  const byPath = new Map(media.data.map((asset) => [asset.storage_path, asset]));
  return items.map((item) =>
    Object.fromEntries(
      Object.entries(item).map(([key, value]) => {
        if (!isUnexpandedMedia(value)) return [key, value];
        const asset = byPath.get(value.path);
        // Not in the media listing (unpublished or private): leave it bare, so it isn't shown.
        return [key, asset ? { ...value, ...asset, image_url: asset.url } : value];
      }),
    ),
  );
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
