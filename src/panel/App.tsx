import { useEffect, useState } from "react";
import { useStore } from "./data/store";
import { useDevice } from "../shared/device";
import { useNewVersion } from "../shared/update";
import { AddClientModal, onOpenAddClient, openAddClient } from "./pages/AddClient";
import { seedExercises, seedTemplate } from "../shared/domain/seed";
import { defaultAvailability } from "../shared/domain/calendar";
import { defaultOffers } from "../shared/domain/packages";
import { href, useRoute, type Route } from "./router";
import { Dashboard } from "./pages/Dashboard";
import { Clients } from "./pages/Clients";
import { ClientDetail } from "./pages/ClientDetail";
import { Programs } from "./pages/Programs";
import { ProgramEditor } from "./pages/ProgramEditor";
import { Exercises } from "./pages/Exercises";
import { Calendar } from "./pages/Calendar";
import { SessionMode } from "./pages/SessionMode";
import { Packages } from "./pages/Packages";
import { Trainers } from "./pages/Trainers";
import { Studio } from "./pages/Studio";
import { FeedbackList } from "./pages/FeedbackList";
import { FeedbackHost, openFeedback } from "./components/Feedback";

const NAV: { route: Route; label: string }[] = [
  { route: { page: "pulpit" }, label: "Pulpit" },
  { route: { page: "kalendarz" }, label: "Kalendarz" },
  { route: { page: "klienci" }, label: "Klienci" },
  { route: { page: "pakiety" }, label: "Pakiety" },
  { route: { page: "plany" }, label: "Plany" },
  { route: { page: "cwiczenia" }, label: "Ćwiczenia" },
];

const section = (r: Route) => (r.page === "klient" ? "klienci" : r.page === "plan" ? "plany" : r.page === "sesja" ? "kalendarz" : r.page);

/** Na telefonie w dolnym pasku są najczęstsze sekcje, reszta w „Więcej”. */
const PHONE_TABS = ["pulpit", "kalendarz", "klienci", "plany"] as const;

export function App({ userEmail, admin = false, onSignOut }: { userEmail: string | null; admin?: boolean; onSignOut?: () => void }) {
  const s = useStore();
  const route = useRoute();
  const { layout } = useDevice();
  const [adding, setAdding] = useState(false);
  const [more, setMore] = useState(false);
  const newVersion = useNewVersion();
  const nav = admin
    ? [...NAV, { route: { page: "studio" } as Route, label: "Studio" }, { route: { page: "trenerzy" } as Route, label: "Trenerzy" }, { route: { page: "zgloszenia" } as Route, label: "Zgłoszenia" }]
    : NAV;
  const toReview = s.logs.filter((l) => !l.reviewed && l.endedAt).length;
  const requests = s.sessions.filter((x) => x.status === "requested").length;

  useEffect(() => onOpenAddClient(() => setAdding(true)), []);
  useEffect(() => setMore(false), [route]);

  if (!s.ready) return <div className="boot">Ładuję dane…</div>;

  const badge = (page: Route["page"]) =>
    page === "pulpit" && toReview > 0 ? <span className="badge num">{toReview}</span> : page === "kalendarz" && requests > 0 ? <span className="badge num">{requests}</span> : null;
  const phone = layout === "phone";
  // tryb sesji na telefonie: pełny ekran bez nawigacji
  const focus = phone && route.page === "sesja";

  return (
    <div className={`shell ${phone ? "phone" : "wide"} ${focus ? "focus" : ""}`}>
      {phone ? (
        !focus && (
          <header className="topbar">
            <a className="brand" href="#pulpit">
              Move<b>you</b>
            </a>
            <button className="btn small" onClick={openAddClient}>
              + Podopieczny
            </button>
          </header>
        )
      ) : (
        <aside className="side">
          <a className="brand" href="#pulpit">
            Move<b>you</b>
            <small>Panel trenera</small>
          </a>
          <button className="btn block add-btn" onClick={openAddClient}>
            + Podopieczny
          </button>
          <nav aria-label="Sekcje">
            {nav.map((n) => (
              <a key={n.label} href={href(n.route)} aria-current={section(route) === n.route.page ? "page" : undefined}>
                {n.label}
                {badge(n.route.page)}
              </a>
            ))}
          </nav>
          <div className="side-foot">
            <button className="link" onClick={openFeedback}>
              Zgłoś problem / pomysł
            </button>
            <a href="../instrukcja-moveyou.pdf" target="_blank" rel="noreferrer">
              Instrukcja PDF
            </a>
            <a href="../index.html">
              Aplikacja podopiecznego →
            </a>
            {userEmail && <span className="muted">{userEmail}</span>}
            {onSignOut && (
              <button className="link" onClick={onSignOut}>
                Wyloguj
              </button>
            )}
          </div>
        </aside>
      )}
      <main className="main">
        {newVersion && (
          <div className="notice">
            <span>
              <b>Jest nowa wersja panelu.</b> Odśwież stronę, żeby zobaczyć zmiany (dane są zapisane).
            </span>
            <button className="btn small" onClick={() => location.reload()}>
              Odśwież
            </button>
          </div>
        )}
        {s.repo.mode === "demo" && <DemoBanner />}
        {s.loadError && <div className="notice error">{s.loadError}</div>}
        {s.repo.mode === "cloud" && !s.loadError && s.exercises.length === 0 && <StarterPrompt />}
        <Page route={route} me={userEmail} admin={admin} />
      </main>
      {phone && !focus && (
        <nav className="bottombar" aria-label="Sekcje">
          {nav.filter((n) => (PHONE_TABS as readonly string[]).includes(n.route.page)).map((n) => (
            <a key={n.label} href={href(n.route)} aria-current={section(route) === n.route.page && !more ? "page" : undefined}>
              {n.label}
              {badge(n.route.page)}
            </a>
          ))}
          <button aria-current={more || !(PHONE_TABS as readonly string[]).includes(section(route)) ? "page" : undefined} aria-expanded={more} onClick={() => setMore((x) => !x)}>
            Więcej
          </button>
        </nav>
      )}
      {phone && more && (
        <div className="sheet-bg" onClick={() => setMore(false)}>
          <div className="sheet" role="dialog" aria-label="Więcej" onClick={(e) => e.stopPropagation()}>
            {nav.filter((n) => !(PHONE_TABS as readonly string[]).includes(n.route.page)).map((n) => (
              <a key={n.label} href={href(n.route)} onClick={() => setMore(false)}>
                {n.label}
              </a>
            ))}
            <a href="../index.html">Aplikacja podopiecznego →</a>
            <a href="../instrukcja-moveyou.pdf" target="_blank" rel="noreferrer">
              Instrukcja PDF
            </a>
            <button className="link sheet-link" onClick={() => (setMore(false), openFeedback())}>
              Zgłoś problem / pomysł
            </button>
            {userEmail && <span className="muted small">{userEmail}</span>}
            {onSignOut && (
              <button className="link" onClick={onSignOut}>
                Wyloguj
              </button>
            )}
          </div>
        </div>
      )}
      {adding && <AddClientModal onClose={() => setAdding(false)} />}
      <FeedbackHost />
      <div className="toasts" aria-live="polite">
        {s.toasts.slice(-3).map((t) => (
          <div key={t.id} className={`toast ${t.kind}`}>
            {t.text}
          </div>
        ))}
      </div>
    </div>
  );
}

