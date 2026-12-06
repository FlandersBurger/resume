import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import { useWebSocket, WS_OPEN } from "../../hooks/useWebSocket";
import { getRoom, KaraokeNotice, KaraokeRoom } from "../../services/karaoke";

const CLIENT_ID_KEY = "karaoke.clientId";
const NAME_KEY = "karaoke.name";
export const HOST_CODE_KEY = "karaoke.hostCode";
/** A safety net in case a WebSocket message was missed without the connection dropping. */
const REFRESH_EVERY = 30_000;

const storage = {
  get: (key: string) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set: (key: string, value: string | null) => {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    } catch {
      // private mode; the value just won't survive a reload
    }
  },
};
export { storage as karaokeStorage };

const randomId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/** This device's guest id, made once and kept in localStorage. */
export function getClientId() {
  let id = storage.get(CLIENT_ID_KEY);
  if (!id) {
    id = randomId();
    storage.set(CLIENT_ID_KEY, id);
  }
  return id;
}

export function useSingerName() {
  const [name, setName] = useState(() => storage.get(NAME_KEY) ?? "");
  const save = useCallback((value: string) => {
    const trimmed = value.trim();
    storage.set(NAME_KEY, trimmed || null);
    setName(trimmed);
  }, []);
  return [name, save] as const;
}

export type RoomStatus = "loading" | "ready" | "ended";

/**
 * A Karaoke room kept live: fetched over REST, then updated from the room's WebSocket channel
 * and refetched whenever the connection reopens. `isHost` comes from the REST answer only, since
 * room broadcasts go to everyone. `serverOffset` is server clock minus this device's clock.
 */
export function useKaraokeRoom(code: string | null, onNotice?: (notice: KaraokeNotice) => void) {
  const [room, setRoom] = useState<KaraokeRoom | null>(null);
  const [isHost, setIsHost] = useState(false);
  const [status, setStatus] = useState<RoomStatus>("loading");
  const serverOffset = useRef(0);

  const apply = useCallback((next: KaraokeRoom) => {
    serverOffset.current = Date.parse(next.now) - Date.now();
    if (next.isHost !== undefined) setIsHost(next.isHost);
    setRoom(next);
    setStatus(next.active ? "ready" : "ended");
  }, []);

  const refresh = useCallback(async () => {
    if (!code) return;
    try {
      apply(await getRoom(code));
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.status === 404) setStatus("ended");
    }
  }, [code, apply]);

  useEffect(() => {
    setRoom(null);
    setStatus("loading");
    refresh();
    const timer = setInterval(refresh, REFRESH_EVERY);
    const onVisible = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  useWebSocket(
    {
      karaoke_room: (data) => {
        const next = data as KaraokeRoom;
        if (next.code === code) apply(next);
      },
      karaoke_notice: (data) => {
        const notice = data as KaraokeNotice;
        if (notice.code === code) onNotice?.(notice);
      },
      [WS_OPEN]: () => refresh(),
    },
    !!code,
    code ? [`karaoke:${code}`] : [],
  );

  /** Seconds left in the interlude countdown, by the server's clock. */
  const interludeLeft = useCallback(() => {
    if (!room?.interludeEndsAt) return 0;
    return Math.max(0, (Date.parse(room.interludeEndsAt) - (Date.now() + serverOffset.current)) / 1000);
  }, [room?.interludeEndsAt]);

  /** Seconds into the current song, for a reloaded TV to seek to. */
  const elapsed = useCallback(() => {
    if (!room?.startedAt) return 0;
    const until =
      room.phase === "paused" && room.pausedAt ? Date.parse(room.pausedAt) : Date.now() + serverOffset.current;
    return Math.max(0, (until - Date.parse(room.startedAt)) / 1000);
  }, [room?.startedAt, room?.pausedAt, room?.phase]);

  return { room, isHost, status, apply, refresh, interludeLeft, elapsed };
}

/** Re-renders every `ms` while `active`, for countdowns. */
export function useTicker(active: boolean, ms = 250) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setTick((t) => t + 1), ms);
    return () => clearInterval(timer);
  }, [active, ms]);
}
