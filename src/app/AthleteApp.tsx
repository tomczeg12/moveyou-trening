import { isTrainer, saveRole } from "../shared/auth";
import { useDevice } from "../shared/device";
import { useNewVersion } from "../shared/update";
import { BACK_EVENT } from "../shared/nativeShell";
import { FeedbackButton } from "./Feedback";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { DEMO_KEY } from "../shared/local";
import { applyClientEdit, CONSENT_VERSION, type AthleteBackend, type AthleteData, type AthleteLoad } from "../shared/athlete";
import { ConsentScreen } from "./Consent";
import type { Intake } from "../shared/domain/intake";
import { currentWeek, itemsForWeek, uid } from "../shared/domain/plan";
import { isLive, liveSets, mergeSets, sameSets, type LiveWorkout } from "../shared/domain/live";
import { liveEnd, liveGet, livePut } from "../shared/live";
import type { InvoiceData, PayMethod } from "../shared/domain/types";
import type { Exercise, PlanItem, Training, WorkoutLog } from "../shared/domain/types";
import { audioInit, keepAwake, loadLocal, releaseAwake, saveLocal, type ActiveWorkout, type LocalState } from "./util";
import { Home } from "./Home";
import { Workout } from "./Workout";
import { RestOverlay } from "./Rest";
import { Finish } from "./Finish";
import { Stats } from "./Stats";
import { History } from "./History";
import { LogEditor } from "./LogEditor";
import { Sessions } from "./Sessions";
import { AccountButton } from "./Account";

