import { useEffect, useState } from "react";
import { useStore } from "../data/store";
import { activeProgram, currentWeek, exerciseName, fmtKg, fmtRest, itemLabel, itemsForWeek, logsFor, prsInLog, suggestSet, uid, variantForWeek } from "../../shared/domain/plan";
import { fmtSessionDate, kindLabel } from "../../shared/domain/calendar";
import type { Client, LoggedSet, PlanItem, WorkoutLog } from "../../shared/domain/types";
import { presentPeople } from "../../shared/domain/packages";
import { go, href } from "../router";
import { Empty } from "../components/ui";

interface Row {
  kg: string;
  reps: string;
  done: boolean;
}
/** Szkic jednej osoby: plan, tydzień, bieżące ćwiczenie, serie i komentarz. */
interface PersonDraft {
  trainingId: string;
  week: number;
  idx: number;
  rows: Record<string, Row[]>;
  comment: string;
}
interface Draft {
  startedAt: number;
  /** Osoba, której serie są teraz na ekranie (sesja w parze: przełącznik). */
  active: string;
  people: Record<string, PersonDraft>;
}
/** Szkic sprzed sesji w parze (jedna osoba) – wczytujemy go bez utraty danych. */
type OldDraft = PersonDraft & { startedAt: number };

const draftKey = (id: string) => `moveyou-session-draft-${id}`;
const num = (v: string) => parseFloat(v.replace(",", ".")) || 0;

/**
 * Tryb sesji: trener prowadzi trening na telefonie. Wszystkie serie ćwiczenia na jednym ekranie,
 * pola wypełnione podpowiedzią, odhaczenie serii uruchamia przerwę. Szkic zapisuje się na bieżąco w telefonie.
 * Sesja w parze: przełącznik osób u góry, każda ma swój plan i serie; zapis tworzy trening dla każdej osoby.
 */
