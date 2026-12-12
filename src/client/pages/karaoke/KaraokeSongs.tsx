import { KeyboardEvent, useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import styled from "styled-components";
import { Helmet } from "react-helmet-async";
import { useApp } from "../../context/AppContext";
import {
  getVetSongs,
  karaokeError,
  KaraokeSongStatus,
  VetPage,
  VetSong,
  vetSong,
  vetSongs,
} from "../../services/karaoke";

const Page = styled.div`
  max-width: 900px;
  margin: 0 auto;
  padding: 20px 12px 60px;
`;

const Toolbar = styled.div`
  display: flex;
  gap: 10px;
  align-items: center;
  flex-wrap: wrap;
  margin: 12px 0;

  input {
    flex: 1;
    min-width: 200px;
  }
`;

const Row = styled.li`
  display: grid;
  grid-template-columns: 120px 1fr auto;
  gap: 12px;
  align-items: center;
  padding: 10px 0;
  border-bottom: 1px solid var(--border);

  @media (max-width: 600px) {
    grid-template-columns: 90px 1fr;
  }
`;

const Songs = styled.ul`
  list-style: none;
  padding: 0;
  margin: 0;
  border-top: 1px solid var(--border);
`;

const ThumbButton = styled.button`
  padding: 0;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: none;
  line-height: 0;
  position: relative;

  img {
    width: 100%;
    border-radius: 3px;
  }
  .fa {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    color: #fff;
    font-size: 1.5em;
    text-shadow: 0 0 4px #000;
  }
`;

const Meta = styled.div`
  color: var(--text-muted);
  font-size: 0.85em;
  margin-top: 4px;

  span + span::before {
    content: " · ";
  }
`;

const Actions = styled.div`
  display: flex;
  gap: 6px;

  @media (max-width: 600px) {
    grid-column: 1 / -1;
  }
`;

const Preview = styled.div`
  grid-column: 1 / -1;
  position: relative;
  padding-top: 56.25%;

  iframe {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    border: 0;
  }
`;

const TABS: { status: KaraokeSongStatus; label: string }[] = [
  { status: "new", label: "To vet" },
  { status: "approved", label: "Approved" },
  { status: "hidden", label: "Hidden" },
];

const number = (n?: number) => (n ?? 0).toLocaleString();

function SongRow({
  song,
  previewing,
  onPreview,
  onChange,
}: {
  song: VetSong;
  previewing: boolean;
  onPreview: () => void;
  onChange: (change: { title?: string; status?: KaraokeSongStatus }) => void;
}) {
  const [title, setTitle] = useState(song.title);
  useEffect(() => setTitle(song.title), [song.title]);

  const saveTitle = () => {
    const trimmed = title.trim();
    if (!trimmed) setTitle(song.title);
    else if (trimmed !== song.title) onChange({ title: trimmed });
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") e.currentTarget.blur();
    if (e.key === "Escape") {
      setTitle(song.title);
      e.currentTarget.blur();
    }
  };

  return (
    <Row>
      <ThumbButton type="button" onClick={onPreview} aria-label={previewing ? "Stop preview" : "Preview"}>
        <img src={`https://i.ytimg.com/vi/${song.videoId}/mqdefault.jpg`} alt="" loading="lazy" />
        <i className={previewing ? "fa fa-stop" : "fa fa-play"} aria-hidden="true" />
      </ThumbButton>
      <div>
        <input
          className="form-control input-sm"
          value={title}
          maxLength={200}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={saveTitle}
          onKeyDown={onKeyDown}
          aria-label="Title"
        />
        <Meta>
          <span>{number(song.timesQueued)} queued</span>
          <span>{number(song.timesPlayed)} sung</span>
          {song.views !== undefined && <span>{number(song.views)} views</span>}
          <span>
            <a href={`https://www.youtube.com/watch?v=${song.videoId}`} target="_blank" rel="noreferrer">
              YouTube
            </a>
          </span>
        </Meta>
      </div>
      <Actions>
        {song.status !== "approved" && (
          <button type="button" className="btn btn-sm btn-success" onClick={() => onChange({ status: "approved" })}>
            <i className="fa fa-check" aria-hidden="true" /> Approve
          </button>
        )}
        {song.status !== "hidden" && (
          <button type="button" className="btn btn-sm btn-default" onClick={() => onChange({ status: "hidden" })}>
            <i className="fa fa-eye-slash" aria-hidden="true" /> Hide
          </button>
        )}
        {song.status !== "new" && (
          <button type="button" className="btn btn-sm btn-default" onClick={() => onChange({ status: "new" })}>
            <i className="fa fa-undo" aria-hidden="true" /> To vet
          </button>
        )}
      </Actions>
      {previewing && (
        <Preview>
          <iframe
            src={`https://www.youtube.com/embed/${song.videoId}?autoplay=1`}
            title={song.title}
            allow="autoplay; encrypted-media; fullscreen"
          />
        </Preview>
      )}
    </Row>
  );
}

/**
 * The site owner's page for vetting the karaoke catalog: approve songs, fix their titles, or hide
 * them from guests' search. Approved titles are what the queue shows.
 */
export default function KaraokeSongs() {
  const { toast } = useApp();
  const [status, setStatus] = useState<KaraokeSongStatus>("new");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState<VetPage | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [previewing, setPreviewing] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 300);
    return () => clearTimeout(timer);
  }, [query]);

  const load = useCallback(
    async (skip = 0) => {
      setLoading(true);
      try {
        const next = await getVetSongs(status, search, skip);
        setPage((current) => (skip && current ? { ...next, songs: [...current.songs, ...next.songs] } : next));
        setError("");
      } catch (e) {
        setError(karaokeError(e));
      } finally {
        setLoading(false);
      }
    },
    [status, search],
  );

  useEffect(() => {
    setPreviewing(null);
    load();
  }, [load]);

  /** Takes songs whose status changed off this tab and moves their count along. */
  const moved = (videoIds: string[], to: KaraokeSongStatus) =>
    setPage((current) => {
      if (!current) return current;
      const leaving = current.songs.filter((s) => videoIds.includes(s.videoId) && s.status !== to);
      const counts = { ...current.counts };
      for (const song of leaving) {
        counts[song.status]--;
        counts[to]++;
      }
      return {
        songs: current.songs.filter((s) => !leaving.includes(s)),
        total: current.total - leaving.length,
        counts,
      };
    });

  const change = async (song: VetSong, update: { title?: string; status?: KaraokeSongStatus }) => {
    try {
      const saved = await vetSong(song.videoId, update);
      if (update.status && update.status !== song.status) moved([song.videoId], update.status);
      else
        setPage(
          (current) =>
            current && { ...current, songs: current.songs.map((s) => (s.videoId === saved.videoId ? saved : s)) },
        );
    } catch (e) {
      toast(karaokeError(e));
    }
  };

  const approveShown = async () => {
    if (!page?.songs.length) return;
    const ids = page.songs.map((s) => s.videoId);
    try {
      await vetSongs(ids, "approved");
      moved(ids, "approved");
      load();
    } catch (e) {
      toast(karaokeError(e));
    }
  };

  return (
    <Page>
      <Helmet>
        <title>Karaoke songs</title>
      </Helmet>
      <p>
        <Link to="/karaoke/join">← Karaoke</Link>
      </p>
      <h2>Karaoke songs</h2>
      <p className="text-muted">
        Approve songs to keep their titles as you write them, or hide them from guests&apos; search. Most queued first.
      </p>
      <ul className="nav nav-tabs">
        {TABS.map((tab) => (
          <li key={tab.status} className={tab.status === status ? "active" : undefined}>
            <a
              href="#"
              onClick={(e) => {
                e.preventDefault();
                setStatus(tab.status);
              }}
              aria-current={tab.status === status ? "page" : undefined}
            >
              {tab.label}
              {page && ` (${number(page.counts[tab.status])})`}
            </a>
          </li>
        ))}
      </ul>
      <Toolbar>
        <input
          className="form-control"
          type="search"
          placeholder="Search titles"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search titles"
        />
        {status === "new" && !!page?.songs.length && (
          <button type="button" className="btn btn-success" onClick={approveShown}>
            Approve all {page.songs.length} shown
          </button>
        )}
      </Toolbar>
      {error && <div className="alert alert-danger">{error}</div>}
      {page && !error && (
        <>
          {page.songs.length === 0 && !loading && <p className="text-muted">No songs here.</p>}
          <Songs>
            {page.songs.map((song) => (
              <SongRow
                key={song.videoId}
                song={song}
                previewing={previewing === song.videoId}
                onPreview={() => setPreviewing((p) => (p === song.videoId ? null : song.videoId))}
                onChange={(update) => change(song, update)}
              />
            ))}
          </Songs>
          {page.songs.length < page.total && (
            <button
              type="button"
              className="btn btn-default btn-block"
              style={{ marginTop: 12 }}
              disabled={loading}
              onClick={() => load(page.songs.length)}
            >
              {loading ? "Loading…" : `Show more (${number(page.total - page.songs.length)} left)`}
            </button>
          )}
        </>
      )}
      {!page && loading && <p className="text-muted">Loading…</p>}
    </Page>
  );
}
