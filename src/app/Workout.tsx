import { useEffect, useMemo, useState } from "react";
import { itemLabel } from "../shared/domain/plan";
import type { Exercise, LoggedSet, PlanItem } from "../shared/domain/types";
import { useApp, weekItems } from "./AthleteApp";
import { audioInit, fmtDay, fmtKg, fmtT, parseNum } from "./util";
import { ClipPlayer } from "../shared/ClipPlayer";
import { prefetchClips } from "../shared/clips";

export function Workout() {
  const app = useApp();
  const { local, update, logs } = app;
  const a = local.active!;
  const training = app.training(a.trainingId);
  const list = weekItems(training, a.week);
  const idx = Math.min(a.exIdx, Math.max(0, list.length - 1));
  const item = list[idx];
  const exId = item ? (a.swaps[item.id] ?? item.exerciseId) : "";
  const ex = app.exercise(exId);
  const mine = useMemo(() => a.sets.filter((s) => s.itemId === item?.id).sort((x, y) => x.n - y.n), [a.sets, item?.id]);
  const [editing, setEditing] = useState<number | null>(null);
  const [extra, setExtra] = useState(false);
  const [ending, setEnding] = useState(false);
  const [note, setNote] = useState("");
  const [swapOpen, setSwapOpen] = useState(false);
  // pierwszy wolny numer serii (trener na żywo mógł zapisać np. serię 3 przed 2)
  const n = editing ?? (() => {
    let k = 1;
    while (mine.some((x) => x.n === k)) k++;
    return k;
  })();
  const allDone = !editing && !extra && item && mine.length >= item.sets;
  // filmy wszystkich ćwiczeń treningu pobierane od razu – na siłowni działają bez zasięgu
  const clipList = list.map((i) => app.exercise(a.swaps[i.id] ?? i.exerciseId)?.clipUrl).filter((u): u is string => !!u).join("|");
  useEffect(() => {
    if (clipList) void prefetchClips(clipList.split("|"));
  }, [clipList]);

  const count = (it: PlanItem) => a.sets.filter((s) => s.itemId === it.id).length;
  const remaining = list.reduce((s, it) => s + Math.max(0, it.sets - count(it)), 0);

  // poprzedni wynik tego ćwiczenia (z historii, bez bieżącego treningu)
  const last = useMemo(() => {
    const l = logs.find((x) => x.id !== a.id && x.sets.some((s) => s.exerciseId === exId));
    return l ? { log: l, sets: l.sets.filter((s) => s.exerciseId === exId).sort((x, y) => x.n - y.n) } : null;
  }, [logs, a.id, exId]);

  // Ciężar od trenera obowiązuje, gdy jest wyższy niż ostatnio wykonany (albo ćwiczenie robione pierwszy raz)
  // i klient nie zamienił ćwiczenia na inne.
  const lastMax = last ? Math.max(...last.sets.map((s) => s.kg)) : 0;
  const trainerKg = item && exId === item.exerciseId && item.targetKg != null && (!last || item.targetKg > lastMax) ? item.targetKg : null;

  const defaults = () => {
    if (editing) {
      const s = mine.find((x) => x.n === editing)!;
      return { kg: s.kg, reps: s.reps, rir: s.rir };
    }
    const prev = mine.at(-1);
    if (prev) return { kg: prev.kg, reps: prev.reps, rir: null };
    // nowy ciężar od trenera: zaczynamy od niego i od dołu zakresu powtórzeń
    if (trainerKg !== null) return { kg: trainerKg, reps: parseInt(item?.reps ?? "8", 10) || 8, rir: null };
    const ls = last?.sets.find((s) => s.n === n) ?? last?.sets.at(-1);
    if (ls) return { kg: ls.kg, reps: ls.reps, rir: null };
    return { kg: 0, reps: parseInt(item?.reps ?? "8", 10) || 8, rir: null };
  };
  const [form, setForm] = useState(defaults);
  const [kgText, setKgText] = useState(fmtKg(form.kg));
  const [repsText, setRepsText] = useState(String(form.reps));
  const key = `${item?.id}-${n}-${editing}-${exId}`;
  const [formKey, setFormKey] = useState(key);
  if (formKey !== key) {
    const d = defaults();
    setFormKey(key);
    setForm(d);
    setKgText(fmtKg(d.kg));
    setRepsText(String(d.reps));
  }

  useEffect(() => {
    const t = setInterval(() => setTick((x) => x + 1), 30000);
    return () => clearInterval(t);
  }, []);
  const [, setTick] = useState(0);

  if (!training || !item)
    return (
      <section>
        <div className="card empty">
          <strong>Ten trening zniknął z planu</strong>
          <p className="muted">Trener zmienił plan w trakcie. Zapisane serie możesz wysłać albo odrzucić.</p>
          <button className="btn primary" onClick={() => app.finishWorkout("")} disabled={!a.sets.length}>
            Zakończ i wyślij
          </button>
          <button className="btn ghost" onClick={app.discardWorkout}>
            Odrzuć
          </button>
        </div>
      </section>
    );

  const setActive = (patch: Partial<typeof a>) => update((s) => (s.active ? { ...s, active: { ...s.active, ...patch } } : s));
  const goto = (i: number) => {
    setEditing(null);
    setExtra(false);
    setActive({ exIdx: i });
    window.scrollTo(0, 0);
  };
  const rest = app.restFor(item);
  const hi = parseInt(item.reps.split("-")[1] ?? item.reps, 10);
  const lastAllTop = last && hi && last.sets.length >= item.sets && last.sets.every((s) => s.reps >= hi);

  function log() {
    audioInit();
    const kg = Math.max(0, Math.round(parseNum(kgText) * 100) / 100);
    const reps = Math.max(0, Math.round(parseNum(repsText)));
    if (!reps) return document.getElementById("in-reps")?.focus();
    if (editing) {
      setActive({ sets: a.sets.map((s) => (s.itemId === item.id && s.n === editing ? { ...s, kg, reps, rir: form.rir, at: Date.now() } : s)) });
      setEditing(null);
      return;
    }
    const set: LoggedSet = { itemId: item.id, exerciseId: exId, n, kg, reps, rir: form.rir, at: Date.now() };
    const sets = [...a.sets, set];
    setExtra(false);
    const cnt = (it: PlanItem) => sets.filter((s) => s.itemId === it.id).length;
    let nextIdx = idx;
    if (n >= item.sets) {
      const after = list.findIndex((it, i) => i > idx && cnt(it) < it.sets);
      const any = list.findIndex((it) => cnt(it) < it.sets);
      nextIdx = after >= 0 ? after : any;
      if (nextIdx < 0) {
        setActive({ sets });
        setEnding(true);
        window.scrollTo(0, 0);
        return;
      }
    }
    const nextItem = list[nextIdx];
    const nextN = cnt(nextItem) + 1;
    const nextEx = app.exercise(a.swaps[nextItem.id] ?? nextItem.exerciseId);
    update((s) => ({
      ...s,
      active: s.active ? { ...s.active, sets, exIdx: nextIdx } : s.active,
      rest: { endAt: Date.now() + rest * 1000, total: rest, next: `${itemLabel(nextItem)} · seria ${nextN}/${nextItem.sets}|${nextEx?.name ?? ""}` },
    }));
  }

  return (
    <>
      <div className="wtop">
        <button className="round" onClick={() => app.go("home")} aria-label="Wróć do startu (trening zostaje zapisany)">
          ‹
        </button>
        <div className="t">
          <b>{training.name.split("·")[0].trim()}</b>
          Tydzień {a.week} · <span className="num">{Math.round((Date.now() - a.startedAt) / 60000)} min</span>
        </div>
        <button className="btn ghost small" onClick={() => setEnding((x) => !x)}>
          Zakończ
        </button>
      </div>

      {app.liveTrainer && (
        <div className="live-pill" role="status">
          <i aria-hidden /> Na żywo z trenerem – serie zapisane przez trenera pojawiają się tutaj same
        </div>
      )}

      {ending && (
        <div className="confirm pop">
          <strong>{a.sets.length ? (remaining ? `Zostało ${remaining} serii. Kończymy?` : "Wszystko zrobione") : "Brak zapisanych serii"}</strong>
          {a.sets.length > 0 && (
            <label className="note-field">
              <span>Notatka dla trenera (opcjonalnie)</span>
              <textarea id="client-note" rows={2} value={note} placeholder="np. bolał bark przy wyciskaniu, leg press zajęty" onChange={(e) => setNote(e.target.value)} />
            </label>
          )}
          <div className="row">
            {a.sets.length > 0 && (
              <button className="btn primary small" onClick={() => app.finishWorkout(note)}>
                Zakończ i wyślij
              </button>
            )}
            <button className="btn ghost small" onClick={app.discardWorkout}>
              Odrzuć trening
            </button>
            {remaining > 0 && (
              <button className="btn ghost small" onClick={() => setEnding(false)}>
                Trenuję dalej
              </button>
            )}
          </div>
        </div>
      )}

      <div className="pills">
        {list.map((it, i) => {
          const c = count(it);
          return (
            <button key={it.id} className={c >= it.sets ? "done" : ""} aria-current={i === idx ? "step" : "false"} onClick={() => goto(i)}>
              {itemLabel(it)}
              <span className="bar">
                <i style={{ width: `${Math.min(100, (c / it.sets) * 100)}%` }} />
              </span>
            </button>
          );
        })}
      </div>

      <div className="extitle">
        <div className={`tag ${item.variant ? "" : "always"}`}>{itemLabel(item)}</div>
        <div>
          <h1>{ex?.name ?? "Ćwiczenie"}</h1>
          {exId !== item.exerciseId && <div className="swapped">Zamiast: {app.exercise(item.exerciseId)?.name}</div>}
        </div>
      </div>
      {/* film ruchu: krótka pętla bez dźwięku; stuknięcie powiększa */}
      {ex?.clipUrl && <ClipPlayer key={ex.clipUrl} url={ex.clipUrl} label={`Ruch: ${ex.name}`} className="clip-workout" />}
      <div className="chips">
        <span className="chip">
          <b>{item.sets}</b> serie
        </span>
        <span className="chip">
          <b>{item.reps}</b> powt.{ex?.unilateral ? " na stronę" : ""}
        </span>
        <span className="chip">
          zapas <b>{item.rir}</b> powt. (RIR)
        </span>
        {item.targetKg != null && exId === item.exerciseId && (
          <span className={`chip ${trainerKg !== null ? "chip-new" : ""}`}>
            {trainerKg !== null ? "nowy ciężar" : "ciężar od trenera"} <b className="num">{fmtKg(item.targetKg)} kg</b>
          </span>
        )}
        <span className="chip rest">
          przerwa
          <button aria-label="Krótsza przerwa" onClick={() => update((s) => ({ ...s, restOverride: { ...s.restOverride, [item.id]: Math.max(15, rest - 15) } }))}>
            −
          </button>
          <b className="num">{fmtT(rest)}</b>
          <button aria-label="Dłuższa przerwa" onClick={() => update((s) => ({ ...s, restOverride: { ...s.restOverride, [item.id]: Math.min(600, rest + 15) } }))}>
            +
          </button>
        </span>
      </div>
      {item.note && <p className="note" style={{ marginTop: 10 }}>Trener: {item.note}</p>}
      {ex?.cues && <p className="cues">{ex.cues}</p>}

      {allDone ? (
        <div className="card donebox pop">
          <strong>{itemLabel(item)} zrobione</strong>
          <p className="muted">{mine.map((s) => `${fmtKg(s.kg)}×${s.reps}`).join(" · ")}</p>
          <div className="row center">
            {list.some((it) => count(it) < it.sets) ? (
              <button className="btn primary" onClick={() => goto(list.findIndex((it, i) => i > idx && count(it) < it.sets) >= 0 ? list.findIndex((it, i) => i > idx && count(it) < it.sets) : list.findIndex((it) => count(it) < it.sets))}>
                Następne ćwiczenie
              </button>
            ) : (
              <button className="btn primary" onClick={() => setEnding(true)}>
                Zakończ trening
              </button>
            )}
            <button className="btn ghost" onClick={() => setExtra(true)}>
              Dodatkowa seria
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="setlabel">
            <div className="n">
              {editing ? "Poprawka · " : ""}Seria {n}
              <small>/{item.sets}</small>
            </div>
            <div className="setlinks">
              {ex?.videoUrl?.startsWith("https://") && (
                <a href={ex.videoUrl} target="_blank" rel="noopener">
                  Technika ↗
                </a>
              )}
              <button className="linkbtn" onClick={() => setSwapOpen(true)}>
                Zamień ćwiczenie
              </button>
            </div>
          </div>
          <div className="fields">
            <div className="field">
              <label htmlFor="in-kg">Ciężar kg</label>
              <input id="in-kg" className="num" inputMode="decimal" autoComplete="off" value={kgText} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setKgText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && log()} />
              <div className="st">
                <button onClick={() => setKgText(fmtKg(Math.max(0, parseNum(kgText) - 2.5)))}>−2,5</button>
                <button onClick={() => setKgText(fmtKg(parseNum(kgText) + 2.5))}>+2,5</button>
              </div>
            </div>
            <div className="field">
              <label htmlFor="in-reps">Powtórzenia</label>
              <input id="in-reps" className="num" inputMode="numeric" autoComplete="off" value={repsText} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setRepsText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && log()} />
              <div className="st">
                <button onClick={() => setRepsText(String(Math.max(0, Math.round(parseNum(repsText)) - 1)))}>−1</button>
                <button onClick={() => setRepsText(String(Math.round(parseNum(repsText)) + 1))}>+1</button>
              </div>
            </div>
          </div>
          <div className="rir" role="group" aria-label="Ile powtórzeń zostało w zapasie">
            <span>
              Ile zostało w zapasie? <span className="muted">(opcjonalnie)</span>
            </span>
            {[0, 1, 2, 3, 4].map((r) => (
              <button key={r} aria-pressed={form.rir === r} onClick={() => setForm((f) => ({ ...f, rir: f.rir === r ? null : r }))}>
                {r === 4 ? "4+" : r}
              </button>
            ))}
          </div>
          <button className="btn primary big block cta" onClick={log}>
            {editing ? "Zapisz poprawkę" : remaining - 1 > 0 || n < item.sets ? `Dalej · przerwa ${fmtT(rest)}` : "Ostatnia seria"}
          </button>
          {editing && (
            <button className="btn ghost block" style={{ marginTop: 8 }} onClick={() => setEditing(null)}>
              Anuluj poprawkę
            </button>
          )}
        </>
      )}

      {mine.length > 0 && (
        <div className="logged">
          {mine.map((s) => (
            <button key={s.n} className={editing === s.n ? "editing" : ""} onClick={() => setEditing(s.n)} aria-label={`Popraw serię ${s.n}`}>
              <small>Seria {s.n}</small>
              <b className="num">
                {fmtKg(s.kg)} × {s.reps}
              </b>
              {s.rir !== null && <span className="muted"> RIR {s.rir}</span>}
            </button>
          ))}
        </div>
      )}

      {last ? (
        <div className="lasttime">
          Ostatnio ({fmtDay(last.log.startedAt)}): <b className="num">{last.sets.map((s) => `${fmtKg(s.kg)}×${s.reps}`).join(" · ")}</b>
          {trainerKg !== null ? (
            <>
              <br />
              <b style={{ color: "var(--accent)" }}>Trener podniósł ciężar do {fmtKg(trainerKg)} kg.</b> Zacznij od dołu zakresu powtórzeń.
            </>
          ) : (
            lastAllTop && (
              <>
                <br />
                Ostatnio wszystkie serie na górze zakresu. <b style={{ color: "var(--accent)" }}>Czas dołożyć ciężaru.</b>
              </>
            )
          )}
        </div>
      ) : (
        <div className="lasttime">Pierwszy raz to ćwiczenie. Dobierz ciężar tak, żeby zostało {item.rir} powt. w zapasie.</div>
      )}

      <div className="wnav">
        <button onClick={() => goto(Math.max(0, idx - 1))} style={{ visibility: idx === 0 ? "hidden" : "visible" }}>
          ‹ Poprzednie
        </button>
        <button onClick={() => goto(Math.min(list.length - 1, idx + 1))} style={{ visibility: idx >= list.length - 1 ? "hidden" : "visible" }}>
          Pomiń ćwiczenie ›
        </button>
      </div>

      {swapOpen && (
        <SwapSheet
          planned={app.exercise(item.exerciseId)}
          current={exId}
          all={app.data.exercises}
          onPick={(id) => {
            const swaps = { ...a.swaps };
            if (id === item.exerciseId) delete swaps[item.id];
            else swaps[item.id] = id;
            setActive({ swaps });
            setSwapOpen(false);
          }}
          onClose={() => setSwapOpen(false)}
        />
      )}
    </>
  );
}