export type View = "home" | "workout" | "finish" | "stats" | "history" | "sessions";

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
  /** Trening na żywo: trener prowadzi trening tego podopiecznego (można dołączyć) / trener dołączył do trwającego. */
  liveOffer: LiveWorkout | null;
  joinLive(): void;
  liveTrainer: boolean;
  /** Komunikat po treningu zakończonym przez trenera. */
  liveNote: string;
  clearLiveNote(): void;
  /** Otwiera edycję zakończonego treningu. */
  editLog(id: string): void;
  saveEdit(log: WorkoutLog): void;
  deleteLog(id: string): void;
  requestSession(start: string, durationMin: number, note: string): Promise<void>;
  cancelSession(id: string, both?: boolean): Promise<void>;
  requestSeries(weekday: number, time: string, durationMin: number, note: string): Promise<void>;
  endSeries(id: string): Promise<void>;
  joinWaitlist(start: string, durationMin: number): Promise<void>;
  leaveWaitlist(id: string): Promise<void>;
  requestPackage(offerId: string, method: PayMethod, invoice?: InvoiceData): Promise<void>;
  cancelPackageRequest(id: string): Promise<void>;
  chooseProfile(id: string): Promise<void>;
  submitIntake(intake: Intake): Promise<void>;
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
  const [editing, setEditing] = useState<string | null>(null);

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
    const { queue, edits, deletes } = localRef.current;
    if (!queue.length && !edits.length && !deletes.length) return refresh();
    setSync("busy");
    let failed = false;
    const run = async (fn: () => Promise<void>, done: () => void) => {
      if (failed) return;
      try {
        await fn();
        done();
      } catch {
        failed = true;
      }
    };
    for (const log of queue) await run(() => backend.insertLog(log), () => update((s) => ({ ...s, queue: s.queue.filter((q) => q.id !== log.id) })));
    for (const log of edits) await run(() => backend.updateLog(log), () => update((s) => ({ ...s, edits: s.edits.filter((q) => q.id !== log.id || q !== log) })));
    for (const id of deletes) await run(() => backend.deleteLog(id), () => update((s) => ({ ...s, deletes: s.deletes.filter((d) => d !== id) })));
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
    // tryb demo: zmiany z panelu trenera w drugiej karcie widać od razu
    const storage = (e: StorageEvent) => e.key === DEMO_KEY && void refresh();
    window.addEventListener("storage", storage);
    return () => {
      window.removeEventListener("online", online);
      window.removeEventListener("storage", storage);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [flush, demoSwitch, refresh]);

  useEffect(() => {
    if (local.active) void keepAwake();
  }, [local.active]);

  const data = load?.kind === "ok" ? load.data : null;

  // ---------- trening na żywo (z trenerem w panelu) ----------
  const clientId = data?.client.id;
  const programId = data?.program?.id;
  const [liveOffer, setLiveOffer] = useState<LiveWorkout | null>(null);
  const [liveTrainer, setLiveTrainer] = useState(false);
  const [liveNote, setLiveNote] = useState("");
  const pushed = useRef("");
  /** Stan z serwera: trener zakończył trening, dołączamy do treningu trenera albo dopisujemy jego serie. */
  const applyLive = useCallback(
    (w: LiveWorkout) => {
      const a = localRef.current.active;
      if (!a) return;
      if (w.finished) {
        if (w.logId === a.id && w.finished.by === "trainer" && w.finished.saved) {
          update((s) => ({ ...s, active: null, rest: null }));
          releaseAwake();
          setLiveTrainer(false);
          setLiveNote("Trener zakończył i zapisał ten trening. Znajdziesz go w Historii.");
          setView("home");
          void refresh();
        }
        return;
      }
      setLiveTrainer(!!w.trainerJoinedAt || w.startedBy === "trainer");
      update((s) => {
        const cur = s.active;
        if (!cur) return s;
        if (w.logId !== cur.id)
          // trening zaczął wcześniej trener: dołączamy do niego (jego plan, tydzień i serie)
          return { ...s, active: { ...cur, id: w.logId, programId: w.programId || cur.programId, trainingId: w.trainingId, week: w.week, startedAt: w.startedAt, sets: liveSets(mergeSets(cur.sets, w.sets)) } };
        const sets = liveSets(mergeSets(cur.sets, w.sets));
        if (sameSets(sets, cur.sets) && cur.trainingId === w.trainingId && cur.week === w.week) return s;
        return { ...s, active: { ...cur, trainingId: w.trainingId, week: w.week, sets } };
      });
    },
    [update, refresh],
  );
  // wysyłka po każdej serii
  useEffect(() => {
    const a = local.active;
    if (!a || !clientId) return;
    const payload = JSON.stringify([a.id, a.trainingId, a.week, a.sets]);
    if (payload === pushed.current) return;
    const t = setTimeout(() => {
      pushed.current = payload;
      void livePut(clientId, { logId: a.id, programId: a.programId, trainingId: a.trainingId, week: a.week, startedAt: a.startedAt, sets: a.sets }, "client").then((w) => w && applyLive(w));
    }, 250);
    return () => clearTimeout(t);
  }, [local.active, clientId, applyLive]);
  // odczyt co 4 s w trakcie treningu, co 15 s na ekranie głównym (czy trener nie zaczął)
  const activeId = local.active?.id ?? null;
  useEffect(() => {
    if (!clientId) return;
    let stop = false;
    const tick = async () => {
      const w = await liveGet(clientId);
      if (stop) return;
      if (localRef.current.active) {
        setLiveOffer(null);
        if (w) applyLive(w);
      } else setLiveOffer(isLive(w) && w.startedBy === "trainer" && (!programId || w.programId === programId) ? w : null);
    };
    void tick();
    const t = setInterval(() => document.visibilityState === "visible" && void tick(), activeId ? 4000 : 15000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [clientId, programId, activeId, applyLive]);

  const logs = useMemo(() => {
    if (!data) return [];
    const byId = new Map<string, WorkoutLog>();
    for (const l of data.logs) byId.set(l.id, l);
    for (const l of local.queue) if (l.clientId === data.client.id && !byId.has(l.id)) byId.set(l.id, l);
    for (const e of local.edits) if (byId.has(e.id)) byId.set(e.id, applyClientEdit(e, byId.get(e.id)));
    for (const id of local.deletes) byId.delete(id);
    return [...byId.values()].filter((l) => l.endedAt).sort((a, b) => b.startedAt - a.startedAt);
  }, [data, local.queue, local.edits, local.deletes]);
  const pending = useMemo(() => new Set([...local.queue.map((q) => q.id), ...local.edits.map((q) => q.id)]), [local.queue, local.edits]);

  const go = useCallback((v: View) => {
    setView(v);
    window.scrollTo(0, 0);
  }, []);

  // przycisk Wstecz na Androidzie: zamknij poprawianie treningu, wróć do „Trening”, dopiero na nim zminimalizuj aplikację
  useEffect(() => {
    const onBack = (e: Event) => {
      if (editing) setEditing(null);
      else if (local.rest) {
        /* przerwa trwa: Wstecz jej nie przerywa, tylko zwija do paska */
        if (!local.rest.mini) update((s) => (s.rest ? { ...s, rest: { ...s.rest, mini: true } } : s));
      } else if (view !== "home") go("home");
      else return;
      e.preventDefault();
    };
    window.addEventListener(BACK_EVENT, onBack);
    return () => window.removeEventListener(BACK_EVENT, onBack);
  }, [editing, local.rest, view, go, update]);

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
        setLiveNote("");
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
          sets: liveSets(a.sets),
          reviewed: false,
          trainerComment: "",
          clientNote: note.trim() || undefined,
          source: "app",
        };
        update((s) => ({ ...s, active: null, rest: null, queue: [...s.queue.filter((q) => q.id !== log.id), log] }));
        void liveEnd(data.client.id, log.id, "client", true);
        setLiveTrainer(false);
        releaseAwake();
        setFinishId(log.id);
        go("finish");
        setTimeout(() => void flush(), 0);
      },
      discardWorkout() {
        if (local.active) void liveEnd(data.client.id, local.active.id, "client", false);
        setLiveTrainer(false);
        update((s) => ({ ...s, active: null, rest: null }));
        releaseAwake();
        go("home");
      },
      liveOffer,
      liveTrainer,
      liveNote,
      clearLiveNote: () => setLiveNote(""),
      joinLive() {
        const w = liveOffer;
        if (!w || !data.program) return;
        audioInit();
        const tr = data.program.trainings.find((t) => t.id === w.trainingId);
        const sets = liveSets(w.sets);
        const items = tr ? itemsForWeek(tr, w.week) : [];
        const first = items.findIndex((it) => sets.filter((x) => x.itemId === it.id).length < it.sets);
        const active: ActiveWorkout = { id: w.logId, programId: w.programId || data.program.id, trainingId: w.trainingId, week: w.week, startedAt: w.startedAt, exIdx: Math.max(0, first), sets, swaps: {} };
        update((s) => ({ ...s, active, rest: null }));
        setLiveOffer(null);
        setLiveTrainer(true);
        void keepAwake();
        go("workout");
      },
      editLog: (id) => setEditing(id),
      async requestSession(start, durationMin, note) {
        await backend.requestSession(start, durationMin, note);
        await refresh();
      },
      async cancelSession(id, both) {
        await backend.cancelSession(id, both);
        await refresh();
      },
      async requestSeries(weekday, time, durationMin, note) {
        await backend.requestSeries(weekday, time, durationMin, note);
        await refresh();
      },
      async endSeries(id) {
        await backend.endSeries(id);
        await refresh();
      },
      async joinWaitlist(start, durationMin) {
        await backend.joinWaitlist(start, durationMin);
        await refresh();
      },
      async leaveWaitlist(id) {
        await backend.leaveWaitlist(id);
        await refresh();
      },
      async requestPackage(offerId, method, invoice) {
        await backend.requestPackage(offerId, method, invoice);
        await refresh();
      },
      async cancelPackageRequest(id) {
        await backend.cancelPackageRequest(id);
        await refresh();
      },
      async chooseProfile(id) {
        await backend.chooseProfile?.(id);
        await refresh();
      },
      async submitIntake(intake) {
        await backend.submitIntake(intake);
        await refresh();
      },
      saveEdit(log) {
        const edited = { ...log, editedAt: Date.now() };
        // trening jeszcze niewysłany: poprawiamy go w kolejce, wysłany: osobna poprawka
        update((s) =>
          s.queue.some((q) => q.id === log.id)
            ? { ...s, queue: s.queue.map((q) => (q.id === log.id ? { ...edited, editedAt: undefined } : q)) }
            : { ...s, edits: [...s.edits.filter((e) => e.id !== log.id), edited] },
        );
        setEditing(null);
        setTimeout(() => void flush(), 0);
      },
      deleteLog(id) {
        update((s) =>
          s.queue.some((q) => q.id === id)
            ? { ...s, queue: s.queue.filter((q) => q.id !== id) }
            : { ...s, edits: s.edits.filter((e) => e.id !== id), deletes: [...s.deletes.filter((d) => d !== id), id] },
        );
        setEditing(null);
        if (finishId === id && view === "finish") go("home");
        setTimeout(() => void flush(), 0);
      },
    };
  }, [data, logs, pending, local, update, view, go, finishId, email, onSignOut, demoSwitch, demoClients, refresh, backend, flush, liveOffer, liveTrainer, liveNote]);

  if (error && !load)
    return (
      <Shell sync="offline">
        <div className="card empty" style={{ marginTop: 30 }}>
          <strong>Nie mogę wczytać planu</strong>
          <p className="muted">{error}</p>
          <button className="btn primary" onClick={() => void refresh()}>
            Spróbuj ponownie
          </button>
          <FeedbackButton label="Zgłoś ten problem" prefill={`błąd wczytywania: ${error}`} />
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
          <TrainerHint />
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
  // RODO: pierwsze wejście (albo nowa treść zgody) – najpierw zgoda, potem plan
  if (load.kind === "ok" && backend.giveConsent && load.data.consentVersion !== undefined && load.data.consentVersion !== CONSENT_VERSION)
    return (
      <Shell sync="ok">
        <ConsentScreen
          name={load.data.client.name}
          onAccept={async () => {
            await backend.giveConsent!(CONSENT_VERSION);
            await refresh();
          }}
          onDecline={onSignOut}
        />
      </Shell>
    );
  if (!ctx) return null;

  const waiting = local.queue.length + local.edits.length + local.deletes.length;
  const syncState = waiting ? (sync === "busy" ? "busy" : "offline") : sync;
  return (
    <Ctx.Provider value={ctx}>
      <Shell sync={syncState} queue={waiting} demo={backend.mode === "demo"} hideTabs={view === "workout"}>
        {view === "workout" && local.active ? <Workout /> : view === "finish" ? <Finish /> : view === "stats" ? <Stats /> : view === "history" ? <History /> : view === "sessions" ? <Sessions /> : <Home />}
      </Shell>
      {local.rest && <RestOverlay />}
      {editing && <LogEditor id={editing} onClose={() => setEditing(null)} />}
    </Ctx.Provider>
  );
}

