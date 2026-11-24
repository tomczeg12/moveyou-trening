import { useState } from "react";
import { itemLabel, todayISO, parseDate } from "../shared/domain/plan";
import type { Id, LoggedSet, PlanItem } from "../shared/domain/types";
import { useApp, weekItems } from "./AthleteApp";
import { fmtKg, parseNum } from "./util";

interface Row {
  key: string;
  kg: string;
  reps: string;
  rir: number | null;
}
interface Group {
  itemId: Id;
  exerciseId: Id;
  label: string;
  name: string;
  target: string;
  rows: Row[];
}

let k = 0;
const key = () => `r${++k}`;

/** Poprawka zakończonego treningu: data, serie (ciężar, powtórzenia, RIR), notatka; albo usunięcie. */
export function LogEditor({ id, onClose }: { id: Id; onClose: () => void }) {
  const app = useApp();
  const log = app.logs.find((l) => l.id === id);
  const training = log ? app.training(log.trainingId) : undefined;

  const build = (): Group[] => {
    if (!log) return [];
    const planned: PlanItem[] = weekItems(training, log.week);
    const ids = [...planned.map((p) => p.id), ...log.sets.map((s) => s.itemId).filter((x) => !planned.some((p) => p.id === x))];
    return [...new Set(ids)].map((itemId) => {
      const item = planned.find((p) => p.id === itemId) ?? training?.items.find((p) => p.id === itemId);
      const sets = log.sets.filter((s) => s.itemId === itemId).sort((a, b) => a.n - b.n);
      const exerciseId = sets[0]?.exerciseId ?? item?.exerciseId ?? "";
      return {
        itemId,
        exerciseId,
        label: item ? itemLabel(item) : "",
        name: app.exercise(exerciseId)?.name ?? "Ćwiczenie",
        target: item ? `${item.sets} × ${item.reps}` : "",
        rows: sets.map((s) => ({ key: key(), kg: fmtKg(s.kg), reps: String(s.reps), rir: s.rir })),
      };
    });
  };

  const [groups, setGroups] = useState<Group[]>(build);
  const [date, setDate] = useState(() => (log ? todayISO(log.startedAt) : todayISO()));
  const [note, setNote] = useState(log?.clientNote ?? "");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState("");

  if (!log) return null;

  const setRow = (gi: number, ri: number, patch: Partial<Row>) =>
    setGroups((gs) => gs.map((g, i) => (i === gi ? { ...g, rows: g.rows.map((r, j) => (j === ri ? { ...r, ...patch } : r)) } : g)));
  const addRow = (gi: number) =>
    setGroups((gs) =>
      gs.map((g, i) => {
        if (i !== gi) return g;
        const last = g.rows.at(-1);
        return { ...g, rows: [...g.rows, { key: key(), kg: last?.kg ?? "", reps: last?.reps ?? "", rir: null }] };
      }),
    );
  const removeRow = (gi: number, ri: number) => setGroups((gs) => gs.map((g, i) => (i === gi ? { ...g, rows: g.rows.filter((_, j) => j !== ri) } : g)));

  function save() {
    if (!log) return;
    const sets: LoggedSet[] = groups.flatMap((g) =>
      g.rows
        .map((r) => ({ kg: Math.max(0, Math.round(parseNum(r.kg) * 100) / 100), reps: Math.max(0, Math.round(parseNum(r.reps))), rir: r.rir }))
        .filter((r) => r.reps > 0)
        .map((r, i) => ({ itemId: g.itemId, exerciseId: g.exerciseId, n: i + 1, ...r })),
    );
    if (!sets.length) return setError("Zostaw co najmniej jedną serię z powtórzeniami albo usuń cały trening.");
    // zmiana daty przesuwa początek i koniec treningu o tyle samo dni, godzina zostaje
    const shift = parseDate(date) - parseDate(todayISO(log.startedAt));
    app.saveEdit({
      ...log,
      sets,
      startedAt: log.startedAt + shift,
      endedAt: log.endedAt ? log.endedAt + shift : log.endedAt,
      clientNote: note.trim() || undefined,
    });
  }

  return (
    <div className="sheet-bg" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet editor" role="dialog" aria-label="Popraw trening">
        <div className="sheet-head">
          <strong>Popraw trening</strong>
          <button className="round" onClick={onClose} aria-label="Zamknij">
            ×
          </button>
        </div>
        <p className="muted small">
          {training?.name.split("·")[0].trim() ?? "Trening"} · tydzień {log.week}. Po zapisaniu trener zobaczy poprawiony trening.
        </p>
        <label className="ed-field">
          <span>Data treningu</span>
          <input id="ed-date" type="date" className="input" value={date} max={todayISO()} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </label>

        {groups.map((g, gi) => (
          <div key={g.itemId} className="ed-group">
            <div className="ed-title">
              <span className="tag-s">{g.label}</span>
              <span>
                <b>{g.name}</b>
                {g.target && <span className="muted small"> · plan {g.target}</span>}
              </span>
            </div>
            {g.rows.map((r, ri) => (
              <div key={r.key} className="ed-row">
                <span className="ed-n num">{ri + 1}</span>
                <label>
                  <span className="sr">Seria {ri + 1}, ciężar</span>
                  <input id={`ed-kg-${g.itemId}-${ri}`} className="input num" inputMode="decimal" value={r.kg} placeholder="kg" onFocus={(e) => e.currentTarget.select()} onChange={(e) => setRow(gi, ri, { kg: e.target.value })} />
                </label>
                <span className="muted">kg ×</span>
                <label>
                  <span className="sr">Seria {ri + 1}, powtórzenia</span>
                  <input id={`ed-reps-${g.itemId}-${ri}`} className="input num" inputMode="numeric" value={r.reps} placeholder="powt." onFocus={(e) => e.currentTarget.select()} onChange={(e) => setRow(gi, ri, { reps: e.target.value })} />
                </label>
                <label>
                  <span className="sr">Seria {ri + 1}, RIR</span>
                  <select id={`ed-rir-${g.itemId}-${ri}`} className="input" value={r.rir ?? ""} onChange={(e) => setRow(gi, ri, { rir: e.target.value === "" ? null : Number(e.target.value) })}>
                    <option value="">RIR –</option>
                    {[0, 1, 2, 3, 4].map((v) => (
                      <option key={v} value={v}>
                        RIR {v === 4 ? "4+" : v}
                      </option>
                    ))}
                  </select>
                </label>
                <button className="round sm" aria-label={`Usuń serię ${ri + 1}`} onClick={() => removeRow(gi, ri)}>
                  ×
                </button>
              </div>
            ))}
            <button className="linkbtn" onClick={() => addRow(gi)}>
              + Seria
            </button>
          </div>
        ))}

        <label className="ed-field">
          <span>Notatka dla trenera</span>
          <textarea id="ed-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        {error && <p className="err">{error}</p>}
        <button className="btn primary block" onClick={save}>
          Zapisz poprawki
        </button>
        {confirmDelete ? (
          <div className="confirm">
            <strong>Usunąć cały trening?</strong>
            <div className="row">
              <button className="btn small danger" onClick={() => app.deleteLog(log.id)}>
                Tak, usuń
              </button>
              <button className="btn ghost small" onClick={() => setConfirmDelete(false)}>
                Nie
              </button>
            </div>
          </div>
        ) : (
          <button className="btn ghost block" onClick={() => setConfirmDelete(true)}>
            Usuń trening
          </button>
        )}
      </div>
    </div>
  );
}
