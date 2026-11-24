import { e1rm, itemLabel, prsInLog, volume } from "../shared/domain/plan";
import { useApp } from "./AthleteApp";
import { fmtKg, fmtNum, funFact } from "./util";

export function Finish() {
  const app = useApp();
  const log = app.logs.find((l) => l.id === app.finishId);
  if (!log)
    return (
      <section>
        <button className="btn primary block" onClick={() => app.go("home")}>
          Wróć do startu
        </button>
      </section>
    );
  const v = volume(log);
  const prev = app.logs.find((l) => l.trainingId === log.trainingId && l.startedAt < log.startedAt);
  const pv = prev ? volume(prev) : 0;
  const diff = pv ? Math.round(((v - pv) / pv) * 100) : null;
  const prs = prsInLog(log, app.logs);
  const total = app.logs.length;
  const mins = Math.max(1, Math.round(((log.endedAt ?? Date.now()) - log.startedAt) / 60000));
  const training = app.training(log.trainingId);
  const itemIds = [...new Set(log.sets.map((s) => s.itemId))];
  const pending = app.pending.has(log.id);

  const head = prs.length ? (
    <>
      {prs.length} {prs.length === 1 ? "nowy rekord" : prs.length < 5 ? "nowe rekordy" : "nowych rekordów"}. <em>Rośniesz.</em>
    </>
  ) : diff !== null && diff > 0 ? (
    <>
      O {diff}% więcej niż ostatnio. <em>Tak trzymaj.</em>
    </>
  ) : total === 1 ? (
    <>
      Pierwszy trening <em>za Tobą.</em>
    </>
  ) : (
    <>
      Robota zrobiona. <em>Regularność wygrywa.</em>
    </>
  );

  return (
    <section className="finish stack">
      <div className="eyebrow">
        {training?.name.split("·")[0].trim() ?? "Trening"} · tydzień {log.week} · trening nr {total}
      </div>
      <h1>{head}</h1>
      <p className={`sent ${pending ? "wait" : ""}`}>{pending ? "Bez zasięgu: trening wyślę trenerowi, gdy wróci internet." : "Trening wysłany do trenera."}</p>
      <div className="tiles">
        <div className="tile hl">
          <div className="eyebrow">Objętość</div>
          <div className="v num">
            {fmtNum(v, 0)}
            <small>kg</small>
          </div>
          <div className="d">{diff === null ? "pierwszy raz ten trening" : `${diff >= 0 ? "+" : ""}${diff}% vs poprzedni`}</div>
        </div>
        <div className="tile">
          <div className="eyebrow">Serie</div>
          <div className="v num">{log.sets.length}</div>
          <div className="d">{log.sets.reduce((s, x) => s + x.reps, 0)} powtórzeń</div>
        </div>
        <div className="tile">
          <div className="eyebrow">Czas</div>
          <div className="v num">
            {mins}
            <small>min</small>
          </div>
        </div>
        <div className="tile">
          <div className="eyebrow">Rekordy</div>
          <div className="v num">{prs.length}</div>
          <div className="d">szacowany 1RM</div>
        </div>
      </div>
      <p className="fun">
        Dziś przerzuciłeś <b>{fmtNum(v / 1000, 2)} t</b>. {funFact(v)}
      </p>
      {prs.length > 0 && (
        <div className="card">
          <h3>Nowe rekordy</h3>
          <ul className="prs">
            {prs.map((id) => {
              const best = log.sets.filter((s) => s.exerciseId === id).reduce((a, b) => (e1rm(b.kg, b.reps) > e1rm(a.kg, a.reps) ? b : a));
              return (
                <li key={id}>
                  <div>
                    {app.exercise(id)?.name}
                    <span className="new">PR</span>
                    <small>szac. 1RM {fmtNum(e1rm(best.kg, best.reps), 0)} kg</small>
                  </div>
                  <div className="w num">
                    {fmtKg(best.kg)}×{best.reps}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <div className="card">
        <h3>Twoje serie</h3>
        <ul className="prs">
          {itemIds.map((iid) => {
            const sets = log.sets.filter((s) => s.itemId === iid).sort((a, b) => a.n - b.n);
            const item = training?.items.find((i) => i.id === iid);
            return (
              <li key={iid}>
                <div>
                  {app.exercise(sets[0].exerciseId)?.name}
                  <small>{item ? itemLabel(item) : ""}</small>
                </div>
                <div className="num muted" style={{ textAlign: "right" }}>
                  {sets.map((s) => (
                    <div key={s.n}>
                      {fmtKg(s.kg)}×{s.reps}
                    </div>
                  ))}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
      {log.clientNote && (
        <div className="card coach mine">
          <div className="eyebrow">Twoja notatka dla trenera</div>
          <p>{log.clientNote}</p>
        </div>
      )}
      <button className="btn ghost block" onClick={() => app.editLog(log.id)}>
        Popraw serie
      </button>
      <button className="btn primary block" onClick={() => app.go("stats")}>
        Zobacz statystyki
      </button>
      <button className="btn ghost block" onClick={() => app.go("home")}>
        Wróć do startu
      </button>
    </section>
  );
}
