import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AthleteBackend, AthleteData, AthleteLoad } from "../shared/athlete";
import { currentWeek, itemsForWeek, uid } from "../shared/domain/plan";
import type { Exercise, PlanItem, Training, WorkoutLog } from "../shared/domain/types";
import { audioInit, keepAwake, loadLocal, releaseAwake, saveLocal, type ActiveWorkout, type LocalState } from "./util";
import { Home } from "./Home";
import { Workout } from "./Workout";
import { RestOverlay } from "./Rest";
import { Finish } from "./Finish";
import { Stats } from "./Stats";
import { History } from "./History";

export type View = "home" | "workout" | "finish" | "stats" | "history";

interface AppCtx {
  backend: AthleteBackend;
  data: AthleteData;
  /** Treningi z serwera + jeszcze niewysłane, od najnowszego. */
  logs: WorkoutLog[];
  pending: Set<string>;
  local: LocalState;
  update(fn: (s: LocalState) => LocalState): void;
  view: View;
  go(v: View): void;
  finishId: string | null;
  exercise(id: string): Exercise | undefined;
  training(id: string): Training | undefined;
  restFor(item: PlanItem): number;
  startWorkout(trainingId: string, week: number): void;
  finishWorkout(note: string): void;
  discardWorkout(): void;
  email: string | null;
  onSignOut?: () => void;
  switchDemoClient?: { options: { id: string; name: string }[]; pick(id: string): void };
}

const Ctx = createContext<AppCtx | null>(null);
export const useApp = () => {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp poza AthleteApp");
  return v;
};

