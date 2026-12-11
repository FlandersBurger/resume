import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import styled from "styled-components";
import http from "../services/http";
import { useSite } from "../services/site";

// --- Theme preview (adapted from Uplink's kit, lib/uplink-theme-preview.tsx) ---
// Someone trying out a theme in Uplink opens https://this-site/?uplink_theme_preview=…; only their
// browser shows it, laid over the live theme, with a bar to leave the preview.

const PARAM = "uplink_theme_preview";
const STORE = "uplink-theme-preview";
const TOKEN = /^uthp_[A-Za-z0-9_-]{43}$/;
const MAX_CSS = 32 * 1024;

function safeCss(value: unknown): string {
  if (typeof value !== "string" || value.length > MAX_CSS) return "";
  if (/[<>\\]|@import|javascript:/i.test(value)) return "";
  return value;
}

function readPreviewToken(): string | null {
  const url = new URL(window.location.href);
  const fromUrl = url.searchParams.get(PARAM);
  if (fromUrl !== null) {
    url.searchParams.delete(PARAM);
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    if (!TOKEN.test(fromUrl)) return null;
    try {
      sessionStorage.setItem(STORE, fromUrl);
    } catch {
      // Storage blocked: the preview still shows on this page.
    }
    return fromUrl;
  }
  try {
    const stored = sessionStorage.getItem(STORE);
    return stored && TOKEN.test(stored) ? stored : null;
  } catch {
    return null;
  }
}

function forgetPreview() {
  try {
    sessionStorage.removeItem(STORE);
  } catch {
    // Nothing was stored.
  }
}

/** The preview bar: plain DOM with inline styles, so it looks the same whatever the theme. Uplink's own wording. */
function showBar(text: string, action: string, onAction: () => void): HTMLElement {
  const bar = document.createElement("div");
  bar.setAttribute("data-uplink-theme-preview-bar", "1");
  bar.setAttribute("role", "status");
  Object.assign(bar.style, {
    position: "fixed",
    left: "50%",
    bottom: "16px",
    transform: "translateX(-50%)",
    zIndex: "2147483647",
    display: "flex",
    alignItems: "center",
    gap: "12px",
    maxWidth: "calc(100% - 32px)",
    padding: "8px 8px 8px 16px",
    borderRadius: "999px",
    background: "#111827",
    color: "#ffffff",
    font: "500 13px/1.4 system-ui, -apple-system, sans-serif",
    boxShadow: "0 4px 16px rgba(0, 0, 0, 0.25)",
  });
  const label = document.createElement("span");
  label.textContent = text;
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = action;
  Object.assign(button.style, {
    flexShrink: "0",
    border: "0",
    borderRadius: "999px",
    padding: "6px 12px",
    background: "#ffffff",
    color: "#111827",
    font: "inherit",
    cursor: "pointer",
  });
  button.addEventListener("click", () => {
    onAction();
    bar.remove();
  });
  bar.append(label, button);
  document.body.appendChild(bar);
  return bar;
}

