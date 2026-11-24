import { useEffect, useMemo, useState } from "react";
import { useStore } from "../data/store";
import { activeProgram, currentWeek, exerciseName, fmtKg, fmtRest, itemLabel, itemsForWeek, logsFor, prsInLog, suggestSet, uid, variantForWeek } from "../../shared/domain/plan";
import { fmtSessionDate, kindLabel } from "../../shared/domain/calendar";
import type { LoggedSet, PlanItem, WorkoutLog } from "../../shared/domain/types";
import { go, href } from "../router";
import { Empty } from "../components/ui";

interface Row {
  kg: string;
  reps: string;
  done: boolean;
}
interface Draft {
  startedAt: number;
  trainingId: string;
  week: number;
  idx: number;
  rows: Record<string, Row[]>;
  comment: string;
}

const draftKey = (id: string) => `moveyou-session-draft-${id}`;
const num = (v: string) => parseFloat(v.replace(",", ".")) || 0;

/**
 * Tryb sesji: trener prowadzi trening klienta na telefonie. Wszystkie serie ćwiczenia na jednym ekranie,
 * pola wypełnione podpowiedzią, odhaczenie serii uruchamia przerwę. Szkic zapisuje się na bieżąco w telefonie.
 */
export function SessionMode({ id }: { id: string }) {
  const s = useStore();
  const session = id.startsWith("klient-") ? undefined : s.sessions.find((x) => x.id === id);
  const clientId = session?.clientId ?? (id.startsWith("klient-") ? id.slice(7) : null);
  const client = s.clients.find((c) => c.id === clientId);
  const program = client ? activeProgram(s.programs, client.id) : undefined;
  const logs = useMemo(() => (client ? logsFor(s.logs, client.id) : []), [s.logs, client]);

  const initial = (): Draft | null => {
    try {
      const raw = localStorage.getItem(draftKey(id));
      if (raw) return JSON.parse(raw) as Draft;
    } catch {
      /* brak pamięci: zaczynamy od nowa */
    }
    if (!program) return null;
    const week = Math.max(1, currentWeek(program));
    const done = new Set(logs.filter((l) => l.programId === program.id && l.week === week).map((l) => l.trainingId));
    const trainingId = program.trainings.find((t) => !done.has(t.id))?.id ?? program.trainings[0]?.id ?? "";
    return { startedAt: Date.now(), trainingId, week, idx: 0, rows: {}, comment: "" };
  };
  const [draft, setDraft] = useState<Draft | null>(initial);
  const [restEnd, setRestEnd] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [finishing, setFinishing] = useState(false);

  useEffect(() => {
    if (!draft) return;
    try {
      localStorage.setItem(draftKey(id), JSON.stringify(draft));
    } catch {
      /* ignoruj */
    }
  }, [draft, id]);
  useEffect(() => {
    if (!restEnd) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [restEnd]);

  if (!client)
    return (
      <div className="page">
        <Empty title="Brak klienta przy tej sesji">
          Ta sesja to blokada czasu albo klient został usunięty.{" "}
          <a className="btn" href="#kalendarz">
            Kalendarz
          </a>
        </Empty>
      </div>
    );
  if (!program || !draft)
    return (
      <div className="page">
        <Empty title={`${client.name} nie ma planu`}>
          <a className="btn" href={href({ page: "klient", id: client.id })}>
            Przypisz plan
          </a>
        </Empty>
      </div>
    );

  const training = program.trainings.find((t) => t.id === draft.trainingId) ?? program.trainings[0];
  const items = training ? itemsForWeek(training, draft.week) : [];
  const idx = Math.min(draft.idx, Math.max(0, items.length - 1));
  const item = items[idx];
  const upd = (fn: (d: Draft) => Draft) => setDraft((d) => (d ? fn(d) : d));

  const rowsFor = (it: PlanItem): Row[] =>
    draft.rows[it.id] ??
    Array.from({ length: it.sets }, (_, n) => {
      const sg = suggestSet(it, logs, n + 1);
      return { kg: fmtKg(sg.kg), reps: String(sg.reps), done: false };
    });
  const setRows = (it: PlanItem, rows: Row[]) => upd((d) => ({ ...d, rows: { ...d.rows, [it.id]: rows } }));
  const doneCount = (it: PlanItem) => (draft.rows[it.id] ?? []).filter((r) => r.done).length;
  const totalDone = items.reduce((n, it) => n + doneCount(it), 0);

  async function finish() {
    if (!client || !program || !training || !draft) return;
    const sets: LoggedSet[] = items.flatMap((it) =>
      (draft.rows[it.id] ?? [])
        .filter((r) => r.done && num(r.reps) > 0)
        .map((r, i) => ({ itemId: it.id, exerciseId: it.exerciseId, n: i + 1, kg: Math.max(0, num(r.kg)), reps: Math.round(num(r.reps)), rir: null })),
    );
    if (!sets.length) return s.toast("Odhacz co najmniej jedną serię", "error");
    const log: WorkoutLog = {
      id: uid(),
      clientId: client.id,
      programId: program.id,
      trainingId: training.id,
      week: draft.week,
      startedAt: draft.startedAt,
      endedAt: Date.now(),
      sets,
      reviewed: true,
      trainerComment: draft.comment.trim(),
      source: "trainer",
    };
    await s.saveLog(log);
    if (session) await s.saveSession({ ...session, status: "done", logId: log.id });
    try {
      localStorage.removeItem(draftKey(id));
    } catch {
      /* ignoruj */
    }
    const prs = prsInLog(log, [...logs, log]);
    s.toast(prs.length ? `Zapisano trening · ${prs.length} nowe rekordy` : "Zapisano trening");
    go({ page: "klient", id: client.id });
  }

  const restLeft = restEnd ? Math.ceil((restEnd - now) / 1000) : 0;

  return (
    <div className="page session">
      <a className="back" href={session ? "#kalendarz" : href({ page: "klient", id: client.id })}>
        ‹ {session ? "Kalendarz" : client.name}
      </a>
      <header className="page-head">
        <div>
          <span className="eyebrow">{session ? `${fmtSessionDate(session.start)} · ${kindLabel(session.kind)}` : "Trening z trenerem"}</span>
          <h1>{client.name}</h1>
        </div>
        <button className="btn" onClick={() => setFinishing(true)}>
          Zakończ
        </button>
      </header>
      {client.injuries && <div className="notice slim warn-line">Kontuzje: {client.injuries}</div>}

      <div className="sm-pick">
        <div className="tabs" role="tablist">
          {program.trainings.map((t) => (
            <button key={t.id} role="tab" aria-selected={t.id === training?.id} onClick={() => upd((d) => ({ ...d, trainingId: t.id, idx: 0 }))}>
              {t.name.split("·")[0].trim()}
            </button>
          ))}
        </div>
        <label className="sm-week">
          Tydzień
          <input id="sm-week" type="number" min={1} max={program.weeks} value={draft.week} onChange={(e) => upd((d) => ({ ...d, week: Math.min(program.weeks, Math.max(1, Number(e.target.value) || 1)) }))} />
          <span className="muted small">wariant {variantForWeek(draft.week)}</span>
        </label>
      </div>

      <div className="sm-pills">
        {items.map((it, i) => (
          <button key={it.id} className={doneCount(it) >= it.sets ? "done" : ""} aria-current={i === idx ? "step" : undefined} onClick={() => upd((d) => ({ ...d, idx: i }))}>
            {itemLabel(it)}
            <small className="num">
              {doneCount(it)}/{it.sets}
            </small>
          </button>
        ))}
      </div>

      {item && (
        <section className="card sm-ex">
          <div className="sm-title">
            <span className="lbl">{itemLabel(item)}</span>
            <h2>{exerciseName(s.exercises, item.exerciseId)}</h2>
          </div>
          <p className="muted small">
            Plan: {item.sets} × {item.reps} · RIR {item.rir} · przerwa {fmtRest(item.restSec)}
            {item.targetKg != null && ` · ciężar od trenera ${fmtKg(item.targetKg)} kg`}
            {item.note && ` · ${item.note}`}
          </p>
          <LastResult item={item} logs={logs} />
          <div className="sm-sets">
            {rowsFor(item).map((r, n) => {
              const rows = rowsFor(item);
              const set = (patch: Partial<Row>) => setRows(item, rows.map((x, i) => (i === n ? { ...x, ...patch } : x)));
              return (
                <div key={n} className={`sm-set ${r.done ? "done" : ""}`}>
                  <span className="sm-n num">{n + 1}</span>
                  <span className="sm-field">
                    <button aria-label="Mniej kg" onClick={() => set({ kg: fmtKg(Math.max(0, num(r.kg) - 2.5)) })}>
                      −
                    </button>
                    <input id={`sm-kg-${item.id}-${n}`} inputMode="decimal" aria-label={`Seria ${n + 1} kg`} value={r.kg} onFocus={(e) => e.currentTarget.select()} onChange={(e) => set({ kg: e.target.value })} />
                    <button aria-label="Więcej kg" onClick={() => set({ kg: fmtKg(num(r.kg) + 2.5) })}>
                      +
                    </button>
                  </span>
                  <span className="muted">kg ×</span>
                  <span className="sm-field">
                    <button aria-label="Mniej powtórzeń" onClick={() => set({ reps: String(Math.max(0, Math.round(num(r.reps)) - 1)) })}>
                      −
                    </button>
                    <input id={`sm-reps-${item.id}-${n}`} inputMode="numeric" aria-label={`Seria ${n + 1} powtórzenia`} value={r.reps} onFocus={(e) => e.currentTarget.select()} onChange={(e) => set({ reps: e.target.value })} />
                    <button aria-label="Więcej powtórzeń" onClick={() => set({ reps: String(Math.round(num(r.reps)) + 1) })}>
                      +
                    </button>
                  </span>
                  <button
                    className={`sm-done ${r.done ? "on" : ""}`}
                    aria-pressed={r.done}
                    aria-label={`Seria ${n + 1} zrobiona`}
                    onClick={() => {
                      set({ done: !r.done });
                      if (!r.done) setRestEnd(Date.now() + item.restSec * 1000);
                    }}
                  >
                    ✓
                  </button>
                </div>
              );
            })}
          </div>
          <button
            className="btn ghost small"
            onClick={() => {
              const rows = rowsFor(item);
              const last = rows.at(-1);
              setRows(item, [...rows, { kg: last?.kg ?? "0", reps: last?.reps ?? "8", done: false }]);
            }}
          >
            + Seria
          </button>
          <div className="sm-nav">
            <button className="btn ghost" disabled={idx === 0} onClick={() => upd((d) => ({ ...d, idx: idx - 1 }))}>
              ‹ Poprzednie
            </button>
            {idx < items.length - 1 ? (
              <button className="btn" onClick={() => upd((d) => ({ ...d, idx: idx + 1 }))}>
                Następne ›
              </button>
            ) : (
              <button className="btn" onClick={() => setFinishing(true)}>
                Zakończ sesję
              </button>
            )}
          </div>
        </section>
      )}

      {finishing && (
        <section className="card sm-finish">
          <h2>Zapis treningu</h2>
          <p className="muted small">
            Odhaczone serie: <b className="num">{totalDone}</b> z {items.reduce((n, it) => n + it.sets, 0)} w planie. Zapisane będą tylko odhaczone serie.
          </p>
          <textarea id="sm-comment" rows={3} placeholder="Komentarz dla klienta (zobaczy go w aplikacji)" value={draft.comment} onChange={(e) => upd((d) => ({ ...d, comment: e.target.value }))} />
          <div className="actions">
            <button className="btn" onClick={finish}>
              Zapisz trening{session ? " i zamknij sesję" : ""}
            </button>
            <button className="btn ghost" onClick={() => setFinishing(false)}>
              Wróć do treningu
            </button>
          </div>
        </section>
      )}

      {restEnd && (
        <button className={`sm-rest ${restLeft <= 0 ? "go" : ""}`} onClick={() => setRestEnd(null)}>
          {restLeft > 0 ? (
            <>
              Przerwa <b className="num">{fmtRest(restLeft)}</b>
            </>
          ) : (
            <b>Czas na serię</b>
          )}
          <small>dotknij, żeby zamknąć</small>
        </button>
      )}
    </div>
  );
}

function LastResult({ item, logs }: { item: PlanItem; logs: WorkoutLog[] }) {
  const last = logs.find((l) => l.sets.some((x) => x.exerciseId === item.exerciseId));
  if (!last) return <p className="sm-last muted small">Pierwszy raz to ćwiczenie.</p>;
  const sets = last.sets.filter((x) => x.exerciseId === item.exerciseId).sort((a, b) => a.n - b.n);
  const sg = suggestSet(item, logs, 1);
  return (
    <p className="sm-last small">
      Ostatnio ({new Date(last.startedAt).toLocaleDateString("pl-PL", { day: "numeric", month: "short" })}): <b className="num">{sets.map((x) => `${fmtKg(x.kg)}×${x.reps}`).join(" · ")}</b>
      {sg.fromTrainer && <span className="pill accent tiny">nowy ciężar {fmtKg(sg.kg)} kg</span>}
    </p>
  );
}