/** Trener zalogowany w aplikacji podopiecznego (bez własnego planu): skrót do panelu. */
function TrainerHint() {
  const [trainer, setTrainer] = useState(false);
  useEffect(() => {
    void isTrainer()
      .then(setTrainer)
      .catch(() => undefined);
  }, []);
  if (!trainer) return null;
  return (
    <p className="muted" style={{ marginTop: 16 }}>
      To konto trenera.{" "}
      <a href="./panel/index.html" onClick={() => saveRole("trainer")}>
        Przejdź do panelu trenera →
      </a>
    </p>
  );
}

const TABS = [
  ["home", "Trening"],
  ["sessions", "Sesje"],
  ["stats", "Statystyki"],
  ["history", "Historia"],
] as const;

/**
 * Telefon: nagłówek u góry i zakładki na dole ekranu (pod kciukiem).
 * Komputer: zakładki w nagłówku, szersza strona, a ekran treningu wyśrodkowany.
 */
function Shell({ children, sync, queue = 0, demo, hideTabs }: { children: ReactNode; sync: "ok" | "busy" | "offline"; queue?: number; demo?: boolean; hideTabs?: boolean }) {
  const ctx = useContext(Ctx);
  const { layout } = useDevice();
  const wide = layout === "wide";
  const newVersion = useNewVersion();
  const label = demo ? "Tryb demo" : sync === "busy" ? "Wysyłam…" : queue ? `Czeka na wysłanie (${queue})` : "Zapisano";
  const current = (v: (typeof TABS)[number][0]) => (ctx?.view === v || (v === "home" && ctx?.view === "finish") ? "page" : "false");
  const view = ctx?.view ?? "home";
  return (
    <>
      <div className={`wrap v-${view} ${wide ? "wide" : ""}`}>
        {/* ekran treningu w telefonie: bez paska z logo (na górze jest pasek treningu) – chyba że jest stan wysyłki */}
        <header className="top" hidden={!!hideTabs && !wide && !demo && sync === "ok" && !queue}>
          <div className="brand">
            Move<b>you</b>
          </div>
          {wide && ctx && !hideTabs && (
            <nav className="topnav" aria-label="Sekcje">
              {TABS.map(([v, l]) => (
                <button key={v} aria-current={current(v)} onClick={() => ctx.go(v)}>
                  {l}
                </button>
              ))}
            </nav>
          )}
          <div className="top-right">
            {/* stan wysyłki tylko wtedy, gdy jest o czym mówić: wysyłanie albo treningi czekające na zasięg */}
            <div className={`sync ${demo ? "" : sync === "busy" ? "busy" : "err"}`} role="status" hidden={!demo && sync === "ok" && !queue}>
              <i />
              <span>{label}</span>
            </div>
            {ctx && !hideTabs && <AccountButton />}
          </div>
        </header>
        {newVersion && !hideTabs && (
          <div className="update-bar">
            <span>Jest nowa wersja aplikacji.</span>
            <button className="btn small primary" onClick={() => location.reload()}>
              Odśwież
            </button>
          </div>
        )}
        <main>{children}</main>
      </div>
      {ctx && !hideTabs && !wide && (
        <nav className="tabs" aria-label="Sekcje">
          <div>
            {TABS.map(([v, l]) => (
              <button key={v} aria-current={current(v)} onClick={() => ctx.go(v)}>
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
