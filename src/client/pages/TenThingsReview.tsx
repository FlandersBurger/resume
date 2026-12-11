import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import styled from "styled-components";
import {
  answersGivenAway,
  applySuggestions,
  defaultPicks,
  PickedSuggestions,
  pickSuggestions,
  reconcileSuggestions,
} from "@utils/list-suggestions";
import { isReadable } from "@utils/review-languages";
import { useApp } from "../context/AppContext";
import { useTenThingsReference } from "../hooks/useTenThingsReference";
import {
  CategoryOption,
  closeReview,
  getClaudeEnabled,
  getList,
  getReviews,
  ListReview,
  TenThingsList,
  TenThingsValue,
  updateListFields,
  vetNextReview,
  vetReviewAgain,
} from "../services/tenthings";
import { formatDate } from "./tenthings/format";
import { ListEditorDrawer } from "./tenthings/ListEditorDrawer";
import { hasSuggestions, VetSuggestions } from "./tenthings/VetSuggestions";

const Layout = styled.div`
  display: grid;
  grid-template-columns: 240px minmax(0, 1fr);
  gap: 16px;
  align-items: start;
  @media (max-width: 767px) {
    grid-template-columns: minmax(0, 1fr);
  }
`;

const Queue = styled.nav`
  border: 1px solid var(--border);
  background: var(--surface);
  @media (max-width: 767px) {
    max-height: 180px;
    overflow-y: auto;
  }
`;

const QueueItem = styled(Link)<{ $active: boolean }>`
  display: block;
  padding: 6px 10px;
  border-bottom: 1px solid var(--border);
  background: ${({ $active }) => ($active ? "var(--surface-alt)" : "none")};
  &,
  &:hover {
    color: inherit;
    text-decoration: none;
  }
  &:last-child {
    border-bottom: none;
  }
  small {
    display: block;
    color: var(--text-muted);
  }
`;

const Panel = styled.section`
  border: 1px solid var(--border);
  background: var(--surface);
  padding: 12px 16px;
  h3 {
    margin: 0;
  }
  .muted {
    color: var(--text-muted);
  }
`;

const Actions = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  position: sticky;
  bottom: 0;
  margin: 16px -16px -12px;
  padding: 10px 16px;
  border-top: 1px solid var(--border);
  background: var(--surface);
