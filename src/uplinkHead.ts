// What goes in index.html's <head> for each page, from Uplink: the theme (colours, fonts, sizes),
// the dark-mode palette, Search & sharing tags, the analytics loader, and the site data the app starts with.
// Adapted from Uplink's Next.js kit (<UplinkTheme />, uplinkMetadata, <UplinkPageSeo>, <UplinkIntegrations />).
import { getListItems, readUplink, toSiteImage } from "@root/uplinkSite";
import { getIntegrations, integrationsHead } from "@root/uplinkIntegrations";

const MAX_CSS = 32 * 1024;
const FONT_FILE = /^[a-f0-9]{64}\.woff2$/;
const HEX = /^#[0-9a-f]{3,8}$/i;

/** Uplink builds this CSS from checked values; check again that nothing can leave the <style> element. */
export function safeCss(value: unknown): string {
  if (typeof value !== "string" || value.length > MAX_CSS) return "";
  if (/[<>\\]|@import|javascript:/i.test(value)) return "";
  return value;
}

export const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** JSON for a <script> element: "<" escaped, so no value can close the tag. */
export const scriptJson = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");

// --- Theme ---

async function themeHead(): Promise<string> {
  let data: Record<string, unknown> = {};
  try {
    const body = await readUplink<{ data: unknown }>("/api/v1/theme");
    if (body.data && typeof body.data === "object") data = body.data as Record<string, unknown>;
  } catch {
    // Uplink unreachable: the fallbacks in styles/uplink-theme.css apply.
  }
  const fonts = data.fonts as { preload?: unknown } | undefined;
  const preload = Array.isArray(fonts?.preload)
    ? fonts.preload.filter((file): file is string => typeof file === "string" && FONT_FILE.test(file)).slice(0, 2)
    : [];
  return (
    preload
      .map(
        (file) =>
          `<link rel="preload" href="/api/uplink-fonts/${file}" as="font" type="font/woff2" crossorigin="anonymous">`,
      )
      .join("") +
    // data-uplink-theme / data-uplink-motion let Uplink's "Check site" see the theme is installed.
    `<style data-uplink-theme="1">${safeCss(data.css)}</style>` +
    `<script data-uplink-motion="1" src="/api/uplink-motion.js" defer></script>`
  );
}

/** The dark palette (Uplink → Dark mode colours) as --uplink-dark-* variables; styles/uplink-theme.css maps them. */
async function darkPaletteHead(): Promise<string> {
  try {
    const [palette] = await getListItems("dark-mode-colours");
    if (!palette) return "";
    const declarations = Object.entries(palette)
      .filter(([key, value]) => key !== "name" && /^[a-z_]+$/.test(key) && typeof value === "string" && HEX.test(value))
      .map(([key, value]) => `--uplink-dark-${key.replace(/_/g, "-")}:${value}`)
      .join(";");
    return declarations ? `<style data-uplink-dark="1">:root{${declarations}}</style>` : "";
  } catch {
    return "";
  }
}

// --- Search & sharing ---

type SeoImage = { image_url?: string | null; file_name?: string | null; width?: number | null; height?: number | null };

export interface PageSeo {
  path: string;
  kind: string;
  label: string | null;
  title: string | null;
  description: string | null;
  canonical: string | null;
  robots: { index: boolean; follow: boolean };
  open_graph: {
    type: string;
    title: string | null;
    description: string | null;
    url: string | null;
    site_name: string | null;
    image: SeoImage | null;
  };
  x: { card: string; site: string | null; title: string | null; description: string | null };
  json_ld: Record<string, unknown>[];
  verification: { google: string | null; bing: string | null };
}

/**
 * A page's Search & sharing, or null when Uplink can't be reached or the page is not one Uplink
 * manages (Ten Things, the games…), which keep their own titles.
 */
export async function getPageSeo(path: string): Promise<PageSeo | null> {
  try {
    const body = await readUplink<{ data: PageSeo }>("/api/v1/seo", { path });
    const seo = body.data;
    if (!seo || !seo.robots || !seo.open_graph) return null;
    return seo.label !== null || seo.kind === "legal" ? seo : null;
  } catch {
    return null;
  }
}

const shareImage = (image: SeoImage | null, origin: string): string | null => {
  const asset = toSiteImage(image);
  if (!asset || asset.fixed) return null;
  return origin + asset.src + "&w=1200&q=75";
};

