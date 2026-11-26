import { useCallback, useEffect, useState } from "react";
import { disablePush, enablePush, pushState, type PushState } from "../shared/push";
import { InstallGuide } from "./Install";

const HIDE_KEY = "moveyou-push-hidden";

export function usePush() {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    void pushState().then(setState);
  }, []);
  const toggle = useCallback(async () => {
    setBusy(true);
    setErr("");
    try {
      if (state === "on") {
        await disablePush();
        setState(await pushState());
      } else setState(await enablePush());
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [state]);
  return { state, busy, err, toggle };
}

/** Karta na ekranie głównym: zachęta do włączenia powiadomień (albo instrukcja dla iPhone'a w Safari). */
export function PushCard() {
  const { state, busy, err, toggle } = usePush();
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(HIDE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [guide, setGuide] = useState(false);
  if (hidden || (state !== "off" && state !== "ios-install")) return null;
  const hide = () => {
    setHidden(true);
    try {
      localStorage.setItem(HIDE_KEY, "1");
    } catch {
      /* prywatne okno */
    }
  };
  return (
    <section className="h-side">
      <div className="card push-card">
        <div className="eyebrow">Powiadomienia</div>
        <p>
          {state === "ios-install"
            ? "Na iPhonie powiadomienia działają, gdy MOVEYOU jest dodane do ekranu początkowego. Dodaj je i włącz powiadomienia w aplikacji."
            : "Dostaniesz potwierdzenia i odwołania terminów, komentarze trenera i przypomnienie dzień przed sesją."}
        </p>
        {err && <p className="error-text small">{err}</p>}
        <div className="row-actions" style={{ justifyContent: "flex-start" }}>
          {state === "ios-install" ? (
            <button className="btn small primary" onClick={() => setGuide(true)}>
              Pokaż jak
            </button>
          ) : (
            <button className="btn small primary" disabled={busy} onClick={() => void toggle()}>
              {busy ? "Włączam…" : "Włącz powiadomienia"}
            </button>
          )}
          <button className="btn small ghost" onClick={hide}>
            Nie teraz
          </button>
        </div>
      </div>
      {guide && <InstallGuide onClose={() => setGuide(false)} />}
    </section>
  );
}

const LABEL: Record<PushState, string> = {
  on: "włączone",
  off: "wyłączone",
  denied: "zablokowane",
  "ios-install": "po dodaniu do ekranu",
  unsupported: "niedostępne",
};

/** Wiersz w menu konta: stan i przełącznik powiadomień na tym urządzeniu. */
export function PushRow() {
  const { state, busy, err, toggle } = usePush();
  if (!state || state === "unsupported") return null;
  return (
    <>
      <button className="acc-row" disabled={busy || state === "denied" || state === "ios-install"} aria-pressed={state === "on"} onClick={() => void toggle()}>
        <span>Powiadomienia na tym telefonie</span>
        <span className={`acc-state ${state === "on" ? "on" : ""}`}>{busy ? "…" : LABEL[state]}</span>
      </button>
      {state === "denied" && <p className="muted small acc-note">Powiadomienia są zablokowane w ustawieniach przeglądarki. Zezwól na nie dla trening.moveyou.pl i wróć tutaj.</p>}
      {err && <p className="error-text small acc-note">{err}</p>}
    </>
  );
}
