// Pure Karaoke helpers shared by the server and the client: YouTube links, room codes and the
// order of the queue.

/** Room codes leave out characters that are easy to mix up when read off a TV: 0 O 1 I L. */
export const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 6;

export const generateRoomCode = (random: () => number = Math.random) =>
  Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[Math.floor(random() * CODE_ALPHABET.length)]).join("");

/** What someone typed as a room code, cleaned up; null if it can't be one. */
export const normalizeRoomCode = (input: string): string | null => {
  const code = input.toUpperCase().replace(/[\s-]/g, "");
  if (code.length !== CODE_LENGTH) return null;
  return [...code].every((c) => CODE_ALPHABET.includes(c)) ? code : null;
};

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

/**
 * The video id in a YouTube link: watch, youtu.be, shorts, embed, live and music.youtube.com
 * links, with or without a scheme. A bare 11-character id is accepted too. Null for anything else.
 */
export const parseYouTubeId = (input: string): string | null => {
  const text = input.trim();
  if (VIDEO_ID.test(text)) return text;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www\.|m\.)/, "");
  let id: string | null = null;
  if (host === "youtu.be") {
    id = url.pathname.split("/")[1] ?? null;
  } else if (host === "youtube.com" || host === "music.youtube.com" || host === "youtube-nocookie.com") {
    const [, first, second] = url.pathname.split("/");
    if (first === "watch") id = url.searchParams.get("v");
    else if (["shorts", "embed", "live", "v"].includes(first)) id = second ?? null;
  }
  return id && VIDEO_ID.test(id) ? id : null;
};

export type QueueOrder = "fifo" | "roundRobin";

export interface QueuedSinger {
  clientId: string;
}

/** How many songs this guest has waiting. */
export const queuedBy = (queue: QueuedSinger[], clientId: string) =>
  queue.filter((entry) => entry.clientId === clientId).length;

/**
 * Where a new song by `clientId` goes. First-come appends it. Round-robin gives every singer one
 * song per round: the new song joins the round after this singer's last queued song, behind
 * everyone else already in that round.
 */
export const insertIndex = (queue: QueuedSinger[], clientId: string, order: QueueOrder): number => {
  if (order === "fifo") return queue.length;
  const round = queuedBy(queue, clientId);
  const seen = new Map<string, number>();
  let index = 0;
  queue.forEach((entry, i) => {
    const entryRound = seen.get(entry.clientId) ?? 0;
    seen.set(entry.clientId, entryRound + 1);
    if (entryRound <= round) index = i + 1;
  });
  return index;
};

/** The queue rebuilt as if every song had been added in its current order under round-robin. */
export const roundRobin = <T extends QueuedSinger>(queue: T[]): T[] =>
  queue.reduce<T[]>((ordered, entry) => {
    ordered.splice(insertIndex(ordered, entry.clientId, "roundRobin"), 0, entry);
    return ordered;
  }, []);

/** A song counts as sung (for the catalog) once it has played this long. */
export const PLAYED_AFTER_MS = 30_000;

export const INTERLUDE_MAX_SECONDS = 60;
export const SINGER_NAME_MAX = 40;

/** A karaoke video's title without its "(Karaoke Version)"-style tags or channel name. */
export const songName = (title: string) =>
  title
    .replace(/\s*@\w+\s*$/, "") // "… @StingrayKaraoke"
    // 'Song in the Style of "Artist" karaoke video …' → 'Artist - Song karaoke video …'
    .replace(/^(.+?)\s+in the style of\s+"?([^"]+?)"?(?=\s+karaoke\b)/i, "$2 - $1")
    // 'Song: Artist | Karaoke with lyrics' → 'Song - Artist | …'
    .replace(/^([^:|]+):\s+([^:|]+\|)/, "$1 - $2")
    .replace(/^karaoke\s+/i, "") // KaraFun: "Karaoke Song - Artist *"
    .replace(
      /[([{][^)\]}]*(karaoke|instrumental|lyrics?|version|backing|vocals?|bvs|sing along|cc)[^)\]}]*[)\]}]/gi,
      " ",
    )
    .replace(/\s*\|.*$/, "") // "… | Sing King"
    .replace(/\s+(-\s+)?karaoke\b.*$/i, "") // "… karaoke video with lyrics", "… - Karaoke Version from Zoom Karaoke"
    .replace(/\s+with lyrics on screen.*$/i, "")
    .replace(/\b(karaoke|sing king|karafun)\b/gi, " ")
    .replace(/[\s*🎤]+$/u, "")
    .replace(/\s+/g, " ")
    .replace(/[\s\-–]+$/, "")
    .trim();

/**
 * The same key for every upload of one song: key changes, "(No BVs)" and the like dropped, and
 * "Artist - Song" and "Song - Artist" alike.
 */
export const songKey = (title: string) =>
  songName(title)
    .replace(/[([{][^)\]}]*[)\]}]/g, " ")
    .split(/\s+[-–—•]\s+/)
    .map((part) =>
      part
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .replace(/^the\s+/, "")
        .replace(/[^a-z0-9]+/g, ""),
    )
    .filter(Boolean)
    .sort()
    .join("|");

/** A YouTube search for other karaoke uploads of the song in `title`. */
export const anotherVersionSearch = (title: string) =>
  `https://www.youtube.com/results?search_query=${encodeURIComponent(`${songName(title) || title} karaoke`)}`;
