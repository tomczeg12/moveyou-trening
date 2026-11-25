import { useEffect, useState } from "react";
import { sendFeedback } from "../../shared/feedback";
import { useStore } from "../data/store";
import { Field, Modal } from "./ui";

const OPEN = "moveyou:zglos";
/** Otwiera okno „Zgłoś problem / pomysł” z dowolnego miejsca panelu. */
export const openFeedback = () => window.dispatchEvent(new Event(OPEN));

export function FeedbackHost() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const on = () => setOpen(true);
    window.addEventListener(OPEN, on);
    return () => window.removeEventListener(OPEN, on);
  }, []);
  return open ? <FeedbackModal onClose={() => setOpen(false)} /> : null;
}

function FeedbackModal({ onClose }: { onClose: () => void }) {
  const s = useStore();
  const [kind, setKind] = useState<"problem" | "idea">("problem");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="Zgłoś problem / pomysł" onClose={onClose}>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!text.trim()) return;
          setBusy(true);
          sendFeedback(kind, text, "panel")
            .then(() => (s.toast("Dziękujemy! Zgłoszenie wysłane."), onClose()))
            .catch((err: Error) => s.toast(err.message, "error"))
            .finally(() => setBusy(false));
        }}
      >
        <div className="seg-switch" role="group" aria-label="Rodzaj">
          <button type="button" aria-pressed={kind === "problem"} onClick={() => setKind("problem")}>
            Problem
          </button>
          <button type="button" aria-pressed={kind === "idea"} onClick={() => setKind("idea")}>
            Pomysł
          </button>
        </div>
        <Field label={kind === "problem" ? "Co nie działa?" : "Co by Ci pomogło?"} hint="Dołączymy automatycznie: ekran, wersję i urządzenie.">
          <textarea id="fb-text" rows={5} required autoFocus value={text} placeholder={kind === "problem" ? "np. po zapisaniu pakietu saldo się nie zmienia" : "np. chciałbym widzieć…"} onChange={(e) => setText(e.target.value)} />
        </Field>
        <div className="form-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            Anuluj
          </button>
          <button className="btn" disabled={busy || !text.trim()}>
            {busy ? "Wysyłam…" : "Wyślij"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
