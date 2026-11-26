import { useEffect, useRef, useState } from "react";
import { useStore } from "../data/store";
import { activeProgram, currentWeek, exerciseName, fmtKg, fmtRest, itemLabel, itemsForWeek, logsFor, prsInLog, suggestSet, uid, variantForWeek } from "../../shared/domain/plan";
import { fmtSessionDate, kindLabel } from "../../shared/domain/calendar";
import type { Client, LoggedSet, PlanItem, Program, Training, WorkoutLog } from "../../shared/domain/types";
import { presentPeople } from "../../shared/domain/packages";
import { go, href } from "../router";
import { Empty } from "../components/ui";
import { QUICK_REPLIES, appendReply } from "../quickReplies";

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
  /** Zostawione dla zgodności ze szkicami zapisanymi przed nowym widokiem (dawny przełącznik osób). */
  active: string;
  people: Record<string, PersonDraft>;
}
/** Szkic sprzed sesji w parze (jedna osoba) – wczytujemy go bez utraty danych. */
type OldDraft = PersonDraft & { startedAt: number };

interface Person {
  client: Client;
  program: Program | undefined;
  logs: WorkoutLog[];
}
interface View extends Person {
  d: PersonDraft | null;
  training: Training | undefined;
  items: PlanItem[];
}

const draftKey = (id: string) => `moveyou-session-draft-${id}`;
const num = (v: string) => parseFloat(v.replace(",", ".")) || 0;
const KG_STEP = 2.5;

/**
 * Tryb sesji: trener prowadzi trening na telefonie.
 * Jedna seria naraz: duże pola „ciężar” i „powtórzenia” wypełnione podpowiedzią, jeden przycisk „Zapisz serię”,
 * zapisane serie jako chipy (dotknięcie = poprawka). Zapis serii uruchamia przerwę na dolnym pasku.
 * Sesja w parze: obie osoby jedna pod drugą przy tym samym ćwiczeniu, każda ze swoimi seriami.
 * Szkic zapisuje się na bieżąco w telefonie; na końcu powstaje trening dla każdej osoby.
 */
