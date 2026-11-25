import { useState } from "react";

/**
 * Zgoda RODO przy pierwszym wejściu (i po zmianie treści zgody).
 * Wyniki treningów, ból i kontuzje to dane o zdrowiu (art. 9 RODO), więc potrzebna jest wyraźna zgoda.
 */
export function ConsentScreen({ name, onAccept, onDecline }: { name: string; onAccept: () => Promise<void>; onDecline?: () => void }) {
  const [health, setHealth] = useState(false);
  const [terms, setTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  return (
    <section className="consent">
      <div className="eyebrow">Witaj, {name.split(" ")[0]}</div>
      <h2>Twoje dane</h2>
      <p className="muted">
        Zanim zaczniesz: aplikacja zapisuje Twoje treningi (ciężary, powtórzenia, notatki), sesje i pakiety. Trener może też zapisać informacje o kontuzjach. To dane o zdrowiu, dlatego potrzebujemy Twojej zgody.
      </p>
      <ul className="consent-facts">
        <li>
          <b>Kto widzi:</b> tylko Ty i Twój trener w studiu MOVEYOU.
        </li>
        <li>
          <b>Gdzie są:</b> na serwerach w Unii Europejskiej (Frankfurt).
        </li>
        <li>
          <b>Twoje prawa:</b> wgląd, poprawienie, kopia danych i usunięcie konta – w każdej chwili w menu konta (kółko z inicjałami).
        </li>
      </ul>
      <label className="check-line">
        <input id="consent-health" type="checkbox" checked={health} onChange={(e) => setHealth(e.target.checked)} />
        <span>Zgadzam się na przetwarzanie moich danych o zdrowiu (wyniki treningów, samopoczucie, kontuzje) w celu prowadzenia treningów. Zgodę mogę wycofać, usuwając konto.</span>
      </label>
      <label className="check-line">
        <input id="consent-terms" type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} />
        <span>
          Znam{" "}
          <a href="./prywatnosc.html" target="_blank" rel="noreferrer">
            politykę prywatności
          </a>
          .
        </span>
      </label>
      {err && <p className="error-text small">{err}</p>}
      <button
        className="btn primary block"
        disabled={!health || !terms || busy}
        onClick={() => {
          setBusy(true);
          setErr("");
          onAccept()
            .catch((e: Error) => setErr(e.message))
            .finally(() => setBusy(false));
        }}
      >
        {busy ? "Zapisuję…" : "Akceptuję i przechodzę dalej"}
      </button>
      {onDecline && (
        <button className="linkbtn" style={{ alignSelf: "center" }} onClick={onDecline}>
          Nie zgadzam się – wyloguj
        </button>
      )}
    </section>
  );
}