function Page({ route, me, admin }: { route: Route; me: string | null; admin: boolean }) {
  switch (route.page) {
    case "trenerzy":
      return admin ? <Trainers me={me} /> : <Dashboard />;
    case "studio":
      return admin ? <Studio /> : <Dashboard />;
    case "zgloszenia":
      return admin ? <FeedbackList /> : <Dashboard />;
    case "klienci":
      return <Clients />;
    case "klient":
      return <ClientDetail id={route.id} />;
    case "plany":
      return <Programs />;
    case "plan":
      return <ProgramEditor id={route.id} />;
    case "cwiczenia":
      return <Exercises />;
    case "kalendarz":
      return <Calendar />;
    case "sesja":
      return <SessionMode id={route.id} />;
    case "pakiety":
      return <Packages />;
    default:
      return <Dashboard />;
  }
}

function DemoBanner() {
  const { repo } = useStore();
  const reset = () => {
    if ("reset" in repo && typeof repo.reset === "function") {
      (repo.reset as () => void)();
      location.hash = "#pulpit";
      location.reload();
    }
  };
  return (
    <div className="notice demo">
      <span>
        <b>Tryb demo.</b> Przykładowe dane, zapis tylko w tej przeglądarce. Po podłączeniu Supabase panel pracuje na prawdziwej bazie.
      </span>
      <button className="btn ghost small" onClick={reset}>
        Przywróć dane przykładowe
      </button>
    </div>
  );
}

function StarterPrompt() {
  const s = useStore();
  return (
    <div className="notice">
      <span>
        Baza jest pusta. Wczytaj {seedExercises.length} ćwiczeń startowych, szablon planu 12-tygodniowego z arkusza trenera, domyślne godziny pracy i cennik.
      </span>
      <button
        className="btn small"
        onClick={() =>
          s
            .importStarter(seedExercises, [{ ...seedTemplate, updatedAt: Date.now() }])
            .then(() => (s.settings.length ? undefined : s.saveAvailability({ ...defaultAvailability(), offers: defaultOffers(), noShowCounts: true })))
            .then(() => s.toast("Wczytano bazę startową"))
            .catch((e: Error) => s.toast(e.message, "error"))
        }
      >
        Wczytaj bazę startową
      </button>
    </div>
  );
}
