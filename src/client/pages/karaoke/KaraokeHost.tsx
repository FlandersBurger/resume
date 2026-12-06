import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import styled from "styled-components";
import { Helmet } from "react-helmet-async";
import axios from "axios";
import { QRCodeSVG } from "qrcode.react";
import { useApp } from "../../context/AppContext";
import {
  control,
  createRoom,
  editSong,
  getMyRoom,
  karaokeError,
  KaraokeAction,
  KaraokeRoom,
  removeSong,
  updateSettings,
} from "../../services/karaoke";
import { getClientId, HOST_CODE_KEY, karaokeStorage, useKaraokeRoom, useTicker } from "./useKaraokeRoom";
import { joinUrl, QueueList, SettingsForm, spacedCode } from "./KaraokeParts";

// ---- YouTube IFrame API, just what this page uses ----

interface YTPlayer {
  loadVideoById(options: { videoId: string; startSeconds?: number }): void;
  cueVideoById(options: { videoId: string; startSeconds?: number }): void;
  playVideo(): void;
  pauseVideo(): void;
  stopVideo(): void;
  destroy(): void;
}

declare global {
  interface Window {
    YT?: { Player: new (element: HTMLElement, options: object) => YTPlayer };
    onYouTubeIframeAPIReady?: () => void;
  }
}

const YT_ENDED = 0;
let youTubeApi: Promise<void> | null = null;

function loadYouTubeApi() {
  youTubeApi ??= new Promise<void>((resolve) => {
    if (window.YT?.Player) return resolve();
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      resolve();
    };
    const script = document.createElement("script");
    script.src = "https://www.youtube.com/iframe_api";
    document.head.appendChild(script);
  });
  return youTubeApi;
}

// ---- Layout ----

const Screen = styled.div`
  position: fixed;
  inset: 0;
  z-index: 100000; /* over the navbar and chat drawer: this page is the whole TV */
  display: flex;
  background: #000;
  color: var(--text);
  overflow: hidden;
  font-size: clamp(14px, 1.2vw, 22px);
`;

const Stage = styled.div`
  position: relative;
  flex: 1;
  min-width: 0;
`;

const PlayerHolder = styled.div`
  position: absolute;
  inset: 0;
  iframe {
    width: 100%;
    height: 100%;
    border: 0;
  }
`;

const Overlay = styled.div`
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6vw;
  padding: 4vw;
  background: var(--bg);
`;

const Announce = styled.div`
  max-width: 55%;
`;

const Big = styled.div`
  font-size: 4.5em;
  font-weight: 700;
  line-height: 1.1;
  overflow-wrap: anywhere;
`;

const Medium = styled.div`
  font-size: 1.6em;
  color: var(--text-secondary);
  margin-top: 0.4em;
`;

const Kicker = styled.div`
  font-size: 1.1em;
  text-transform: uppercase;
  letter-spacing: 0.12em;
  color: var(--accent);
  margin-bottom: 0.4em;
`;

const Countdown = styled.div`
  font-size: 3em;
  font-variant-numeric: tabular-nums;
  color: var(--text-muted);
  margin-top: 0.5em;
`;

const JoinCard = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.6em;
  text-align: center;

  svg {
    background: #fff;
    padding: 12px;
    border-radius: 6px;
  }
`;

const CodeText = styled.div<{ $size?: string }>`
  font-family: monospace;
  font-size: ${(p) => p.$size ?? "2.4em"};
  font-weight: 700;
  letter-spacing: 0.12em;
`;

const Url = styled.div`
  color: var(--text-muted);
  font-size: 0.9em;
`;

const Panel = styled.aside`
  flex: none;
  width: clamp(260px, 22vw, 420px);
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 16px;
  background: var(--surface);
  border-left: 1px solid var(--border);
  overflow-y: auto;
`;

const PanelHead = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;

  svg {
    background: #fff;
    padding: 6px;
    border-radius: 4px;
    flex: none;
  }
`;

const SectionTitle = styled.div`
  font-size: 0.75em;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--text-muted);
  margin-bottom: 4px;
`;

