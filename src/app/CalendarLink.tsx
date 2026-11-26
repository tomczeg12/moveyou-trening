import { useEffect, useState } from "react";
import { feedUrl, getFeedToken, googleAddUrl, webcalUrl } from "../shared/calendarSync";
import { isIOS } from "./Install";
import { isNative } from "./native";

/** Otwarcie adresu poza aplikacją (w APK: przeglądarka systemowa). */
async function openOutside(url: string) {
  if (isNative()) {
    const { Browser } = await import("@capacitor/browser");
    await Browser.open({ url });
  } else window.open(url, "_blank", "noopener");
}

/** Treningi w kalendarzu telefonu / Google: prywatny link do subskrypcji. */
export function CalendarSheet({ onClose }: { onClose: () => void }) {
  const [token, setToken] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    getFeedToken("client")
      .then(setToken)
      .catch((e: Error) => setErr(e.message));
  }, []);
  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [onClose]);
  const link = token ? feedUrl(token, "client") : "";
  const copy = () =>
    void navigator.clipboard
      ?.writeText(link)
      .then(() => setCopied(true))
      .catch(() => setErr("Zaznacz link i skopiuj go ręcznie."));

  return (
    <div className="sheet-ov" role="dialog" aria-modal="true" aria-label="Treningi w kalendarzu" onClick={onClose}>
      <div className="sheet-card cal-link" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2>Treningi w Twoim kalendarzu</h2>
          <button className="sheet-x" aria-label="Zamknij" onClick={onClose}>
            ×
          </button>
        </div>
        <p className="muted small">
          Twoje sesje z trenerem pojawią się w Google Calendar albo w kalendarzu iPhone’a jako osobny kalendarz „MOVEYOU – moje treningi”. Zmiany i odwołania kalendarz pobiera sam (Google zwykle co kilka godzin).
        </p>
        {err && <p className="error-text small">{err}</p>}
        {link ? (
          <>
            <div className="cal-link-actions">
              {isIOS() && (
                <a className="btn block" href={webcalUrl(link)}>
                  Dodaj do kalendarza iPhone’a
                </a>
              )}
              <button className={`btn block ${isIOS() ? "ghost" : ""}`} onClick={() => void openOutside(googleAddUrl(link))}>
                Dodaj do Google Calendar
              </button>
              <button className="btn ghost block" onClick={copy}>
                {copied ? "Skopiowano ✓" : "Kopiuj link"}
              </button>
            </div>
            <input id="cal-link" className="cal-link-url" readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Prywatny link do kalendarza" />
            <p className="muted small">
              Google Calendar w telefonie nie dodaje kalendarzy z linku. Jeśli przycisk nie zadziała, otwórz Google Calendar na komputerze → „Inne kalendarze” → „+” → „Z adresu URL” i wklej link. Po chwili treningi pojawią się też w telefonie.
            </p>
            <p className="muted small">Link jest prywatny – nie udostępniaj go.</p>
          </>
        ) : (
          !err && <p className="muted small">Przygotowuję link…</p>
        )}
      </div>
    </div>
  );
}
