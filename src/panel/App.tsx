import { Fragment, useEffect, useState } from "react";
import { useStore } from "./data/store";
import { useDevice } from "../shared/device";
import { useNewVersion } from "../shared/update";
import { AddClientModal, onOpenAddClient, openAddClient } from "./pages/AddClient";
import { seedExercises, seedTemplate, starterFor } from "../shared/domain/seed";
import { uid } from "../shared/domain/plan";
import { defaultAvailability } from "../shared/domain/calendar";
import { defaultOffers } from "../shared/domain/packages";
import { href, useRoute, type Route } from "./router";
import { Dashboard, AdminHome } from "./pages/Dashboard";
import { Settings, settingsItems, currentSetting } from "./pages/Settings";
import { OrgProvider, useOrg } from "./org";
import { Clients } from "./pages/Clients";
import { ClientDetail } from "./pages/ClientDetail";
import { Programs } from "./pages/Programs";
import { ProgramEditor } from "./pages/ProgramEditor";
import { Calendar } from "./pages/Calendar";
import { SessionMode } from "./pages/SessionMode";
import { Packages } from "./pages/Packages";
import { FeedbackHost } from "./components/Feedback";
import { PasswordHost } from "./components/Password";
import { NotifPrefsHost } from "./components/NotifPrefs";
import { SheetAccount, SideAccount } from "./components/Account";

/** Jedna nawigacja dla samodzielnego trenera i studia; widoki zależą od ról (useOrg), nie od osobnych stron. */
const NAV: { route: Route; label: string }[] = [
  { route: { page: "pulpit" }, label: "Pulpit" },
  { route: { page: "kalendarz" }, label: "Kalendarz" },
  { route: { page: "klienci" }, label: "Klienci" },
  { route: { page: "pakiety" }, label: "Pakiety" },
  { route: { page: "plany" }, label: "Plany" },
  { route: { page: "ustawienia" }, label: "Ustawienia" },
];

const section = (r: Route) => (r.page === "klient" ? "klienci" : r.page === "plan" ? "plany" : r.page === "sesja" ? "kalendarz" : r.page);

/** Na telefonie w dolnym pasku są najczęstsze sekcje, reszta w „Więcej”. */
const PHONE_TABS: string[] = ["pulpit", "kalendarz", "klienci", "plany"];

export function App({ userEmail, admin = false, trainer = true, onSignOut }: { userEmail: string | null; admin?: boolean; trainer?: boolean; onSignOut?: () => void }) {
  return (
    <OrgProvider admin={admin} trainer={trainer}>
      <Shell userEmail={userEmail} admin={admin} trainer={trainer} onSignOut={onSignOut} />
    </OrgProvider>
  );
}

