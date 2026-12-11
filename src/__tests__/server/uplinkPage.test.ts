// What Uplink's "Check site" reads from the HTML the server sends: the home page's tags, the Q&A spot,
// the legal links, and the sitemap and robots.txt.
import express from "express";
import { AddressInfo } from "net";
import { getUplinkJson } from "@root/uplink";
import { forgetUplinkAnswers } from "@root/uplinkSite";
import { qaHtml, renderHead, renderRoot, seoForClient, type PageSeo } from "@root/uplinkHead";
import { sitemapRoute } from "@root/controllers/sitemap";

jest.mock("@root/uplink", () => ({ getUplinkJson: jest.fn() }));
const mockGet = getUplinkJson as jest.MockedFunction<typeof getUplinkJson>;

const homeSeo = (overrides: Partial<PageSeo> = {}): PageSeo => ({
  path: "/home",
  kind: "page",
  label: "Home",
  title: "Laurent Debacker — Full Stack Developer",
  description: "Résumé",
  canonical: "https://belgocanadian.com/home",
  robots: { index: true, follow: true },
  open_graph: {
    type: "website",
    title: null,
    description: null,
    url: "https://belgocanadian.com/home",
    site_name: null,
    image: null,
  },
  x: { card: "summary", site: null, title: null, description: null },
  json_ld: [{ "@type": "WebPage" }],
  verification: { google: null, bing: null },
  faq: { display: "ai_only", items: [{ question: "Where?", answer: "Duncan." }], common: null },
  ...overrides,
});

const BUSINESS_LD = { "@context": "https://schema.org", "@type": "Organization", name: "Laurent Debacker" };

/** Uplink answering as it does for this site: only /home is a Search & sharing page. */
function uplinkAnswers(seo: PageSeo = homeSeo()) {
  mockGet.mockImplementation(async (path, options) => {
    const params = (options?.searchParams ?? {}) as Record<string, string>;
    if (path === "/api/v1/seo") {
      if (params.format === "sitemap") {
        return { data: [{ url: "https://belgocanadian.com/home", last_modified: "2026-12-10T20:51:50Z" }] } as never;
      }
      if (params.format === "robots") return { data: { text: "User-agent: *\nDisallow: /uplink\n" } } as never;
      if (params.path === "/home") return { data: seo } as never;
      return { data: { ...seo, path: params.path, label: null, kind: "none", json_ld: [] } } as never;
    }
    if (path === "/api/v1/business-info") return { data: { favicon: null, json_ld: BUSINESS_LD } } as never;
    throw new Error("not mocked: " + path);
  });
}

const site = {
  legal: [
    { label: "Privacy Policy", path: "/policy" },
    { label: "Terms of Service", path: "/terms" },
  ],
};

beforeEach(() => {
  mockGet.mockReset();
  forgetUplinkAnswers();
});

describe("the home page", () => {
  it("gives / the Search & sharing tags of /home, where Uplink keeps the home page", async () => {
    uplinkAnswers();
    const head = await renderHead("/", null);
    expect(head).toContain("<title>Laurent Debacker — Full Stack Developer</title>");
    expect(head).toContain('{"@type":"WebPage"}');
    expect(mockGet).toHaveBeenCalledWith("/api/v1/seo", { searchParams: { path: "/home" } });
  });

  it("carries Business info's JSON-LD on the home page only", async () => {
    uplinkAnswers();
    expect(await renderHead("/home", null)).toContain(JSON.stringify(BUSINESS_LD));
    expect(await renderHead("/", null)).toContain(JSON.stringify(BUSINESS_LD));
    expect(await renderHead("/skills", null)).not.toContain('"Organization"');
  });

  it("links the legal pages from the HTML the server sends", async () => {
    uplinkAnswers();
    const root = await renderRoot("/", site);
    expect(root).toContain('<a href="/policy">Privacy Policy</a> · <a href="/terms">Terms of Service</a>');
    expect(await renderRoot("/skills", site)).not.toContain("/policy");
  });

  it("leaves #root empty when Uplink can't be reached", async () => {
    mockGet.mockRejectedValue(new Error("down"));
    expect(await renderRoot("/home", site)).toBe("");
  });
});

describe("the Q&A spot", () => {
  it("is a hidden marker while the questions are for AI tools only", () => {
    expect(qaHtml("/home", homeSeo())).toBe('<div data-uplink-qa="/home" data-uplink-qa-version="2" hidden></div>');
  });

  it("shows visible questions with one FAQPage for exactly those", () => {
    const seo = homeSeo({
      faq: {
        display: "collapsed",
        items: [{ question: "Is <this> safe?", answer: "Yes.\n\nReally." }],
        common: { display: "shown", items: [{ question: "How can I contact you?", answer: "Use the form." }] },
      },
    });
    const html = qaHtml("/home", seo);
    expect(html).toContain('<section data-uplink-qa="/home" data-uplink-qa-version="2" class="uplink-qa">');
    expect(html).toContain('<summary class="uplink-qa-q">Is &lt;this&gt; safe?</summary>');
    expect(html).toContain("<p>Yes.</p><p>Really.</p>");
    expect(html).toContain('<h3 class="uplink-qa-q">How can I contact you?</h3>');
    expect(html).toContain('"@type":"FAQPage"');
    expect(html.match(/"@type":"Question"/g)).toHaveLength(2);
    expect(html).not.toContain("<this>");
  });

  it("sends the app only the questions a visitor can see", () => {
    expect(seoForClient(homeSeo()).questions).toEqual([]);
    const shown = homeSeo({ faq: { display: "shown", items: [{ question: "Q", answer: "A" }] } });
    expect(seoForClient(shown).questions).toEqual([{ display: "shown", items: [{ question: "Q", answer: "A" }] }]);
  });
});

describe("sitemap and robots.txt", () => {
  const app = express().use(sitemapRoute);
  const get = async (path: string) => {
    const server = app.listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    try {
      const res = await fetch("http://127.0.0.1:" + (server.address() as AddressInfo).port + path);
      return { type: (res.headers.get("content-type") ?? "").split(";")[0], text: await res.text() };
    } finally {
      server.close();
    }
  };

  it("serves Uplink's sitemap", async () => {
    uplinkAnswers();
    const res = await get("/sitemap.xml");
    expect(res.type).toBe("application/xml");
    expect(res.text).toContain("<loc>https://belgocanadian.com/home</loc>");
    expect(res.text).toContain("<lastmod>2026-12-10T20:51:50Z</lastmod>");
    expect(res.text).not.toContain("/tenthings");
  });

  it("falls back to the site's own pages when Uplink can't be reached", async () => {
    mockGet.mockRejectedValue(new Error("down"));
    const res = await get("/sitemap.xml");
    expect(res.text).toContain("<loc>https://belgocanadian.com/tenthings</loc>");
    expect(res.text).toContain("<loc>https://belgocanadian.com/policy</loc>");
  });

  it("serves Uplink's robots.txt, with its own as the fallback", async () => {
    uplinkAnswers();
    expect((await get("/robots.txt")).text).toBe("User-agent: *\nDisallow: /uplink\n");
    mockGet.mockReset();
    forgetUplinkAnswers();
    mockGet.mockRejectedValue(new Error("down"));
    expect((await get("/robots.txt")).text).toContain("Sitemap: https://belgocanadian.com/sitemap.xml");
  });
});
