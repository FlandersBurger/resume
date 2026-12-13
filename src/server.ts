require("module-alias/register");
import "@root/env";
import express, { NextFunction, Request, Response } from "express";
import compression from "compression";
import { initializeApp, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { WebSocketServer } from "@root/websockets";
import auth from "@root/auth";
import securityHeaders from "@root/securityHeaders";
import guestCors from "@root/guestCors";
import http from "http";
import { inspect } from "util";
import { redactSecrets } from "@root/http-client";

import { careLogRoute } from "@api/care-log";
import { emailRoute } from "@api/email";
import { quizzesRoute } from "@api/quizzes";
import { gamesRoute } from "@api/games";
import { KARAOKE_NOTICE_TOPIC, KARAOKE_ROOM_TOPIC, karaokeChannel, karaokeRoute } from "@api/karaoke";
import { postsRoute } from "@api/posts";
import { staticRoute } from "@root/controllers/static";
import { sitemapRoute } from "@root/controllers/sitemap";
import { llmsRoute } from "@root/controllers/llms";
import { uplinkRoute } from "@root/controllers/uplink";
import { uplinkSiteRoute } from "@root/controllers/uplinkSite";
import { uplinkAiVisits } from "@root/uplinkAiVisits";
import { telegramRoute } from "@api/telegram";
import { tenthingsCategoriesRoute } from "@api/tenthings/categories";
import { tenthingsGamesRoute } from "@api/tenthings/games";
import { tenthingsLanguagesRoute } from "@api/tenthings/languages";
import { tenthingsListsRoute } from "@api/tenthings/lists";
import { tenthingsMinigamesRoute } from "@api/tenthings/minigames";
import { tenthingsPauseRoute } from "@api/tenthings/pause";
import { tenthingsPlayersRoute } from "@api/tenthings/players";
import { tenthingsReviewsRoute } from "@api/tenthings/reviews";
import { tenthingsStatsRoute } from "@api/tenthings/stats";
import { tenthingsSearchRoute } from "@api/tenthings/search";
import { tenthingsSassRoute } from "@api/tenthings/sass";
import { usersRoute } from "@api/users";
import { tenthingsTelegramBotRoute } from "@api/tenthings/telegram";
import { initDiscordBot } from "@api/tenthings/discord";
import { redisConnect, subscribe } from "@root/queue";
import { WEB_EVENTS_TOPIC, WebEventsMessage } from "@tenthings/providers/web/renderer";
import { startEngineWorker } from "@tenthings/engine/worker";
import { startTranslationWorker } from "@tenthings/translations/worker";
import { warmSelectionCaches } from "@tenthings/lists";
import bot from "./connections/telegram";
import { tenthingsWebBotRoute } from "@api/tenthings/web";

const serviceAccount = require("../keys/resume-172205-firebase-adminsdk-r34t7-0028c702be.json");

const firebaseApp = initializeApp(
  {
    credential: cert(serviceAccount),
    databaseURL: "https://resume-172205.firebaseio.com",
  },
  "resume",
);

export const firebaseAuth = getAuth(firebaseApp);

const app = express();
app.use(compression());
// First, so every page an AI tool fetches is reported to Uplink Analytics.
app.use(uplinkAiVisits);
// Before express.json(): Uplink's webhook signature covers the raw body.
app.use(uplinkRoute);
app.use(express.json({ limit: "5mb" }));

app.disable("x-powered-by");
app.use(securityHeaders);
app.use("/api/tenthings/web", guestCors);
app.use(auth);
app.use("/api/care-log", careLogRoute);
app.use("/api/email", emailRoute);
app.use("/api/games", gamesRoute);
app.use("/api/karaoke", karaokeRoute);
app.use("/api/users", usersRoute);
app.use("/api/posts", postsRoute);
app.use("/api/quizzes", quizzesRoute);
app.use("/api/telegram", telegramRoute);

app.use("/api/tenthings/categories", tenthingsCategoriesRoute);
app.use("/api/tenthings/games", tenthingsGamesRoute);
app.use("/api/tenthings/languages", tenthingsLanguagesRoute);
app.use("/api/tenthings/lists", tenthingsListsRoute);
app.use("/api/tenthings/minigames", tenthingsMinigamesRoute);
app.use("/api/tenthings/pause", tenthingsPauseRoute);
app.use("/api/tenthings/players", tenthingsPlayersRoute);
app.use("/api/tenthings/reviews", tenthingsReviewsRoute);
app.use("/api/tenthings/stats", tenthingsStatsRoute);
app.use("/api/tenthings/search", tenthingsSearchRoute);
app.use("/api/tenthings/sass", tenthingsSassRoute);
app.use("/api/tenthings/web", tenthingsWebBotRoute);

app.use("/bots/tenthings", tenthingsTelegramBotRoute);

app.use(uplinkSiteRoute);
app.use(sitemapRoute);
app.use(llmsRoute);
app.use(staticRoute);

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error(describeError(err));
  res.status(500).send("Something broke!");
});
const port = process.env.PORT || 3000;
const server = http.createServer(app);

export const websocketServer = new WebSocketServer(server);

server.listen(port, async () => {
  console.log("Server", process.pid, "listening on", port);
  redisConnect();
  startEngineWorker();
  startTranslationWorker();
  warmSelectionCaches().catch((error) => console.error("Warming List selection failed", error));
  if (process.env.NODE_ENV === "production") {
    bot.notifyAdmin("<b>Started Ten Things</b>");
    initDiscordBot();
  }
  await subscribe("new_post", (post: any) => {
    websocketServer.broadcast("new_post", post);
  });
  await subscribe(WEB_EVENTS_TOPIC, (message: WebEventsMessage) => {
    websocketServer.broadcast(WEB_EVENTS_TOPIC, message);
  });
  await subscribe(KARAOKE_ROOM_TOPIC, (room: { code: string }) => {
    websocketServer.sendToRoom(karaokeChannel(room.code), KARAOKE_ROOM_TOPIC, room);
  });
  await subscribe(KARAOKE_NOTICE_TOPIC, (notice: { code: string }) => {
    websocketServer.sendToRoom(karaokeChannel(notice.code), KARAOKE_NOTICE_TOPIC, notice);
  });
  await subscribe("tenthings_message", (message: any) => {
    websocketServer.broadcast("tenthings_message", message);
  });
});

// Errors from libraries can carry request URLs, so these go through redactSecrets before they're logged.
const describeError = (error: unknown) =>
  redactSecrets(error instanceof Error ? (error.stack ?? error.message) : inspect(error, { depth: 2 }));

process
  .on("unhandledRejection", (reason) => {
    console.error("Unhandled Rejection:", describeError(reason));
  })
  .on("uncaughtException", (err) => {
    console.error("Uncaught Exception:", describeError(err));
    process.exit(1);
  });
