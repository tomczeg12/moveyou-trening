import { useIntakes } from "../components/Intake";
import { PushNotice } from "../components/Account";
import { absentNames } from "../components/People";
import { healthFlags } from "../../shared/domain/intake";
import { useState } from "react";
import { hasPayment } from "../../shared/domain/payment";
import { namesOf, sessionWho, nameOf, usePeople } from "../names";
import { sessionPeople } from "../../shared/domain/packages";
import { openAddClient } from "./AddClient";
import { useStore } from "../data/store";
import { activeProgram, alerts, DAY, exerciseName, fmtDate, logsFor, prsInLog, readyToProgress, volume } from "../../shared/domain/plan";
import { ProgressionRow } from "../components/Progression";
import { usePackages } from "../components/Packages";
import { packageAlerts } from "../../shared/domain/packages";
import { dateOf, fmtSessionDate, kindLabel, statusLabel, timeOf, toLocal, toMs } from "../../shared/domain/calendar";
import { href } from "../router";
import { Empty, Stat } from "../components/ui";
import { useOrg } from "../org";
import { StudioSummary } from "../components/StudioSummary";

function weekStart(now: number) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

export function Dashboard() {
  const s = useStore();
  const named = usePeople();
  const org = useOrg();
  const now = Date.now();
  const active = s.clients.filter((c) => c.status === "active");
  const clientName = (id: string) => nameOf(named, id);
  const trainingName = (programId: string, trainingId: string) =>
    s.programs.find((p) => p.id === programId)?.trainings.find((t) => t.id === trainingId)?.name ?? "Trening";

  const thisWeek = s.logs.filter((l) => l.startedAt >= weekStart(now) && l.endedAt).length;
  const review = s.logs.filter((l) => !l.reviewed && l.endedAt).sort((a, b) => b.startedAt - a.startedAt);
  const recentPRs = s.logs
    .filter((l) => now - l.startedAt <= 7 * DAY)
    .flatMap((l) => prsInLog(l, logsFor(s.logs, l.clientId)).map((ex) => ({ log: l, ex })));
  const { usage } = usePackages();
  const { intakes } = useIntakes();
  const warn = [
    // RODO: klient usunął konto w aplikacji – trener usuwa jego dane
    ...s.clients.filter((c) => c.deletionRequestedAt).map((c) => ({ clientId: c.id, kind: "health", text: "Usunął konto – usuń dane (RODO)" })),
    // nowe wywiady; „tak” w ankiecie zdrowotnej na czerwono, dopóki trener nie przeczyta
    ...active
      .filter((c) => intakes.get(c.id) && !intakes.get(c.id)!.reviewed)
      .map((c) => {
        const flags = healthFlags(intakes.get(c.id)!).length;
        return { clientId: c.id, kind: flags ? "health" : "intake", text: flags ? `Nowy wywiad: „tak” w ankiecie zdrowotnej (${flags})` : "Nowy wywiad do przeczytania" };
      }),
    ...alerts(s.clients, s.programs, s.logs, now),
    ...packageAlerts(
      usage,
      active.map((c) => c.id),
      now,
    ),
  ];
  const progress = active.flatMap((c) => {
    const p = activeProgram(s.programs, c.id);
    return p ? readyToProgress(p, logsFor(s.logs, c.id)).map((prog) => ({ client: c, program: p, prog })) : [];
  });

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">{new Date(now).toLocaleDateString("pl-PL", { weekday: "long", day: "numeric", month: "long" })}</span>
          <h1>Dzisiaj</h1>
        </div>
        <div className="actions">
          <a className="btn ghost" href="#plany">
            Plany
          </a>
          <button className="btn hide-phone" onClick={openAddClient}>
            + Podopieczny
          </button>
        </div>
      </header>

      <PushNotice />
      <FirstSteps />
      <AdminShortcuts />

      <div className="stats">
        <Stat label="Aktywni klienci" value={active.length} />
        <Stat label="Treningi w tym tygodniu" value={thisWeek} />
        <Stat label="Do przejrzenia" value={review.length} tone={review.length ? "accent" : undefined} />
        <Stat label="Rekordy z 7 dni" value={recentPRs.length} />
      </div>

      <TodaySessions />

      <div className="cols">
        <section className="card">
          <h2>Do przejrzenia</h2>
          {review.length ? (
            <ul className="rows">
              {review.map((l) => {
                const prs = prsInLog(l, logsFor(s.logs, l.clientId));
                return (
                  <li key={l.id}>
                    <a className="row-link" href={href({ page: "klient", id: l.clientId })}>
                      <span>
                        <b>{clientName(l.clientId)}</b>
                        <span className="muted">
                          {" "}
                          · {trainingName(l.programId, l.trainingId)} · tydz. {l.week}
                        </span>
                      </span>
                      <span className="row-meta num">
                        {prs.length > 0 && <span className="pill accent">{prs.length} PR</span>}
                        {Math.round(volume(l)).toLocaleString("pl-PL")} kg · {fmtDate(l.startedAt)}
                      </span>
                    </a>
                  </li>
                );
              })}
            </ul>
          ) : (
            <Empty title="Wszystko przejrzane">Nowe treningi klientów pojawią się tutaj.</Empty>
          )}
        </section>

        <section className="card">
          <h2>Wymaga uwagi</h2>
          {warn.length ? (
            <ul className="rows">
              {warn.map((a, i) => (
                <li key={i}>
                  <a className="row-link" href={href({ page: "klient", id: a.clientId })}>
                    <span className="row-stack">
                      <b>{clientName(a.clientId)}</b>
                      <span className={`pill ${a.kind === "health" ? "danger" : a.kind === "intake" ? "accent" : ["inactive", "low", "empty", "unpaid", "unbilled"].includes(a.kind) ? "warn" : ""}`}>{a.text}</span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="Nic pilnego">Klienci bez treningu od 7 dni, kończące się plany i pakiety oraz nieopłacone pakiety pojawią się tutaj.</Empty>
          )}
        </section>
      </div>

      <ClientCancellations />

      <section className="card">
        <h2>Czas dołożyć ciężaru</h2>
        <p className="muted small">Wszystkie serie ostatnio na górze zakresu powtórzeń. Przycisk wpisuje nowy ciężar do planu klienta, a aplikacja zacznie od niego następny trening.</p>
        {progress.length ? (
          <ul className="rows">
            {progress.map(({ client, program, prog }) => (
              <ProgressionRow key={client.id + prog.item.id} client={client} program={program} prog={prog} showClient />
            ))}
          </ul>
        ) : (
          <Empty title="Na razie nic">Gdy klient zrobi górę zakresu we wszystkich seriach, ćwiczenie pojawi się tutaj.</Empty>
        )}
      </section>

      {recentPRs.length > 0 && (
        <section className="card">
          <h2>Rekordy z ostatnich 7 dni</h2>
          <ul className="rows">
            {recentPRs.map(({ log, ex }) => {
              const best = log.sets.filter((x) => x.exerciseId === ex).sort((a, b) => b.kg * (1 + b.reps / 30) - a.kg * (1 + a.reps / 30))[0];
              return (
                <li key={log.id + ex}>
                  <a className="row-link" href={href({ page: "klient", id: log.clientId })}>
                    <span>
                      <b>{clientName(log.clientId)}</b>
                      <span className="muted"> · {exerciseName(s.exercises, ex)}</span>
                    </span>
                    <span className="row-meta num">
                      {best.kg.toLocaleString("pl-PL")} kg × {best.reps} · {fmtDate(log.startedAt)}
                    </span>
                  </a>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {org.showLabels && <StudioSummary />}
    </div>
  );
}

/** Pulpit administratora bez roli trenera: skróty i wyniki studia. */
export function AdminHome() {
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">{new Date().toLocaleDateString("pl-PL", { weekday: "long", day: "numeric", month: "long" })}</span>
          <h1>Pulpit</h1>
        </div>
      </header>
      <PushNotice />
      <AdminShortcuts />
      <StudioSummary />
    </div>
  );
}

/** Sprawy administratora wymagające uwagi: nowe zgłoszenia. */
function AdminShortcuts() {
  const org = useOrg();
  if (!org.admin || !org.openRequests) return null;
  return (
    <div className="notice">
      <span>
        <b>Nowe zgłoszenia: {org.openRequests}.</b> Problemy i pomysły od trenerów i podopiecznych.
      </span>
      <a className="btn small" href={href({ page: "ustawienia", tab: "zgloszenia" })}>
        Zobacz
      </a>
    </div>
  );
}

/** Dzisiejsze sesje z przyciskiem do trybu sesji. */
function TodaySessions() {
  const s = useStore();
  const named = usePeople();
  const today = toLocal(Date.now()).slice(0, 10);
  const list = s.sessions.filter((x) => dateOf(x.start) === today && x.status !== "cancelled").sort((a, b) => a.start.localeCompare(b.start));
  const requests = s.sessions.filter((x) => x.status === "requested").length;
  return (
    <section className="card">
      <div className="card-head">
        <h2>Dzisiejsze sesje</h2>
        <a className="btn ghost small" href="#kalendarz">
          Kalendarz{requests ? ` · ${requests} ${requests === 1 ? "prośba" : "prośby"}` : ""}
        </a>
      </div>
      {list.length ? (
        <ul className="rows">
          {list.map((x) => (
            <li key={x.id} className="row-link static">
              <span>
                <b className="num">{timeOf(x.start)}</b> {sessionWho(named, x)} <span className="muted small">· {x.status === "confirmed" ? kindLabel(x.kind) : statusLabel(x.status)}</span>
              </span>
              {x.clientId && x.status !== "done" && (
                <a className="btn small" href={href({ page: "sesja", id: x.id })}>
                  Prowadź
                </a>
              )}
              {x.status === "done" && <span className="pill">odbyta</span>}
            </li>
          ))}
        </ul>
      ) : (
        <Empty title="Dziś bez sesji">Sesje dodasz w kalendarzu. Klienci mogą też prosić o termin w aplikacji.</Empty>
      )}
    </section>
  );
}

/** Odwołania od klientów z ostatnich 7 dni (także jednej osoby z pary), żeby trener od razu wiedział o wolnym terminie. */
function ClientCancellations() {
  const s = useStore();
  const named = usePeople();
  const since = Date.now() - 7 * DAY;
  const list = s.sessions
    .filter((x) => x.cancelledBy === "client" && (x.cancelledAt ?? 0) >= since)
    .sort((a, b) => (b.cancelledAt ?? 0) - (a.cancelledAt ?? 0));
  const partial = s.sessions.filter((x) => x.status !== "cancelled" && (x.absentIds?.length ?? 0) > 0 && toMs(x.start) >= Date.now() - DAY);
  if (!list.length && !partial.length) return null;
  return (
    <section className="card">
      <h2>Odwołania klientów</h2>
      <ul className="rows">
        {list.map((x) => (
          <li key={x.id} className="row-link static">
            <span>
              <b>{sessionWho(named, { clientId: x.clientId, partnerIds: x.partnerIds })}</b> <span className="muted">· {fmtSessionDate(x.start)}</span>
            </span>
            <span className="row-meta">{x.lateCancel ? <span className="pill warn">po terminie – płatne</span> : <span className="pill ghost">bezpłatnie</span>}</span>
          </li>
        ))}
        {partial.map((x) => {
          const late = (x.lateCancelIds ?? []).length > 0;
          return (
            <li key={x.id} className="row-link static">
              <span>
                <b>{absentNames(named, x)} nie przyjdzie</b> <span className="muted">· sesja w parze z {namesOf(named, sessionPeople(x).filter((id) => !(x.absentIds ?? []).includes(id)))} · {fmtSessionDate(x.start)}</span>
              </span>
              <span className="row-meta">{late ? <span className="pill warn">po terminie – płatne</span> : <span className="pill ghost">bezpłatnie</span>}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const STEPS_KEY = "moveyou-first-steps-hidden";

/** Pierwsze kroki trenera: lista odhacza się sama na podstawie danych; znika po wykonaniu albo „Ukryj”. */
function FirstSteps() {
  const s = useStore();
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(STEPS_KEY) === "1";
    } catch {
      return false;
    }
  });
  const av = s.settings.find((x) => x.id === "availability");
  const steps = [
    { done: s.exercises.length > 0, text: "Wczytaj bazę startową ćwiczeń i szablon planu", href: "#pulpit", hint: "przycisk „Wczytaj bazę startową” u góry" },
    { done: !!av, text: "Ustaw godziny pracy i zasady rezerwacji", href: "#kalendarz", hint: "Kalendarz → Godziny pracy" },
    { done: !!av?.offers?.length, text: "Sprawdź cennik pakietów", href: "#pakiety", hint: "Pakiety → Cennik" },
    { done: hasPayment(av?.payment), text: "Podaj dane do płatności (konto, BLIK)", href: "#pakiety", hint: "Pakiety → Dane do płatności" },
    { done: s.clients.length > 0, text: "Dodaj pierwszego podopiecznego", action: openAddClient, hint: "„+ Podopieczny” – od razu z planem i pakietem" },
    { done: s.programs.some((p) => p.kind === "client"), text: "Przypisz plan z szablonu", href: "#klienci", hint: "albo zaimportuj go z Excela w Plany" },
    { done: s.clients.some((c) => c.appLinked), text: "Wyślij zaproszenie – klient loguje się w aplikacji", href: "#klienci", hint: "WhatsApp, SMS, e-mail albo kod QR" },
  ];
  const left = steps.filter((x) => !x.done).length;
  if (hidden || s.repo.mode === "demo" || left === 0) return null;
  const hide = () => {
    setHidden(true);
    try {
      localStorage.setItem(STEPS_KEY, "1");
    } catch {
      /* ignoruj */
    }
  };
  return (
    <section className="card first-steps">
      <div className="card-head">
        <h2>Pierwsze kroki</h2>
        <span className="muted small">
          {steps.length - left}/{steps.length} gotowe ·{" "}
          <a href="../instrukcja-moveyou.pdf" target="_blank" rel="noreferrer">
            instrukcja PDF
          </a>{" "}
          ·{" "}
          <button className="link" onClick={hide}>
            Ukryj
          </button>
        </span>
      </div>
      <ol className="steps-list">
        {steps.map((x) => (
          <li key={x.text} className={x.done ? "done" : ""}>
            <span className="tick" aria-hidden="true">
              {x.done ? "✓" : ""}
            </span>
            <span>
              {x.done ? (
                x.text
              ) : x.action ? (
                <button className="link" onClick={x.action}>
                  {x.text}
                </button>
              ) : (
                <a href={x.href}>{x.text}</a>
              )}
              {!x.done && <span className="muted small"> · {x.hint}</span>}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
