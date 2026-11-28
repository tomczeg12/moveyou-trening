import { useEffect, useState } from "react";
import { hasPassword, MIN_PASSWORD, setPassword } from "../shared/auth";

/** Konto → „Hasło do logowania”: następne logowanie e-mailem i hasłem, bez czekania na kod. */
export function PasswordSheet({ onClose }: { onClose: () => void }) {
  const [had, setHad] = useState(false);
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [err, setErr] = useState("");
  const [state, setState] = useState<"edit" | "busy" | "saved">("edit");
  useEffect(() => {
    void hasPassword().then(setHad);
  }, []);
  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [onClose]);
  const save = () => {
    if (a.length < MIN_PASSWORD) return setErr(`Hasło musi mieć co najmniej ${MIN_PASSWORD} znaków.`);
    if (a !== b) return setErr("Hasła się różnią.");
    setState("busy");
    setPassword(a)
      .then(() => setState("saved"))
      .catch((e: Error) => (setErr(e.message), setState("edit")));
  };
  const edit = (f: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => (f(e.target.value), setErr(""), setState("edit"));
  return (
    <div className="sheet-ov" role="dialog" aria-modal="true" aria-label="Hasło do logowania" onClick={onClose}>
      <div className="sheet-card" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2>{had ? "Zmień hasło" : "Ustaw hasło"}</h2>
          <button className="linkbtn" onClick={onClose} aria-label="Zamknij">
            ×
          </button>
        </div>
        <p className="muted small">Z hasłem logujesz się od razu – e-mailem i hasłem, bez czekania na kod. Kod z e-maila nadal zadziała, gdy hasło wypadnie z pamięci.</p>
        <form
          className="invoice-form"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <label className="inv-field">
            Nowe hasło <small className="muted">(co najmniej {MIN_PASSWORD} znaków)</small>
            <input id="pw-new" className="input" type="password" autoComplete="new-password" value={a} onChange={edit(setA)} />
          </label>
          <label className="inv-field">
            Powtórz hasło
            <input id="pw-repeat" className="input" type="password" autoComplete="new-password" value={b} onChange={edit(setB)} />
          </label>
          {err && <p className="err small">{err}</p>}
          <button id="pw-save" className="btn primary block" disabled={state === "busy"}>
            {state === "busy" ? "Zapisuję…" : state === "saved" ? "Hasło zapisane ✓" : "Zapisz hasło"}
          </button>
        </form>
      </div>
    </div>
  );
}
