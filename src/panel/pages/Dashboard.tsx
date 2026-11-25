import { openAddClient } from "./AddClient";
import { useStore } from "../data/store";
import { activeProgram, alerts, DAY, exerciseName, fmtDate, logsFor, prsInLog, readyToProgress, volume } from "../../shared/domain/plan";
import { ProgressionRow } from "../components/Progression";
import { usePackages } from "../components/Packages";
import { packageAlerts } from "../../shared/domain/packages";
import { dateOf, kindLabel, statusLabel, timeOf, toLocal } from "../../shared/domain/calendar";
import { href } from "../router";
import { Empty, Stat } from "../components/ui";

function weekStart(now: number) {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

export function Dashboard() {
  const s = useStore();
  const now = Date.now();
  const active = s.clients.filter((c) => c.status === "active");
  const clientName = (id: string) => s.clients.find((c) => c.id === id)?.name ?? "Klient";
  const trainingName = (programId: string, trainingId: string) =>
    s.programs.find((p) => p.id === programId)?.trainings.find((t) => t.id === trainingId)?.name ?? "Trening";

  const thisWeek = s.logs.filter((l) => l.startedAt >= weekStart(now) && l.endedAt).length;
  const review = s.logs.filter((l) => !l.reviewed && l.endedAt).sort((a, b) => b.startedAt - a.startedAt);
  const recentPRs = s.logs
    .filter((l) => now - l.startedAt <= 7 * DAY)
    .flatMap((l) => prsInLog(l, logsFor(s.logs, l.clientId)).map((ex) => ({ log: l, ex })));
  const { usage } = usePackages();
  const warn = [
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
                      <span className={`pill ${["inactive", "low", "empty", "unpaid", "unbilled"].includes(a.kind) ? "warn" : ""}`}>{a.text}</span>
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
    </div>
  );
}

/** Dzisiejsze sesje z przyciskiem do trybu sesji. */
function TodaySessions() {
  const s = useStore();
  const today = toLocal(Date.now()).slice(0, 10);
  const list = s.sessions.filter((x) => dateOf(x.start) === today && x.status !== "cancelled").sort((a, b) => a.start.localeCompare(b.start));
  const requests = s.sessions.filter((x) => x.status === "requested").length;
  const name = (id: string | null) => (id ? (s.clients.find((c) => c.id === id)?.name ?? "Klient") : "Blokada");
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
                <b className="num">{timeOf(x.start)}</b> {name(x.clientId)} <span className="muted small">· {x.status === "confirmed" ? kindLabel(x.kind) : statusLabel(x.status)}</span>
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
