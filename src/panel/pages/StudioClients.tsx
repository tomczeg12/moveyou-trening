import { useEffect, useMemo, useState } from "react";
import { loadStudioClient, loadStudioClients, type StudioClientDetail, type StudioClientRow } from "../../shared/studio";
import { activeProgram, currentWeek, fmtDate, fmtKg, itemLabel, volume } from "../../shared/domain/plan";
import { fmtSessionDate, kindLabel, statusLabel } from "../../shared/domain/calendar";
import { clientRemaining, currentPackage, fmtZl, packageUsage } from "../../shared/domain/packages";
import { href } from "../router";
import { Empty } from "../components/ui";

/** Klienci wszystkich trenerów studia (administrator): lista z trenerem, liczbą treningów i najbliższą sesją. */
export function StudioClients() {
  const [list, setList] = useState<StudioClientRow[] | null>(null);
  const [err, setErr] = useState("");
  const [q, setQ] = useState("");
  const [trainer, setTrainer] = useState("");
  useEffect(() => {
    loadStudioClients()
      .then(setList)
      .catch((e: Error) => setErr(e.message));
  }, []);
  const trainers = useMemo(() => [...new Map((list ?? []).map((c) => [c.trainerId, c.trainerName ?? "Trener"])).entries()], [list]);
  const shown = (list ?? []).filter((c) => (!trainer || c.trainerId === trainer) && (!q.trim() || c.name.toLowerCase().includes(q.trim().toLowerCase())));
  const groups = trainers.filter(([id]) => shown.some((c) => c.trainerId === id));

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">Administrator · podgląd</span>
          <h1>Klienci studia</h1>
        </div>
      </header>
      <p className="muted small" style={{ margin: 0 }}>
        Klienci wszystkich trenerów z planami i treningami – tylko do odczytu. Zmiany wprowadza trener prowadzący.
      </p>
      <div className="toolbar">
        <input id="studio-q" className="search" type="search" placeholder="Szukaj klienta" value={q} onChange={(e) => setQ(e.target.value)} />
        <select id="studio-trainer" value={trainer} onChange={(e) => setTrainer(e.target.value)} aria-label="Trener">
          <option value="">Wszyscy trenerzy</option>
          {trainers.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </div>
      {err ? (
        <div className="notice error">{err}</div>
      ) : !list ? (
        <p className="muted">Ładuję…</p>
      ) : !shown.length ? (
        <Empty title="Brak klientów" />
      ) : (
        groups.map(([id, name]) => (
          <section key={id} className="card">
            <h2>
              {name} <span className="muted small">· {shown.filter((c) => c.trainerId === id).length}</span>
            </h2>
            <ul className="rows">
              {shown
                .filter((c) => c.trainerId === id)
                .map((c) => (
                  <li key={c.id}>
                    <a className="row-link" href={href({ page: "studio-klient", id: c.id })}>
                      <span>
                        <b>{c.name}</b>
                        {c.status !== "active" && <span className="pill ghost">{c.status === "paused" ? "przerwa" : "archiwum"}</span>}
                        {c.goal && <span className="muted small"> · {c.goal}</span>}
                      </span>
                      <span className="row-meta small">
                        {c.logs} {c.logs === 1 ? "trening" : c.logs % 10 >= 2 && c.logs % 10 <= 4 && (c.logs % 100 < 10 || c.logs % 100 >= 20) ? "treningi" : "treningów"}
                        {c.lastLog ? ` · ostatni ${fmtDate(c.lastLog)}` : ""}
                        {c.nextSession ? ` · sesja ${fmtSessionDate(c.nextSession)}` : ""}
                      </span>
                    </a>
                  </li>
                ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}

/** Szczegóły klienta dowolnego trenera (administrator, tylko odczyt). */
export function StudioClient({ id }: { id: string }) {
  const [d, setD] = useState<StudioClientDetail | null | undefined>(undefined);
  const [err, setErr] = useState("");
  useEffect(() => {
    loadStudioClient(id)
      .then(setD)
      .catch((e: Error) => setErr(e.message));
  }, [id]);
  if (err) return <div className="page"><div className="notice error">{err}</div></div>;
  if (d === undefined) return <div className="page"><p className="muted">Ładuję…</p></div>;
  if (!d) return <div className="page"><Empty title="Nie ma takiego klienta" /></div>;

  const c = d.client;
  const name = new Map(d.exercises.map((e) => [e.id, e.name]));
  const exName = (exId: string) => name.get(exId) ?? "Ćwiczenie";
  const plan = activeProgram(d.programs, c.id);
  const usage = packageUsage(d.packages, d.sessions);
  const cur = currentPackage(usage, c.id);
  const now = new Date().toISOString().slice(0, 16);
  const upcoming = d.sessions.filter((s) => s.start >= now && (s.status === "confirmed" || s.status === "requested")).sort((a, b) => a.start.localeCompare(b.start));
  const past = d.sessions.filter((s) => s.start < now).slice(0, 10);
  const trainingName = (programId: string, trainingId: string) => d.programs.find((p) => p.id === programId)?.trainings.find((t) => t.id === trainingId)?.name.split("·")[0].trim() ?? "Trening";
  const itemOf = (programId: string, itemId: string) => d.programs.find((p) => p.id === programId)?.trainings.flatMap((t) => t.items).find((i) => i.id === itemId);

  return (
    <div className="page">
      <a className="back" href="#studio-klienci">
        ‹ Klienci studia
      </a>
      <header className="page-head">
        <div>
          <span className="eyebrow">Trener: {d.trainerName ?? "—"} · tylko podgląd</span>
          <h1>{c.name}</h1>
        </div>
      </header>
      <section className="card">
        <dl className="kv">
          {c.goal && (<><dt>Cel</dt><dd>{c.goal}</dd></>)}
          {c.injuries && (<><dt>Kontuzje</dt><dd>{c.injuries}</dd></>)}
          {c.notes && (<><dt>Notatki trenera</dt><dd>{c.notes}</dd></>)}
          <dt>Aplikacja</dt>
          <dd>{c.appLinked ? "połączona" : "jeszcze nie zalogowany"}</dd>
          <dt>Plan</dt>
          <dd>{plan ? `${plan.name} · tydzień ${Math.max(1, currentWeek(plan))} z ${plan.weeks}` : "brak planu"}</dd>
          <dt>Pakiet</dt>
          <dd>{cur ? `${cur.pkg.name} · zostało ${clientRemaining(usage, c.id)} z ${cur.pkg.sessions}${cur.pkg.paid ? "" : " · nieopłacony"} · ${fmtZl(cur.pkg.price)}` : "brak"}</dd>
        </dl>
      </section>

      <section className="card">
        <h2>Treningi ({d.logs.length})</h2>
        {d.logs.length ? (
          <ul className="studio-logs">
            {d.logs.slice(0, 30).map((l) => {
              const byItem = new Map<string, typeof l.sets>();
              for (const st of l.sets) byItem.set(st.itemId, [...(byItem.get(st.itemId) ?? []), st]);
              return (
                <li key={l.id}>
                  <div className="studio-log-head">
                    <b>{fmtDate(l.startedAt)}</b> {trainingName(l.programId, l.trainingId)} · tydz. {l.week}
                    <span className="muted small">
                      {" "}
                      · {l.source === "trainer" ? "z trenerem" : "z aplikacji"} · {Math.round(volume(l))} kg
                      {l.endedAt ? ` · ${Math.round((l.endedAt - l.startedAt) / 60000)} min` : ""}
                    </span>
                  </div>
                  <ul className="studio-sets">
                    {[...byItem.entries()].map(([itemId, sets]) => {
                      const it = itemOf(l.programId, itemId);
                      return (
                        <li key={itemId}>
                          <span>
                            {it ? <b>{itemLabel(it)} </b> : null}
                            {exName(sets[0].exerciseId)}
                          </span>
                          <span className="num">{sets.sort((a, b) => a.n - b.n).map((s) => `${fmtKg(s.kg)}×${s.reps}`).join("  ")}</span>
                        </li>
                      );
                    })}
                  </ul>
                  {(l.clientNote || l.trainerComment) && (
                    <p className="muted small">
                      {l.clientNote && <>Klient: „{l.clientNote}”. </>}
                      {l.trainerComment && <>Trener: „{l.trainerComment}”.</>}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="muted small">Brak treningów.</p>
        )}
      </section>

      <section className="card">
        <h2>Sesje</h2>
        {upcoming.length + past.length ? (
          <ul className="rows">
            {[...upcoming, ...past].map((s) => (
              <li key={s.id} className="row-link static">
                <span>
                  <b>{fmtSessionDate(s.start)}</b> <span className="muted small">· {kindLabel(s.kind)}</span>
                </span>
                <span className="row-meta small">{statusLabel(s.status)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted small">Brak sesji.</p>
        )}
      </section>
    </div>
  );
}
