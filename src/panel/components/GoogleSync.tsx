import { useCallback, useEffect, useState } from "react";
import { useStore } from "../data/store";
import { ConfirmButton, Field, Modal } from "./ui";
import {
  calendarSyncAvailable,
  feedUrl,
  getFeedToken,
  googleAddUrl,
  loadExternal,
  removeExternalCalendar,
  setExternalCalendar,
  syncExternalNow,
  webcalUrl,
  type ExternalBusy,
  type ExternalCalendar,
} from "../../shared/calendarSync";

/** Wydarzenia z kalendarza Google trenera (odświeżane co 5 minut i po zmianie ustawień). */
export function useExternalBusy() {
  const [state, setState] = useState<{ cal: ExternalCalendar | null; busy: ExternalBusy[] }>({ cal: null, busy: [] });
  const reload = useCallback(() => {
    if (!calendarSyncAvailable()) return;
    loadExternal()
      .then(setState)
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    reload();
    const t = setInterval(reload, 5 * 60_000);
    return () => clearInterval(t);
  }, [reload]);
  return { ...state, reload };
}

const ago = (iso: string | null) => {
  if (!iso) return "jeszcze nie pobrano";
  const min = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (min < 1) return "pobrano przed chwilą";
  if (min < 60) return `pobrano ${min} min temu`;
  return `pobrano ${new Date(iso).toLocaleString("pl-PL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`;
};
/** Adres prywatny Google jest tajny: pokazujemy tylko początek i koniec. */
const masked = (url: string) => url.replace(/^https:\/\//, "").replace(/\/calendar\/ical\/[^/]+\/[^/]+\//, "/calendar/ical/…/");
const events = (n: number) => (n === 1 ? "1 wydarzenie" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? `${n} wydarzenia` : `${n} wydarzeń`);

export function GoogleSyncModal({ onClose, onChanged, cal }: { onClose: () => void; onChanged: () => void; cal: ExternalCalendar | null }) {
  const s = useStore();
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [url, setUrl] = useState("");
  const [err, setErr] = useState("");
  const [result, setResult] = useState("");
  const cloud = calendarSyncAvailable();

  useEffect(() => {
    if (cloud) getFeedToken("trainer").then(setToken).catch((e: Error) => setErr(e.message));
  }, [cloud]);
  const link = token ? feedUrl(token, "trainer") : "";

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErr("");
    try {
      await fn();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const sync = () =>
    run(async () => {
      setResult("");
      const r = await syncExternalNow();
      if (r.error) setErr(r.error);
      else setResult(`Pobrano ${events(r.events)} z najbliższych 4 miesięcy.`);
      onChanged();
    });

  if (!cloud)
    return (
      <Modal title="Kalendarz Google" onClose={onClose}>
        <p className="muted">Synchronizacja działa, gdy panel jest połączony z chmurą (konto trenera).</p>
      </Modal>
    );

  return (
    <Modal title="Kalendarz Google" onClose={onClose}>
      <div className="gsync">
        <section>
          <h3>1. Sesje MOVEYOU w Twoim kalendarzu Google</h3>
          <p className="muted small">
            Sesje pojawią się w Google Calendar jako osobny kalendarz „MOVEYOU – sesje”: z imionami klientów, prośbami (do potwierdzenia) i odwołaniami. Google pobiera zmiany sam, zwykle co kilka godzin.
          </p>
          {link ? (
            <>
              <input id="gsync-link" className="gsync-link" readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Prywatny link do kalendarza" />
              <div className="gsync-actions">
                <a className="btn" href={googleAddUrl(link)} target="_blank" rel="noreferrer">
                  Dodaj do Google Calendar
                </a>
                <button
                  type="button"
                  className="btn ghost"
                  onClick={() =>
                    void navigator.clipboard
                      ?.writeText(link)
                      .then(() => s.toast("Skopiowano link"))
                      .catch(() => s.toast("Zaznacz link i skopiuj ręcznie"))
                  }
                >
                  Kopiuj link
                </button>
                <a className="btn ghost" href={webcalUrl(link)}>
                  Kalendarz Apple
                </a>
              </div>
              <p className="field-hint">
                Link jest prywatny: kto go ma, widzi Twoje sesje. Jeśli trafił do niewłaściwej osoby, utwórz nowy, a stary przestanie działać.{" "}
                <ConfirmButton
                  className="btn ghost small"
                  label="Nowy link"
                  confirmLabel="Utwórz nowy link"
                  onConfirm={() =>
                    void run(async () => {
                      setToken(await getFeedToken("trainer", true));
                      s.toast("Nowy link gotowy. Dodaj go w Google ponownie.");
                    })
                  }
                />
              </p>
            </>
          ) : (
            !err && <p className="muted small">Tworzę link…</p>
          )}
        </section>

        <section>
          <h3>2. Zajęte godziny z Google w MOVEYOU</h3>
          <p className="muted small">
            Prywatne wydarzenia z Google (basen, lekarz, urlop) widać w kalendarzu panelu, a klienci nie mogą prosić o te godziny. Klienci nie widzą tytułów, tylko „zajęte”. Wydarzenia oznaczone w Google jako „Wolny” (np. urodziny) nie blokują terminów.
          </p>
          {cal ? (
            <>
              <p className={cal.lastError ? "gsync-status bad" : "gsync-status"}>
                <b>{cal.lastError ? "Błąd pobierania" : "Połączono"}</b> · {ago(cal.lastSync)}
                {!cal.lastError && cal.lastSync ? ` · ${events(cal.events)}` : ""}
                <br />
                <span className="muted small">{masked(cal.url)}</span>
                {cal.lastError && (
                  <>
                    <br />
                    <span className="small">{cal.lastError}</span>
                  </>
                )}
              </p>
              <div className="gsync-actions">
                <button type="button" className="btn" disabled={busy} onClick={() => void sync()}>
                  {busy ? "Pobieram…" : "Synchronizuj teraz"}
                </button>
                <ConfirmButton
                  className="btn ghost danger"
                  label="Odłącz"
                  confirmLabel="Odłącz kalendarz Google"
                  onConfirm={() =>
                    void run(async () => {
                      await removeExternalCalendar();
                      setResult("");
                      onChanged();
                      s.toast("Odłączono kalendarz Google");
                    })
                  }
                />
              </div>
              <p className="field-hint">Pobieramy samodzielnie co 15 minut.</p>
            </>
          ) : (
            <form
              className="form"
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                  await setExternalCalendar(url);
                  setUrl("");
                  onChanged();
                  const r = await syncExternalNow().catch((x: Error) => ({ events: 0, error: x.message }));
                  if (r.error) setErr(r.error);
                  else setResult(`Połączono. Pobrano ${events(r.events)} z najbliższych 4 miesięcy.`);
                  onChanged();
                });
              }}
            >
              <ol className="gsync-steps small">
                <li>
                  Otwórz <b>Google Calendar na komputerze</b> → ikona ⚙ → <b>Ustawienia</b>.
                </li>
                <li>
                  Po lewej, w „Ustawienia moich kalendarzy”, kliknij swój kalendarz.
                </li>
                <li>
                  Przewiń do „Integracja kalendarza” i skopiuj <b>Adres prywatny w formacie iCal</b>.
                </li>
              </ol>
              <Field label="Adres prywatny w formacie iCal" hint="Zaczyna się od https://calendar.google.com/calendar/ical/ i kończy na basic.ics. Działa też iCloud i Outlook.">
                <input id="gsync-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" inputMode="url" autoComplete="off" required />
              </Field>
              <div className="form-actions">
                <button className="btn" disabled={busy || !url.trim()}>
                  {busy ? "Łączę…" : "Połącz z Google"}
                </button>
              </div>
            </form>
          )}
          {result && <p className="gsync-ok small">{result}</p>}
        </section>
        {err && (
          <p className="error-text" role="alert">
            {err}
          </p>
        )}
      </div>
    </Modal>
  );
}
