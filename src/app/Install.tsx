import { useEffect, useState } from "react";
import { isNative } from "./native";
import { qrPath } from "../panel/invite";

/** Link do najnowszej aplikacji na Androida: własna domena, plik w Supabase Storage (wgrywa go budowa APK na GitHubie). */
export const APK_URL = "https://trening.moveyou.pl/moveyou.apk";

const ua = () => (typeof navigator === "undefined" ? "" : navigator.userAgent);
export const isIOS = () => /iPhone|iPad|iPod/i.test(ua()) || (/Macintosh/i.test(ua()) && typeof document !== "undefined" && "ontouchend" in document);
export const isAndroid = () => /Android/i.test(ua());
/** Uruchomiona z ekranu głównego (jak aplikacja), a nie w karcie przeglądarki. */
export const isStandalone = () =>
  (typeof window !== "undefined" && window.matchMedia?.("(display-mode: standalone)").matches) || (typeof navigator !== "undefined" && (navigator as Navigator & { standalone?: boolean }).standalone === true);

const KEY = "moveyou-install-hidden";

/** Baner na ekranie głównym: iPhone w Safari → instrukcja, Android w przeglądarce → aplikacja do pobrania. */
export function InstallBanner() {
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(KEY) === "1";
    } catch {
      return false;
    }
  });
  const [open, setOpen] = useState(false);
  if (hidden || isNative() || isStandalone() || !(isIOS() || isAndroid())) return null;
  const hide = () => {
    setHidden(true);
    try {
      localStorage.setItem(KEY, "1");
    } catch {
      /* ignoruj */
    }
  };
  return (
    <section className="h-side">
      <div className="card install-banner">
        <div className="eyebrow">{isIOS() ? "MOVEYOU na iPhonie" : "MOVEYOU na Androidzie"}</div>
        <p>
          {isIOS()
            ? "Dodaj aplikację do ekranu początkowego: otwiera się jak zwykła aplikacja, na pełnym ekranie, z powiadomieniem o końcu przerwy."
            : "Zainstaluj aplikację MOVEYOU: pełny ekran, powiadomienie o końcu przerwy przy zablokowanym telefonie, działa bez zasięgu."}
        </p>
        <div className="row-actions" style={{ justifyContent: "flex-start" }}>
          {isIOS() ? (
            <button className="btn small primary" onClick={() => setOpen(true)}>
              Pokaż jak
            </button>
          ) : (
            <a className="btn small primary" href={APK_URL}>
              Pobierz aplikację
            </a>
          )}
          <button className="btn small ghost" onClick={hide}>
            Nie teraz
          </button>
        </div>
      </div>
      {open && <InstallGuide onClose={() => setOpen(false)} />}
    </section>
  );
}

/** Instrukcja instalacji: iPhone (ekran początkowy w Safari, z rysunkami) albo Android (aplikacja APK). */
export function InstallGuide({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [onClose]);
  const phone = isAndroid() || isIOS();
  const [tab, setTab] = useState<"ios" | "android">(isAndroid() ? "android" : "ios");
  const android = tab === "android";
  return (
    <div className="sheet-ov" role="dialog" aria-modal="true" aria-label="Jak zainstalować MOVEYOU" onClick={onClose}>
      <div className="sheet-card" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h3>{android ? "Zainstaluj na Androidzie" : "Zainstaluj na iPhonie"}</h3>
          <button className="sheet-x" aria-label="Zamknij" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="install-tabs" role="tablist" aria-label="Telefon">
          <button role="tab" id="install-ios" aria-selected={!android} onClick={() => setTab("ios")}>
            iPhone
          </button>
          <button role="tab" id="install-android" aria-selected={android} onClick={() => setTab("android")}>
            Android
          </button>
        </div>
        {android ? (
          <>
            <a className="btn primary block" href={APK_URL}>
              Pobierz aplikację na Androida (APK)
            </a>
            {!phone && (
              <div className="install-qr">
                <QrSvg text={APK_URL} />
                <span className="muted small">Jesteś na komputerze? Zeskanuj kod aparatem telefonu z Androidem – pobieranie zacznie się na telefonie.</span>
              </div>
            )}
            <ol className="steps">
              <li>
                <b>Pobierz aplikację</b>
                <span>
                  Przycisk wyżej albo link <a href={APK_URL}>moveyou.apk</a>. Po pobraniu otwórz plik z powiadomienia albo z folderu „Pobrane”.
                </span>
              </li>
              <li>
                <b>Zezwól na instalację</b>
                <span>Telefon zapyta o zgodę na instalację aplikacji z tego źródła (Chrome albo „Pliki”) – zezwól, wróć i stuknij „Zainstaluj”.</span>
              </li>
              <li>
                <b>Zaloguj się</b>
                <span>Tym samym adresem co tutaj. Nową wersję instalujesz tak samo – dane i logowanie zostają.</span>
              </li>
            </ol>
          </>
        ) : (
          <>
            <ol className="steps">
              <li>
                <b>Otwórz w Safari i stuknij „Udostępnij”</b>
                <span>Ikona kwadratu ze strzałką w górę, na dole ekranu (na iPadzie u góry).</span>
                <StepSafari />
              </li>
              <li>
                <b>Wybierz „Do ekranu początkowego”</b>
                <span>Przewiń listę w dół, jeśli nie widać tej pozycji od razu.</span>
                <StepShare />
              </li>
              <li>
                <b>Stuknij „Dodaj”</b>
                <span>Ikona MOVEYOU pojawi się na ekranie – od teraz otwieraj aplikację z niej i zaloguj się raz.</span>
                <StepAdd />
              </li>
            </ol>
            <p className="muted small">W Chrome na iPhonie: menu Udostępnij (u góry) → „Dodaj do ekranu głównego”. Wymaga iOS 16.4 lub nowszego.</p>
          </>
        )}
        <button className="btn primary block" onClick={onClose}>
          Rozumiem
        </button>
      </div>
    </div>
  );
}

