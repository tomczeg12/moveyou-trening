import { useEffect, useState } from "react";
import { loadStudioClient, type StudioClientDetail } from "../../shared/studio";
import { activeProgram, currentWeek, fmtDate, fmtKg, itemLabel, volume } from "../../shared/domain/plan";
import { fmtSessionDate, kindLabel, statusLabel } from "../../shared/domain/calendar";
import { clientRemaining, currentPackage, fmtZl, packageUsage } from "../../shared/domain/packages";
import { Empty } from "../components/ui";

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
      <a className="back" href="#klienci">
        ‹ Klienci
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
