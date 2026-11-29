import { useEffect, useState } from "react";
import { NotifPrefsTable } from "../../shared/NotifPrefsTable";
import { TRAINER_ROWS } from "../../shared/notifPrefs";
import { Modal } from "./ui";

const EVT = "moveyou-notif-prefs";
/** Otwiera okno wyboru powiadomień (z menu konta; okno żyje poza menu, które się zamyka). */
export const openNotifPrefs = () => window.dispatchEvent(new Event(EVT));

/** Panel: które powiadomienia trener dostaje push, a które e-mailem. */
export function NotifPrefsHost({ email }: { email: string | null }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const on = () => setOpen(true);
    window.addEventListener(EVT, on);
    return () => window.removeEventListener(EVT, on);
  }, []);
  if (!open) return null;
  return (
    <Modal title="Powiadomienia" onClose={() => setOpen(false)}>
      <p className="muted small">Wybierz, o czym chcesz wiedzieć i jak: push na tym urządzeniu (włączasz w menu konta) albo e-mail.</p>
      <NotifPrefsTable rows={TRAINER_ROWS} email={email} />
      <div className="form-actions">
        <button className="btn" onClick={() => setOpen(false)}>
          Gotowe
        </button>
      </div>
    </Modal>
  );
}
