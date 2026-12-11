// What goes in index.html for each page, from Uplink: in <head> the theme (colours, fonts, sizes),
// the dark-mode palette, Search & sharing tags, the analytics loader and the site data the app starts with;
// in #root what a visitor without JavaScript sees until the app mounts (the Q&A spot, the legal links).
// Adapted from Uplink's Next.js kit (<UplinkTheme />, uplinkMetadata, <UplinkPageSeo>, <UplinkPageQA>,
// <UplinkIntegrations />).
import { getListItems, readUplink, toSiteImage } from "@root/uplinkSite";
import { getIntegrations, integrationsHead, SiteIntegrations } from "@root/uplinkIntegrations";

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

/** Uplink keeps the home page at /home; "/" (which the app redirects to /home) gets the same tags. */
export const seoPathFor = (path: string) => (path === "/" ? "/home" : path);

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
  faq?: {
    display: string;
    items: FaqItem[];
    /** Common questions from Business info, on the one page they were given to. */
    common?: { display: string; items: FaqItem[] } | null;
  } | null;
}

export interface FaqItem {
  question: string;
  answer: string;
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
  questions: visibleQuestions(seo),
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

// --- Business info: the favicon, and its schema.org JSON-LD for the home page ---

async function businessHead(): Promise<{ favicon: string; jsonLd: Record<string, unknown> | null }> {
  try {
    const body = await readUplink<{ data: { favicon: unknown; json_ld?: unknown } }>("/api/v1/business-info");
    const favicon = toSiteImage(body.data.favicon);
    const jsonLd = body.data.json_ld;
    return {
      favicon: favicon
        ? `<link rel="icon" href="${escapeHtml(favicon.src + (favicon.fixed ? "" : "&w=64&q=75"))}">`
        : "",
      jsonLd:
        jsonLd && typeof jsonLd === "object" && !Array.isArray(jsonLd) ? (jsonLd as Record<string, unknown>) : null,
    };
  } catch {
    return { favicon: "", jsonLd: null };
  }
}

/** Everything that goes before </head> for one page. */
export async function renderHead(
  path: string,
  site: SiteDataForHead | null,
  integrationsRead: Promise<SiteIntegrations> = getIntegrations(),
): Promise<string> {
  const seoPath = seoPathFor(path);
  const [theme, dark, business, seo, integrations] = await Promise.all([
    themeHead(),
    darkPaletteHead(),
    businessHead(),
    getPageSeo(seoPath),
    integrationsRead,
  ]);
  const home = seoPath === "/home";
  const extra = seo && site && home ? [personJsonLd(site, seo)] : [];
  return (
    theme +
    dark +
    business.favicon +
    (seo ? seoHead(seo, extra) : "") +
    (home && business.jsonLd ? `<script type="application/ld+json">${scriptJson(business.jsonLd)}</script>` : "") +
    integrationsHead(integrations, path) +
    (site ? `<script id="site-data" type="application/json">${scriptJson(site)}</script>` : "")
  );
}

// --- What #root holds until the app mounts: the Q&A spot, and the home page's legal links ---

/** Which version of the Q&A spot this is; Uplink's site check reads it (2: renders common questions). */
const QA_VERSION = "2";
export type QaDisplay = "shown" | "collapsed";

const isFaqItem = (value: unknown): value is FaqItem =>
  !!value && typeof (value as FaqItem).question === "string" && typeof (value as FaqItem).answer === "string";

/**
 * The questions a visitor can see on this page, as the person chose in Uplink: the page's own, then the
 * common ones from Business info. Questions set to "ai_only" are left out (AI tools read them from Uplink).
 */
export function visibleQuestions(seo: PageSeo | null): { display: QaDisplay; items: FaqItem[] }[] {
  const faq = seo?.faq;
  return [
    { display: faq?.display, items: faq?.items },
    { display: faq?.common?.display, items: faq?.common?.items },
  ]
    .filter((group) => group.display === "shown" || group.display === "collapsed")
    .map((group) => ({
      display: group.display as QaDisplay,
      items: Array.isArray(group.items) ? group.items.filter(isFaqItem) : [],
    }))
    .filter((group) => group.items.length > 0);
}

/** One FAQPage for every question a visitor can see here; never for questions they can't. */
export const faqJsonLd = (items: FaqItem[]) => ({
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: items.map((item) => ({
    "@type": "Question",
    name: item.question,
    acceptedAnswer: { "@type": "Answer", text: item.answer },
  })),
});

const answerHtml = (text: string) =>
  `<div class="uplink-qa-a">${text
    .split(/\n{2,}/)
    .map((paragraph) => `<p>${paragraph.split("\n").map(escapeHtml).join("<br>")}</p>`)
    .join("")}</div>`;

/** The Q&A spot (the kit's <UplinkPageQA>): at least a marker, so Uplink's "Check site" finds it. */
export function qaHtml(path: string, seo: PageSeo | null): string {
  const marker = `data-uplink-qa="${escapeHtml(path)}" data-uplink-qa-version="${QA_VERSION}"`;
  const groups = visibleQuestions(seo);
  if (groups.length === 0) return `<div ${marker} hidden></div>`;
  const items = groups.flatMap((group) =>
    group.items.map((item) =>
      group.display === "collapsed"
        ? `<details class="uplink-qa-item"><summary class="uplink-qa-q">${escapeHtml(item.question)}</summary>${answerHtml(item.answer)}</details>`
        : `<div class="uplink-qa-item"><h3 class="uplink-qa-q">${escapeHtml(item.question)}</h3>${answerHtml(item.answer)}</div>`,
    ),
  );
  return (
    `<section ${marker} class="uplink-qa">` +
    `<script type="application/ld+json">${scriptJson(faqJsonLd(groups.flatMap((group) => group.items)))}</script>` +
    `<h2>Frequently asked questions</h2>${items.join("")}</section>`
  );
}

/**
 * What #root holds until the app mounts and replaces it: what a visitor without JavaScript, or a crawler,
 * sees. The app shows the same things itself: the legal links on Home, the Q&A spot on every page.
 */
export async function renderRoot(
  path: string,
  site: { legal: { label: string; path: string }[] } | null,
): Promise<string> {
  const seoPath = seoPathFor(path);
  const seo = await getPageSeo(seoPath);
  if (!seo) return "";
  const legal =
    seoPath === "/home" && site && site.legal.length > 0
      ? `<nav data-uplink-legal="1">${site.legal
          .map((link) => `<a href="${escapeHtml(link.path)}">${escapeHtml(link.label)}</a>`)
          .join(" · ")}</nav>`
      : "";
  return legal + qaHtml(seoPath, seo);
}
