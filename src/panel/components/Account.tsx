import { ThemeSwitch } from "../../shared/ThemeSwitch";
import { useEffect, useRef, useState } from "react";
import { myTrainerName } from "../../shared/auth";
import { openFeedback } from "./Feedback";
import { openPassword } from "./Password";
import { openNotifPrefs } from "./NotifPrefs";
import { disablePush, enablePush, pushState, type PushState } from "../../shared/push";

const initials = (name: string) => {
  const p = name.trim().split(/[\s.@_-]+/).filter(Boolean);
  return ((p[0]?.[0] ?? "") + (p.length > 1 ? p[1][0] : "")).toUpperCase() || "T";
};

/** Kto jest zalogowany: imię z listy trenerów, inaczej adres e-mail. */
export function useWho(email: string | null) {
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    if (!email) return;
    void myTrainerName()
      .then(setName)
      .catch(() => undefined);
  }, [email]);
  const label = name ?? (email ? email.split("@")[0] : "Tryb demo");
  return { label, sub: email ?? "dane w tej przeglądarce", initials: initials(name ?? email ?? "Demo") };
}

/** Powiadomienia push na tym urządzeniu (prośby o termin, odwołania, zamówienia, nowe treningi i wywiady). */
function PushItem() {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void pushState().then(setState);
  }, []);
  if (!state || state === "unsupported") return null;
  const label = state === "on" ? "Powiadomienia: włączone" : state === "denied" ? "Powiadomienia: zablokowane w przeglądarce" : state === "ios-install" ? "Powiadomienia: po dodaniu do ekranu" : "Włącz powiadomienia";
  return (
    <button
      role="menuitemcheckbox"
      aria-checked={state === "on"}
      className={state === "on" ? "on" : ""}
      disabled={busy || state === "denied" || state === "ios-install"}
      onClick={async () => {
        setBusy(true);
        try {
          if (state === "on") {
            await disablePush();
            setState(await pushState());
          } else setState(await enablePush());
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? "…" : label}
    </button>
  );
}

/** Pozycje menu konta (wspólne dla komputera i telefonu). */
function Items({ onSignOut, close }: { onSignOut?: () => void; close: () => void }) {
  return (
    <>
      <ThemeSwitch className="menu-theme" />
      <PushItem />
      {onSignOut && (
        <button role="menuitem" onClick={() => (close(), openNotifPrefs())}>
          Powiadomienia: push i e-mail
        </button>
      )}
      {onSignOut && (
        <button role="menuitem" onClick={() => (close(), openPassword())}>
          Hasło do logowania
        </button>
      )}
      <button role="menuitem" onClick={() => (close(), openFeedback())}>
        Zgłoś problem / pomysł
      </button>
      <a role="menuitem" href="../instrukcja-moveyou.pdf" target="_blank" rel="noreferrer" onClick={close}>
        Instrukcja PDF
      </a>
      <a role="menuitem" href="../index.html">
        Aplikacja podopiecznego
      </a>
      {onSignOut && (
        <button role="menuitem" className="out" onClick={onSignOut}>
          Wyloguj się
        </button>
      )}
    </>
  );
}

/** Komputer: konto w dolnym rogu bocznego menu, pozycje rozwijane w górę. */
export function SideAccount({ email, onSignOut }: { email: string | null; onSignOut?: () => void }) {
  const who = useWho(email);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const off = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", off);
    document.addEventListener("keydown", esc);
    return () => (document.removeEventListener("mousedown", off), document.removeEventListener("keydown", esc));
  }, [open]);
  return (
    <div className="side-account" ref={ref}>
      {open && (
        <div className="acc-pop" role="menu" aria-label="Konto">
          <Items onSignOut={onSignOut} close={() => setOpen(false)} />
        </div>
      )}
      <button className="acc-card" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((x) => !x)}>
        <span className="acc-av" aria-hidden>
          {who.initials}
        </span>
        <span className="acc-txt">
          <b>{who.label}</b>
          <small>{who.sub}</small>
        </span>
        <svg className="acc-chev" viewBox="0 0 12 12" aria-hidden>
          <path d="M3 7.5 6 4.5l3 3" fill="none" stroke="currentColor" strokeWidth="1.5" />
        </svg>
      </button>
    </div>
  );
}

/** Telefon: sekcja konta w arkuszu „Więcej”. */
export function SheetAccount({ email, onSignOut, close }: { email: string | null; onSignOut?: () => void; close: () => void }) {
  const who = useWho(email);
  return (
    <div className="sheet-account">
      <div className="acc-card static">
        <span className="acc-av" aria-hidden>
          {who.initials}
        </span>
        <span className="acc-txt">
          <b>{who.label}</b>
          <small>{who.sub}</small>
        </span>
      </div>
      <div className="acc-list" role="menu" aria-label="Konto">
        <Items onSignOut={onSignOut} close={close} />
      </div>
    </div>
  );
}

const PUSH_HIDE = "moveyou-panel-push-hidden";

/** Pulpit: zachęta do włączenia powiadomień na tym urządzeniu (raz, z „Nie teraz”). */
export function PushNotice() {
  const [state, setState] = useState<PushState | null>(null);
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(PUSH_HIDE) === "1";
    } catch {
      return false;
    }
  });
  useEffect(() => {
    void pushState().then(setState);
  }, []);
  if (hidden || state !== "off") return null;
  const hide = () => {
    setHidden(true);
    try {
      localStorage.setItem(PUSH_HIDE, "1");
    } catch {
      /* prywatne okno */
    }
  };
  return (
    <div className="notice">
      <span>
        <b>Powiadomienia na tym urządzeniu.</b> Prośby o termin, odwołania, zamówienia pakietów, nowe treningi i wywiady klientów – od razu, także przy zamkniętym panelu.
      </span>
      <span className="actions">
        <button className="btn small" onClick={() => void enablePush().then(setState)}>
          Włącz
        </button>
        <button className="btn ghost small" onClick={hide}>
          Nie teraz
        </button>
      </span>
    </div>
  );
}
