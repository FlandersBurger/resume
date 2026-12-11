import { createHash } from "crypto";
// The analytics tags from Uplink → Integrations: what loads, in what order, and what never does.
import { getUplinkJson } from "@root/uplink";
import { forgetUplinkAnswers } from "@root/uplinkSite";
import {
  getIntegrations,
  inlineScript,
  integrationsHead,
  integrationsScriptHashes,
  integrationsLoader,
  parseIntegrations,
} from "@root/uplinkIntegrations";

jest.mock("@root/uplink", () => ({ getUplinkJson: jest.fn() }));
const mockGet = getUplinkJson as jest.MockedFunction<typeof getUplinkJson>;

const CREDIT = { name: "Uplink", url: "https://www.uplinkcms.com/?ref=site-credit", message: "Managed with Uplink." };

const analytics = {
  provider: "uplink_analytics",
  requires_consent: false,
  consent: null,
  scripts: [{ id: "uplink-analytics", strategy: "afterInteractive", inline: "window.counted=1;" }],
};
const googleAnalytics = {
  provider: "google_analytics",
  requires_consent: true,
  consent: null,
  scripts: [{ id: "ga", strategy: "afterInteractive", src: "https://www.googletagmanager.com/gtag/js?id=G-X" }],
};

beforeEach(() => {
  mockGet.mockReset();
  forgetUplinkAnswers();
});

describe("parseIntegrations", () => {
  it("keeps the tags that need no consent, with the credit", () => {
    const parsed = parseIntegrations({ integrations: [analytics, googleAnalytics], credit: CREDIT });
    expect(parsed.scripts.map((script) => script.id)).toEqual(["uplink-analytics"]);
    expect(parsed.credit).toEqual(CREDIT);
  });

  it("leaves out a cookie banner and anything whose consent flag is missing", () => {
    const banner = { ...analytics, consent: { adapter: "uplink" }, scripts: [] };
    const unflagged = { ...analytics, requires_consent: undefined };
    expect(parseIntegrations({ integrations: [banner, unflagged] }).scripts).toEqual([]);
  });

  it("drops a whole integration when one of its scripts is malformed", () => {
    const bad = {
      ...analytics,
      scripts: [...analytics.scripts, { id: "x", strategy: "afterInteractive", src: "http://insecure.example/x.js" }],
    };
    expect(parseIntegrations({ integrations: [bad] }).scripts).toEqual([]);
  });

  it("orders scripts beforeInteractive, afterInteractive, lazyOnload", () => {
    const tag = (id: string, strategy: string) => ({ id, strategy, inline: "" });
    const parsed = parseIntegrations({
      integrations: [
        {
          ...analytics,
          scripts: [tag("late", "lazyOnload"), tag("mid", "afterInteractive"), tag("first", "beforeInteractive")],
        },
      ],
    });
    expect(parsed.scripts.map((script) => script.id)).toEqual(["first", "mid", "late"]);
  });

  it("ignores a credit that isn't well formed", () => {
    expect(parseIntegrations({ integrations: [], credit: { ...CREDIT, name: "<b>" } }).credit).toBeNull();
    expect(parseIntegrations({ integrations: [], credit: { ...CREDIT, url: "http://x" } }).credit).toBeNull();
  });
});

describe("getIntegrations", () => {
  it("reads /api/v1/integrations", async () => {
    mockGet.mockResolvedValue({ data: { integrations: [analytics] } });
    const result = await getIntegrations();
    expect(mockGet).toHaveBeenCalledWith("/api/v1/integrations", expect.anything());
    expect(result.scripts).toHaveLength(1);
  });

  it("loads nothing when Uplink can't be read", async () => {
    mockGet.mockRejectedValue(new Error("down"));
    expect(await getIntegrations()).toEqual({ scripts: [], credit: null });
  });
});

describe("what the site serves", () => {
  const parsed = parseIntegrations({ integrations: [analytics], credit: CREDIT });

  it("puts the generator tag, the tags that load straight away and the loader in the head", () => {
    expect(integrationsHead(parsed)).toBe(
      '<meta name="generator" content="Uplink">' +
        '<script id="uplink-analytics">window.counted=1;</script>' +
        '<script data-uplink-integrations="4" src="/api/uplink-integrations.js" defer></script>',
    );
    expect(integrationsHead({ scripts: [], credit: null })).not.toContain("generator");
  });

  it("leaves lazy tags to the loader, and loads nothing on /uplink", () => {
    const lazy = parseIntegrations({
      integrations: [{ ...analytics, scripts: [{ id: "later", strategy: "lazyOnload", inline: "1;" }] }],
    });
    expect(integrationsHead(lazy)).not.toContain('id="later"');
    expect(integrationsHead(parsed, "/uplink")).not.toContain('id="uplink-analytics"');
  });

  it("allows each inline tag in the page by the hash of exactly its code", () => {
    const [hash] = integrationsScriptHashes(parsed);
    const code = integrationsHead(parsed).match(/<script id="uplink-analytics">(.*?)<\/script>/)![1];
    expect(hash).toBe(`'sha256-${createHash("sha256").update(code).digest("base64")}'`);
    expect(integrationsScriptHashes(parsed, "/uplink")).toEqual([]);
  });

  it("serves code that could end the tag early as its own file instead, with no hash", () => {
    const risky = parseIntegrations({
      integrations: [
        { ...analytics, scripts: [{ id: "risky", strategy: "afterInteractive", inline: "a='</script>';" }] },
      ],
    });
    expect(integrationsHead(risky)).toContain('<script id="risky" src="/api/uplink-integrations/risky.js" defer>');
    expect(integrationsScriptHashes(risky)).toEqual([]);
  });

  it("serves an inline tag as its own file, and only a known one", () => {
    expect(inlineScript(parsed, "uplink-analytics")).toBe("window.counted=1;");
    expect(inlineScript(parsed, "ga")).toBeNull();
  });

  it("injects each tag from this site, skipping the studio", () => {
    const loader = integrationsLoader(parsed);
    expect(loader).toContain('"src":"/api/uplink-integrations/uplink-analytics.js"');
    expect(loader).toContain("/^\\/uplink(\\/|$)/");
    expect(() => new Function(loader)).not.toThrow();
  });

  it("runs the tags in the browser, but not on /uplink", () => {
    const run = (pathname: string) => {
      const appended: { id: string; src: string }[] = [];
      const element = () => ({ setAttribute: jest.fn(), id: "", src: "", async: true });
      const document = {
        readyState: "complete",
        getElementById: () => null,
        createElement: element,
        head: { appendChild: (el: { id: string; src: string }) => appended.push(el) },
      };
      const window = { location: { pathname }, addEventListener: jest.fn() };
      const console = { info: jest.fn() };
      new Function("window", "document", "console", integrationsLoader(parsed))(window, document, console);
      return { appended, console };
    };
    const page = run("/home");
    expect(page.appended.map((el) => el.src)).toEqual(["/api/uplink-integrations/uplink-analytics.js"]);
    expect(page.console.info).toHaveBeenCalledTimes(1);
    const studio = run("/uplink");
    expect(studio.appended).toEqual([]);
    expect(studio.console.info).not.toHaveBeenCalled();
  });
});
