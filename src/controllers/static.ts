import express, { NextFunction, Request, Response, Router } from "express";
import fs from "fs";
import path from "path";
import { renderHead, renderRoot } from "@root/uplinkHead";
import { getIntegrations, integrationsScriptHashes } from "@root/uplinkIntegrations";
import { contentSecurityPolicy, CSP_HEADER } from "@root/securityHeaders";
import { getSiteData } from "@root/controllers/uplinkSite";
export const staticRoute = Router();

const CLIENT_DIR = path.resolve(__dirname, "../../dist/client");
const INDEX_HTML = path.join(CLIENT_DIR, "index.html");

// Vite's /assets files are content-hashed, so they can be cached forever; index.html must always revalidate.
// index: false — "/" goes through the page handler below like every other route, so it gets its head too.
staticRoute.use(
  express.static(CLIENT_DIR, {
    index: false,
    setHeaders: (res, filePath) => {
      if (filePath.includes(`${path.sep}assets${path.sep}`)) {
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      }
    },
  }),
);
staticRoute.use(express.static(__dirname + "/../../data"));
staticRoute.use(express.static(__dirname + "/../../resources", { maxAge: "1d" }));
staticRoute.use(express.static(__dirname + "/../../images", { maxAge: "1d" }));
staticRoute.use(express.static(__dirname + "/../../sounds", { maxAge: "1d" }));

// A missing hashed chunk means a tab from a previous deploy; don't answer it with index.html.
staticRoute.use("/assets", (_, res: Response) => {
  res.sendStatus(404);
});

// A path with a file extension that no static directory served is a missing file, not an app route.
staticRoute.get("/*splat", function (req: Request, res: Response, next: NextFunction) {
  if (path.extname(req.path)) {
    res.sendStatus(404);
    return;
  }
  next();
});

let indexTemplate: { mtimeMs: number; html: string } | null = null;

const readIndex = () => {
  const { mtimeMs } = fs.statSync(INDEX_HTML);
  if (!indexTemplate || indexTemplate.mtimeMs !== mtimeMs) {
    indexTemplate = { mtimeMs, html: fs.readFileSync(INDEX_HTML, "utf8") };
  }
  return indexTemplate.html;
};

/**
 * index.html with this page's theme, Search & sharing and site content from Uplink in its <head>, and in
 * #root what a visitor without JavaScript sees (the app replaces it when it mounts). scriptHashes are the
 * CSP sources for the inline scripts it carries.
 */
export async function renderPage(pagePath: string): Promise<{ html: string; scriptHashes: string[] }> {
  const site = await getSiteData().catch(() => null);
  const integrations = getIntegrations();
  const [head, root, scriptHashes] = await Promise.all([
    renderHead(pagePath, site, integrations),
    renderRoot(pagePath, site),
    integrations.then((read) => integrationsScriptHashes(read, pagePath)),
  ]);
  const html = readIndex()
    .replace("</head>", () => head + "</head>")
    .replace('<div id="root"></div>', () => `<div id="root">${root}</div>`);
  return { html, scriptHashes };
}

staticRoute.get("/{*splat}", async function (req: Request, res: Response, next: NextFunction) {
  try {
    const { html, scriptHashes } = await renderPage(req.path);
    res.setHeader(CSP_HEADER, contentSecurityPolicy(scriptHashes));
    res.setHeader("Cache-Control", "no-cache");
    res.type("html").send(html);
  } catch (error) {
    next(error);
  }
});
