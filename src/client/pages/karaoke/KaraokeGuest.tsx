import { FormEvent, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import styled from "styled-components";
import { Helmet } from "react-helmet-async";
import { anotherVersionSearch, normalizeRoomCode, parseYouTubeId } from "@utils/karaoke";
import { useApp } from "../../context/AppContext";
import {
  addSong,
  control,
  editSong,
  karaokeError,
  KaraokeAction,
  KaraokeEntry,
  KaraokeRoom,
  KaraokeSettings,
  KaraokeSong,
  notEmbeddableTitle,
  removeSong,
  searchSongs,
  updateSettings,
} from "../../services/karaoke";
import { getClientId, useKaraokeRoom, useSingerName, useTicker } from "./useKaraokeRoom";
import { QueueList, SettingsForm, spacedCode } from "./KaraokeParts";

const Page = styled.div`
  max-width: 560px;
  margin: 0 auto;
  padding: 16px 12px 60px;
`;

const Header = styled.div`
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  margin-bottom: 14px;

  h2 {
    margin: 0;
  }
`;

const Code = styled.span`
  font-family: monospace;
  font-size: 1.1em;
  color: var(--text-secondary);
  letter-spacing: 0.1em;
`;

const Box = styled.section<{ $highlight?: boolean }>`
  border: 1px solid ${(p) => (p.$highlight ? "var(--accent)" : "var(--border)")};
  border-radius: 6px;
  background: ${(p) => (p.$highlight ? "var(--accent-soft)" : "var(--surface)")};
  padding: 12px;
  margin-bottom: 14px;
`;

const Label = styled.div`
  font-size: 0.75em;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--text-muted);
  margin-bottom: 4px;
`;

const NowSinger = styled.div`
  font-size: 1.3em;
  font-weight: 600;
`;

const NowTitle = styled.div`
  color: var(--text-secondary);
`;

const Buttons = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 10px;
`;

const Input = styled.input`
  width: 100%;
  padding: 8px 10px;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--surface);
  color: var(--text);
`;

const Row = styled.div`
  display: flex;
  gap: 6px;
  margin-top: 8px;
  align-items: center;
`;

const Results = styled.ul`
  list-style: none;
  margin: 8px 0 0;
  padding: 0;

  li {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 0;
    border-top: 1px solid var(--border-soft);
  }
  span {
    flex: 1;
    min-width: 0;
  }
`;

const Muted = styled.div`
  color: var(--text-muted);
  font-size: 0.85em;
`;

const Blocked = styled.div`
  margin-top: 8px;
  padding: 8px 10px;
  border: 1px solid var(--warning-border);
  border-radius: 4px;
  background: var(--warning-soft);
  font-size: 0.9em;
`;

const Thumb = styled.img`
  width: 64px;
  height: 36px;
  object-fit: cover;
  border-radius: 3px;
  flex: none;
