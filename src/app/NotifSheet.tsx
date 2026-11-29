import { useEffect } from "react";
import { NotifPrefsTable } from "../shared/NotifPrefsTable";
import { CLIENT_ROWS } from "../shared/notifPrefs";
import { PushRow } from "./Push";

/** Konto → „Powiadomienia”: które powiadomienia przychodzą push, a które e-mailem. */
export function NotifSheet({ email, onClose }: { email: string | null; onClose: () => void }) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [onClose]);
  return (
    <div className="sheet-ov" role="dialog" aria-modal="true" aria-label="Powiadomienia" onClick={onClose}>
      <div className="sheet-card" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2>Powiadomienia</h2>
          <button className="linkbtn" onClick={onClose} aria-label="Zamknij">
            ×
          </button>
        </div>
        <p className="muted small">Wybierz, o czym chcesz wiedzieć i jak: powiadomienie na telefonie (push) albo e-mail.</p>
        <div className="acc-menu">
          <PushRow />
        </div>
        <NotifPrefsTable rows={CLIENT_ROWS} email={email} />
        <button className="btn primary block" onClick={onClose}>
          Gotowe
        </button>
      </div>
    </div>
  );
}