const originOf = (seo: PageSeo) => {
  try {
    return new URL(seo.canonical ?? seo.open_graph.url ?? "").origin;
  } catch {
    return "";
  }
};

/** The few fields the app updates on client-side navigation. */
export const seoForClient = (seo: PageSeo) => ({
  title: seo.title,
  description: seo.description,
  canonical: seo.canonical,
  ogTitle: seo.open_graph.title,
  ogDescription: seo.open_graph.description,
  ogUrl: seo.open_graph.url,
});

function seoHead(seo: PageSeo, extraJsonLd: Record<string, unknown>[]): string {
  const og = seo.open_graph;
  const image = shareImage(og.image, originOf(seo));
  const meta = (attr: "name" | "property", key: string, value: string | null | undefined) =>
    value ? `<meta ${attr}="${key}" content="${escapeHtml(value)}">` : "";
  return [
    seo.title ? `<title>${escapeHtml(seo.title)}</title>` : "",
    meta("name", "description", seo.description),
    seo.canonical ? `<link rel="canonical" href="${escapeHtml(seo.canonical)}">` : "",
    seo.robots.index ? "" : `<meta name="robots" content="noindex${seo.robots.follow ? "" : ", nofollow"}">`,
    meta("property", "og:type", og.type),
    meta("property", "og:title", og.title),
    meta("property", "og:description", og.description),
    meta("property", "og:url", og.url),
    meta("property", "og:site_name", og.site_name),
    meta("property", "og:image", image),
    meta("name", "twitter:card", image ? seo.x.card : "summary"),
    meta("name", "twitter:site", seo.x.site),
    meta("name", "twitter:title", seo.x.title),
    meta("name", "twitter:description", seo.x.description),
    meta("name", "google-site-verification", seo.verification.google),
    meta("name", "msvalidate.01", seo.verification.bing),
    ...[...seo.json_ld, ...extraJsonLd].map(
      (block) => `<script type="application/ld+json">${scriptJson(block)}</script>`,
    ),
  ].join("");
}

// --- The home page's Person, from Business info (never its email or phone) ---

type SiteDataForHead = {
  business: {
    name: string;
    tagline: string;
    logomark: { src: string } | null;
    serviceArea: string;
    social: { href: string }[];
  };
  text: Record<string, { text: string }>;
  languages: { englishName: string }[];
};

export function personJsonLd(site: SiteDataForHead, seo: PageSeo): Record<string, unknown> {
  const origin = originOf(seo);
  const [locality, region, country] = site.business.serviceArea.split(",").map((part) => part.trim());
  return {
    "@context": "https://schema.org",
    "@type": "Person",
    name: site.business.name,
    jobTitle: site.business.tagline,
    url: seo.canonical ?? undefined,
    image: site.business.logomark ? origin + site.business.logomark.src : undefined,
    address: locality
      ? { "@type": "PostalAddress", addressLocality: locality, addressRegion: region, addressCountry: country }
      : undefined,
    alumniOf: site.text["home.degree"]?.text
      ? { "@type": "EducationalOrganization", name: site.text["home.degree"].text }
      : undefined,
    knowsLanguage: site.languages.map((language) => language.englishName),
    sameAs: site.business.social.map((link) => link.href),
  };
}

// --- Favicon ---

async function faviconHead(): Promise<string> {
  try {
    const body = await readUplink<{ data: { favicon: unknown } }>("/api/v1/business-info");
    const favicon = toSiteImage(body.data.favicon);
    return favicon ? `<link rel="icon" href="${escapeHtml(favicon.src + (favicon.fixed ? "" : "&w=64&q=75"))}">` : "";
  } catch {
    return "";
  }
}

/** Everything that goes before </head> for one page. */
export async function renderHead(path: string, site: SiteDataForHead | null): Promise<string> {
  const [theme, dark, favicon, seo, integrations] = await Promise.all([
    themeHead(),
    darkPaletteHead(),
    faviconHead(),
    getPageSeo(path),
    getIntegrations(),
  ]);
  const extra = seo && site && path === "/home" ? [personJsonLd(site, seo)] : [];
  return (
    theme +
    dark +
    favicon +
    (seo ? seoHead(seo, extra) : "") +
    integrationsHead(integrations) +
    (site ? `<script id="site-data" type="application/json">${scriptJson(site)}</script>` : "")
  );
}
