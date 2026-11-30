import { useEffect, useRef, useState } from "react";
import { defaultPicks, ListSuggestions, PickedSuggestions, pickSuggestions } from "@utils/list-suggestions";
import { CategoryOption, TenThingsList, vetList } from "../../services/tenthings";
import { hasSuggestions, VetSuggestions } from "./VetSuggestions";

interface Props {
  list: TenThingsList;
  categoryOptions: CategoryOption[];
  onApply: (picked: PickedSuggestions) => void;
  onClose: () => void;
}

/** Has Claude vet a list as soon as it opens, then lets the owner pick which suggestions to apply. */
export function VetModal({ list, categoryOptions, onApply, onClose }: Props) {
  const [instruction, setInstruction] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ suggestions: ListSuggestions; cost: number } | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());

  const vet = async (ask?: string) => {
    setLoading(true);
    setError("");
    try {
      const data = await vetList(list, ask || undefined);
      setResult(data);
      setPicked(defaultPicks(data.suggestions));
    } catch (e: any) {
      setError(e?.response?.data?.error ?? "Claude couldn't vet this list.");
    } finally {
      setLoading(false);
    }
  };

  // Each run is billed, so start exactly once even when effects run twice in development.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    vet();
  }, []);

  const s = result?.suggestions;
  const total = result ? picked.size : 0;

  return (
    <div
      className="modal fade in"
      style={{ display: "block", backgroundColor: "rgba(0,0,0,0.5)", overflowY: "auto" }}
      onClick={loading ? undefined : onClose}
    >
      <div className="modal-dialog modal-lg" onClick={(e) => e.stopPropagation()}>
        <div className="modal-content">
          <div className="modal-header">
            <button type="button" className="close" onClick={onClose} disabled={loading}>
              &times;
            </button>
            <h3 className="modal-title">Vet {list.name}</h3>
          </div>
          <div className="modal-body">
            {loading && (
              <p>
                <i className="fas fa-spinner fa-spin" /> Claude is vetting the list…
              </p>
            )}
            {error && <div className="text-danger">{error}</div>}
            {s?.note && <p>{s.note}</p>}
            {s && !hasSuggestions(s) && <p>Nothing to change: the list looks good.</p>}
            {s && (
              <VetSuggestions suggestions={s} categoryOptions={categoryOptions} picked={picked} onChange={setPicked} />
            )}

            {(result || error) && (
              <div className="input-group" style={{ marginTop: 16 }}>
                <input
                  className="form-control"
                  placeholder='Ask for something specific, e.g. "add the season 7 characters"'
                  value={instruction}
                  disabled={loading}
                  onChange={(e) => setInstruction(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && !loading && vet(instruction)}
                />
                <span className="input-group-btn">
                  <button className="btn btn-default" disabled={loading} onClick={() => vet(instruction)}>
                    Vet again
                  </button>
                </span>
              </div>
            )}
          </div>
          <div className="modal-footer">
            {result && (
              <small style={{ color: "var(--text-muted)", float: "left", marginTop: 8 }}>
                Last run cost ≈ ${result.cost.toFixed(2)}
              </small>
            )}
            <button type="button" className="btn btn-default" onClick={onClose} disabled={loading}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!total || loading}
              onClick={() => s && onApply(pickSuggestions(s, picked))}
            >
              Apply {total} change{total === 1 ? "" : "s"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
