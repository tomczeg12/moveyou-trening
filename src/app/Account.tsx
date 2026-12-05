import { ThemeSwitch } from "../shared/ThemeSwitch";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { FeedbackButton } from "./Feedback";
import { InstallGuide, isAndroid, isIOS, isStandalone } from "./Install";
import { isNative } from "./native";
import { resetLocal } from "./util";
import { IntakeSheet } from "./Intake";
import { PushRow } from "./Push";
import { CalendarSheet } from "./CalendarLink";
import { InvoiceSheet } from "./InvoiceForm";
import { PasswordSheet } from "./PasswordSheet";
import { NotifSheet } from "./NotifSheet";
import { payOptions } from "../shared/domain/payment";
import { useApp } from "./AthleteApp";

/** Inicjały do kółka konta: „Kasia Nowak” → „KN”. */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

/** Kółko z inicjałami w nagłówku: otwiera konto (instalacja, zgłoszenie, wylogowanie). */
export function AccountButton() {
  const app = useApp();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="acc-btn" aria-label="Konto" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        {initials(app.data.client.name)}
      </button>
      {/* portal: nagłówek ma backdrop-filter, który zamyka w sobie elementy position:fixed */}
      {open && createPortal(<AccountSheet onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

function AccountSheet({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const [guide, setGuide] = useState(false);
  const [intake, setIntake] = useState(false);
  const [calendar, setCalendar] = useState(false);
  const [invoice, setInvoice] = useState(false);
  const [password, setPasswordOpen] = useState(false);
  const [notif, setNotif] = useState(false);
  const [confirmOut, setConfirmOut] = useState(false);
  const [del, setDel] = useState<"no" | "ask" | "busy">("no");
  const [delErr, setDelErr] = useState("");
  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [onClose]);
  const demo = app.backend.mode === "demo";
  const canInstall = !isNative() && !isStandalone() && (isIOS() || isAndroid());
  const waiting = app.local.queue.length + app.local.edits.length + app.local.deletes.length;

  if (guide) return <InstallGuide onClose={() => setGuide(false)} />;
  if (intake) return <IntakeSheet onClose={() => (setIntake(false), onClose())} />;
  if (calendar) return <CalendarSheet onClose={() => (setCalendar(false), onClose())} />;
  if (invoice) return <InvoiceSheet onClose={() => (setInvoice(false), onClose())} />;
  if (password) return <PasswordSheet onClose={() => (setPasswordOpen(false), onClose())} />;
  if (notif) return <NotifSheet email={app.email} onClose={() => (setNotif(false), onClose())} />;
  return (
    <div className="sheet-ov" role="dialog" aria-modal="true" aria-label="Konto" onClick={onClose}>
      <div className="sheet-card" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <div className="acc-who">
            <span className="acc-btn big" aria-hidden>
              {initials(app.data.client.name)}
            </span>
            <span>
              <b>{app.data.client.name}</b>
              <span className="muted small">{demo ? "Tryb demo" : app.email}</span>
            </span>
          </div>
          <button className="sheet-x" aria-label="Zamknij" onClick={onClose}>
            ×
          </button>
        </div>

        {app.data.profiles && (
          <div className="acc-menu">
            <div className="eyebrow acc-eyebrow">Twój trener</div>
            {app.data.profiles.map((p) => (
              <button
                key={p.id}
                className="acc-row"
                role="radio"
                aria-checked={p.current}
                disabled={p.current}
                onClick={() =>
                  void app
                    .chooseProfile(p.id)
                    .then(onClose)
                    .catch(() => undefined)
                }
              >
                <span>
                  {p.trainerName}
                  {p.name !== app.data.client.name && <small className="muted"> · {p.name}</small>}
                </span>
                <span aria-hidden>{p.current ? "✓" : "→"}</span>
              </button>
            ))}
          </div>
        )}

        <div className="acc-menu">
          <ThemeSwitch className="acc-row" />
          {app.switchDemoClient && (
            <label className="acc-row">
              <span>Konto demo</span>
              <select id="demo-client" value={app.data.client.id} onChange={(e) => (app.switchDemoClient!.pick(e.target.value), onClose())}>
                {app.switchDemoClient.options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {demo && (
            <a className="acc-row" href="./panel/index.html">
              Panel trenera <span aria-hidden>→</span>
            </a>
          )}
          {canInstall && (
            <button className="acc-row" onClick={() => setGuide(true)}>
              Zainstaluj aplikację na telefonie <span aria-hidden>→</span>
            </button>
          )}
          {app.data.intake !== undefined && (
            <button className="acc-row" onClick={() => setIntake(true)}>
              {app.data.intake ? "Wywiad dla trenera (popraw)" : "Wypełnij wywiad dla trenera"} <span aria-hidden>→</span>
            </button>
          )}
          <PushRow />
          {!demo && (
            <button id="acc-notif" className="acc-row" onClick={() => setNotif(true)}>
              Powiadomienia: push i e-mail <span aria-hidden>→</span>
            </button>
          )}
          {!demo && (
            <button className="acc-row" onClick={() => setCalendar(true)}>
              Treningi w moim kalendarzu (Google, iPhone) <span aria-hidden>→</span>
            </button>
          )}
          {app.onSignOut && !demo && (
            <button id="acc-password" className="acc-row" onClick={() => setPasswordOpen(true)}>
              Hasło do logowania <span aria-hidden>→</span>
            </button>
          )}
          {payOptions(app.data.availability).includes("invoice") && (
            <button id="acc-invoice" className="acc-row" onClick={() => setInvoice(true)}>
              Dane do faktury <span aria-hidden>→</span>
            </button>
          )}
          <FeedbackButton className="acc-row" label="Zgłoś problem / pomysł" />
          <a className="acc-row" href="./prywatnosc.html" target="_blank" rel="noreferrer">
            Polityka prywatności <span aria-hidden>↗</span>
          </a>
        </div>

        {app.onSignOut &&
          (confirmOut ? (
            <div className="acc-out">
              <p className="small">
                {waiting > 0 ? (
                  <>
                    <b>Uwaga:</b> {waiting === 1 ? "1 trening czeka" : `${waiting} treningi czekają`} na wysłanie (brak zasięgu). Po wylogowaniu przepadnie. Najpierw połącz się z internetem.
                  </>
                ) : (
                  "Wylogować z tego urządzenia? Plan i historia zostają na koncie."
                )}
              </p>
              <div className="row-actions">
                <button className="btn ghost small" onClick={() => setConfirmOut(false)}>
                  Anuluj
                </button>
                <button className="btn small danger" onClick={() => (resetLocal(), app.onSignOut!())}>
                  Wyloguj
                </button>
              </div>
            </div>
          ) : (
            <button className="btn ghost block" onClick={() => setConfirmOut(true)}>
              Wyloguj się
            </button>
          ))}

        {app.backend.deleteAccount &&
          (del === "no" ? (
            <button className="linkbtn acc-del" onClick={() => setDel("ask")}>
              Usuń konto
            </button>
          ) : (
            <div className="acc-out">
              <p className="small">
                <b>Usunąć konto?</b> Nie zalogujesz się już tym adresem, a trener dostanie prośbę o usunięcie Twoich danych (plan, treningi, sesje). Jeśli chcesz tylko przerwę, wystarczy się wylogować.
              </p>
              {delErr && <p className="error-text small">{delErr}</p>}
              <div className="row-actions">
                <button className="btn ghost small" disabled={del === "busy"} onClick={() => setDel("no")}>
                  Anuluj
                </button>
                <button
                  className="btn small danger"
                  disabled={del === "busy"}
                  onClick={() => {
                    setDel("busy");
                    app.backend
                      .deleteAccount!()
                      .then(() => (resetLocal(), location.reload()))
                      .catch((e: Error) => (setDelErr(e.message), setDel("ask")));
                  }}
                >
                  {del === "busy" ? "Usuwam…" : "Usuń konto"}
                </button>
              </div>
            </div>
          ))}
      </div>
    </div>
  );
}
