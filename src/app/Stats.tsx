import { useState } from "react";
import { CHART_RANGES, e1rm, inRange, personalRecords, progressSeries, volume, type ChartRange } from "../shared/domain/plan";
import { useApp } from "./AthleteApp";
import { ProgressLine, VolumeBars } from "./charts";
import { fmtDay, fmtKg, fmtNum, funFact } from "./util";

function isoWeekKey(ts: number) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7));
  const y = d.getFullYear();
  const w1 = new Date(y, 0, 4);
  return y * 100 + 1 + Math.round(((d.getTime() - w1.getTime()) / 864e5 - 3 + ((w1.getDay() + 6) % 7)) / 7);
}

const COLORS = ["var(--accent-fg)", "var(--hot)", "var(--mist)"];

export function Stats() {
  const app = useApp();
  const ws = [...app.logs].sort((a, b) => a.startedAt - b.startedAt);
  const [sel, setSel] = useState<string | null>(null);
  const [range, setRange] = useState<ChartRange>("all");
  if (!ws.length)
    return (
      <section>
        <div className="card empty">
          <strong>Tu pojawi się Twój progres</strong>
          <p className="muted">Po pierwszym treningu zobaczysz łączną objętość, rekordy, serię tygodni bez przerwy i wykres postępu na każdym ćwiczeniu.</p>
          <button className="btn primary" onClick={() => app.go("home")}>
            Zacznij trening
          </button>
        </div>
      </section>
    );

  const totalVol = ws.reduce((s, w) => s + volume(w), 0);
  const sets = ws.reduce((s, w) => s + w.sets.length, 0);
  const reps = ws.reduce((s, w) => s + w.sets.reduce((a, x) => a + x.reps, 0), 0);
  const hours = ws.reduce((s, w) => s + ((w.endedAt ?? w.startedAt) - w.startedAt), 0) / 36e5;
  const keys = new Set(ws.map((w) => isoWeekKey(w.startedAt)));
  let t = Date.now(), streak = 0;
  if (!keys.has(isoWeekKey(t))) t -= 7 * 864e5;
  while (keys.has(isoWeekKey(t))) {
    streak++;
    t -= 7 * 864e5;
  }
  const trainingIdx = (id: string) => Math.max(0, app.data.program?.trainings.findIndex((x) => x.id === id) ?? 0);
  const exWithData = [...new Set(ws.flatMap((w) => w.sets.filter((s) => s.kg > 0).map((s) => s.exerciseId)))];
  const cur = sel && exWithData.includes(sel) ? sel : exWithData[0];
  const allSeries = cur ? progressSeries(ws, cur) : [];
  const series = inRange(allSeries, range);
  const since = range === "all" ? "od startu" : "w tym okresie";
  const first = series[0], last = series.at(-1);
  const recs = [...personalRecords(ws).values()].sort((a, b) => b.at - a.at);
  const trainings = app.data.program?.trainings ?? [];

  return (
    <div className="stats">
      <section className="stack s-head">
        <div className="eyebrow">Od {fmtDay(ws[0].startedAt)}</div>
        <h2>Twój progres</h2>
        <div className="tiles">
          <div className="tile hl">
            <div className="eyebrow">Łącznie</div>
            <div className="v num">
              {fmtNum(totalVol / 1000, 1)}
              <small>t</small>
            </div>
            <div className="d">podniesione</div>
          </div>
          <div className="tile">
            <div className="eyebrow">Treningi</div>
            <div className="v num">{ws.length}</div>
            {app.data.program && <div className="d">z {app.data.program.weeks * app.data.program.trainings.length} w planie</div>}
          </div>
          <div className="tile">
            <div className="eyebrow">Serie</div>
            <div className="v num">{sets}</div>
            <div className="d">{fmtNum(reps, 0)} powtórzeń</div>
          </div>
          <div className="tile">
            <div className="eyebrow">Na siłowni</div>
            <div className="v num">
              {fmtNum(hours, 1)}
              <small>h</small>
            </div>
          </div>
        </div>
        <p className="fun">
          Łącznie <b>{fmtNum(totalVol / 1000, 2)} t</b>. {funFact(totalVol)}
        </p>
      </section>
      <section>
        <div className="card streak">
          <div className="v num">{streak}</div>
          <div>
            <h3>{streak === 1 ? "tydzień" : streak > 1 && streak < 5 ? "tygodnie" : "tygodni"} z rzędu</h3>
            <p className="muted" style={{ margin: "4px 0 0" }}>
              {streak ? "bez przerwy w treningach. Utrzymaj serię." : "Zrób trening w tym tygodniu, żeby zacząć serię."}
            </p>
          </div>
        </div>
      </section>
      <section className="stack">
        <h3>Objętość treningów</h3>
        <VolumeBars
          bars={ws.slice(-24).map((w) => ({
            at: w.startedAt,
            value: volume(w),
            color: COLORS[trainingIdx(w.trainingId) % COLORS.length],
            title: `${fmtDay(w.startedAt)}: ${fmtNum(volume(w), 0)} kg`,
          }))}
        />
        {trainings.length > 1 && (
          <div className="legend">
            {trainings.map((tr, i) => (
              <span key={tr.id}>
                <i style={{ background: COLORS[i % COLORS.length] }} />
                {tr.name.split("·")[0].trim()}
              </span>
            ))}
          </div>
        )}
      </section>
      <section className="stack">
        <h3>Progres na ćwiczeniu</h3>
        <div className="exchips">
          {exWithData.map((id) => (
            <button key={id} aria-pressed={id === cur} onClick={() => setSel(id)}>
              {app.exercise(id)?.name.split(/[,–]/)[0].trim() ?? "Ćwiczenie"}
            </button>
          ))}
        </div>
        {allSeries.length > 0 && (
          <div className="range" role="group" aria-label="Zakres wykresu">
            {CHART_RANGES.map((r) => (
              <button key={r.v} id={`range-${r.v}`} aria-pressed={range === r.v} onClick={() => setRange(r.v)}>
                {r.label}
              </button>
            ))}
          </div>
        )}
        {allSeries.length > 0 && !series.length && <p className="note">Brak treningów z tym ćwiczeniem w wybranym okresie – wybierz dłuższy zakres.</p>}
        {first && last && (
          <>
            <div className="tiles">
              <div className="tile">
                <div className="eyebrow">Najcięższa seria</div>
                <div className="v num">
                  {fmtKg(Math.max(...series.map((p) => p.kg)))}
                  <small>kg</small>
                </div>
                <div className={`d ${last.kg > first.kg ? "up" : ""}`}>{series.length > 1 ? `${last.kg - first.kg >= 0 ? "+" : ""}${fmtKg(last.kg - first.kg)} kg ${since}` : "pierwszy pomiar"}</div>
              </div>
              <div className="tile">
                <div className="eyebrow">Szac. 1RM</div>
                <div className="v num">
                  {fmtNum(Math.max(...series.map((p) => p.e1rm)), 0)}
                  <small>kg</small>
                </div>
                <div className={`d ${last.e1rm > first.e1rm ? "up" : ""}`}>
                  {series.length > 1 ? `${last.e1rm >= first.e1rm ? "+" : ""}${Math.round(((last.e1rm - first.e1rm) / first.e1rm) * 100)}% ${since}` : "wzór Epleya"}
                </div>
              </div>
            </div>
            <ProgressLine pts={series.map((p) => ({ at: p.at, rm: p.e1rm, kg: p.kg }))} />
            <p className="note">Linia: szacowany 1RM z najlepszej serii (wzór Epleya). Kropki: najcięższy ciężar na danym treningu.</p>
          </>
        )}
      </section>
      {recs.length > 0 && (
        <section>
          <div className="card">
            <h3>Rekordy</h3>
            <ul className="prs">
              {recs.map((r) => (
                <li key={r.exerciseId}>
                  <div>
                    {app.exercise(r.exerciseId)?.name}
                    {Date.now() - r.at < 8 * 864e5 && <span className="new">nowy</span>}
                    <small>szac. 1RM {fmtNum(e1rm(r.kg, r.reps), 0)} kg</small>
                  </div>
                  <div className="w num">
                    {fmtKg(r.kg)}×{r.reps}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}
    </div>
  );
}