export function UplinkThemePreview() {
  useEffect(() => {
    const token = readPreviewToken();
    if (!token) return;
    let style: HTMLStyleElement | null = null;
    let bar: HTMLElement | null = null;
    let cancelled = false;
    fetch("/api/uplink-theme-preview?token=" + encodeURIComponent(token), { cache: "no-store" })
      .then(async (res) => {
        const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
        if (cancelled) return;
        if (!res.ok || !body) {
          if (res.status === 404) forgetPreview();
          bar = showBar(
            res.status === 404
              ? "This theme preview has ended. You are seeing the live site."
              : "The theme preview could not be loaded. You are seeing the live site.",
            "Close",
            () => {},
          );
          return;
        }
        style = document.createElement("style");
        style.setAttribute("data-uplink-theme-preview", "1");
        style.textContent = safeCss(body.css);
        document.head.appendChild(style);
        window.dispatchEvent(new Event("uplink:theme-preview"));
        const name = typeof body.label === "string" && body.label ? "“" + body.label + "”" : "with unpublished changes";
        bar = showBar("Previewing the theme " + name + " — only you can see it.", "Exit preview", () => {
          forgetPreview();
          style?.remove();
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      style?.remove();
      bar?.remove();
    };
  }, []);
  return null;
}

// --- Search & sharing on client-side navigation (the first page load gets it from the server) ---

interface ClientSeo {
  title: string | null;
  description: string | null;
  canonical: string | null;
  ogTitle: string | null;
  ogDescription: string | null;
  ogUrl: string | null;
  questions?: QaGroup[];
}

interface QaGroup {
  display: "shown" | "collapsed";
  items: { question: string; answer: string }[];
}

function setHeadTag(selector: string, create: () => HTMLElement, attribute: string, value: string | null) {
  let element = document.head.querySelector<HTMLElement>(selector);
  if (!value) {
    element?.remove();
    return;
  }
  if (!element) {
    element = create();
    document.head.appendChild(element);
  }
  element.setAttribute(attribute, value);
}

const meta = (attr: "name" | "property", key: string) => () => {
  const element = document.createElement("meta");
  element.setAttribute(attr, key);
  return element;
};

export function applySeo(seo: ClientSeo) {
  if (seo.title) document.title = seo.title;
  setHeadTag('meta[name="description"]', meta("name", "description"), "content", seo.description);
  setHeadTag(
    'link[rel="canonical"]',
    () => {
      const link = document.createElement("link");
      link.rel = "canonical";
      return link;
    },
    "href",
    seo.canonical,
  );
  setHeadTag('meta[property="og:title"]', meta("property", "og:title"), "content", seo.ogTitle);
  setHeadTag('meta[property="og:description"]', meta("property", "og:description"), "content", seo.ogDescription);
  setHeadTag('meta[property="og:url"]', meta("property", "og:url"), "content", seo.ogUrl);
}

// --- The Q&A spot (the kit's <UplinkPageQA>; the server writes the same into #root for crawlers) ---
// The person chooses in Uplink whether a page's questions show, collapsed or not, or are for AI tools only.

const QaSection = styled.section`
  margin-block: var(--uplink-section, 3rem);
  .uplink-qa-item {
    border-top: 1px solid var(--border-color, rgba(127, 127, 127, 0.3));
    padding-block: 1rem;
  }
  .uplink-qa-q {
    font-size: 1.1em;
    font-weight: 600;
    margin: 0;
  }
  summary.uplink-qa-q {
    cursor: pointer;
  }
  .uplink-qa-a {
    color: var(--text-secondary);
    margin-top: 0.5rem;
    p {
      margin: 0 0 0.5rem;
      white-space: pre-line;
    }
  }
`;

function Answer({ text }: { text: string }) {
  return (
    <div className="uplink-qa-a">
      {text.split(/\n{2,}/).map((paragraph, i) => (
        <p key={i}>{paragraph}</p>
      ))}
    </div>
  );
}

function PageQA({ path, groups }: { path: string; groups: QaGroup[] }) {
  if (groups.length === 0) return null;
  return (
    <QaSection className="uplink-qa" data-uplink-qa={path} data-uplink-qa-version="2">
      <h2>Frequently asked questions</h2>
      {groups.flatMap((group, g) =>
        group.items.map((item, i) =>
          group.display === "collapsed" ? (
            <details key={`${g}-${i}`} className="uplink-qa-item">
              <summary className="uplink-qa-q">{item.question}</summary>
              <Answer text={item.answer} />
            </details>
          ) : (
            <div key={`${g}-${i}`} className="uplink-qa-item">
              <h3 className="uplink-qa-q">{item.question}</h3>
              <Answer text={item.answer} />
            </div>
          ),
        ),
      )}
    </QaSection>
  );
}

/** Keeps the head's tags in step on client-side navigation, and shows the page's visible questions. */
export function UplinkPageSeo() {
  const { pathname } = useLocation();
  const first = useRef(true);
  const [page, setPage] = useState<{ path: string; questions: QaGroup[] } | null>(null);
  useEffect(() => {
    // On the first load the server already put this page's tags in the HTML.
    const serverRendered = first.current && !!document.getElementById("site-data");
    first.current = false;
    let active = true;
    http
      .get<ClientSeo | null>("/api/site/seo", { params: { path: pathname } })
      .then(({ data }) => {
        if (!active) return;
        if (data && !serverRendered) applySeo(data);
        setPage({ path: pathname, questions: data?.questions ?? [] });
      })
      .catch(() => {
        if (active) setPage(null);
      });
    return () => {
      active = false;
    };
  }, [pathname]);
  return page && page.path === pathname ? <PageQA path={pathname} groups={page.questions} /> : null;
}

// --- "Powered by Uplink" (adapted from the kit's lib/uplink-credit.tsx) ---
// Required on Uplink's Free plan; Uplink decides whether it shows. Never hide it.

const Footer = styled.footer`
  text-align: center;
  font-size: 12px;
  color: var(--text-muted);
  padding: 8px 0 16px;
`;

export function UplinkPoweredBy() {
  const { credit } = useSite();
  if (!credit) return null;
  return (
    <Footer>
      <a
        href="/uplink"
        data-uplink-credit="1"
        style={{ display: "inline-flex", alignItems: "center", gap: "0.4em", color: "inherit" }}
      >
        <span>Powered by</span>
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="-1 -46.5 134.5 59.64"
          fill="none"
          role="img"
          aria-label="Uplink"
          style={{ height: "1.1em", width: "auto" }}
        >
          <title>Uplink</title>
          <g transform="translate(-2.91 0)">
            <path
              d="M5.875 -29.24V-12.97A 10.64 10.64 0 0 0 27.15 -12.97V-42.53"
              fill="none"
              stroke="currentColor"
              strokeWidth={5.93}
              strokeLinecap="round"
            />
            <path
              d="M41.29 12.14H35.36V-24.29H41.29V-21.2Q42.48 -22.85 44.21 -23.88Q45.95 -24.92 48.28 -24.92Q50.95 -24.92 53.26 -23.92Q55.57 -22.93 57.33 -21.16Q59.09 -19.4 60.07 -17.1Q61.05 -14.79 61.05 -12.14Q61.05 -9.5 60.07 -7.16Q59.09 -4.83 57.33 -3.07Q55.57 -1.31 53.26 -0.32Q50.95 0.68 48.28 0.68Q45.95 0.68 44.21 -0.35Q42.48 -1.38 41.29 -3.04ZM48.21 -19.21Q46.36 -19.21 44.9 -18.25Q43.45 -17.29 42.62 -15.69Q41.8 -14.09 41.8 -12.14Q41.8 -10.2 42.62 -8.58Q43.45 -6.97 44.9 -6.01Q46.36 -5.05 48.21 -5.05Q50.08 -5.05 51.63 -6Q53.19 -6.95 54.11 -8.56Q55.03 -10.18 55.03 -12.14Q55.03 -14.09 54.11 -15.69Q53.19 -17.29 51.64 -18.25Q50.1 -19.21 48.21 -19.21ZM64.84 0V-36.43H70.77V0ZM76.01 -24.29H81.94V0H76.01ZM79.03 -27.42Q77.71 -27.42 76.82 -28.28Q75.92 -29.14 75.92 -30.45Q75.92 -31.74 76.82 -32.62Q77.71 -33.49 79 -33.49Q80.29 -33.49 81.17 -32.62Q82.06 -31.74 82.06 -30.45Q82.06 -29.14 81.19 -28.28Q80.31 -27.42 79.03 -27.42ZM109.43 -15.35V0H103.51V-13.79Q103.51 -15.23 102.8 -16.41Q102.1 -17.58 100.92 -18.27Q99.74 -18.97 98.31 -18.97Q96.88 -18.97 95.7 -18.27Q94.52 -17.58 93.83 -16.41Q93.14 -15.23 93.14 -13.79V0H87.21L87.19 -24.29H93.11L93.14 -22.12Q94.37 -23.44 96.1 -24.2Q97.82 -24.97 99.81 -24.97Q102.46 -24.97 104.65 -23.67Q106.83 -22.37 108.13 -20.19Q109.43 -18.02 109.43 -15.35ZM135.39 0H128.57L123.03 -9.54L119.63 -5.49V0H113.71V-36.43H119.63V-14.69L127.67 -24.29H135.42L127.09 -14.35Z"
              fill="currentColor"
            />
          </g>
        </svg>
      </a>
    </Footer>
  );
}
