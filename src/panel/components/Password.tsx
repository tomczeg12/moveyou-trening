import { useEffect, useState } from "react";
import { hasPassword, MIN_PASSWORD, setPassword } from "../../shared/auth";
import { useStore } from "../data/store";
import { Field, Modal } from "./ui";

const EVT = "moveyou-password";
/** Otwiera okno „Hasło do logowania” (z menu konta; okno żyje poza menu, które się zamyka). */
export const openPassword = () => window.dispatchEvent(new Event(EVT));

/** Ustawienie albo zmiana hasła: następne logowanie e-mailem i hasłem, bez kodu z e-maila. */
export function PasswordHost() {
  const s = useStore();
  const [open, setOpen] = useState(false);
  const [had, setHad] = useState(false);
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const on = () => {
      setOpen(true);
      setA("");
      setB("");
      setErr("");
      void hasPassword().then(setHad);
    };
    window.addEventListener(EVT, on);
    return () => window.removeEventListener(EVT, on);
  }, []);
  if (!open) return null;
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (a !== b) return setErr("Hasła się różnią.");
    setBusy(true);
    try {
      await setPassword(a);
      s.toast(had ? "Zmieniono hasło" : "Hasło ustawione – następnym razem zaloguj się e-mailem i hasłem");
      setOpen(false);
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={had ? "Zmień hasło" : "Ustaw hasło"} onClose={() => setOpen(false)}>
      <form className="form" onSubmit={(e) => void save(e)}>
        <p className="muted small">Z hasłem logujesz się od razu, bez czekania na kod z e-maila. Kod nadal zadziała, gdy hasło wypadnie z pamięci.</p>
        <Field label="Nowe hasło" hint={`co najmniej ${MIN_PASSWORD} znaków`}>
          <input id="pw-new" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD} value={a} onChange={(e) => (setA(e.target.value), setErr(""))} />
        </Field>
        <Field label="Powtórz hasło">
          <input id="pw-repeat" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD} value={b} onChange={(e) => (setB(e.target.value), setErr(""))} />
        </Field>
        {err && <p className="error-text">{err}</p>}
        <div className="form-actions">
          <button type="button" className="btn ghost" onClick={() => setOpen(false)}>
            Anuluj
          </button>
          <button className="btn" disabled={busy}>
            {busy ? "Zapisuję…" : "Zapisz hasło"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
