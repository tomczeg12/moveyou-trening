import { useStore } from "./data/store";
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

const NAV: { route: Route; label: string }[] = [
  { route: { page: "pulpit" }, label: "Pulpit" },
  { route: { page: "kalendarz" }, label: "Kalendarz" },
  { route: { page: "klienci" }, label: "Klienci" },
  { route: { page: "pakiety" }, label: "Pakiety" },
  { route: { page: "plany" }, label: "Plany" },
  { route: { page: "cwiczenia" }, label: "Ćwiczenia" },
];

const section = (r: Route) => (r.page === "klient" ? "klienci" : r.page === "plan" ? "plany" : r.page === "sesja" ? "kalendarz" : r.page);

export function App({ userEmail, onSignOut }: { userEmail: string | null; onSignOut?: () => void }) {
  const s = useStore();
  const route = useRoute();
  const toReview = s.logs.filter((l) => !l.reviewed && l.endedAt).length;
  const requests = s.sessions.filter((x) => x.status === "requested").length;

  if (!s.ready) return <div className="boot">Ładuję dane…</div>;

  return (
    <div className="shell">
      <aside className="side">
        <a className="brand" href="#pulpit">
          Move<b>you</b>
          <small>Panel trenera</small>
        </a>
        <nav aria-label="Sekcje">
          {NAV.map((n) => (
            <a key={n.label} href={href(n.route)} aria-current={section(route) === n.route.page ? "page" : undefined}>
              {n.label}
              {n.route.page === "pulpit" && toReview > 0 && <span className="badge num">{toReview}</span>}
              {n.route.page === "kalendarz" && requests > 0 && <span className="badge num">{requests}</span>}
            </a>
          ))}
          <a className="nav-app" href="../index.html">
            Aplikacja →
          </a>
        </nav>
        <div className="side-foot">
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
      <main className="main">
        {s.repo.mode === "demo" && <DemoBanner />}
        {s.loadError && <div className="notice error">{s.loadError}</div>}
        {s.repo.mode === "cloud" && !s.loadError && s.exercises.length === 0 && <StarterPrompt />}
        <Page route={route} />
      </main>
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

function Page({ route }: { route: Route }) {
  switch (route.page) {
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
