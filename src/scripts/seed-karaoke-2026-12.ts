// Seeds the karaoke catalog with the most-viewed embeddable songs of a few big karaoke channels,
// so guests can search for songs before anyone has sung them. Sing King is left out: its videos
// can't be played outside YouTube.
//
//   npx tsx --env-file=.env src/scripts/seed-karaoke-2026-12.ts                  dry run: writes the picks to karaoke-seed.tsv
//   npx tsx --env-file=.env src/scripts/seed-karaoke-2026-12.ts --apply          adds the picks to the catalog
//   options: --limit=1000 --region=CA --out=karaoke-seed.tsv --cache=karaoke-seed-cache.json
//
// Quota: 2 units per 50 uploads (one page of the uploads playlist, one videos.list), about 1,100 in all.
// Every page fetched is kept in the cache file, so a run cut off by the daily quota resumes where it stopped
// the next day. Delete the cache to fetch fresh view counts.
// --apply only inserts songs the catalog doesn't have: songs guests already queued keep their counts.
//
// Imports only pure modules: importing the models would start the bots.
import fs from "node:fs";
import { createConnection } from "mongoose";
import { pickSeedSongs, seedRejection, SeedVideo } from "@utils/karaoke-seed";

const CHANNELS = ["@StingrayKaraoke", "@ZoomKaraokeOfficial", "@karafun", "@CCKaraoke"];

const option = (name: string, fallback: string) =>
  process.argv.find((arg) => arg.startsWith(`--${name}=`))?.split("=")[1] ?? fallback;
const apply = process.argv.includes("--apply");
const limit = Number(option("limit", "1000"));
const region = option("region", "CA").toUpperCase();
const out = option("out", "karaoke-seed.tsv");
const cacheFile = option("cache", "karaoke-seed-cache.json");

let units = 0;
// The key is capped at about 50 requests a minute, and YouTube words that the same as running out of the
// daily quota. So a quota error waits a minute and retries; five in a row means the day's quota is gone.
const QUOTA_RETRIES = 5;
const youtube = async <T>(path: string, retries = QUOTA_RETRIES): Promise<T> => {
  units++;
  const response = await fetch(`https://www.googleapis.com/youtube/v3/${path}&key=${process.env.YOUTUBE_TOKEN}`);
  const body = await response.json();
  const quota = body?.error?.errors?.some(({ reason }: { reason?: string }) => reason === "quotaExceeded");
  if (quota && retries > 0) {
    process.stdout.write(" (rate limited, waiting a minute)");
    await new Promise((resolve) => setTimeout(resolve, 65_000));
    return youtube<T>(path, retries - 1);
  }
  if (!response.ok) throw new Error(`${path.split("?")[0]}: ${body?.error?.message ?? response.status}`);
  return body as T;
};

const uploadsOf = async (handle: string) => {
  const { items } = await youtube<{ items?: { contentDetails: { relatedPlaylists: { uploads: string } } }[] }>(
    `channels?part=contentDetails&forHandle=${encodeURIComponent(handle)}`,
  );
  if (!items?.length) throw new Error(`No channel ${handle}`);
  return items[0].contentDetails.relatedPlaylists.uploads;
};

// What was fetched so far, saved after every page: a run that hits the daily quota picks up from here.
type Progress = { playlist: string; videos: SeedVideo[]; nextPageToken: string; done: boolean };
const cache: Record<string, Progress> = fs.existsSync(cacheFile) ? JSON.parse(fs.readFileSync(cacheFile, "utf8")) : {};
const save = () => fs.writeFileSync(cacheFile, JSON.stringify(cache));

const videosOf = async (handle: string) => {
  const progress = (cache[handle] ??= {
    playlist: await uploadsOf(handle),
    videos: [],
    nextPageToken: "",
    done: false,
  });
  save();
  while (!progress.done) {
    const pageToken = progress.nextPageToken;
    const page = await youtube<{ items: { contentDetails: { videoId: string } }[]; nextPageToken?: string }>(
      `playlistItems?part=contentDetails&maxResults=50&playlistId=${progress.playlist}${pageToken && `&pageToken=${pageToken}`}`,
    );
    const ids = page.items.map(({ contentDetails }) => contentDetails.videoId);
    if (ids.length) {
      const { items } = await youtube<{ items: SeedVideo[] }>(
        `videos?part=snippet,status,statistics,contentDetails&id=${ids.join(",")}`,
      );
      progress.videos.push(...items);
    }
    progress.nextPageToken = page.nextPageToken ?? "";
    progress.done = !page.nextPageToken;
    save();
    process.stdout.write(`\r${handle}: ${progress.videos.length} videos`);
  }
  process.stdout.write(`\r${handle}: ${progress.videos.length} videos\n`);
  return progress.videos;
};

const main = async () => {
  if (!process.env.YOUTUBE_TOKEN) throw new Error("YOUTUBE_TOKEN is not set");
  const videos: SeedVideo[] = [];
  for (const handle of CHANNELS) videos.push(...(await videosOf(handle)));

  const reasons = new Map<string, number>();
  for (const video of videos) {
    const reason = seedRejection(video, region) ?? "kept";
    reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
  }
  const songs = pickSeedSongs(videos, region, limit);
  console.log(`${videos.length} videos, ${units} quota units`);
  for (const [reason, count] of reasons) console.log(`  ${reason}: ${count}`);
  console.log(`${songs.length} songs picked (one upload per song, most viewed first)`);

  fs.writeFileSync(
    out,
    ["views\tchannel\ttitle\tvideoId", ...songs.map((s) => `${s.views}\t${s.channel}\t${s.title}\t${s.videoId}`)].join(
      "\n",
    ),
  );
  console.log(`Picks written to ${out}`);
  if (!apply) {
    console.log("Dry run: nothing written to the catalog. Run again with --apply to add them.");
    return;
  }

  const connection = await createConnection(process.env.MONGO_URL!).asPromise();
  try {
    const now = new Date();
    const result = await connection.collection("karaokesongs").bulkWrite(
      songs.map((song) => ({
        updateOne: {
          filter: { videoId: song.videoId },
          update: {
            $setOnInsert: {
              videoId: song.videoId,
              title: song.title,
              timesQueued: 0,
              timesPlayed: 0,
              status: "new",
              createdAt: now,
              updatedAt: now,
            },
            $set: { views: song.views },
          },
          upsert: true,
        },
      })),
    );
    console.log(`Catalog: ${result.upsertedCount} added, ${result.matchedCount} already there (views updated)`);
  } finally {
    await connection.close();
  }
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
