import { songKey } from "@utils/karaoke";

/** The parts of a YouTube Data API `videos` item the seed reads (part=snippet,status,statistics,contentDetails). */
export interface SeedVideo {
  id: string;
  snippet: { title: string; channelTitle: string; liveBroadcastContent?: string };
  status: { embeddable: boolean; privacyStatus: string };
  statistics?: { viewCount?: string };
  contentDetails: { duration: string; regionRestriction?: { allowed?: string[]; blocked?: string[] } };
}

export interface SeedSong {
  videoId: string;
  title: string;
  channel: string;
  views: number;
}

const MIN_SECONDS = 60; // Shorts and teasers
const MAX_SECONDS = 10 * 60; // medleys and compilations

/** Seconds in an ISO 8601 duration such as "PT3M42S". */
export const durationSeconds = (iso: string) => {
  const m = iso.match(/^P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/);
  if (!m) return 0;
  const [, d, h, min, s] = m.map((part) => Number(part ?? 0));
  return ((d * 24 + h) * 60 + min) * 60 + s;
};

const playableIn = (region: string, restriction?: { allowed?: string[]; blocked?: string[] }) =>
  !restriction ||
  ((!restriction.allowed || restriction.allowed.includes(region)) && !restriction.blocked?.includes(region));

/** Why a video stays out of the seed, or null when it can go in. */
export const seedRejection = (video: SeedVideo, region: string): string | null => {
  if (!video.status.embeddable) return "not embeddable";
  if (video.status.privacyStatus !== "public") return "not public";
  if (video.snippet.liveBroadcastContent && video.snippet.liveBroadcastContent !== "none") return "live";
  if (!/karaoke|instrumental/i.test(video.snippet.title)) return "not a karaoke track";
  if (/with lead vocal/i.test(video.snippet.title)) return "sung along (with lead vocal)";
  const seconds = durationSeconds(video.contentDetails.duration);
  if (seconds < MIN_SECONDS || seconds > MAX_SECONDS) return "too short or too long";
  if (!playableIn(region, video.contentDetails.regionRestriction)) return `blocked in ${region}`;
  if (!songKey(video.snippet.title)) return "no song name";
  return null;
};

/** The `limit` most-viewed songs, each once (its most-viewed upload), among the videos that can be seeded. */
export const pickSeedSongs = (videos: SeedVideo[], region: string, limit: number): SeedSong[] => {
  const best = new Map<string, SeedSong>();
  for (const video of videos) {
    if (seedRejection(video, region)) continue;
    const song: SeedSong = {
      videoId: video.id,
      title: video.snippet.title,
      channel: video.snippet.channelTitle,
      views: Number(video.statistics?.viewCount ?? 0),
    };
    const key = songKey(song.title);
    const kept = best.get(key);
    if (!kept || song.views > kept.views) best.set(key, song);
  }
  return [...best.values()].sort((a, b) => b.views - a.views).slice(0, limit);
};
