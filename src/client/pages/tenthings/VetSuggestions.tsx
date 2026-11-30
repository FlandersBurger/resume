import { ReactNode } from "react";
import styled from "styled-components";
import {
  DIFFICULTIES,
  FREQUENCIES,
  ItemKind,
  ListSuggestions,
  SettingKind,
  SettingSuggestion,
  Suggestion,
  SuggestionCheck,
  suggestionKey,
} from "@utils/list-suggestions";
import { CategoryOption } from "../../services/tenthings";
import { categoryLabel } from "./format";

const Group = styled.div`
  margin-top: 12px;
  h4 {
    margin: 0 0 4px;
    font-size: 14px;
    font-weight: bold;
  }
  ul {
    list-style: none;
    padding: 0;
    margin: 0;
    border: 1px solid var(--border);
  }
  li {
    padding: 4px 8px;
    border-bottom: 1px solid var(--border);
    overflow-wrap: anywhere;
    &:last-child {
      border-bottom: none;
    }
  }
  label {
    font-weight: normal;
    margin: 0;
    display: flex;
    gap: 6px;
    align-items: baseline;
    cursor: pointer;
  }
  .muted {
    color: var(--text-muted);
    font-size: 12px;
  }
  .check {
    display: block;
    margin-top: 2px;
  }
`;

const SETTINGS: { kind: SettingKind; title: string }[] = [
  { kind: "name", title: "Name" },
  { kind: "description", title: "Description" },
  { kind: "source", title: "Source" },
  { kind: "categories", title: "Categories" },
  { kind: "difficulty", title: "Difficulty" },
  { kind: "frequency", title: "Changes" },
];

const VERDICTS = {
  agree: { icon: "fa-check text-success", label: "Confirmed" },
  unsure: { icon: "fa-question text-warning", label: "Not sure" },
  disagree: { icon: "fa-times text-danger", label: "Disagrees" },
};

const isLink = (url: string) => /^https?:\/\//i.test(url);

const Reason = ({ reason, source }: { reason: string; source?: string }) => (
  <span className="muted">
    {" "}
    {reason}
    {source && isLink(source) && (
      <>
        {" "}
        <a href={source} target="_blank" rel="noopener noreferrer">
          source
        </a>
      </>
    )}
  </span>
);

export const hasSuggestions = (s: ListSuggestions) =>
  !!(s.add.length || s.remove.length || s.fix.length || s.blurbs.length) || SETTINGS.some(({ kind }) => s[kind]);

interface Props {
  suggestions: ListSuggestions;
  categoryOptions: CategoryOption[];
  /** The suggestionKeys that are ticked. */
  picked: Set<string>;
  onChange: (picked: Set<string>) => void;
  /** English explanations and a second opinion, for a list in a language the editor doesn't read. */
  checks?: SuggestionCheck[];
}

/** A vet's suggestions, each with a tick box. */
export function VetSuggestions({ suggestions: s, categoryOptions, picked, onChange, checks }: Props) {
  const checkOf = new Map(checks?.map((check) => [check.key, check]));

  const toggle = (k: string) => {
    const next = new Set(picked);
    if (!next.delete(k)) next.add(k);
    onChange(next);
  };

  const item = (k: string, children: ReactNode, lookup?: string) => {
    const check = checkOf.get(k);
    return (
      <li key={k}>
        <label>
          <input type="checkbox" checked={picked.has(k)} onChange={() => toggle(k)} />
          <span>
            {children}
            {(check || (checks && lookup)) && (
              <span className="check">
                {check && (
                  <>
                    <i className={`fas ${VERDICTS[check.verdict].icon}`} title={VERDICTS[check.verdict].label} />{" "}
                    {check.english}
                    <span className="muted">
                      {" "}
                      {VERDICTS[check.verdict].label}: {check.reason}
                    </span>{" "}
                  </>
                )}
                {lookup && (
                  <a
                    style={{ fontSize: 12 }}
                    href={`https://www.google.com/search?hl=en&q=${encodeURIComponent(lookup)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    look up
                  </a>
                )}
              </span>
            )}
          </span>
        </label>
      </li>
    );
  };

  const showSetting = (kind: SettingKind, setting: SettingSuggestion<any>) => {
    if (kind === "categories") return categoryLabel(setting.to, categoryOptions);
    if (kind === "difficulty") return DIFFICULTIES[setting.to];
    if (kind === "frequency") return FREQUENCIES[setting.to];
    if (kind === "source")
      return (
        <a href={setting.to} target="_blank" rel="noopener noreferrer">
          {setting.to}
        </a>
      );
    return setting.to;
  };

  const group = <T extends Suggestion>(kind: ItemKind, title: string, items: T[], show: (item: T) => ReactNode) =>
    items.length > 0 && (
      <Group aria-label={title}>
        <h4>
          {title} ({items.length})
        </h4>
        <ul>{items.map((i) => item(suggestionKey(kind, i.value), show(i), i.value))}</ul>
      </Group>
    );

  const settings = SETTINGS.filter(({ kind }) => s[kind]);

  return (
    <>
      {settings.length > 0 && (
        <Group aria-label="List">
          <h4>List</h4>
          <ul>
            {settings.map(({ kind, title }) =>
              item(
                kind,
                <>
                  <b>{title}:</b> {showSetting(kind, s[kind]!)}
                  <Reason reason={s[kind]!.reason} />
                </>,
              ),
            )}
          </ul>
        </Group>
      )}
      {group("add", "Add", s.add, (i) => (
        <>
          {i.value}
          {i.blurb && <span className="muted"> ({i.blurb})</span>}
          <Reason reason={i.reason} source={i.source} />
        </>
      ))}
      {group("remove", "Remove", s.remove, (i) => (
        <>
          {i.value}
          <Reason reason={i.reason} source={i.source} />
        </>
      ))}
      {group("fix", "Fix", s.fix, (i) => (
        <>
          {i.value} → {i.to}
          <Reason reason={i.reason} source={i.source} />
        </>
      ))}
      {group("blurbs", "Blurbs", s.blurbs, (i) => (
        <>
          <b>{i.value}:</b> {i.blurb}
        </>
      ))}
    </>
  );
}