const Controls = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
`;

const TvButton = styled.button<{ $primary?: boolean; $big?: boolean }>`
  border: 1px solid ${(p) => (p.$primary ? "var(--accent)" : "var(--border)")};
  border-radius: 4px;
  background: ${(p) => (p.$primary ? "var(--accent)" : "var(--surface-alt)")};
  color: ${(p) => (p.$primary ? "#fff" : "var(--text)")};
  padding: ${(p) => (p.$big ? "0.5em 1.4em" : "0.3em 0.8em")};
  font-size: ${(p) => (p.$big ? "1.3em" : "0.85em")};
  cursor: pointer;
  &:hover {
    border-color: var(--accent-hover);
  }
`;

const ShowTab = styled.button`
  position: absolute;
  top: 16px;
  right: 0;
  border: 1px solid var(--border);
  border-right: none;
  border-radius: 6px 0 0 6px;
  background: rgba(36, 36, 36, 0.85);
  color: var(--text);
  padding: 8px 12px;
  font-family: monospace;
  cursor: pointer;
`;

const PausedBadge = styled.div`
  position: absolute;
  top: 16px;
  left: 16px;
  padding: 6px 14px;
  border-radius: 4px;
  background: rgba(0, 0, 0, 0.7);
  font-size: 1.4em;
`;

const Center = styled.div`
  position: fixed;
  inset: 0;
  z-index: 100000;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 16px;
  background: var(--bg);
  color: var(--text);
  text-align: center;
  font-size: clamp(14px, 1.3vw, 22px);