/** Zamienniki: ten sam wzorzec ruchu, a gdy brak – ta sama główna partia mięśniowa. */
function SwapSheet({ planned, current, all, onPick, onClose }: { planned?: Exercise; current: string; all: Exercise[]; onPick(id: string): void; onClose(): void }) {
  const [q, setQ] = useState("");
  if (!planned) return null;
  const samePattern = (e: Exercise) => !!planned.pattern && e.pattern === planned.pattern;
  const sameMuscle = (e: Exercise) => !!planned.muscles[0] && e.muscles[0] === planned.muscles[0];
  // najpierw ten sam wzorzec ruchu, potem ta sama główna partia
  const similar = all
    .filter((e) => e.id !== planned.id && (samePattern(e) || sameMuscle(e)))
    .sort((a, b) => Number(samePattern(b)) - Number(samePattern(a)) || a.name.localeCompare(b.name, "pl"));
  const query = q.trim().toLowerCase();
  const list = query ? all.filter((e) => e.id !== planned.id && [e.name, ...e.aliases].some((x) => x.toLowerCase().includes(query))).slice(0, 12) : similar;
  return (
    <div className="sheet-bg" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="sheet" role="dialog" aria-label="Zamień ćwiczenie">
        <div className="sheet-head">
          <strong>Zamień ćwiczenie</strong>
          <button className="round" onClick={onClose} aria-label="Zamknij">
            ×
          </button>
        </div>
        <p className="muted small">Trener zobaczy, co było zamiast „{planned.name}”.</p>
        <input id="swap-search" className="search" placeholder="Szukaj innego ćwiczenia" value={q} onChange={(e) => setQ(e.target.value)} />
        <ul className="swaplist">
          {current !== planned.id && (
            <li>
              <button onClick={() => onPick(planned.id)}>
                <b>Wróć do: {planned.name}</b>
                <span className="muted">ćwiczenie z planu</span>
              </button>
            </li>
          )}
          {list.map((e) => (
            <li key={e.id}>
              <button onClick={() => onPick(e.id)} aria-pressed={e.id === current}>
                <b>{e.name}</b>
                <span className="muted">{[e.equipment, e.muscles.slice(0, 2).join(", ")].filter(Boolean).join(" · ")}</span>
              </button>
            </li>
          ))}
          {!list.length && <li className="muted small">Brak podobnych ćwiczeń w bazie trenera. Wyszukaj po nazwie.</li>}
        </ul>
      </div>
    </div>
  );
}