`;

const errorOf = (e: any, fallback: string) => e?.response?.data?.error ?? fallback;

/**
 * Saves the picks to the list as it is now, and only the fields they touch. The picks are lined up again first:
 * the list may have been edited since the page loaded. Returns whether the description was left out, because it
 * names an answer the list keeps.
 */
const savePicks = async (id: string, picked: PickedSuggestions) => {
  const list = await getList(id);
  const still = reconcileSuggestions(picked, list, picked.categories?.to ?? []) as PickedSuggestions;
  const next = applySuggestions(list, still, (value, blurb): TenThingsValue => ({ value, blurb }));
  const answersChanged = still.add.length + still.remove.length + still.fix.length + still.blurbs.length > 0;
  const fields: Partial<TenThingsList> = {
    ...(answersChanged && { values: next.values }),
    ...(still.name && { name: next.name }),
    ...(still.description && { description: next.description }),
    ...(still.source && { source: next.source }),
    ...(still.categories && { categories: next.categories }),
    ...(still.difficulty && { difficulty: next.difficulty }),
    ...(still.frequency && { frequency: next.frequency }),
  };
  if (Object.keys(fields).length) await updateListFields(id, fields);
  return (
    !!picked.description &&
    answersGivenAway(
      picked.description.to,
      list.name,
      next.values.map((v) => v.value),
    ).length > 0
  );
};

interface PanelProps {
  review: ListReview;
  categoryOptions: CategoryOption[];
  languageName: string;
  claudeEnabled: boolean;
  onUpdated: (review: ListReview) => void;
  onClosed: (review: ListReview) => void;
  onEdit: () => void;
}

/** One vetted list: what Claude suggests, and what to do with it. */
function ReviewPanel({
  review,
  categoryOptions,
  languageName,
  claudeEnabled,
  onUpdated,
  onClosed,
  onEdit,
}: PanelProps) {
  const { toast } = useApp();
  const { list, suggestions, english } = review;
  // A list in another language always goes through the checks, even when there are none (nothing is ticked then).
  const checks = isReadable(list.language) ? undefined : (review.checks ?? []);
  const [picked, setPicked] = useState(() => defaultPicks(suggestions, checks));
  const [instruction, setInstruction] = useState("");
  const [busy, setBusy] = useState<"" | "saving" | "vetting">("");

  const close = async (status: "applied" | "dismissed") => {
    setBusy("saving");
    try {
      // Another admin may have handled it since the page loaded: their call stands.
      if (!(await getReviews()).reviews.some(({ _id }) => _id === review._id)) {
        toast("Another admin already reviewed this list.");
        onClosed(review);
        return;
      }
      if (status === "applied" && (await savePicks(list._id, pickSuggestions(suggestions, picked))))
        toast("The description was left out: it gives away an answer the list keeps.");
      await closeReview(review._id, status);
      onClosed(review);
    } catch (e) {
      toast(errorOf(e, "Failed to save the review"));
      setBusy("");
    }
  };

  const vetAgain = async () => {
    setBusy("vetting");
    try {
      onUpdated(await vetReviewAgain(review._id, instruction.trim() || undefined));
    } catch (e) {
      toast(errorOf(e, "Claude couldn't vet this list."));
      setBusy("");
    }
  };

  const confirmed = checks?.filter(({ verdict }) => verdict === "agree").length ?? 0;
  const total = picked.size;

  return (
    <Panel aria-label={list.name}>
      <h3>{list.name}</h3>
      {english?.name && english.name !== list.name && <div>“{english.name}”</div>}
      <small className="muted">
        {languageName} · {review.reason} · {list.plays ?? 0} plays · last edited {formatDate(list.modifyDate)}
        {list.source && (
          <>
            {" · "}
            <a href={list.source} target="_blank" rel="noopener noreferrer">
              source
            </a>
          </>
        )}
      </small>
      {list.description && (
        <p style={{ margin: "8px 0 0" }}>
          {list.description}
          {english?.description && <span className="muted"> ({english.description})</span>}
        </p>
      )}
      {checks && (
        <p className="muted" style={{ margin: "8px 0 0" }}>
          {review.error ??
            `A second, independent check explains each suggestion in English: ${confirmed} of ${checks.length} confirmed. Only confirmed ones start ticked.`}
        </p>
      )}
      {suggestions.note && <p style={{ margin: "8px 0 0" }}>{suggestions.note}</p>}

      {hasSuggestions(suggestions) ? (
        <VetSuggestions
          suggestions={suggestions}
          categoryOptions={categoryOptions}
          picked={picked}
          onChange={setPicked}
          checks={checks}
        />
      ) : (
        <p style={{ marginTop: 12 }}>Nothing to change: the list looks good.</p>
      )}

      <details style={{ marginTop: 12 }}>
        <summary>Current answers ({list.values.length})</summary>
        <ul>
          {list.values.map(({ _id, value, blurb }) => (
            <li key={_id ?? value} style={{ overflowWrap: "anywhere" }}>
              {value}
              {blurb && <span className="muted"> {blurb}</span>}
            </li>
          ))}
        </ul>
      </details>

      {claudeEnabled && (
        <div className="input-group" style={{ marginTop: 12 }}>
          <input
            className="form-control"
            placeholder='Ask for something specific, e.g. "search for the latest members"'
            value={instruction}
            disabled={!!busy}
            onChange={(e) => setInstruction(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !busy && vetAgain()}
          />
          <span className="input-group-btn">
            <button className="btn btn-default" disabled={!!busy} onClick={vetAgain}>
              {busy === "vetting" ? "Vetting…" : "Vet again"}
            </button>
          </span>
        </div>
      )}

      <Actions>
        <button className="btn btn-primary" disabled={!total || !!busy} onClick={() => close("applied")}>
          Apply {total} change{total === 1 ? "" : "s"}
        </button>
        <button className="btn btn-default" disabled={!!busy} onClick={() => close("dismissed")}>
          Keep as is
        </button>
        <button className="btn btn-default" disabled={!!busy} onClick={onEdit}>
          Open in editor
        </button>
        <small className="muted" style={{ marginLeft: "auto" }}>
          Cost ≈ ${review.cost.toFixed(2)}
        </small>
      </Actions>
    </Panel>
  );
}

/** Lists due for a refresh that Claude has vetted: an admin picks what to apply, one list after the other. */
export default function TenThingsReview() {
  const { toast } = useApp();
  const [searchParams, setSearchParams] = useSearchParams();
  const [reviews, setReviews] = useState<ListReview[] | null>(null);
  const [due, setDue] = useState(0);
  const [failed, setFailed] = useState(false);
  const [claudeEnabled, setClaudeEnabled] = useState(false);
  const [vettingNext, setVettingNext] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  // Bumped when a review's contents change, so its panel starts over with fresh ticks.
  const [revision, setRevision] = useState(0);
  const { categoryOptions, languageOptions } = useTenThingsReference();

  const load = useCallback(async () => {
    try {
      const data = await getReviews();
      setReviews(data.reviews);
      setDue(data.due);
      setFailed(false);
      setRevision((r) => r + 1);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    load();
    getClaudeEnabled().then(setClaudeEnabled);
  }, [load]);

  const selected = reviews?.find(({ _id }) => _id === searchParams.get("review")) ?? reviews?.[0];
  const select = (id?: string) => setSearchParams(id ? { review: id } : {}, { replace: true });

  const vetNext = async () => {
    setVettingNext(true);
    try {
      const review = await vetNextReview();
      setReviews((all) => [...(all ?? []), review]);
      setDue((n) => Math.max(0, n - 1));
    } catch (e) {
      toast(errorOf(e, "Claude couldn't vet a list."));
    } finally {
      setVettingNext(false);
    }
  };

  const handleUpdated = (review: ListReview) => {
    setReviews((all) => all?.map((r) => (r._id === review._id ? review : r)) ?? null);
    setRevision((r) => r + 1);
  };

  const handleClosed = (review: ListReview) => {
    const all = reviews ?? [];
    const at = all.findIndex(({ _id }) => _id === review._id);
    const rest = all.filter(({ _id }) => _id !== review._id);
    setReviews(rest);
    // Only move on when the closed review is still the one on screen.
    if (selected?._id === review._id) select((rest[at] ?? rest[0])?._id);
  };

  const languageName = (code: string) => languageOptions.find((l) => l.code === code)?.name ?? code;

  return (
    <div className="container">
      <Helmet>
        <title>Ten Things - Review</title>
      </Helmet>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", marginBottom: 12 }}>
        <span style={{ marginRight: "auto" }}>
          {reviews && `${reviews.length} to review, ${due} more due for a refresh`}
        </span>
        {claudeEnabled && (
          <button className="btn btn-default" disabled={vettingNext || !due} onClick={vetNext}>
            <i className={`fas ${vettingNext ? "fa-spinner fa-spin" : "fa-magic"}`} /> Vet the next one
          </button>
        )}
      </div>

      {!reviews && !failed && (
        <p className="text-muted" role="status">
          <i className="fas fa-spinner fa-spin" /> Loading the reviews…
        </p>
      )}
      {failed && <div className="text-danger">Failed to load the reviews.</div>}
      {reviews && !reviews.length && <p>Nothing to review. Claude vets a few lists every day.</p>}
      {selected && reviews && (
        <Layout>
          <Queue aria-label="To review">
            {reviews.map(({ _id, list, english }) => (
              <QueueItem key={_id} $active={_id === selected._id} to={`?review=${_id}`} replace>
                {list.name}
                <small>
                  {languageName(list.language)}
                  {english?.name && english.name !== list.name ? `: ${english.name}` : ""}
                </small>
              </QueueItem>
            ))}
          </Queue>
          <ReviewPanel
            key={`${selected._id}:${revision}`}
            review={selected}
            categoryOptions={categoryOptions}
            languageName={languageName(selected.list.language)}
            claudeEnabled={claudeEnabled}
            onUpdated={handleUpdated}
            onClosed={handleClosed}
            onEdit={() => setEditing(selected.list._id)}
          />
        </Layout>
      )}

      <ListEditorDrawer
        listId={editing}
        onClose={() => {
          setEditing(null);
          load();
        }}
      />
    </div>
  );
}