export function SessionMode({ id }: { id: string }) {
  const s = useStore();
  const session = id.startsWith("klient-") ? undefined : s.sessions.find((x) => x.id === id);
  // sesja w parze: tylko obecne osoby (nieobecne zaznacza się w oknie sesji)
  const ids = session ? presentPeople(session) : id.startsWith("klient-") ? [id.slice(7)] : [];
  const people: Person[] = ids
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
    return { startedAt: Date.now(), active: first, people: {} };
  };
  const [draft, setDraft] = useState<Draft | null>(initial);
  const [rest, setRest] = useState<{ end: number; total: number } | null>(null);
  const [now, setNow] = useState(Date.now());
  const [finishing, setFinishing] = useState(false);
  const [settings, setSettings] = useState(false);
  /** Poprawiana seria (id osoby → numer serii); bez wpisu = pierwsza niezapisana. */
  const [editing, setEditing] = useState<Record<string, number | null>>({});

  useEffect(() => {
    if (!draft) return;
    try {
      localStorage.setItem(draftKey(id), JSON.stringify(draft));
    } catch {
      /* ignoruj */
    }
  }, [draft, id]);
  const buzzed = useRef(false);
  useEffect(() => {
    if (!rest) return;
    buzzed.current = false;
    const t = setInterval(() => {
      const n = Date.now();
      setNow(n);
      // koniec przerwy: wibracja (telefon z Androidem), raz
      if (n >= rest.end && !buzzed.current) {
        buzzed.current = true;
        try {
          navigator.vibrate?.([200, 100, 200]);
        } catch {
          /* brak wibracji */
        }
      }
    }, 500);
    return () => clearInterval(t);
  }, [rest]);

  if (!people.length || !draft)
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

  const pdOf = (cid: string) => draft.people[cid] ?? fresh(cid);
  const views: View[] = people.map((p) => {
    const d = pdOf(p.client.id);
    const training = p.program && d ? (p.program.trainings.find((t) => t.id === d.trainingId) ?? p.program.trainings[0]) : undefined;
    return { ...p, d, training, items: training && d ? itemsForWeek(training, d.week) : [] };
  });
  const lead = views.find((v) => v.d && v.items.length);
  const pair = people.length > 1;
  const back = session ? "#kalendarz" : href({ page: "klient", id: people[0].client.id });

  if (!lead)
    return (
      <div className="page session">
        <a className="back" href={back}>
          ‹ {session ? "Kalendarz" : people[0].client.name}
        </a>
        <Empty title={`${people.map((p) => p.client.name).join(" i ")}: brak planu`}>
          <a className="btn" href={href({ page: "klient", id: people[0].client.id })}>
            Przypisz plan
          </a>
        </Empty>
      </div>
    );

  const count = Math.max(...views.map((v) => v.items.length));
  const idx = Math.min(lead.d!.idx, count - 1);
  const itemAt = (v: View) => (v.items.length ? v.items[Math.min(idx, v.items.length - 1)] : undefined);
  const leadItem = itemAt(lead)!;

  const upd = (cid: string, fn: (d: PersonDraft) => PersonDraft) =>
    setDraft((d) => {
      if (!d) return d;
      const base = d.people[cid] ?? fresh(cid);
      return base ? { ...d, people: { ...d.people, [cid]: fn(base) } } : d;
    });
  /** Wspólne ćwiczenie dla wszystkich osób (para robi to samo ćwiczenie). */
  const goTo = (i: number) => {
    setDraft((d) => {
      if (!d) return d;
      const next = { ...d.people };
      for (const v of views) {
        const base = next[v.client.id] ?? v.d;
        if (base) next[v.client.id] = { ...base, idx: i };
      }
      return { ...d, people: next };
    });
    setEditing({});
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const suggested = (v: View, it: PlanItem): Row[] =>
    Array.from({ length: it.sets }, (_, n) => {
      const sg = suggestSet(it, v.logs, n + 1);
      return { kg: fmtKg(sg.kg), reps: String(sg.reps), done: false };
    });
  const rowsFor = (v: View, it: PlanItem): Row[] => v.d?.rows[it.id] ?? suggested(v, it);
  const setRows = (v: View, it: PlanItem, rows: Row[]) => upd(v.client.id, (d) => ({ ...d, rows: { ...d.rows, [it.id]: rows } }));
  const doneOf = (v: View, it: PlanItem | undefined) => (it && v.d ? (v.d.rows[it.id] ?? []).filter((r) => r.done).length : 0);

  /** Postęp ćwiczenia na pasku (wszystkie osoby razem). */
  const stepProgress = (i: number) =>
    views.reduce(
      (a, v) => {
        const it = v.items[Math.min(i, v.items.length - 1)];
        return it ? { done: a.done + Math.min(it.sets, doneOf(v, it)), total: a.total + it.sets } : a;
      },
      { done: 0, total: 0 },
    );
  const allProgress = Array.from({ length: count }, (_, i) => stepProgress(i)).reduce((a, x) => ({ done: a.done + x.done, total: a.total + x.total }), { done: 0, total: 0 });
  const cur = stepProgress(idx);

  /** Podsumowanie każdej osoby do zapisu. */
  const summary = views.map((v) => {
    const sets: LoggedSet[] = v.d
      ? v.items.flatMap((it) =>
          (v.d!.rows[it.id] ?? [])
            .filter((r) => r.done && num(r.reps) > 0)
            .map((r, i) => ({ itemId: it.id, exerciseId: it.exerciseId, n: i + 1, kg: Math.max(0, num(r.kg)), reps: Math.round(num(r.reps)), rir: null })),
        )
      : [];
    return { ...v, planned: v.items.reduce((n, it) => n + it.sets, 0), sets };
  });

  async function finish() {
    if (!draft) return;
    const toSave = summary.filter((x) => x.program && x.training && x.d && x.sets.length);
    if (!toSave.length) return s.toast("Zapisz co najmniej jedną serię", "error");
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

  const restLeft = rest ? Math.ceil((rest.end - now) / 1000) : 0;
  const planLine = views
    .filter((v) => v.d && v.training)
    .map((v) => `${pair ? `${v.client.name.split(" ")[0]}: ` : ""}${v.training!.name.split("·")[0].trim()} · tydz. ${v.d!.week}`)
    .join(" · ");
  const stepDone = cur.total > 0 && cur.done >= cur.total;

  return (
    <div className="page session ss">
      <header className="ss-top">
        <a className="ss-back" href={back} aria-label={session ? "Wróć do kalendarza" : "Wróć do profilu"}>
          ‹
        </a>
        <div className="ss-who">
          <b>{people.map((p) => p.client.name).join(" + ")}</b>
          <small>{session ? `${fmtSessionDate(session.start)} · ${kindLabel(session.kind)}` : "Trening z trenerem"}</small>
        </div>
        <span className="ss-count num" title="Zapisane serie">
          {allProgress.done}/{allProgress.total}
        </span>
        <button className="btn ghost small" onClick={() => setFinishing(true)}>
          Zakończ
        </button>
      </header>

      <div className="ss-plan">
        <span className="muted small">{planLine}</span>
        <button className="link small" aria-expanded={settings} onClick={() => setSettings((x) => !x)}>
          {settings ? "Gotowe" : "Zmień"}
        </button>
      </div>
      {settings && (
        <section className="card ss-settings">
          {views.map((v) =>
            v.program && v.d ? (
              <div key={v.client.id} className="ss-set-row">
                {pair && <b>{v.client.name}</b>}
                <div className="seg-switch" role="group" aria-label={`Trening – ${v.client.name}`}>
                  {v.program.trainings.map((t) => (
                    <button key={t.id} aria-pressed={t.id === v.training?.id} onClick={() => upd(v.client.id, (d) => ({ ...d, trainingId: t.id, idx: 0 }))}>
                      {t.name.split("·")[0].trim()}
                    </button>
                  ))}
                </div>
                <label className="ss-week">
                  Tydzień
                  <input
                    id={`ss-week-${v.client.id}`}
                    type="number"
                    min={1}
                    max={v.program.weeks}
                    value={v.d.week}
                    onChange={(e) => upd(v.client.id, (d) => ({ ...d, week: Math.min(v.program!.weeks, Math.max(1, Number(e.target.value) || 1)) }))}
                  />
                  <span className="muted small">wariant {variantForWeek(v.d.week)}</span>
                </label>
              </div>
            ) : (
              <p key={v.client.id} className="muted small">
                {v.client.name}: brak planu – serie tej osoby nie będą zapisane.
              </p>
            ),
          )}
        </section>
      )}

      <nav className="ss-steps" aria-label="Ćwiczenia">
        {Array.from({ length: count }, (_, i) => {
          const it = lead.items[Math.min(i, lead.items.length - 1)];
          const pr = stepProgress(i);
          return (
            <button key={i} aria-current={i === idx ? "step" : undefined} className={pr.total && pr.done >= pr.total ? "done" : ""} onClick={() => goTo(i)}>
              {itemLabel(it)}
              <i style={{ width: `${pr.total ? (pr.done / pr.total) * 100 : 0}%` }} />
            </button>
          );
        })}
      </nav>

      <section className="ss-ex">
        <div className="ss-ex-head">
          <span className="ss-lbl">{itemLabel(leadItem)}</span>
          <h2>{exerciseName(s.exercises, leadItem.exerciseId)}</h2>
        </div>
        <div className="ss-target">
          <span>
            <b className="num">{leadItem.sets}</b> serie
          </span>
          <span>
            <b className="num">{leadItem.reps}</b> powt.
          </span>
          <span>
            RIR <b className="num">{leadItem.rir}</b>
          </span>
          <span>
            przerwa <b className="num">{fmtRest(leadItem.restSec)}</b>
          </span>
        </div>
        {leadItem.note && <p className="ss-note">{leadItem.note}</p>}
      </section>

      {views.map((v) => {
        const it = itemAt(v);
        if (!v.d || !it)
          return (
            <section key={v.client.id} className="card ss-person">
              <div className="ss-person-head">
                <b>{v.client.name}</b>
              </div>
              <p className="muted small">Brak planu – przypisz plan w profilu klienta.</p>
            </section>
          );
        return (
          <PersonSets
            key={v.client.id}
            name={pair ? v.client.name : null}
            injuries={v.client.injuries}
            otherExercise={it.exerciseId !== leadItem.exerciseId ? `${itemLabel(it)} ${exerciseName(s.exercises, it.exerciseId)}` : null}
            item={it}
            logs={v.logs}
            rows={rowsFor(v, it)}
            suggestedRows={suggested(v, it)}
            editing={editing[v.client.id] ?? null}
            onEdit={(n) => setEditing((e) => ({ ...e, [v.client.id]: n }))}
            onRows={(rows) => setRows(v, it, rows)}
            onSaved={() => setRest({ end: Date.now() + it.restSec * 1000, total: it.restSec })}
          />
        );
      })}

      <div className="ss-bar">
        {rest && restLeft > 0 ? (
          <button className="ss-rest" onClick={() => setRest(null)} aria-label="Pomiń przerwę">
            <i style={{ width: `${Math.max(0, Math.min(100, (restLeft / rest.total) * 100))}%` }} />
            <span>Przerwa</span>
            <b className="num">{fmtRest(restLeft)}</b>
            <small>pomiń</small>
          </button>
        ) : rest ? (
          <button className="ss-rest go" onClick={() => setRest(null)}>
            <span>Czas na serię</span>
            <small>OK</small>
          </button>
        ) : (
          <span className="ss-bar-info muted small">
            Ćwiczenie {idx + 1} z {count} · {cur.done}/{cur.total} serii
          </span>
        )}
        <div className="ss-bar-nav">
          <button className="btn ghost" disabled={idx === 0} onClick={() => goTo(idx - 1)} aria-label="Poprzednie ćwiczenie">
            ‹
          </button>
          {idx < count - 1 ? (
            <button className={`btn ${stepDone ? "" : "ghost"}`} onClick={() => goTo(idx + 1)}>
              Następne ›
            </button>
          ) : (
            <button className={`btn ${stepDone ? "" : "ghost"}`} onClick={() => setFinishing(true)}>
              Zakończ sesję
            </button>
          )}
        </div>
      </div>

      {finishing && (
        <div className="ss-sheet-bg" onClick={() => setFinishing(false)}>
          <section className="ss-sheet" role="dialog" aria-label="Zapis treningu" onClick={(e) => e.stopPropagation()}>
            <div className="card-head">
              <h2>Zapis treningu</h2>
              <button className="icon-btn" aria-label="Wróć do treningu" onClick={() => setFinishing(false)}>
                ×
              </button>
            </div>
            {summary.map((x) => (
              <div key={x.client.id} className="ss-finish-person">
                <p className="small">
                  {pair && <b>{x.client.name}: </b>}
                  {x.program ? (
                    <>
                      zapisane serie <b className="num">{x.sets.length}</b> z {x.planned} w planie
                      {x.sets.length === 0 ? " – bez zapisu dla tej osoby" : ""}.
                    </>
                  ) : (
                    <span className="muted">brak planu – bez zapisu.</span>
                  )}
                </p>
                {x.program && x.d && x.sets.length > 0 && (
                  <>
                    <textarea
                      id={`sm-comment-${x.client.id}`}
                      rows={2}
                      placeholder={pair ? `Komentarz – ${x.client.name} (zobaczy go w aplikacji)` : "Komentarz dla klienta (zobaczy go w aplikacji)"}
                      value={x.d.comment}
                      onChange={(e) => {
                        const val = e.target.value;
                        upd(x.client.id, (d) => ({ ...d, comment: val }));
                      }}
                    />
                    <div className="quick-replies" role="group" aria-label="Gotowe odpowiedzi">
                      {QUICK_REPLIES.slice(0, 5).map((q) => (
                        <button key={q} type="button" className="chip" onClick={() => upd(x.client.id, (d) => ({ ...d, comment: appendReply(d.comment, q) }))}>
                          {q}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            ))}
            <div className="actions">
              <button className="btn ghost" onClick={() => setFinishing(false)}>
                Wróć do treningu
              </button>
              <button className="btn" onClick={finish}>
                Zapisz trening{session ? " i zamknij sesję" : ""}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

/** Serie jednej osoby przy bieżącym ćwiczeniu: zapisane jako chipy, bieżąca seria w dużych polach. */
function PersonSets({
  name,
  injuries,
  otherExercise,
  item,
  logs,
  rows,
  suggestedRows,
  editing,
  onEdit,
  onRows,
  onSaved,
}: {
  name: string | null;
  injuries: string;
  otherExercise: string | null;
  item: PlanItem;
  logs: WorkoutLog[];
  rows: Row[];
  suggestedRows: Row[];
  editing: number | null;
  onEdit: (n: number | null) => void;
  onRows: (rows: Row[]) => void;
  onSaved: () => void;
}) {
  const next = rows.findIndex((r) => !r.done);
  const at = editing ?? (next >= 0 ? next : null);
  const r = at !== null ? rows[at] : null;
  const fixing = at !== null && rows[at]?.done;
  const set = (patch: Partial<Row>) => at !== null && onRows(rows.map((x, i) => (i === at ? { ...x, ...patch } : x)));

  const save = () => {
    if (at === null || !r) return;
    const saved = { ...r, kg: r.kg.trim() || "0", reps: r.reps.trim() || "0", done: true };
    const out = rows.map((x, i) => (i === at ? saved : x));
    // następna seria: ciężar i powtórzenia z zapisanej, o ile trener ich nie zmieniał ręcznie
    const n = out.findIndex((x, i) => i > at && !x.done);
    if (!fixing && n >= 0 && out[n].kg === suggestedRows[n]?.kg && out[n].reps === suggestedRows[n]?.reps) out[n] = { ...out[n], kg: saved.kg, reps: saved.reps };
    onRows(out);
    onEdit(null);
    if (!fixing) onSaved();
  };

  return (
    <section className="card ss-person">
      {(name || injuries || otherExercise) && (
        <div className="ss-person-head">
          {name && <b>{name}</b>}
          {injuries && <span className="ss-injury">Kontuzje: {injuries}</span>}
          {otherExercise && <span className="ss-other">Inne ćwiczenie: {otherExercise}</span>}
        </div>
      )}
      <LastResult item={item} logs={logs} />

      <div className="ss-chips" role="list" aria-label="Serie">
        {rows.map((x, i) => (
          <button key={i} role="listitem" className={`ss-chip ${x.done ? "done" : ""} ${i === at ? "cur" : ""}`} onClick={() => onEdit(i === at ? null : i)} aria-label={`Seria ${i + 1}: ${x.kg} kg × ${x.reps}${x.done ? ", zapisana" : ""}`}>
            <span className="n">{i + 1}</span>
            <span className="num">
              {/* niewpisany ciężar przy pierwszym razie: kreska zamiast „0 kg” */}
              {!x.done && num(x.kg) === 0 ? "–" : x.kg}
              <small> kg</small> × {x.reps}
            </span>
            {x.done && <span className="ok">✓</span>}
          </button>
        ))}
        <button className="ss-chip add" onClick={() => onRows([...rows, { kg: rows.at(-1)?.kg ?? "0", reps: rows.at(-1)?.reps ?? "8", done: false }])} aria-label="Dodaj serię">
          + seria
        </button>
      </div>

      {r && at !== null ? (
        <div className="ss-entry">
          <div className="ss-entry-label">
            {fixing ? "Poprawka serii" : "Seria"} <b className="num">{at + 1}</b> z {rows.length}
          </div>
          <div className="ss-fields">
            <Stepper id={`sm-kg-${item.id}-${at}`} label="Ciężar" unit="kg" value={r.kg} mode="decimal" step={KG_STEP} onChange={(kg) => set({ kg })} />
            <Stepper id={`sm-reps-${item.id}-${at}`} label="Powtórzenia" unit="powt." value={r.reps} mode="numeric" step={1} onChange={(reps) => set({ reps })} />
          </div>
          <div className="ss-entry-actions">
            {fixing && (
              <button className="btn ghost" onClick={() => (onRows(rows.map((x, i) => (i === at ? { ...x, done: false } : x))), onEdit(null))}>
                Cofnij zapis
              </button>
            )}
            <button className="btn ss-save" aria-label={`Zapisz serię ${at + 1}`} onClick={save}>
              {fixing ? "Zapisz poprawkę" : `Zapisz serię ${at + 1}`}
              <span className="num">
                {r.kg || 0} kg × {r.reps || 0}
              </span>
            </button>
          </div>
        </div>
      ) : (
        <p className="ss-all-done">Wszystkie serie zapisane ✓</p>
      )}
    </section>
  );
}

/** Duże pole z podpisem, jednostką i przyciskami ±. Dotknięcie liczby pozwala ją wpisać. */
function Stepper({ id, label, unit, value, mode, step, onChange }: { id: string; label: string; unit: string; value: string; mode: "decimal" | "numeric"; step: number; onChange: (v: string) => void }) {
  const fmt = (n: number) => (mode === "decimal" ? fmtKg(Math.max(0, n)) : String(Math.max(0, Math.round(n))));
  const stepLabel = mode === "decimal" ? fmtKg(step) : String(step);
  return (
    <div className="ss-stepper">
      <label htmlFor={id}>{label}</label>
      <div className="ss-value">
        <input id={id} inputMode={mode} autoComplete="off" value={value} onFocus={(e) => e.currentTarget.select()} onChange={(e) => onChange(e.target.value)} />
        <span>{unit}</span>
      </div>
      <div className="ss-pm">
        <button type="button" aria-label={`${label}: mniej o ${stepLabel}`} onClick={() => onChange(fmt(num(value) - step))}>
          −{stepLabel}
        </button>
        <button type="button" aria-label={`${label}: więcej o ${stepLabel}`} onClick={() => onChange(fmt(num(value) + step))}>
          +{stepLabel}
        </button>
      </div>
    </div>
  );
}

function LastResult({ item, logs }: { item: PlanItem; logs: WorkoutLog[] }) {
  const last = logs.find((l) => l.sets.some((x) => x.exerciseId === item.exerciseId));
  const sg = suggestSet(item, logs, 1);
  if (!last)
    return (
      <p className="ss-last">
        Pierwszy raz to ćwiczenie{item.targetKg != null ? ` · ciężar od trenera ${fmtKg(item.targetKg)} kg` : " – dobierz ciężar na pierwszej serii"}.
      </p>
    );
  const sets = last.sets.filter((x) => x.exerciseId === item.exerciseId).sort((a, b) => a.n - b.n);
  return (
    <p className="ss-last">
      Ostatnio, {new Date(last.startedAt).toLocaleDateString("pl-PL", { day: "numeric", month: "short" })}: <b className="num">{sets.map((x) => `${fmtKg(x.kg)}×${x.reps}`).join(" · ")}</b>
      {sg.fromTrainer && <span className="pill accent tiny">nowy ciężar {fmtKg(sg.kg)} kg</span>}
    </p>
  );
}
