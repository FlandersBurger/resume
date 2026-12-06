import styled from "styled-components";
import { KaraokeEntry, KaraokeSettings } from "../../services/karaoke";

// Shared by the TV page (dark) and the guest page (site theme): colours come from the theme variables.

export const joinUrl = (code: string) => `${window.location.origin}/karaoke/${code}`;

/** "ABC234" as "ABC 234", easier to read off a TV. */
export const spacedCode = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

const Form = styled.div`
  display: grid;
  gap: 10px;
  font-size: 0.9em;

  label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    margin: 0;
    font-weight: normal;
  }
  select,
  input[type="number"] {
    width: 130px;
    padding: 4px 6px;
    border: 1px solid var(--border);
    border-radius: 4px;
    background: var(--surface);
    color: var(--text);
  }
  input[type="checkbox"] {
    width: 18px;
    height: 18px;
    accent-color: var(--accent);
  }
`;

export function SettingsForm({
  settings,
  onChange,
}: {
  settings: KaraokeSettings;
  onChange: (change: Partial<KaraokeSettings>) => void;
}) {
  return (
    <Form>
      <label>
        Queue order
        <select
          value={settings.order}
          onChange={(e) => onChange({ order: e.target.value as KaraokeSettings["order"] })}
        >
          <option value="fifo">First come</option>
          <option value="roundRobin">Take turns</option>
        </select>
      </label>
      <label>
        Pause between songs (s)
        <input
          type="number"
          min={0}
          max={60}
          value={settings.interludeSeconds}
          onChange={(e) => onChange({ interludeSeconds: Number(e.target.value) })}
        />
      </label>
      <label>
        Max songs waiting per guest (0 = no limit)
        <input
          type="number"
          min={0}
          max={20}
          value={settings.maxPerSinger}
          onChange={(e) => onChange({ maxPerSinger: Number(e.target.value) })}
        />
      </label>
      <label>
        Announce the next singer out loud
        <input type="checkbox" checked={settings.tts} onChange={(e) => onChange({ tts: e.target.checked })} />
      </label>
      <label>
        Guests can remove or rename their own songs
        <input
          type="checkbox"
          checked={settings.guestsEditOwn}
          onChange={(e) => onChange({ guestsEditOwn: e.target.checked })}
        />
      </label>
      <label>
        Guests can skip, pause and remove anyone&apos;s songs
        <input
          type="checkbox"
          checked={settings.guestsControlAll}
          onChange={(e) => onChange({ guestsControlAll: e.target.checked })}
        />
      </label>
    </Form>
  );
}

const List = styled.ol<{ $large?: boolean }>`
  list-style: none;
  margin: 0;
  padding: 0;
  font-size: ${(p) => (p.$large ? "1.1em" : "0.95em")};
`;

const Row = styled.li<{ $mine: boolean }>`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-bottom: 1px solid var(--border-soft);
  background: ${(p) => (p.$mine ? "var(--accent-soft)" : "transparent")};

  &:last-child {
    border-bottom: none;
  }
`;

const Position = styled.span`
  width: 1.6em;
  color: var(--text-muted);
  text-align: right;
  flex: none;
`;

const Body = styled.div`
  flex: 1;
  min-width: 0;
`;

const Singer = styled.div`
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const Title = styled.div`
  color: var(--text-secondary);
  font-size: 0.85em;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const IconButton = styled.button`
  flex: none;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--surface);
  color: var(--text-secondary);
  padding: 2px 8px;
  cursor: pointer;
  &:hover:not(:disabled) {
    border-color: var(--accent);
    color: var(--text);
  }
  &:disabled {
    opacity: 0.35;
    cursor: default;
  }
`;

export function QueueList({
  queue,
  clientId,
  limit,
  large,
  canEdit,
  canReorder,
  onRemove,
  onMove,
}: {
  queue: KaraokeEntry[];
  clientId?: string;
  limit?: number;
  large?: boolean;
  canEdit?: (entry: KaraokeEntry) => boolean;
  canReorder?: boolean;
  onRemove?: (entry: KaraokeEntry) => void;
  onMove?: (entry: KaraokeEntry, position: number) => void;
}) {
  const shown = limit ? queue.slice(0, limit) : queue;
  return (
    <>
      <List $large={large}>
        {shown.map((entry, i) => (
          <Row key={entry._id} $mine={!!clientId && entry.clientId === clientId}>
            <Position>{i + 1}.</Position>
            <Body>
              <Singer>{entry.singer}</Singer>
              <Title title={entry.title}>{entry.title}</Title>
            </Body>
            {canReorder && onMove && (
              <>
                <IconButton aria-label="Move up" disabled={i === 0} onClick={() => onMove(entry, i - 1)}>
                  <i className="fa fa-arrow-up" />
                </IconButton>
                <IconButton
                  aria-label="Move down"
                  disabled={i === queue.length - 1}
                  onClick={() => onMove(entry, i + 1)}
                >
                  <i className="fa fa-arrow-down" />
                </IconButton>
              </>
            )}
            {onRemove && canEdit?.(entry) && (
              <IconButton aria-label="Remove" onClick={() => onRemove(entry)}>
                <i className="fa fa-times" />
              </IconButton>
            )}
          </Row>
        ))}
      </List>
      {limit && queue.length > limit && <Title style={{ padding: "6px 8px" }}>+{queue.length - limit} more</Title>}
    </>
  );
}
