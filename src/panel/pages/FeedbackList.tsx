import { useOrg } from "../org";
import { useCallback, useEffect, useState } from "react";
import { loadFeedback, markFeedback, type FeedbackRow } from "../../shared/feedback";
import { useStore } from "../data/store";
import { Empty } from "../components/ui";

type Filter = "open" | "problem" | "idea" | "error" | "all";
const KIND = { problem: "Problem", idea: "Pomysł", error: "Błąd" } as const;

/** Zgłoszenia z aplikacji i panelu oraz automatycznie zebrane błędy (tylko administrator). */
export function FeedbackList() {
  const s = useStore();
  const org = useOrg();
  const [list, setList] = useState<FeedbackRow[] | null>(null);
  const [err, setErr] = useState("");
  const [filter, setFilter] = useState<Filter>("open");
  const load = useCallback(() => {
    loadFeedback()
      .then((x) => (setList(x), setErr("")))
      .catch((e: Error) => setErr(e.message));
  }, []);
  useEffect(load, [load]);

  const rows = (list ?? []).filter((r) => (filter === "open" ? !r.done : filter === "all" ? true : r.kind === filter));
  const count = (f: Filter) => (list ?? []).filter((r) => (f === "open" ? !r.done : f === "all" ? true : r.kind === f)).length;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">Administrator</span>
          <h1>Zgłoszenia</h1>
        </div>
        <div className="actions">
          <button className="btn ghost" onClick={load}>
            Odśwież
          </button>
        </div>
      </header>
      <p className="muted small" style={{ margin: 0 }}>
        „Zgłoś problem / pomysł” od trenerów i podopiecznych oraz błędy złapane automatycznie (z ekranem, wersją i urządzeniem).
      </p>
      <div className="tabs" role="tablist">
        {(
          [
            ["open", "Otwarte"],
            ["problem", "Problemy"],
            ["idea", "Pomysły"],
            ["error", "Błędy"],
            ["all", "Wszystkie"],
          ] as const
        ).map(([v, l]) => (
          <button key={v} role="tab" aria-selected={filter === v} onClick={() => setFilter(v)}>
            {l} <span className="num muted">{count(v)}</span>
          </button>
        ))}
      </div>
      {err ? (
        <div className="notice error">{err}</div>
      ) : !list ? (
        <p className="muted">Ładuję…</p>
      ) : rows.length ? (
        <ul className="feedback-list">
          {rows.map((r) => (
            <li key={r.id} className={`card ${r.done ? "done" : ""}`}>
              <div className="card-head">
                <span>
                  <span className={`pill ${r.kind === "error" ? "warn" : r.kind === "idea" ? "accent" : ""}`}>{KIND[r.kind]}</span>{" "}
                  <span className="muted small">
                    {new Date(r.createdAt).toLocaleString("pl-PL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} · {r.source === "app" ? "aplikacja" : "panel"} · {r.email ?? "bez logowania"}
                  </span>
                </span>
                <button
                  className={`btn small ${r.done ? "ghost" : ""}`}
                  onClick={() =>
                    void markFeedback(r, !r.done)
                      .then(() => (load(), org.reload()))
                      .catch((e: Error) => s.toast(e.message, "error"))
                  }
                >
                  {r.done ? "Otwórz ponownie" : "Załatwione"}
                </button>
              </div>
              <p className="pre" style={{ margin: 0 }}>
                {r.text}
              </p>
              <p className="muted small" style={{ margin: 0 }}>
                {r.page} · {r.device} · wersja {r.version}
              </p>
              {r.stack && (
                <details>
                  <summary className="muted small">Szczegóły błędu</summary>
                  <pre className="stack">{r.stack}</pre>
                </details>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <Empty title="Brak zgłoszeń w tym widoku" />
      )}
    </div>
  );
}