export function SessionMode({ id }: { id: string }) {
  const s = useStore();
  const session = id.startsWith("klient-") ? undefined : s.sessions.find((x) => x.id === id);
  // sesja w parze: tylko obecne osoby (nieobecne zaznacza się w oknie sesji)
  const ids = session ? presentPeople(session) : id.startsWith("klient-") ? [id.slice(7)] : [];
  const people = ids
    .map((cid) => s.clients.find((c) => c.id === cid))
    .filter((c): c is Client => !!c)
    .map((client) => ({ client, program: activeProgram(s.programs, client.id), logs: logsFor(s.logs, client.id) }));

  const fresh = (cid: string): PersonDraft | null => {
    const p = people.find((x) => x.client.id === cid);
    if (!p?.program) return null;
    const week = Math.max(1, currentWeek(p.program));
    const done = new Set(p.logs.filter((l) => l.programId === p.program!.id && l.week === week).map((l) => l.trainingId));
    const trainingId = p.program.trainings.find((t) => !done.has(t.id))?.id ?? p.program.trainings[0]?.id ?? "";
    return { trainingId, week, idx: 0, rows: {}, comment: "" };
  };

  const initial = (): Draft | null => {
    const first = people.find((p) => p.program)?.client.id ?? people[0]?.client.id;
    if (!first) return null;
    try {
      const raw = localStorage.getItem(draftKey(id));
      if (raw) {
        const d = JSON.parse(raw) as Draft | OldDraft;
        if ("people" in d) return d;
        return { startedAt: d.startedAt, active: first, people: { [first]: { trainingId: d.trainingId, week: d.week, idx: d.idx, rows: d.rows, comment: d.comment } } };
      }
    } catch {
      /* brak pamięci: zaczynamy od nowa */
    }
    const fp = fresh(first);
    return fp ? { startedAt: Date.now(), active: first, people: { [first]: fp } } : null;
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

  if (!people.length)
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
  const cur = people.find((p) => p.client.id === draft?.active) ?? people[0];
  const { client, program, logs } = cur;
  const pd = draft ? (draft.people[client.id] ?? fresh(client.id)) : null;
  const pair = people.length > 1;

  const switcher = pair && draft && (
    <div className="sm-people" role="tablist" aria-label="Osoba">
      {people.map((p) => {
        const d = draft.people[p.client.id] ?? fresh(p.client.id);
        const its = p.program && d ? itemsForWeek(p.program.trainings.find((t) => t.id === d.trainingId) ?? p.program.trainings[0], d.week) : [];
        const done = d ? its.reduce((n, it) => n + (d.rows[it.id] ?? []).filter((r) => r.done).length, 0) : 0;
        const total = its.reduce((n, it) => n + it.sets, 0);
        return (
          <button key={p.client.id} role="tab" aria-selected={p.client.id === client.id} onClick={() => setDraft((x) => (x ? { ...x, active: p.client.id } : x))}>
            <b>{p.client.name}</b>
            <small className="num">{p.program ? `${done}/${total || "–"} serii` : "brak planu"}</small>
          </button>
        );
      })}
    </div>
  );

  if (!program || !draft || !pd)
    return (
      <div className="page session">
        {switcher}
        <Empty title={`${client.name} nie ma planu`}>
          <a className="btn" href={href({ page: "klient", id: client.id })}>
            Przypisz plan
          </a>
        </Empty>
      </div>
    );

  const training = program.trainings.find((t) => t.id === pd.trainingId) ?? program.trainings[0];
  const items = training ? itemsForWeek(training, pd.week) : [];
  const idx = Math.min(pd.idx, Math.max(0, items.length - 1));
  const item = items[idx];
  const upd = (fn: (d: PersonDraft) => PersonDraft) =>
    setDraft((d) => (d ? { ...d, people: { ...d.people, [client.id]: fn(d.people[client.id] ?? pd) } } : d));

  const rowsFor = (it: PlanItem): Row[] =>
    pd.rows[it.id] ??
    Array.from({ length: it.sets }, (_, n) => {
      const sg = suggestSet(it, logs, n + 1);
      return { kg: fmtKg(sg.kg), reps: String(sg.reps), done: false };
    });
  const setRows = (it: PlanItem, rows: Row[]) => upd((d) => ({ ...d, rows: { ...d.rows, [it.id]: rows } }));
  const doneCount = (it: PlanItem) => (pd.rows[it.id] ?? []).filter((r) => r.done).length;

  /** Podsumowanie każdej osoby do zapisu. */
  const summary = people.map((p) => {
    const d = draft.people[p.client.id] ?? fresh(p.client.id) ?? undefined;
    const tr = p.program && d ? (p.program.trainings.find((t) => t.id === d.trainingId) ?? p.program.trainings[0]) : undefined;
    const its = tr && d ? itemsForWeek(tr, d.week) : [];
    const sets: LoggedSet[] = d
      ? its.flatMap((it) =>
          (d.rows[it.id] ?? [])
            .filter((r) => r.done && num(r.reps) > 0)
            .map((r, i) => ({ itemId: it.id, exerciseId: it.exerciseId, n: i + 1, kg: Math.max(0, num(r.kg)), reps: Math.round(num(r.reps)), rir: null })),
        )
      : [];
    return { ...p, d, training: tr, planned: its.reduce((n, it) => n + it.sets, 0), sets };
  });

  async function finish() {
    if (!draft) return;
    const toSave = summary.filter((x) => x.program && x.training && x.d && x.sets.length);
    if (!toSave.length) return s.toast("Odhacz co najmniej jedną serię", "error");
    const saved: WorkoutLog[] = [];
    let prCount = 0;
    for (const x of toSave) {
      const log: WorkoutLog = {
        id: uid(),
        clientId: x.client.id,
        programId: x.program!.id,
        trainingId: x.training!.id,
        week: x.d!.week,
        startedAt: draft.startedAt,
        endedAt: Date.now(),
        sets: x.sets,
        reviewed: true,
        trainerComment: x.d!.comment.trim(),
        source: "trainer",
      };
      await s.saveLog(log);
      saved.push(log);
      prCount += prsInLog(log, [...x.logs, log]).length;
    }
    if (session) await s.saveSession({ ...session, status: "done", logId: saved[0].id });
    try {
      localStorage.removeItem(draftKey(id));
    } catch {
      /* ignoruj */
    }
    const who = saved.length > 1 ? ` (${saved.length} osoby)` : "";
    s.toast(prCount ? `Zapisano trening${who} · ${prCount} nowe rekordy` : `Zapisano trening${who}`);
    go({ page: "klient", id: saved[0].clientId });
  }

  const restLeft = restEnd ? Math.ceil((restEnd - now) / 1000) : 0;
  const title = people.map((p) => p.client.name).join(" + ");

  return (
    <div className="page session">
      <a className="back" href={session ? "#kalendarz" : href({ page: "klient", id: client.id })}>
        ‹ {session ? "Kalendarz" : client.name}
      </a>
      <header className="page-head">
        <div>
          <span className="eyebrow">{session ? `${fmtSessionDate(session.start)} · ${kindLabel(session.kind)}` : "Trening z trenerem"}</span>
          <h1>{title}</h1>
        </div>
        <button className="btn" onClick={() => setFinishing(true)}>
          Zakończ
        </button>
      </header>
      {switcher}
      {client.injuries && (
        <div className="notice slim warn-line">
          Kontuzje{pair ? ` (${client.name})` : ""}: {client.injuries}
        </div>
      )}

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
          <input id="sm-week" type="number" min={1} max={program.weeks} value={pd.week} onChange={(e) => upd((d) => ({ ...d, week: Math.min(program.weeks, Math.max(1, Number(e.target.value) || 1)) }))} />
          <span className="muted small">wariant {variantForWeek(pd.week)}</span>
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
            {pair && <b className="sm-who">{client.name} · </b>}
            Plan: {item.sets} × {item.reps} · RIR {item.rir} · przerwa {fmtRest(item.restSec)}
            {item.targetKg != null && ` · ciężar od trenera ${fmtKg(item.targetKg)} kg`}
            {item.note && ` · ${item.note}`}
          </p>
          <LastResult item={item} logs={logs} />
          <div className="sm-sets">
            <div className="sm-set sm-head" aria-hidden="true">
              <span>Nr</span>
              <span>Ciężar (kg)</span>
              <span>Powtórzenia</span>
              <span>✓</span>
            </div>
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
                    <label className="sm-val">
                      <input id={`sm-kg-${item.id}-${n}`} inputMode="decimal" aria-label={`Seria ${n + 1}: ciężar w kg`} value={r.kg} onFocus={(e) => e.currentTarget.select()} onChange={(e) => set({ kg: e.target.value })} />
                      <small>kg</small>
                    </label>
                    <button aria-label="Więcej kg" onClick={() => set({ kg: fmtKg(num(r.kg) + 2.5) })}>
                      +
                    </button>
                  </span>
                  <span className="sm-field">
                    <button aria-label="Mniej powtórzeń" onClick={() => set({ reps: String(Math.max(0, Math.round(num(r.reps)) - 1)) })}>
                      −
                    </button>
                    <label className="sm-val">
                      <input id={`sm-reps-${item.id}-${n}`} inputMode="numeric" aria-label={`Seria ${n + 1}: powtórzenia`} value={r.reps} onFocus={(e) => e.currentTarget.select()} onChange={(e) => set({ reps: e.target.value })} />
                      <small>powt.</small>
                    </label>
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
          {summary.map((x) => (
            <div key={x.client.id} className="sm-finish-person">
              <p className="muted small">
                {pair && <b className="sm-who">{x.client.name}: </b>}
                {x.program ? (
                  <>
                    odhaczone serie <b className="num">{x.sets.length}</b> z {x.planned} w planie
                    {x.sets.length === 0 && pair ? " – bez zapisu dla tej osoby" : ""}.
                  </>
                ) : (
                  "brak planu – bez zapisu."
                )}
              </p>
              {x.program && x.d && (
                <textarea
                  id={`sm-comment-${x.client.id}`}
                  rows={pair ? 2 : 3}
                  placeholder={pair ? `Komentarz – ${x.client.name} (zobaczy go w aplikacji)` : "Komentarz dla klienta (zobaczy go w aplikacji)"}
                  value={x.d.comment}
                  onChange={(e) => {
                    const v = e.target.value;
                    setDraft((d) => (d ? { ...d, people: { ...d.people, [x.client.id]: { ...(d.people[x.client.id] ?? x.d!), comment: v } } } : d));
                  }}
                />
              )}
            </div>
          ))}
          <p className="muted small">Zapisane będą tylko odhaczone serie.</p>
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
