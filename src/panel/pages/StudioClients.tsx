import { useEffect, useState } from "react";
import { adminDeleteClient, adminSetClientStatus, loadStudioClient, type StudioClientDetail } from "../../shared/studio";
import { activeProgram, currentWeek, fmtDate, fmtKg, itemLabel, volume } from "../../shared/domain/plan";
import { fmtSessionDate, kindLabel, statusLabel } from "../../shared/domain/calendar";
import { clientRemaining, currentPackage, fmtZl, packageUsage } from "../../shared/domain/packages";
import { ConfirmButton, Empty } from "../components/ui";
import { useStore } from "../data/store";
import { useOrg } from "../org";
import { go } from "../router";

/** Szczegóły klienta dowolnego trenera (administrator, tylko odczyt). */
export function StudioClient({ id }: { id: string }) {
  const [d, setD] = useState<StudioClientDetail | null | undefined>(undefined);
  const [err, setErr] = useState("");
  const [tick, setTick] = useState(0);
  const st = useStore();
  const org = useOrg();
  useEffect(() => {
    loadStudioClient(id)
      .then(setD)
      .catch((e: Error) => setErr(e.message));
  }, [id, tick]);
  if (err) return <div className="page"><div className="notice error">{err}</div></div>;
  if (d === undefined) return <div className="page"><p className="muted">Ładuję…</p></div>;
  if (!d) return <div className="page"><Empty title="Nie ma takiego klienta" /></div>;

  const c = d.client;
  const archived = c.status === "archived";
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
          <span className="eyebrow">
            Trener: {d.trainerName ?? "—"}
            {archived ? " · w archiwum" : ""}
          </span>
          <h1>{c.name}</h1>
        </div>
      </header>
      {/* najpierw to, co się sprawdza na co dzień: pakiet, najbliższe sesje, plan */}
      <div className="cols">
        <section className="card">
          <h2>Pakiet</h2>
          {cur ? (
            <p>
              <b>{cur.pkg.name}</b>
              <br />
              <span className={clientRemaining(usage, c.id) <= 2 ? "warn-text" : ""}>zostało {clientRemaining(usage, c.id)} z {cur.pkg.sessions}</span>
              <span className="muted small">
                {" "}
                · {fmtZl(cur.pkg.price)}
                {cur.pkg.paid ? "" : " · nieopłacony"}
              </span>
            </p>
          ) : (
            <p className="muted small">Brak pakietu.</p>
          )}
        </section>
        <section className="card">
          <h2>Najbliższe sesje</h2>
          {upcoming.length ? (
            <ul className="mini-list">
              {upcoming.slice(0, 3).map((x) => (
                <li key={x.id}>
                  <span className="num">{fmtSessionDate(x.start)}</span> <span className="muted small">· {x.status === "requested" ? "prośba klienta" : kindLabel(x.kind)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted small">Brak zaplanowanych sesji.</p>
          )}
        </section>
        <section className="card">
          <h2>Plan</h2>
          <p>{plan ? <><b>{plan.name}</b><br /><span className="muted small">tydzień {Math.max(1, currentWeek(plan))} z {plan.weeks}</span></> : <span className="muted small">Brak planu.</span>}</p>
        </section>
      </div>

      <section className="card">
        <h2>Treningi ({d.logs.length})</h2>
        {d.logs.length ? (
          <div className="logs">
            {d.logs.slice(0, 30).map((l, i) => {
              const byItem = new Map<string, typeof l.sets>();
              for (const st of l.sets) byItem.set(st.itemId, [...(byItem.get(st.itemId) ?? []), st]);
              return (
                // kliknięcie w nagłówek zwija i rozwija trening; otwarty jest tylko najnowszy
                <details key={l.id} className="log" open={i === 0}>
                  <summary>
                    <span className="log-date num">{fmtDate(l.startedAt)}</span>
                    <span className="log-title">
                      <b>{trainingName(l.programId, l.trainingId)}</b>
                      <span className="muted"> · tydz. {l.week}</span>
                    </span>
                    <span className="log-meta num">
                      {l.source === "trainer" ? "z trenerem" : "z aplikacji"} · {Math.round(volume(l)).toLocaleString("pl-PL")} kg
                      {l.endedAt ? ` · ${Math.round((l.endedAt - l.startedAt) / 60000)} min` : ""}
                    </span>
                  </summary>
                  <div className="log-body">
                    <ul className="studio-sets">
                      {[...byItem.entries()].map(([itemId, sets]) => {
                        const it = itemOf(l.programId, itemId);
                        return (
                          <li key={itemId}>
                            <span>
                              {it ? <b>{itemLabel(it)} </b> : null}
                              {exName(sets[0].exerciseId)}
                            </span>
                            <span className="num">{sets.sort((a, b) => a.n - b.n).map((s) => `${fmtKg(s.kg)}×${s.reps}`).join(" · ")}</span>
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
                  </div>
                </details>
              );
            })}
          </div>
        ) : (
          <p className="muted small">Brak treningów.</p>
        )}
      </section>

      <section className="card">
        <h2>Historia sesji</h2>
        {past.length ? (
          <ul className="rows">
            {past.map((s) => (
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

      {/* dane klienta: ważne głównie na początku współpracy */}
      <section className="card">
        <h2>Dane klienta</h2>
        <dl className="kv">
          <dt>Cel</dt>
          <dd>{c.goal || <span className="muted">–</span>}</dd>
          <dt>Kontuzje</dt>
          <dd>{c.injuries || <span className="muted">brak</span>}</dd>
          {c.notes && (<><dt>Notatki trenera</dt><dd>{c.notes}</dd></>)}
          <dt>Aplikacja</dt>
          <dd>{c.appLinked ? "połączona" : "jeszcze nie zalogowany"}</dd>
        </dl>
      </section>

      {/* administrator: archiwum i usunięcie na stałe (RODO), tak jak u trenera */}
      <div className="danger-zone">
        <ConfirmButton
          label={archived ? "Przywróć klienta" : "Przenieś do archiwum"}
          confirmLabel={archived ? "Tak, przywróć" : "Tak, archiwizuj"}
          className="btn ghost small"
          onConfirm={() =>
            void adminSetClientStatus(c.id, archived ? "active" : "archived")
              .then(() => (st.toast(archived ? `Przywrócono ${c.name}` : `${c.name} w archiwum`), org.reload(), setTick((t) => t + 1)))
              .catch((e: Error) => st.toast(e.message, "error"))
          }
        />
        {archived && (
          <ConfirmButton
            label="Usuń na stałe"
            confirmLabel="Usuń klienta i wszystkie jego dane"
            className="btn ghost danger small"
            onConfirm={() =>
              void adminDeleteClient(c.id)
                .then(() => (st.toast(`Usunięto ${c.name} i wszystkie dane`), org.reload(), go({ page: "klienci" })))
                .catch((e: Error) => st.toast(e.message, "error"))
            }
          />
        )}
      </div>
      {archived && (
        <p className="muted small" style={{ textAlign: "right", margin: 0 }}>
          „Usuń na stałe” kasuje profil, plany, treningi, sesje i pakiety (RODO: na prośbę klienta). Tego nie da się cofnąć.
        </p>
      )}
    </div>
  );
}
