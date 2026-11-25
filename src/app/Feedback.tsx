import { useState } from "react";
import { sendFeedback } from "../shared/feedback";

/** „Zgłoś problem / pomysł” w aplikacji podopiecznego (arkusz od dołu ekranu). */
export function FeedbackButton({ label = "Zgłoś problem / pomysł", prefill = "", className = "linkbtn" }: { label?: string; prefill?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {label}
      </button>
      {open && <FeedbackSheet prefill={prefill} onClose={() => setOpen(false)} />}
    </>
  );
}

function FeedbackSheet({ prefill, onClose }: { prefill: string; onClose: () => void }) {
  const [kind, setKind] = useState<"problem" | "idea">("problem");
  const [text, setText] = useState("");
  const [state, setState] = useState<"edit" | "sending" | "sent">("edit");
  const [err, setErr] = useState("");
  return (
    <div className="sheet-ov" role="dialog" aria-modal="true" aria-label="Zgłoś problem lub pomysł" onClick={onClose}>
      <div className="sheet-card" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h3>{state === "sent" ? "Dziękujemy!" : "Zgłoś"}</h3>
          <button className="sheet-x" aria-label="Zamknij" onClick={onClose}>
            ×
          </button>
        </div>
        {state === "sent" ? (
          <>
            <p className="muted">Zgłoszenie trafiło do zespołu MOVEYOU. Dzięki – to naprawdę pomaga.</p>
            <button className="btn primary block" onClick={onClose}>
              Zamknij
            </button>
          </>
        ) : (
          <>
            <div className="seg" role="group" aria-label="Rodzaj">
              <button aria-pressed={kind === "problem"} onClick={() => setKind("problem")}>
                <strong>Problem</strong>
                <small>coś nie działa</small>
              </button>
              <button aria-pressed={kind === "idea"} onClick={() => setKind("idea")}>
                <strong>Pomysł</strong>
                <small>co by pomogło</small>
              </button>
            </div>
            <textarea
              id="fb-app-text"
              className="input"
              rows={5}
              autoFocus
              value={text}
              placeholder={kind === "problem" ? "Co się stało? Co działo się chwilę wcześniej?" : "Czego Ci brakuje?"}
              onChange={(e) => setText(e.target.value)}
            />
            <p className="muted small">Dołączymy automatycznie: ekran, wersję aplikacji i rodzaj telefonu.</p>
            {err && <p className="err">{err}</p>}
            <button
              className="btn primary block"
              disabled={!text.trim() || state === "sending"}
              onClick={() => {
                setState("sending");
                setErr("");
                sendFeedback(kind, prefill ? `${text}\n\n(${prefill})` : text, "app")
                  .then(() => setState("sent"))
                  .catch((e: Error) => (setErr(e.message), setState("edit")));
              }}
            >
              {state === "sending" ? "Wysyłam…" : "Wyślij"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