`;

// ---- Pages ----

type Setup = { state: "checking" } | { state: "start"; code: string | null } | { state: "live"; code: string };

/**
 * The TV screen: a signed-in host's one active party. A click is needed before it starts, both
 * to let the browser autoplay video and to tell "resume" from "new party".
 */
export default function KaraokeHost() {
  const { toast } = useApp();
  const navigate = useNavigate();
  const [setup, setSetup] = useState<Setup>({ state: "checking" });

  useEffect(() => {
    getMyRoom()
      .then((room) => {
        karaokeStorage.set(HOST_CODE_KEY, room.code);
        setSetup({ state: "start", code: room.code });
      })
      .catch((error) => {
        const none = axios.isAxiosError(error) && error.response?.status === 404;
        if (none) karaokeStorage.set(HOST_CODE_KEY, null);
        // On a hiccup, the code from last time still gets the party back
        setSetup({ state: "start", code: none ? null : karaokeStorage.get(HOST_CODE_KEY) });
      });
  }, []);

  const goLive = async (fresh: boolean, code: string | null) => {
    try {
      if (fresh || !code) code = (await createRoom()).code;
      karaokeStorage.set(HOST_CODE_KEY, code);
      document.documentElement.requestFullscreen?.().catch(() => {});
      setSetup({ state: "live", code });
    } catch (error) {
      toast(karaokeError(error));
    }
  };

  if (setup.state === "live")
    return (
      <TvScreen
        code={setup.code}
        onNewParty={() => goLive(true, null)}
        onEnded={() => setSetup({ state: "start", code: null })}
        onExit={() => {
          document.fullscreenElement && document.exitFullscreen().catch(() => {});
          navigate("/karaoke/join");
        }}
      />
    );

  return (
    <Center data-theme="dark">
      <Helmet>
        <title>Karaoke</title>
      </Helmet>
      <Big>Karaoke</Big>
      {setup.state === "checking" && <Medium>Loading…</Medium>}
      {setup.state === "start" && setup.code && (
        <>
          <Medium>
            Your party{" "}
            <CodeText as="span" $size="1em">
              {spacedCode(setup.code)}
            </CodeText>{" "}
            is still on.
          </Medium>
          <Controls>
            <TvButton $primary $big onClick={() => goLive(false, setup.code)}>
              Resume the party
            </TvButton>
            <TvButton $big onClick={() => goLive(true, null)}>
              Start a new one
            </TvButton>
          </Controls>
        </>
      )}
      {setup.state === "start" && !setup.code && (
        <TvButton $primary $big onClick={() => goLive(true, null)}>
          Start a party
        </TvButton>
      )}
      <Url>Cast this tab to the TV, or open this page on the TV&apos;s browser.</Url>
    </Center>
  );
}

function TvScreen({
  code,
  onNewParty,
  onEnded,
  onExit,
}: {
  code: string;
  onNewParty: () => void;
  onEnded: () => void;
  onExit: () => void;
}) {
  const { toast } = useApp();
  const clientId = useMemo(getClientId, []);
  const { room, status, apply, interludeLeft, elapsed } = useKaraokeRoom(code);
  const [panelHidden, setPanelHidden] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [confirmNew, setConfirmNew] = useState(false);
  const phase = room?.phase;
  const current = room?.current ?? null;
  useTicker(phase === "interlude");

  useEffect(() => {
    if (status === "ended") onEnded();
  }, [status, onEnded]);

  const run = useCallback(
    async (request: Promise<KaraokeRoom>) => {
      try {
        apply(await request);
      } catch (error) {
        toast(karaokeError(error));
      }
    },
    [apply, toast],
  );

  const act = useCallback(
    (action: KaraokeAction, entryId?: string) => run(control(code, action, clientId, entryId)),
    [run, code, clientId],
  );

  // Keep the screen on for the whole party
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    const request = () =>
      (navigator as unknown as { wakeLock?: { request: (t: "screen") => Promise<typeof lock> } }).wakeLock
        ?.request("screen")
        .then((l) => (lock = l))
        .catch(() => {});
    request();
    const onVisible = () => document.visibilityState === "visible" && request();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      lock?.release().catch(() => {});
    };
  }, []);

  // ---- Player ----
  const holder = useRef<HTMLDivElement>(null);
  const player = useRef<YTPlayer | null>(null);
  const [playerReady, setPlayerReady] = useState(false);
  const loadedEntry = useRef<string | null>(null);
  const reported = useRef(new Set<string>());

  const report = useCallback(
    (action: "ended" | "error") => {
      const entryId = loadedEntry.current;
      if (!entryId || reported.current.has(entryId)) return;
      reported.current.add(entryId);
      act(action, entryId);
    },
    [act],
  );
  const reportRef = useRef(report);
  reportRef.current = report;

  useEffect(() => {
    let destroyed = false;
    loadYouTubeApi().then(() => {
      if (destroyed || !holder.current || !window.YT) return;
      const element = document.createElement("div");
      holder.current.appendChild(element);
      player.current = new window.YT.Player(element, {
        width: "100%",
        height: "100%",
        playerVars: { autoplay: 1, rel: 0, playsinline: 1, modestbranding: 1 },
        events: {
          onReady: () => setPlayerReady(true),
          onStateChange: (e: { data: number }) => e.data === YT_ENDED && reportRef.current("ended"),
          onError: () => reportRef.current("error"),
        },
      });
    });
    return () => {
      destroyed = true;
      player.current?.destroy();
      player.current = null;
    };
  }, []);

  // Make the player match the room: the server says what's on, this page just follows
  useEffect(() => {
    const p = player.current;
    if (!playerReady || !p || !room) return;
    const onScreen = phase === "playing" || (phase === "paused" && room.pausedPhase === "playing");
    if (onScreen && current) {
      if (loadedEntry.current !== current._id) {
        loadedEntry.current = current._id;
        // A reloaded TV picks the song up where it was
        const at = elapsed();
        const options = { videoId: current.videoId, startSeconds: at > 3 ? at : 0 };
        if (phase === "playing") p.loadVideoById(options);
        else p.cueVideoById(options);
      } else if (phase === "playing") p.playVideo();
      else p.pauseVideo();
    } else if (loadedEntry.current) {
      loadedEntry.current = null;
      p.stopVideo();
    }
  }, [playerReady, phase, current?._id, room?.pausedPhase]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Interlude: count down, then start; announce out loud if asked ----
  const started = useRef<string | null>(null);
  const announced = useRef<string | null>(null);
  const left = phase === "interlude" ? interludeLeft() : 0;

  useEffect(() => {
    if (phase === "interlude" && current && left <= 0 && started.current !== current._id) {
      started.current = current._id;
      act("start", current._id);
    }
  });

  useEffect(() => {
    if (phase !== "interlude" || !current || !room?.settings.tts || announced.current === current._id) return;
    announced.current = current._id;
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(`Next up: ${current.singer}, with ${current.title}`));
  }, [phase, current, room?.settings.tts]);

  if (!room) return <Center data-theme="dark">Loading…</Center>;

  const playing = phase === "playing" || (phase === "paused" && room.pausedPhase === "playing");
  const panelOpen = !playing || !panelHidden;
  const url = joinUrl(room.code);

  return (
    <Screen data-theme="dark">
      <Helmet>
        <title>Karaoke · {room.code}</title>
      </Helmet>
      <Stage>
        <PlayerHolder ref={holder} />

        {phase === "paused" && room.pausedPhase === "playing" && (
          <PausedBadge>
            <i className="fa fa-pause" /> Paused
          </PausedBadge>
        )}

        {!playing && (
          <Overlay>
            {current ? (
              <Announce>
                <Kicker>{phase === "paused" ? "On hold · up next" : "Up next"}</Kicker>
                <Big>{current.singer}</Big>
                <Medium>{current.title}</Medium>
                {phase === "interlude" && <Countdown>{Math.ceil(left)}</Countdown>}
                <Controls style={{ marginTop: "1.2em" }}>
                  {phase === "interlude" && (
                    <TvButton $primary $big onClick={() => act("start", current._id)}>
                      Start now
                    </TvButton>
                  )}
                  {phase === "paused" && (
                    <TvButton $primary $big onClick={() => act("resume")}>
                      Resume
                    </TvButton>
                  )}
                  <TvButton $big onClick={() => act("skip", current._id)}>
                    Skip
                  </TvButton>
                </Controls>
              </Announce>
            ) : (
              <Announce>
                <Big>Who&apos;s first?</Big>
                <Medium>Scan the code to add a song.</Medium>
              </Announce>
            )}
            <JoinCard>
              <QRCodeSVG value={url} size={Math.round(Math.min(window.innerHeight * 0.4, 360))} />
              <CodeText>{spacedCode(room.code)}</CodeText>
              <Url>{url.replace(/^https?:\/\//, "")}</Url>
            </JoinCard>
          </Overlay>
        )}

        {!panelOpen && (
          <ShowTab onClick={() => setPanelHidden(false)} aria-label="Show the queue">
            {spacedCode(room.code)} · {room.queue.length} waiting <i className="fa fa-chevron-left" />
          </ShowTab>
        )}
      </Stage>

      {panelOpen && (
        <Panel>
          <PanelHead>
            <QRCodeSVG value={url} size={84} />
            <div>
              <CodeText $size="1.6em">{spacedCode(room.code)}</CodeText>
              <Url>Scan to add songs</Url>
            </div>
          </PanelHead>

          {current && playing && (
            <div>
              <SectionTitle>Now singing</SectionTitle>
              <div style={{ fontWeight: 600 }}>{current.singer}</div>
              <Url>{current.title}</Url>
            </div>
          )}

          <Controls>
            {current && (
              <TvButton onClick={() => act("skip", current._id)}>
                <i className="fa fa-forward" /> Skip
              </TvButton>
            )}
            {(phase === "playing" || phase === "interlude") && (
              <TvButton onClick={() => act("pause")}>
                <i className="fa fa-pause" /> Pause
              </TvButton>
            )}
            {phase === "paused" && (
              <TvButton onClick={() => act("resume")}>
                <i className="fa fa-play" /> Resume
              </TvButton>
            )}
            <TvButton onClick={() => setShowSettings((s) => !s)} aria-pressed={showSettings}>
              <i className="fa fa-cog" /> Settings
            </TvButton>
            {playing && (
              <TvButton onClick={() => setPanelHidden(true)}>
                <i className="fa fa-chevron-right" /> Hide
              </TvButton>
            )}
          </Controls>

          {showSettings && (
            <div>
              <SettingsForm settings={room.settings} onChange={(change) => run(updateSettings(room.code, change))} />
              <Controls style={{ marginTop: 12 }}>
                {confirmNew ? (
                  <>
                    <TvButton $primary onClick={onNewParty}>
                      End {room.code}, start new
                    </TvButton>
                    <TvButton onClick={() => setConfirmNew(false)}>Cancel</TvButton>
                  </>
                ) : (
                  <TvButton onClick={() => setConfirmNew(true)}>New party</TvButton>
                )}
                <TvButton onClick={onExit}>Exit</TvButton>
              </Controls>
            </div>
          )}

          <div>
            <SectionTitle>Up next ({room.queue.length})</SectionTitle>
            {room.queue.length ? (
              <QueueList
                queue={room.queue}
                limit={showSettings ? 5 : 12}
                canEdit={() => true}
                canReorder
                onRemove={(entry) => run(removeSong(room.code, entry._id, clientId))}
                onMove={(entry, position) => run(editSong(room.code, entry._id, { clientId, position }))}
              />
            ) : (
              <Url>Nothing queued yet.</Url>
            )}
          </div>
        </Panel>
      )}
    </Screen>
  );
}
