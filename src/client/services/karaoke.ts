import axios from "axios";
import http from "./http";

export type KaraokeOrder = "fifo" | "roundRobin";
export type KaraokePhase = "idle" | "interlude" | "playing" | "paused";
export type KaraokeAction = "start" | "ready" | "ended" | "error" | "skip" | "pause" | "resume";

export interface KaraokeEntry {
  _id: string;
  videoId: string;
  title: string;
  singer: string;
  clientId: string;
  addedAt: string;
}

export interface KaraokePlayed extends KaraokeEntry {
  playedAt: string;
  skipped: boolean;
}

export interface KaraokeSettings {
  order: KaraokeOrder;
  interludeSeconds: number;
  tts: boolean;
  guestsEditOwn: boolean;
  guestsControlAll: boolean;
  maxPerSinger: number;
}

export interface KaraokeRoom {
  code: string;
  active: boolean;
  settings: KaraokeSettings;
  phase: KaraokePhase;
  pausedPhase: "interlude" | "playing" | null;
  current: KaraokeEntry | null;
  interludeEndsAt: string | null;
  startedAt: string | null;
  pausedAt: string | null;
  queue: KaraokeEntry[];
  played: KaraokePlayed[];
  /** The server's clock when this was sent. */
  now: string;
  /** Only on REST responses: whether the signed-in User owns the room. */
  isHost?: boolean;
}

export interface KaraokeSong {
  videoId: string;
  title: string;
  timesPlayed: number;
  timesQueued: number;
}

export interface KaraokeNotice {
  code: string;
  clientId: string;
  message: string;
}

/** The server's message for a failed request, or a generic one. */
export function karaokeError(error: unknown): string {
  if (axios.isAxiosError(error)) return error.response?.data?.message ?? "Something went wrong. Try again.";
  return "Something went wrong. Try again.";
}

/**
 * For a song turned away because YouTube won't play it outside youtube.com: its title (null if
 * YouTube didn't say). Undefined for any other error.
 */
export function notEmbeddableTitle(error: unknown): string | null | undefined {
  if (!axios.isAxiosError(error) || error.response?.data?.reason !== "notEmbeddable") return undefined;
  return error.response.data.title ?? null;
}

const room = (code: string) => `/api/karaoke/rooms/${encodeURIComponent(code)}`;

export const createRoom = async () => (await http.post<KaraokeRoom>("/api/karaoke/rooms")).data;
export const getMyRoom = async () => (await http.get<KaraokeRoom>("/api/karaoke/rooms/mine")).data;
export const getRoom = async (code: string) => (await http.get<KaraokeRoom>(room(code))).data;
export const closeRoom = async (code: string) => (await http.post<KaraokeRoom>(`${room(code)}/close`)).data;

export const updateSettings = async (code: string, settings: Partial<KaraokeSettings>) =>
  (await http.patch<KaraokeRoom>(`${room(code)}/settings`, settings)).data;

export const addSong = async (code: string, song: { url: string; singer: string; clientId: string }) =>
  (await http.post<KaraokeRoom>(`${room(code)}/queue`, song)).data;

export const removeSong = async (code: string, id: string, clientId: string) =>
  (await http.delete<KaraokeRoom>(`${room(code)}/queue/${id}`, { params: { clientId } })).data;

export const editSong = async (
  code: string,
  id: string,
  change: { clientId: string; singer?: string; position?: number },
) => (await http.patch<KaraokeRoom>(`${room(code)}/queue/${id}`, change)).data;

export const control = async (code: string, action: KaraokeAction, clientId: string, entryId?: string) =>
  (await http.post<KaraokeRoom>(`${room(code)}/control`, { action, clientId, entryId })).data;

export const searchSongs = async (q: string) =>
  (await http.get<KaraokeSong[]>("/api/karaoke/songs", { params: { q } })).data;

// ---- Vetting (site owner only) ----

export type KaraokeSongStatus = "new" | "approved" | "hidden";

export interface VetSong extends KaraokeSong {
  status: KaraokeSongStatus;
  views?: number;
  lastSungAt?: string;
  createdAt?: string;
}

export interface VetPage {
  songs: VetSong[];
  total: number;
  counts: Record<KaraokeSongStatus, number>;
}

export const getVetSongs = async (status: KaraokeSongStatus, q: string, skip = 0) =>
  (await http.get<VetPage>("/api/karaoke/admin/songs", { params: { status, q, skip } })).data;

export const vetSong = async (videoId: string, change: { title?: string; status?: KaraokeSongStatus }) =>
  (await http.patch<VetSong>(`/api/karaoke/admin/songs/${encodeURIComponent(videoId)}`, change)).data;

export const vetSongs = async (videoIds: string[], status: KaraokeSongStatus) =>
  (await http.post<{ modified: number }>("/api/karaoke/admin/songs/status", { videoIds, status })).data;