/** Kod QR (link do APK) do zeskanowania telefonem, gdy instrukcję otwarto na komputerze. */
function QrSvg({ text }: { text: string }) {
  const { size, d } = qrPath(text);
  return (
    <svg className="qr" viewBox={`-3 -3 ${size + 6} ${size + 6}`} role="img" aria-label="Kod QR z linkiem do aplikacji na Androida" shapeRendering="crispEdges">
      <rect x={-3} y={-3} width={size + 6} height={size + 6} fill="#fff" />
      <path d={d} fill="#0a0a0b" />
    </svg>
  );
}

const C = { bg: "#141416", line: "#3a3a40", fg: "#F3F1EC", muted: "#8D8D92", accent: "#C8F27C", blue: "#4a90ff" };

function StepSafari() {
  return (
    <svg className="step-img" viewBox="0 0 280 120" role="img" aria-label="Pasek Safari z wyróżnioną ikoną Udostępnij">
      <rect x="1" y="1" width="278" height="118" rx="14" fill={C.bg} stroke={C.line} />
      <rect x="20" y="18" width="240" height="30" rx="9" fill="#1e1e22" />
      <text x="140" y="38" textAnchor="middle" fill={C.muted} fontSize="12" fontFamily="sans-serif">
        trening.moveyou.pl
      </text>
      {[40, 90, 190, 240].map((x) => (
        <rect key={x} x={x - 9} y="72" width="18" height="18" rx="4" fill="none" stroke={C.muted} strokeWidth="1.6" />
      ))}
      <circle cx="140" cy="81" r="20" fill="none" stroke={C.accent} strokeWidth="2.5" />
      <path d="M140 70v15M134 76l6-6 6 6" stroke={C.blue} strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M133 80h-3v12h20v-12h-3" stroke={C.blue} strokeWidth="2.2" fill="none" strokeLinejoin="round" />
    </svg>
  );
}

function StepShare() {
  const rows = ["Kopiuj", "Dodaj do Listy Lektur", "Do ekranu początkowego", "Oznacz"];
  return (
    <svg className="step-img" viewBox="0 0 280 150" role="img" aria-label="Menu Udostępnij z wyróżnioną pozycją Do ekranu początkowego">
      <rect x="1" y="1" width="278" height="148" rx="14" fill={C.bg} stroke={C.line} />
      {rows.map((r, i) => {
        const y = 14 + i * 33;
        const hl = i === 2;
        return (
          <g key={r}>
            <rect x="14" y={y} width="252" height="28" rx="8" fill={hl ? "#2a3320" : "#1e1e22"} stroke={hl ? C.accent : "none"} strokeWidth="2" />
            <text x="26" y={y + 18} fill={hl ? C.fg : C.muted} fontSize="12" fontFamily="sans-serif" fontWeight={hl ? 700 : 400}>
              {r}
            </text>
            {hl && (
              <g transform={`translate(242 ${y + 6})`}>
                <rect width="16" height="16" rx="4" fill="none" stroke={C.fg} strokeWidth="1.6" />
                <path d="M8 4v8M4 8h8" stroke={C.fg} strokeWidth="1.6" strokeLinecap="round" />
              </g>
            )}
          </g>
        );
      })}
    </svg>
  );
}

function StepAdd() {
  return (
    <svg className="step-img" viewBox="0 0 280 120" role="img" aria-label="Ekran dodawania z przyciskiem Dodaj i ikoną MOVEYOU">
      <rect x="1" y="1" width="278" height="118" rx="14" fill={C.bg} stroke={C.line} />
      <text x="20" y="30" fill={C.blue} fontSize="13" fontFamily="sans-serif">
        Anuluj
      </text>
      <text x="140" y="30" textAnchor="middle" fill={C.fg} fontSize="13" fontWeight="700" fontFamily="sans-serif">
        Do ekranu początkowego
      </text>
      <rect x="218" y="14" width="48" height="24" rx="8" fill="none" stroke={C.accent} strokeWidth="2.5" />
      <text x="242" y="31" textAnchor="middle" fill={C.blue} fontSize="13" fontWeight="700" fontFamily="sans-serif">
        Dodaj
      </text>
      <rect x="20" y="54" width="48" height="48" rx="11" fill="#0A0A0B" stroke={C.line} />
      <text x="44" y="88" textAnchor="middle" fill={C.fg} fontSize="30" fontWeight="800" fontStyle="italic" fontFamily="sans-serif">
        M
      </text>
      <rect x="32" y="92" width="24" height="3" fill={C.accent} />
      <text x="84" y="84" fill={C.fg} fontSize="14" fontFamily="sans-serif">
        MOVEYOU
      </text>
    </svg>
  );
}
