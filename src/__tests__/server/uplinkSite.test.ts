// Reading the site from Uplink: images, lists, and what goes in each page's <head>.
import { getUplinkJson } from "@root/uplink";
import { forgetUplinkAnswers, getListItems, toSiteImage } from "@root/uplinkSite";
import { personJsonLd, renderHead, safeCss, scriptJson, type PageSeo } from "@root/uplinkHead";

jest.mock("@root/uplink", () => ({ getUplinkJson: jest.fn() }));
const mockGet = getUplinkJson as jest.MockedFunction<typeof getUplinkJson>;

const ID = "aaccb304-7069-4d00-b50e-c12845d1a5d2";
const media = (overrides: Record<string, unknown> = {}) => ({
  image_url: `https://uplink.example/api/v1/media/${ID}/image?v=3`,
  file_name: "amazon logo.png",
  mime_type: "image/png",
  width: 400,
  height: 200,
  altText: "Amazon logo",
  blur_data_url: "data:image/png;base64,xx",
  ...overrides,
});

beforeEach(() => {
  mockGet.mockReset();
  forgetUplinkAnswers();
});

describe("toSiteImage", () => {
  it("points an Uplink image at this site's own media route", () => {
    expect(toSiteImage(media())).toEqual({
      src: `/api/media/${ID}/amazon%20logo.png?v=3`,
      width: 400,
      height: 200,
      alt: "Amazon logo",
      blur: "data:image/png;base64,xx",
      fixed: false,
    });
  });

  it("keeps the same media route for an image read from the repository backup", () => {
    const fromBackup = media({ image_url: "/uplink-backup/media/amazon-logo-aaccb304-v3.png", id: ID, version: 3 });
    expect(toSiteImage(fromBackup)?.src).toBe(`/api/media/${ID}/amazon%20logo.png?v=3`);
  });

  it("drops a backed-up image without a valid id or version", () => {
    const path = "/uplink-backup/media/x-v3.png";
    expect(toSiteImage(media({ image_url: path, id: "nope", version: 3 }))).toBeNull();
    expect(toSiteImage(media({ image_url: path, id: ID }))).toBeNull();
    expect(toSiteImage(media({ image_url: "/elsewhere/x.png", id: ID, version: 3 }))).toBeNull();
  });

  it("sends SVG and GIF as uploaded", () => {
    expect(toSiteImage(media({ mime_type: "image/svg+xml" }))?.fixed).toBe(true);
    expect(toSiteImage(media({ mime_type: "image/gif" }))?.fixed).toBe(true);
  });

  it("falls back to alt_text, then to no alt", () => {
    expect(toSiteImage(media({ altText: undefined, alt_text: "Old alt" }))?.alt).toBe("Old alt");
    expect(toSiteImage(media({ altText: undefined }))?.alt).toBe("");
  });

  it("refuses anything that is not an Uplink media URL with a version", () => {
    expect(toSiteImage(null)).toBeNull();
    expect(toSiteImage("https://example.com/a.png")).toBeNull();
    expect(toSiteImage(media({ image_url: "https://evil.example/x.png?v=1" }))).toBeNull();
    expect(toSiteImage(media({ image_url: `https://uplink.example/api/v1/media/${ID}/image` }))).toBeNull();
  });
});