function Shell({ userEmail, admin, trainer, onSignOut }: { userEmail: string | null; admin: boolean; trainer: boolean; onSignOut?: () => void }) {
  const s = useStore();
  const org = useOrg();
  const route = useRoute();
  const { layout } = useDevice();
  const [adding, setAdding] = useState(false);
  const [more, setMore] = useState(false);
  const newVersion = useNewVersion();
  const nav = NAV;
  const home = "#pulpit";
  const toReview = s.logs.filter((l) => !l.reviewed && l.endedAt).length;
  const requests = s.sessions.filter((x) => x.status === "requested").length;

  useEffect(() => onOpenAddClient(() => setAdding(true)), []);
  useEffect(() => setMore(false), [route]);

  if (!s.ready) return <div className="boot">Ładuję dane…</div>;

  const badge = (page: Route["page"]) =>
    page === "pulpit" && toReview > 0 ? (
      <span className="badge num">{toReview}</span>
    ) : page === "kalendarz" && requests > 0 ? (
      <span className="badge num">{requests}</span>
    ) : page === "ustawienia" && org.openRequests > 0 ? (
      <span className="badge num" title="Nowe zgłoszenia">
        {org.openRequests}
      </span>
    ) : null;
  const phone = layout === "phone";
  const subItems = settingsItems(org, admin);
  const subCur = currentSetting(subItems, route.page === "ustawienia" ? route.tab : undefined);
  // tryb sesji na telefonie: pełny ekran bez nawigacji
  const focus = phone && route.page === "sesja";

  return (
    <div className={`shell ${phone ? "phone" : "wide"} ${focus ? "focus" : ""}`}>
      {phone ? (
        !focus && (
          <header className="topbar">
            <a className="brand" href={home}>
              Move<b>you</b>
            </a>
            <button className="btn small" onClick={openAddClient}>
              + Podopieczny
            </button>
          </header>
        )
      ) : (
        <aside className="side">
          <a className="brand" href={home}>
            Move<b>you</b>
            <small>{org.showLabels ? "Panel studia" : "Panel trenera"}</small>
          </a>
          <button className="btn block add-btn" onClick={openAddClient}>
            + Podopieczny
          </button>
          <nav aria-label="Sekcje">
            {nav.map((n) => {
              const here = section(route) === n.route.page;
              // podstrony ustawień rozwijają się w menu pod „Ustawienia” (zamiast osobnego paska na stronie)
              const sub = n.route.page === "ustawienia" && here && subItems.length > 1;
              return (
                <Fragment key={n.label}>
                  <a href={href(n.route)} className={sub ? "nav-parent" : undefined} aria-current={here && !sub ? "page" : undefined}>
                    {n.label}
                    {!sub && badge(n.route.page)}
                  </a>
                  {sub && (
                    <div className="nav-sub" aria-label="Ustawienia">
                      {subItems.map((t) => (
                        <a key={t.v} href={href({ page: "ustawienia", tab: t.v })} aria-current={subCur === t.v ? "page" : undefined}>
                          {t.label}
                          {!!t.badge && <span className="badge num">{t.badge}</span>}
                        </a>
                      ))}
                    </div>
                  )}
                </Fragment>
              );
            })}
          </nav>
          <SideAccount email={userEmail} onSignOut={onSignOut} />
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
        {trainer && s.repo.mode === "cloud" && !s.loadError && !s.exercises.some((e) => !e.studio) && !s.programs.some((p) => p.kind === "template") && route.page !== "ustawienia" && <StarterPrompt />}
        <Page route={route} me={userEmail} admin={admin} trainer={trainer} />
      </main>
      {phone && !focus && (
        <nav className="bottombar" aria-label="Sekcje">
          {nav.filter((n) => PHONE_TABS.includes(n.route.page)).map((n) => (
            <a key={n.label} href={href(n.route)} aria-current={section(route) === n.route.page && !more ? "page" : undefined}>
              {n.label}
              {badge(n.route.page)}
            </a>
          ))}
          <button aria-current={more || !PHONE_TABS.includes(section(route)) ? "page" : undefined} aria-expanded={more} onClick={() => setMore((x) => !x)}>
            Więcej
          </button>
        </nav>
      )}
      {phone && more && (
        <div className="sheet-bg" onClick={() => setMore(false)}>
          <div className="sheet" role="dialog" aria-label="Więcej" onClick={(e) => e.stopPropagation()}>
            {nav.filter((n) => !PHONE_TABS.includes(n.route.page)).map((n) => (
              <a key={n.label} href={href(n.route)} onClick={() => setMore(false)}>
                {n.label}
              </a>
            ))}
            <SheetAccount email={userEmail} onSignOut={onSignOut} close={() => setMore(false)} />
          </div>
        </div>
      )}
      {adding && <AddClientModal onClose={() => setAdding(false)} />}
      <FeedbackHost />
      <PasswordHost />
      <NotifPrefsHost email={userEmail} />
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

function Page({ route, me, admin, trainer }: { route: Route; me: string | null; admin: boolean; trainer: boolean }) {
  switch (route.page) {
    case "ustawienia":
      return <Settings tab={route.tab} me={me} admin={admin} />;
    case "klienci":
      return <Clients />;
    case "klient":
      return <ClientDetail id={route.id} />;
    case "plany":
      return <Programs />;
    case "plan":
      return <ProgramEditor id={route.id} />;
    case "kalendarz":
      return <Calendar />;
    case "sesja":
      return <SessionMode id={route.id} />;
    case "pakiety":
      return <Packages />;
    default:
      return trainer ? <Dashboard /> : <AdminHome />;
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
  // jedno kliknięcie = jedna baza (podwójne kliknięcie dodałoby ćwiczenia dwa razy)
  const [busy, setBusy] = useState(false);
  // baza ćwiczeń studia: tylko szablon planu na ćwiczeniach studia (bez własnej kopii ćwiczeń)
  const studio = new Set(s.exercises.filter((e) => e.studio).map((e) => e.id));
  const useStudio = studio.size > 0 && seedTemplate.trainings.every((t) => t.items.every((i) => studio.has(i.exerciseId)));
  return (
    <div className="notice">
      <span>
        {useStudio
          ? "Na start wczytaj szablon planu 12-tygodniowego (na ćwiczeniach z bazy studia) i domyślne godziny pracy."
          : `Baza jest pusta. Wczytaj ${seedExercises.length} ćwiczeń startowych, szablon planu 12-tygodniowego z arkusza trenera, domyślne godziny pracy i cennik.`}
      </span>
      <button
        className="btn small"
        disabled={busy}
        onClick={() => {
          const tag = uid().slice(0, 6);
          const starter = useStudio ? { exercises: [], template: { ...seedTemplate, id: `${seedTemplate.id}-${tag}`, updatedAt: Date.now() } } : starterFor(tag);
          setBusy(true);
          return s
            .importStarter(starter.exercises, [starter.template])
            .then(() => (s.settings.length ? undefined : s.saveAvailability({ ...defaultAvailability(), offers: defaultOffers(), noShowCounts: true })))
            .then(() => s.toast("Wczytano bazę startową"))
            .catch((e: Error) => (s.toast(e.message, "error"), setBusy(false)));
        }}
      >
        {busy ? "Wczytuję…" : "Wczytaj bazę startową"}
      </button>
    </div>
  );
}