`;

/** The guest page: see the queue, add songs, and, for the host, run the party from a phone. */
export default function KaraokeGuest() {
  const params = useParams();
  const code = normalizeRoomCode(params.code ?? "");
  const { toast } = useApp();
  const clientId = useMemo(getClientId, []);
  const [name, setName] = useSingerName();
  const { room, isHost, status, apply, interludeLeft } = useKaraokeRoom(code, (notice) => {
    if (notice.clientId === clientId) toast(notice.message);
  });
  useTicker(room?.phase === "interlude");

  if (!code) return <Ended message="That isn't a party code." />;
  if (status === "ended") return <Ended message="This party has ended, or the code is wrong." />;

  if (!name)
    return (
      <Page>
        <Helmet>
          <title>Karaoke</title>
        </Helmet>
        <NameForm onSave={setName} />
      </Page>
    );

  if (!room) return <Page>Loading…</Page>;

  const run = async (request: Promise<KaraokeRoom>) => {
    try {
      apply(await request);
      return true;
    } catch (error) {
      toast(karaokeError(error));
      return false;
    }
  };

  const act = (action: KaraokeAction) => run(control(room.code, action, clientId, room.current?._id));
  const canEdit = (entry: KaraokeEntry) =>
    isHost || room.settings.guestsControlAll || (room.settings.guestsEditOwn && entry.clientId === clientId);
  const canControl = isHost || room.settings.guestsControlAll;
  const current = room.current;
  const mine = current?.clientId === clientId;
  const playedTonight = [...room.played].reverse();

  return (
    <Page>
      <Helmet>
        <title>Karaoke · {room.code}</title>
      </Helmet>
      <Header>
        <h2>Karaoke</h2>
        <Code>{spacedCode(room.code)}</Code>
      </Header>

      <Box $highlight={mine && room.phase === "interlude"}>
        {!current && (
          <>
            <Label>Nobody&apos;s singing</Label>
            <NowTitle>Add a song below to get things going.</NowTitle>
          </>
        )}
        {current && (
          <>
            <Label>
              {room.phase === "interlude" && (mine ? "You're up!" : `Up next · ${Math.ceil(interludeLeft())}s`)}
              {room.phase === "playing" && "Now singing"}
              {room.phase === "paused" && "Paused"}
            </Label>
            <NowSinger>{current.singer}</NowSinger>
            <NowTitle>{current.title}</NowTitle>
            <Buttons>
              {room.phase === "interlude" && (mine || isHost) && (
                <button className="btn btn-primary" onClick={() => act(isHost && !mine ? "start" : "ready")}>
                  {mine ? "I'm ready" : "Start now"}
                </button>
              )}
              {canControl && room.phase !== "paused" && (
                <button className="btn btn-default" onClick={() => act("pause")}>
                  <i className="fa fa-pause" /> Pause
                </button>
              )}
              {canControl && room.phase === "paused" && (
                <button className="btn btn-default" onClick={() => act("resume")}>
                  <i className="fa fa-play" /> Resume
                </button>
              )}
              {(canControl || (mine && room.settings.guestsEditOwn)) && (
                <button className="btn btn-default" onClick={() => act("skip")}>
                  <i className="fa fa-forward" /> Skip
                </button>
              )}
            </Buttons>
          </>
        )}
      </Box>

      <Box>
        <AddSong room={room} name={name} clientId={clientId} onAdded={apply} onRename={setName} />
      </Box>

      <Box>
        <Label>Up next ({room.queue.length})</Label>
        {room.queue.length ? (
          <QueueList
            queue={room.queue}
            clientId={clientId}
            canEdit={canEdit}
            canReorder={isHost}
            onRemove={(entry) => run(removeSong(room.code, entry._id, clientId))}
            onMove={(entry, position) => run(editSong(room.code, entry._id, { clientId, position }))}
          />
        ) : (
          <Muted>The queue is empty.</Muted>
        )}
      </Box>

      {playedTonight.length > 0 && (
        <Box as="details">
          <summary>Sung tonight ({playedTonight.length})</summary>
          <QueueList queue={playedTonight} clientId={clientId} />
        </Box>
      )}

      {isHost && (
        <Box as="details">
          <summary>Party settings</summary>
          <div style={{ marginTop: 10 }}>
            <SettingsForm
              settings={room.settings}
              onChange={(change: Partial<KaraokeSettings>) => run(updateSettings(room.code, change))}
            />
            <Muted style={{ marginTop: 10 }}>
              <Link to="/karaoke">Open the TV screen</Link>
            </Muted>
          </div>
        </Box>
      )}
    </Page>
  );
}

function Ended({ message }: { message: string }) {
  return (
    <Page>
      <h2>Karaoke</h2>
      <p>{message}</p>
      <Link className="btn btn-primary" to="/karaoke/join">
        Enter a code
      </Link>
    </Page>
  );
}

function NameForm({ onSave, initial = "" }: { onSave: (name: string) => void; initial?: string }) {
  const [value, setValue] = useState(initial);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (value.trim()) onSave(value);
  };
  return (
    <form onSubmit={submit}>
      <h2>Karaoke</h2>
      <p>What&apos;s your name? The TV announces it before your songs.</p>
      <Input
        autoFocus
        maxLength={40}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Your name"
      />
      <Row>
        <button className="btn btn-primary" type="submit" disabled={!value.trim()}>
          Join
        </button>
      </Row>
    </form>
  );
}

function AddSong({
  room,
  name,
  clientId,
  onAdded,
  onRename,
}: {
  room: KaraokeRoom;
  name: string;
  clientId: string;
  onAdded: (room: KaraokeRoom) => void;
  onRename: (name: string) => void;
}) {
  const { toast } = useApp();
  const [text, setText] = useState("");
  const [singer, setSinger] = useState(name);
  const [editingSinger, setEditingSinger] = useState(false);
  const [results, setResults] = useState<KaraokeSong[]>([]);
  const [busy, setBusy] = useState(false);
  /** A song YouTube won't let us play: its title, or null when YouTube didn't give one. */
  const [blocked, setBlocked] = useState<{ title: string | null } | null>(null);
  const videoId = parseYouTubeId(text);
  const query = videoId ? "" : text.trim();

  useEffect(() => setSinger(name), [name]);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(
      () =>
        searchSongs(query)
          .then((songs) => !cancelled && setResults(songs))
          .catch(() => !cancelled && setResults([])),
      query ? 300 : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  const add = async (url: string) => {
    setBusy(true);
    setBlocked(null);
    try {
      onAdded(await addSong(room.code, { url, singer: singer || name, clientId }));
      setText("");
      setSinger(name);
      setEditingSinger(false);
      toast("Added to the queue");
    } catch (error) {
      const title = notEmbeddableTitle(error);
      if (title !== undefined) setBlocked({ title });
      else toast(karaokeError(error));
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (videoId) add(videoId);
  };

  return (
    <form onSubmit={submit}>
      <Label>Add a song</Label>
      <Input
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Paste a YouTube link, or search songs sung before"
        aria-label="YouTube link or search"
      />
      <Row>
        {editingSinger ? (
          <Input
            value={singer}
            maxLength={40}
            onChange={(e) => setSinger(e.target.value)}
            aria-label="Who's singing"
            placeholder="Who's singing (e.g. Ann & Bob)"
          />
        ) : (
          <Muted style={{ flex: 1 }}>
            Singing as <b>{singer || name}</b>{" "}
            <a href="#" onClick={(e) => (e.preventDefault(), setEditingSinger(true))}>
              change
            </a>
          </Muted>
        )}
        <button className="btn btn-primary" type="submit" disabled={!videoId || busy}>
          {busy ? "Adding…" : "Add"}
        </button>
      </Row>
      {editingSinger && (
        <Muted style={{ marginTop: 4 }}>
          Just for this song.{" "}
          <a href="#" onClick={(e) => (e.preventDefault(), onRename(singer))}>
            Make it my name
          </a>
        </Muted>
      )}

      {blocked && (
        <Blocked role="alert">
          {blocked.title ? <>&ldquo;{blocked.title}&rdquo;</> : "That video"} can&apos;t be played outside YouTube; its
          uploader turned that off.{" "}
          {blocked.title && (
            <a href={anotherVersionSearch(blocked.title)} target="_blank" rel="noreferrer">
              Find another version
            </a>
          )}
          {blocked.title ? ", then share or copy its link back here." : "Try another upload of the song."}
        </Blocked>
      )}

      {!videoId && (
        <>
          {results.length > 0 && (
            <Results>
              {results.map((song) => (
                <li key={song.videoId}>
                  <Thumb src={`https://i.ytimg.com/vi/${song.videoId}/mqdefault.jpg`} alt="" loading="lazy" />
                  <span>{song.title}</span>
                  <button
                    type="button"
                    className="btn btn-default btn-sm"
                    disabled={busy}
                    onClick={() => add(song.videoId)}
                  >
                    Add
                  </button>
                </li>
              ))}
            </Results>
          )}
          {query && (
            <Muted style={{ marginTop: 8 }}>
              Not here?{" "}
              <a
                href={`https://www.youtube.com/results?search_query=${encodeURIComponent(`${query} karaoke`)}`}
                target="_blank"
                rel="noreferrer"
              >
                Find it on YouTube
              </a>
              , then share or copy the link back here.
            </Muted>
          )}
        </>
      )}
    </form>
  );
}