describe("getListItems", () => {
  const answer = (path: string, params?: Record<string, unknown>) => {
    if (params?.type === "list") return { data: [{ id: "L1", slug: "jobs", sort_order: 0, fields: {} }] };
    if (params?.parent_id === "L1")
      return {
        data: [
          { id: "b", slug: "b", sort_order: 2, fields: { name: "Second" } },
          { id: "a", slug: "a", sort_order: 1, fields: { name: "First" } },
          { id: "c", slug: "c", sort_order: null, fields: null },
        ],
      };
    throw new Error("unexpected " + path);
  };

  it("returns a list's items in their Uplink order", async () => {
    mockGet.mockImplementation(async (path, options) => answer(path, options?.searchParams as Record<string, unknown>));
    await expect(getListItems("jobs")).resolves.toEqual([{}, { name: "First" }, { name: "Second" }]);
  });

  it("returns nothing for a list that isn't published", async () => {
    mockGet.mockImplementation(async (path, options) => answer(path, options?.searchParams as Record<string, unknown>));
    await expect(getListItems("missing")).resolves.toEqual([]);
  });

  it("keeps serving the last good answer while Uplink is down", async () => {
    mockGet.mockImplementation(async (path, options) => answer(path, options?.searchParams as Record<string, unknown>));
    await getListItems("jobs");
    mockGet.mockRejectedValue(new Error("down"));
    await expect(getListItems("jobs")).resolves.toHaveLength(3);
  });

  describe("images Uplink sent bare", () => {
    const PATH = "client/Quiz Google/up-1-angkor.png";
    const answerWithBare = (path: string, params?: Record<string, unknown>) => {
      if (path === "/api/v1/media")
        return {
          data: [
            {
              id: ID,
              version: 3,
              storage_path: PATH,
              url: `https://uplink.example/api/v1/media/${ID}/image?v=3`,
              file_name: "angkor.png",
              mime_type: "image/png",
              width: 767,
              height: 656,
              alt_text: "Temple",
              blur_data_url: null,
            },
          ],
        };
      if (params?.type === "list") return { data: [{ id: "Q", slug: "quiz-items", sort_order: 0, fields: {} }] };
      if (params?.parent_id === "Q")
        return {
          data: [
            { id: "a", slug: "a", sort_order: 1, fields: { answer: "Angkor", photo: { path: PATH, url: "signed" } } },
            { id: "b", slug: "b", sort_order: 2, fields: { answer: "Gone", photo: { path: "client/x/missing.png" } } },
          ],
        };
      throw new Error("unexpected " + path);
    };

    it("looks them up in the media library so they can be shown", async () => {
      mockGet.mockImplementation(async (path, options) =>
        answerWithBare(path, options?.searchParams as Record<string, unknown>),
      );
      const [found, missing] = await getListItems("quiz-items");
      expect(toSiteImage(found.photo)).toMatchObject({ src: `/api/media/${ID}/angkor.png?v=3`, alt: "Temple" });
      expect(toSiteImage(missing.photo)).toBeNull();
    });

    it("doesn't read the media library when every image came expanded", async () => {
      mockGet.mockImplementation(async (path, options) =>
        answer(path, options?.searchParams as Record<string, unknown>),
      );
      await getListItems("jobs");
      expect(mockGet).not.toHaveBeenCalledWith("/api/v1/media", expect.anything());
    });
  });
});

describe("head helpers", () => {
  it("drops theme CSS that could leave its <style> element", () => {
    expect(safeCss(":root{--a:#fff}")).toBe(":root{--a:#fff}");
    expect(safeCss("</style><script>alert(1)</script>")).toBe("");
    expect(safeCss("@import url(x)")).toBe("");
  });

  it("keeps JSON from closing its <script> element", () => {
    expect(scriptJson({ a: "</script>" })).not.toContain("</script>");
  });

  const seo = {
    canonical: "https://belgocanadian.com/home",
    open_graph: { url: null },
  } as unknown as PageSeo;
  const site = {
    business: {
      name: "Laurent Debacker",
      tagline: "Developer",
      logomark: { src: "/api/media/x/me.jpg?v=1" },
      serviceArea: "Ottawa, ON, Canada",
      social: [{ href: "https://github.com/x" }],
      email: { display: "a@b.c", href: "mailto:a@b.c" },
      phone: { display: "1", href: "tel:1" },
    },
    text: { "home.degree": { text: "HoGent" } },
    languages: [{ englishName: "Dutch" }],
  };

  it("describes the Person on /home without email or phone", () => {
    const person = personJsonLd(site, seo);
    expect(person).toMatchObject({
      name: "Laurent Debacker",
      image: "https://belgocanadian.com/api/media/x/me.jpg?v=1",
      address: { addressLocality: "Ottawa", addressRegion: "ON", addressCountry: "Canada" },
      alumniOf: { name: "HoGent" },
      knowsLanguage: ["Dutch"],
    });
    expect(JSON.stringify(person)).not.toMatch(/a@b\.c|tel:/);
  });

  it("still renders the theme hooks and site data when Uplink is down", async () => {
    mockGet.mockRejectedValue(new Error("down"));
    const head = await renderHead("/home", site);
    expect(head).toContain('<style data-uplink-theme="1"></style>');
    expect(head).toContain('src="/api/uplink-motion.js"');
    expect(head).toContain('<script id="site-data" type="application/json">');
    expect(head).not.toContain("<title>");
  });
});
