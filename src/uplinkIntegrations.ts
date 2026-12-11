// The analytics tags set up in Uplink → Your site → Integrations, adapted from Uplink's Next.js kit
// (<UplinkIntegrations />, lib/uplink-integrations.tsx + lib/uplink-consent.tsx).
//
//   • Uplink builds every script; this file only checks the shape and serves exactly what
//     /api/v1/integrations returned. Read through readUplink, so the repository backup answers
//     while Uplink is away.
//   • Only tags that need no consent load (Uplink's own cookieless analytics). Anything marked
//     requires_consent, and the cookie banner, is left out: no tracking is the safe failure. Adding
//     Google Analytics or a cookie banner in Uplink needs the kit's consent half ported first.
//   • An inline tag that loads straight away goes in the page itself, as Uplink wrote it (Uplink's
//     "Check site" reads the HTML without running it), and the Content-Security-Policy allows exactly
//     that code by its sha256 hash (integrationsScriptHashes) — there is no 'unsafe-inline'. Lazy tags,
//     and code that can't sit safely inside <script>, are served as their own same-origin file,
//     /api/uplink-integrations/{id}.js, which /api/uplink-integrations.js injects in Uplink's order.
//   • Nothing loads on /uplink — the studio is not site traffic.
import { createHash } from "crypto";
import { readUplink } from "@root/uplinkSite";

type Strategy = "beforeInteractive" | "afterInteractive" | "lazyOnload";

export interface IntegrationScript {
  id: string;
  strategy: Strategy;
  src?: string;
  inline?: string;
  attributes: Record<string, string>;
}

export interface UplinkCredit {
  name: string;
  url: string;
  message: string;
}

export interface SiteIntegrations {
  /** The tags that load for every visitor, in Uplink's order. */
  scripts: IntegrationScript[];
  credit: UplinkCredit | null;
}

/** The component version Uplink's "Check site" looks for (the kit's data-uplink-integrations). */
export const INTEGRATIONS_VERSION = "4";

const STRATEGIES: Strategy[] = ["beforeInteractive", "afterInteractive", "lazyOnload"];
const SCRIPT_ID = /^[A-Za-z0-9_-]{1,64}$/;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function parseScript(value: unknown): IntegrationScript | null {
  if (!isRecord(value)) return null;
  const { id, strategy, src, inline, attributes } = value;
  if (typeof id !== "string" || !SCRIPT_ID.test(id)) return null;
  if (!STRATEGIES.includes(strategy as Strategy)) return null;
  if (src !== undefined && (typeof src !== "string" || !src.startsWith("https://"))) return null;
  if (inline !== undefined && typeof inline !== "string") return null;
  if ((src === undefined) === (inline === undefined)) return null;
  const attrs: Record<string, string> = {};
  if (attributes !== undefined) {
    if (!isRecord(attributes)) return null;
    for (const [name, attr] of Object.entries(attributes)) {
      if (!/^data-[a-z-]{1,40}$/.test(name) || typeof attr !== "string") return null;
      attrs[name] = attr;
    }
  }
  return {
    id,
    strategy: strategy as Strategy,
    src: src as string | undefined,
    inline: inline as string | undefined,
    attributes: attrs,
  };
}

/** The credit, only when Uplink sent a well-formed one. */
function readCredit(data: Record<string, unknown>): UplinkCredit | null {
  const credit = data.credit;
  if (!isRecord(credit)) return null;
  const { name, url, message } = credit;
  if (typeof name !== "string" || !/^[A-Za-z0-9 .-]{1,40}$/.test(name)) return null;
  if (typeof url !== "string" || !url.startsWith("https://") || url.length > 300) return null;
  if (typeof message !== "string" || message.length > 500) return null;
  return { name, url, message };
}

/** The response's data, checked. Anything unexpected is left out, never guessed at. */
export function parseIntegrations(data: unknown): SiteIntegrations {
  if (!isRecord(data) || !Array.isArray(data.integrations)) return { scripts: [], credit: null };
  const scripts: IntegrationScript[] = [];
  for (const item of data.integrations) {
    if (!isRecord(item) || !Array.isArray(item.scripts)) continue;
    // Absent or anything but false means it waits for consent, which this site doesn't ask for.
    if (item.requires_consent !== false || item.consent != null) continue;
    const parsed = item.scripts.map(parseScript);
    if (parsed.some((script) => script === null)) continue;
    for (const script of parsed as IntegrationScript[]) {
      if (!scripts.some((other) => other.id === script.id)) scripts.push(script);
    }
  }
  const order = (script: IntegrationScript) => STRATEGIES.indexOf(script.strategy);
  return { scripts: [...scripts].sort((a, b) => order(a) - order(b)), credit: readCredit(data) };
}

