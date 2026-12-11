import crypto from "crypto";
import express, { Request, Response, Router } from "express";
import { expireUplinkTags, getLiveUplinkJson, UplinkError } from "@root/uplink";

// Uplink's site routes, adapted from its Next.js kit. Mount this before express.json():
// the webhook signature covers the raw body bytes.
export const uplinkRoute = Router();

const NO_STORE = "private, no-store";

// --- /uplink: the Uplink studio, framed full-screen and kept out of search engines ---

const studioPage = (host: string) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow, noimageindex">
<title>Uplink</title>
<style>html,body{margin:0;height:100%;background:#050505;color-scheme:dark}iframe{display:block;width:100vw;height:100dvh;border:0}</style>
</head>
<body>
<iframe title="Uplink" src="${host}" referrerpolicy="strict-origin-when-cross-origin" allow="clipboard-read; clipboard-write; fullscreen"></iframe>
</body>
</html>`;

uplinkRoute.get("/uplink", (_req: Request, res: Response) => {
  const host = new URL(process.env.UPLINK_HOST || "https://www.uplinkcms.com").origin;
  res.setHeader("X-Robots-Tag", "noindex, nofollow, noimageindex");
  res.setHeader("Cache-Control", NO_STORE);
  res.type("html").send(studioPage(host));
});

// --- /api/uplink-status: Uplink's uptime checker asks whether this server can read Uplink with its own key ---

type Reason = "missing_key" | "invalid_key" | "wrong_host" | "unreachable" | "uplink_error";
type Answer = { status: number; body: { uplink: "ok"; sites: string[] } | { uplink: "failing"; reason: Reason } };

const REUSE_MS = 15_000;
let lastStatus: { at: number; answer: Answer } | null = null;

const reasonFor = (error: unknown): Reason => {
  if (!(error instanceof UplinkError)) return "uplink_error";
  if (error.kind === "network") return "unreachable";
  if (error.kind !== "config") return "uplink_error";
  if (error.status === 401 || error.status === 403) return "invalid_key";
  if (error.status === 0 && /Missing UPLINK_API_KEY/.test(error.message)) return "missing_key";
  return "wrong_host";
};

const checkUplink = async (): Promise<Answer> => {
  try {
    const body = await getLiveUplinkJson<{ data?: { sites?: unknown } }>("/api/v1/heartbeat", { noCache: true });
    const listed = body.data?.sites;
    const sites = Array.isArray(listed) ? listed.filter((site): site is string => typeof site === "string") : [];
    return { status: 200, body: { uplink: "ok", sites } };
  } catch (error) {
    return { status: 503, body: { uplink: "failing", reason: reasonFor(error) } };
  }
};

uplinkRoute.get("/api/uplink-status", async (_req: Request, res: Response) => {
  const now = Date.now();
  if (!lastStatus || now - lastStatus.at > REUSE_MS) lastStatus = { at: now, answer: await checkUplink() };
  res.setHeader("Cache-Control", NO_STORE);
  res.status(lastStatus.answer.status).json(lastStatus.answer.body);
});

// --- /api/revalidate: Uplink's signed change webhook drops the cached answers it names ---

const TOLERANCE_SECONDS = 300;

export const uplinkSignature = (secret: string, timestamp: string, rawBody: string) =>
  crypto
    .createHmac("sha256", secret)
    .update(timestamp + "." + rawBody)
    .digest("hex");

uplinkRoute.post("/api/revalidate", express.raw({ type: "*/*", limit: "1mb" }), (req: Request, res: Response) => {
  const secret = process.env.UPLINK_WEBHOOK_SECRET;
  if (!secret) {
    res.status(503).json({ error: "UPLINK_WEBHOOK_SECRET is not set" });
    return;
  }

  const rawBody = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : "";
  const signatureHeader = req.get("x-uplink-signature");
  const timestampHeader = req.get("x-uplink-timestamp");
  if (!signatureHeader || !timestampHeader) {
    res.status(401).json({ error: "Missing signature headers" });
    return;
  }

  const timestamp = Number(timestampHeader);
  if (!Number.isFinite(timestamp)) {
    res.status(401).json({ error: "Malformed timestamp" });
    return;
  }
  if (Math.abs(Math.floor(Date.now() / 1000) - timestamp) > TOLERANCE_SECONDS) {
    res.status(401).json({ error: "Timestamp outside tolerance window" });
    return;
  }

  const [version, provided] = signatureHeader.split("=", 2);
  if (version !== "v1" || !provided) {
    res.status(401).json({ error: "Unsupported signature version" });
    return;
  }

  const expected = Buffer.from(uplinkSignature(secret, timestampHeader, rawBody));
  const given = Buffer.from(provided);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    res.status(401).json({ error: "Invalid signature" });
    return;
  }

  let payload: { tags?: unknown; event?: unknown };
  try {
    payload = JSON.parse(rawBody);
  } catch {
    res.status(400).json({ error: "Body is not JSON" });
    return;
  }
  const tags = Array.isArray(payload.tags) ? payload.tags.filter((tag): tag is string => typeof tag === "string") : [];
  expireUplinkTags(tags);
  res.json({ revalidated: tags.length, event: typeof payload.event === "string" ? payload.event : null });
});