export function AthleteApp({ backend, email, onSignOut, demoSwitch }: { backend: AthleteBackend; email: string | null; onSignOut?: () => void; demoSwitch?: { list(): Promise<{ id: string; name: string }[]>; pick(id: string): void } }) {
  const [load, setLoad] = useState<AthleteLoad | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [local, setLocal] = useState<LocalState>(loadLocal);
  const localRef = useRef(local);
  localRef.current = local;
  const [view, setView] = useState<View>(() => (loadLocal().active ? "workout" : "home"));
  const [finishId, setFinishId] = useState<string | null>(null);
  const [sync, setSync] = useState<"ok" | "busy" | "offline">("ok");
  const [demoClients, setDemoClients] = useState<{ id: string; name: string }[]>([]);

  const update = useCallback((fn: (s: LocalState) => LocalState) => {
    setLocal((s) => {
      const n = fn(s);
      saveLocal(n);
      return n;
    });
  }, []);

  const refresh = useCallback(async () => {
    try {
      const l = await backend.load();
      setLoad(l);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [backend]);

  const flush = useCallback(async () => {
    const queue = localRef.current.queue;
    if (!queue.length) return refresh();
    setSync("busy");
    let failed = false;
    for (const log of queue) {
      try {
        await backend.insertLog(log);
        update((s) => ({ ...s, queue: s.queue.filter((q) => q.id !== log.id) }));
      } catch {
        failed = true;
        break;
      }
    }
    setSync(failed ? "offline" : "ok");
    await refresh();
  }, [backend, refresh, update]);

  useEffect(() => {
    void flush();
    demoSwitch?.list().then(setDemoClients);
    const online = () => void flush();
    const visible = () => {
      if (document.visibilityState !== "visible") return;
      if (localRef.current.active) void keepAwake();
      else void flush();
    };
    window.addEventListener("online", online);
    document.addEventListener("visibilitychange", visible);
    return () => {
      window.removeEventListener("online", online);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [flush, demoSwitch]);

  useEffect(() => {
    if (local.active) void keepAwake();
  }, [local.active]);

  const data = load?.kind === "ok" ? load.data : null;

  const logs = useMemo(() => {
    if (!data) return [];
    const byId = new Map<string, WorkoutLog>();
    for (const l of data.logs) byId.set(l.id, l);
    for (const l of local.queue) if (l.clientId === data.client.id && !byId.has(l.id)) byId.set(l.id, l);
    return [...byId.values()].filter((l) => l.endedAt).sort((a, b) => b.startedAt - a.startedAt);
  }, [data, local.queue]);
  const pending = useMemo(() => new Set(local.queue.map((q) => q.id)), [local.queue]);

  const go = useCallback((v: View) => {
    setView(v);
    window.scrollTo(0, 0);
  }, []);

  const ctx = useMemo<AppCtx | null>(() => {
    if (!data) return null;
    const exMap = new Map(data.exercises.map((e) => [e.id, e]));
    return {
      backend,
      data,
      logs,
      pending,
      local,
      update,
      view,
      go,
      finishId,
      email,
      onSignOut,
      switchDemoClient:
        demoSwitch && demoClients.length > 1
          ? {
              options: demoClients,
              pick: (id) => {
                demoSwitch.pick(id);
                void refresh();
              },
            }
          : undefined,
      exercise: (id) => exMap.get(id),
      training: (id) => data.program?.trainings.find((t) => t.id === id),
      restFor: (item) => local.restOverride[item.id] ?? item.restSec,
      startWorkout(trainingId, week) {
        audioInit();
        if (!data.program) return;
        const active: ActiveWorkout = { id: uid(), programId: data.program.id, trainingId, week, startedAt: Date.now(), exIdx: 0, sets: [], swaps: {} };
        update((s) => ({ ...s, active, rest: null }));
        void keepAwake();
        go("workout");
      },
      finishWorkout(note) {
        const a = local.active;
        if (!a) return;
        const log: WorkoutLog = {
          id: a.id,
          clientId: data.client.id,
          programId: a.programId,
          trainingId: a.trainingId,
          week: a.week,
          startedAt: a.startedAt,
          endedAt: Date.now(),
          sets: a.sets,
          reviewed: false,
          trainerComment: "",
          clientNote: note.trim() || undefined,
          source: "app",
        };
        update((s) => ({ ...s, active: null, rest: null, queue: [...s.queue.filter((q) => q.id !== log.id), log] }));
        releaseAwake();
        setFinishId(log.id);
        go("finish");
        setTimeout(() => void flush(), 0);
      },
      discardWorkout() {
        update((s) => ({ ...s, active: null, rest: null }));
        releaseAwake();
        go("home");
      },
    };
  }, [data, logs, pending, local, update, view, go, finishId, email, onSignOut, demoSwitch, demoClients, refresh, backend, flush]);

  if (error && !load)
    return (
      <Shell sync="offline">
        <div className="card empty" style={{ marginTop: 30 }}>
          <strong>Nie mogę wczytać planu</strong>
          <p className="muted">{error}</p>
          <button className="btn primary" onClick={() => void refresh()}>
            Spróbuj ponownie
          </button>
        </div>
      </Shell>
    );
  if (!load) return <div className="boot">Ładuję plan…</div>;
  if (load.kind === "unlinked")
    return (
      <Shell sync="ok">
        <div className="card empty" style={{ marginTop: 30 }}>
          <strong>Konto czeka na trenera</strong>
          <p className="muted">
            Adres <b>{load.email}</b> nie jest jeszcze przypisany do żadnego profilu. Poproś trenera, żeby wpisał go w Twoich danych w panelu, a potem sprawdź ponownie.
          </p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
            <button className="btn primary" onClick={() => void refresh()}>
              Sprawdź ponownie
            </button>
            {onSignOut && (
              <button className="btn ghost" onClick={onSignOut}>
                Wyloguj
              </button>
            )}
          </div>
        </div>
      </Shell>
    );
  if (load.kind === "no-clients")
    return (
      <Shell sync="ok">
        <div className="card empty" style={{ marginTop: 30 }}>
          <strong>Brak klienta z planem</strong>
          <p className="muted">W trybie demo aplikacja pokazuje plan klienta z panelu trenera. Otwórz panel i przypisz komuś plan.</p>
          <a className="btn primary" href="./panel/index.html">
            Otwórz panel trenera
          </a>
        </div>
      </Shell>
    );
  if (!ctx) return null;

  const syncState = local.queue.length ? (sync === "busy" ? "busy" : "offline") : sync;
  return (
    <Ctx.Provider value={ctx}>
      <Shell sync={syncState} queue={local.queue.length} demo={backend.mode === "demo"} hideTabs={view === "workout"}>
        {view === "workout" && local.active ? <Workout /> : view === "finish" ? <Finish /> : view === "stats" ? <Stats /> : view === "history" ? <History /> : <Home />}
      </Shell>
      {local.rest && <RestOverlay />}
    </Ctx.Provider>
  );
}

function Shell({ children, sync, queue = 0, demo, hideTabs }: { children: ReactNode; sync: "ok" | "busy" | "offline"; queue?: number; demo?: boolean; hideTabs?: boolean }) {
  const ctx = useContext(Ctx);
  const label = demo ? "Tryb demo" : sync === "busy" ? "Wysyłam…" : queue ? `Czeka na wysłanie (${queue})` : "Zapisano";
  return (
    <>
      <div className="wrap">
        <header className="top">
          <div className="brand">
            Move<b>you</b>
          </div>
          <div className={`sync ${demo ? "" : sync === "ok" && !queue ? "ok" : sync === "busy" ? "busy" : "err"}`} role="status">
            <i />
            <span>{label}</span>
          </div>
        </header>
        <main>{children}</main>
      </div>
      {ctx && !hideTabs && (
        <nav className="tabs" aria-label="Sekcje">
          <div>
            {(
              [
                ["home", "Dziś"],
                ["stats", "Statystyki"],
                ["history", "Historia"],
              ] as const
            ).map(([v, l]) => (
              <button key={v} aria-current={ctx.view === v || (v === "home" && ctx.view === "finish") ? "page" : "false"} onClick={() => ctx.go(v)}>
                {l}
              </button>
            ))}
          </div>
        </nav>
      )}
    </>
  );
}

/** Pozycje treningu na dany tydzień (z uwzględnieniem rotacji A1/A2). */
export function weekItems(t: Training | undefined, week: number): PlanItem[] {
  return t ? itemsForWeek(t, Math.max(1, week)) : [];
}

export function planWeek(data: AthleteData): number {
  return data.program ? currentWeek(data.program) : 0;
}
