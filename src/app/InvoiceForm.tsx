import { useEffect, useState } from "react";
import { invoiceError } from "../shared/domain/payment";
import { saveInvoiceProfile } from "../shared/billing";
import { loadInvoiceProfile } from "../shared/billing";
import type { InvoiceData } from "../shared/domain/types";
import { useApp } from "./AthleteApp";

/** Pola danych do faktury (zakup pakietu i „Dane do faktury” w koncie). */
export function InvoiceFields({ inv, onChange, err }: { inv: InvoiceData; onChange: (k: keyof InvoiceData, v: string) => void; err?: string }) {
  return (
    <div className="invoice-form">
      <label className="inv-field">
        Nazwa firmy albo imię i nazwisko
        <input id="inv-name" className="input" value={inv.name} autoComplete="organization" onChange={(e) => onChange("name", e.target.value)} />
      </label>
      <label className="inv-field">
        NIP <small className="muted">(puste = faktura dla osoby prywatnej)</small>
        <input id="inv-nip" className="input" inputMode="numeric" value={inv.nip} onChange={(e) => onChange("nip", e.target.value)} />
      </label>
      <label className="inv-field">
        Ulica i numer
        <input id="inv-street" className="input" value={inv.street} autoComplete="street-address" onChange={(e) => onChange("street", e.target.value)} />
      </label>
      <div className="invoice-row">
        <label className="inv-field">
          Kod pocztowy
          <input id="inv-postal" className="input" inputMode="numeric" placeholder="00-000" value={inv.postal} autoComplete="postal-code" onChange={(e) => onChange("postal", e.target.value)} />
        </label>
        <label className="inv-field">
          Miasto
          <input id="inv-city" className="input" value={inv.city} autoComplete="address-level2" onChange={(e) => onChange("city", e.target.value)} />
        </label>
      </div>
      <label className="inv-field">
        E-mail do faktury
        <input id="inv-email" className="input" type="email" value={inv.email} autoComplete="email" onChange={(e) => onChange("email", e.target.value)} />
      </label>
      {err && <p className="err small">{err}</p>}
    </div>
  );
}

/** Konto → „Dane do faktury”: zapis na koncie, żeby przy zakupie pakietu nie wpisywać ich ponownie. */
export function InvoiceSheet({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const [inv, setInv] = useState<InvoiceData | null>(null);
  const [err, setErr] = useState("");
  const [state, setState] = useState<"edit" | "busy" | "saved">("edit");
  useEffect(() => {
    void loadInvoiceProfile(app.email).then(setInv);
  }, [app.email]);
  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [onClose]);
  const save = () => {
    if (!inv) return;
    const bad = invoiceError(inv);
    if (bad) return setErr(bad);
    setState("busy");
    saveInvoiceProfile(inv)
      .then(() => setState("saved"))
      .catch((e: Error) => (setErr(e.message), setState("edit")));
  };
  return (
    <div className="sheet-ov" role="dialog" aria-modal="true" aria-label="Dane do faktury" onClick={onClose}>
      <div className="sheet-card" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2>Dane do faktury</h2>
          <button className="linkbtn" onClick={onClose} aria-label="Zamknij">
            ×
          </button>
        </div>
        <p className="muted small">Zapisane na Twoim koncie – przy zakupie pakietu z fakturą wypełnią się same, na każdym telefonie.</p>
        {inv ? (
          <>
            <InvoiceFields inv={inv} err={err} onChange={(k, v) => (setInv((x) => (x ? { ...x, [k]: v } : x)), setErr(""), setState("edit"))} />
            <button id="inv-save" className="btn primary block" disabled={state === "busy"} onClick={save}>
              {state === "busy" ? "Zapisuję…" : state === "saved" ? "Zapisano ✓" : "Zapisz dane"}
            </button>
          </>
        ) : (
          <p className="muted small">Ładuję…</p>
        )}
      </div>
    </div>
  );
}