/** What Uplink has set up, or nothing at all when it can't be read. */
export async function getIntegrations(): Promise<SiteIntegrations> {
  try {
    const body = await readUplink<{ data: unknown }>("/api/v1/integrations");
    return parseIntegrations(body.data);
  } catch {
    return { scripts: [], credit: null };
  }
}

/** The loader served at /api/uplink-integrations.js. */
export function integrationsLoader({ scripts, credit }: SiteIntegrations): string {
  const tags = scripts.map((script) => ({
    id: script.id,
    lazy: script.strategy === "lazyOnload",
    src: script.src ?? `/api/uplink-integrations/${script.id}.js`,
    attributes: script.attributes,
  }));
  const json = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");
  return `(function(){
var w=window,d=document,tags=${json(tags)},credit=${json(credit)};
if(/^\\/uplink(\\/|$)/.test(w.location.pathname))return;
if(credit)console.info("%c"+credit.name+"%c "+credit.message+" "+credit.url,"font-weight:bold","");
function inject(tag){if(d.getElementById(tag.id))return;var s=d.createElement("script");s.id=tag.id;for(var k in tag.attributes)s.setAttribute(k,tag.attributes[k]);s.src=tag.src;s.async=false;d.head.appendChild(s);}
tags.filter(function(t){return !t.lazy;}).forEach(inject);
var lazy=tags.filter(function(t){return t.lazy;});
if(lazy.length){if(d.readyState==="complete")lazy.forEach(inject);else w.addEventListener("load",function(){lazy.forEach(inject);},{once:true});}
})();
`;
}

/** An inline tag's code, served on its own; null when Uplink has no such tag for every visitor. */
export function inlineScript({ scripts }: SiteIntegrations, id: string): string | null {
  return scripts.find((script) => script.id === id && script.inline !== undefined)?.inline ?? null;
}

const attr = (value: string) => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

/** The tags that load straight away on this page, in Uplink's order; none on /uplink. */
const eagerScripts = (scripts: IntegrationScript[], path: string) =>
  /^\/uplink(\/|$)/.test(path) ? [] : scripts.filter((script) => script.strategy !== "lazyOnload");

/** Inline code that can go between <script> tags unchanged: nothing in it could end the tag early. */
const inlinable = (script: IntegrationScript): script is IntegrationScript & { inline: string } =>
  script.inline !== undefined && !/<\/script|<!--/i.test(script.inline);

/** The CSP source for each inline tag integrationsHead puts on this page ('sha256-…'). */
export function integrationsScriptHashes({ scripts }: SiteIntegrations, path = "/"): string[] {
  return eagerScripts(scripts, path)
    .filter(inlinable)
    .map((script) => `'sha256-${createHash("sha256").update(script.inline, "utf8").digest("base64")}'`);
}

/**
 * What goes in each page's <head>: the generator tag (when Uplink sends a credit), every tag that loads
 * straight away, in Uplink's order (so it is in the HTML itself, where Uplink's "Check site" looks), and
 * the loader, which skips tags already on the page and adds the lazy ones once the page has loaded.
 */
export function integrationsHead({ scripts, credit }: SiteIntegrations, path = "/"): string {
  const eager = eagerScripts(scripts, path).map((script) => {
    const extra = Object.entries(script.attributes)
      .map(([name, value]) => ` ${name}="${attr(value)}"`)
      .join("");
    if (inlinable(script)) return `<script id="${script.id}"${extra}>${script.inline}</script>`;
    const src = script.src ?? `/api/uplink-integrations/${script.id}.js`;
    return `<script id="${script.id}" src="${attr(src)}"${extra} defer></script>`;
  });
  return (
    (credit ? `<meta name="generator" content="${credit.name}">` : "") +
    eager.join("") +
    `<script data-uplink-integrations="${INTEGRATIONS_VERSION}" src="/api/uplink-integrations.js" defer></script>`
  );
}
