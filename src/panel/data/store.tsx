import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Availability, Client, Exercise, Id, Package, Program, Session, SessionSeries, WorkoutLog } from "../../shared/domain/types";
import { futureSeriesSessions, missingSeriesSessions } from "../../shared/domain/series";
import { toLocal } from "../../shared/domain/calendar";
import { emptySnapshot, type Collection, type Doc, type Repo, type Snapshot } from "../../shared/repo";
import { DEMO_KEY } from "../../shared/local";

interface StoreValue extends Snapshot {
  repo: Repo;
  ready: boolean;
  loadError: string | null;
  saveExercise(e: Exercise): Promise<void>;
  removeExercise(id: Id): Promise<void>;
  saveClient(c: Client): Promise<void>;
  saveProgram(p: Program): Promise<void>;
  removeProgram(id: Id): Promise<void>;
  saveLog(l: WorkoutLog): Promise<void>;
  saveSession(s: Session): Promise<void>;
  removeSession(id: Id): Promise<void>;
  saveAvailability(a: Availability): Promise<void>;
  savePackage(p: Package): Promise<void>;
  removePackage(id: Id): Promise<void>;
  /** Stały termin: zapis (zmiana godziny przebudowuje przyszłe sesje) i zakończenie (przyszłe sesje znikają). */
  saveSeries(sr: SessionSeries): Promise<void>;
  endSeries(id: Id): Promise<void>;
  importStarter(exercises: Exercise[], programs: Program[]): Promise<void>;
  /**
   * Usunięcie klienta na stałe (RODO: prawo do usunięcia danych): profil, plany, treningi, sesje, pakiety,
   * stałe terminy i lista oczekujących. Z pakietów i sesji w parze klient znika jako druga osoba.
   */
  deleteClientForever(id: Id): Promise<void>;
  toast(text: string, kind?: "ok" | "error"): void;
  toasts: { id: number; text: string; kind: "ok" | "error" }[];
}

const Ctx = createContext<StoreValue | null>(null);

export function useStore(): StoreValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useStore poza StoreProvider");
  return v;
}

export function StoreProvider({ repo, children }: { repo: Repo; children: ReactNode }) {
  const [snap, setSnap] = useState<Snapshot>(emptySnapshot);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [toasts, setToasts] = useState<StoreValue["toasts"]>([]);
  const tid = useRef(0);

  const toast = useCallback((text: string, kind: "ok" | "error" = "ok") => {
    const id = ++tid.current;
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === "error" ? 6000 : 2600);
  }, []);

  useEffect(() => {
    let alive = true;
    const load = (first: boolean) =>
      repo
        .loadAll()
        .then((s) => alive && (setSnap(s), setReady(true), setLoadError(null)))
        .catch((e: Error) => alive && first && (setLoadError(e.message), setReady(true)));
    void load(true);
    // Nowe treningi zapisane przez podopiecznych: odśwież po powrocie do karty i co minutę.
    const onVisible = () => document.visibilityState === "visible" && void load(false);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    // tryb demo: zmiana danych w drugiej karcie (np. aplikacja klienta) od razu odświeża panel
    const onStorage = (e: StorageEvent) => e.key === DEMO_KEY && void load(false);
    window.addEventListener("storage", onStorage);
    const timer = setInterval(() => document.visibilityState === "visible" && void load(false), 60000);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("storage", onStorage);
      clearInterval(timer);
    };
  }, [repo]);

  const upsert = useCallback(
    async <T extends Doc>(col: Collection, doc: T) => {
      setSnap((s) => {
        const arr = s[col] as unknown as T[];
        const i = arr.findIndex((d) => d.id === doc.id);
        const next = i >= 0 ? arr.map((d) => (d.id === doc.id ? doc : d)) : [...arr, doc];
        return { ...s, [col]: next };
      });
      try {
        await repo.save(col, doc);
      } catch (e) {
        toast((e as Error).message, "error");
        throw e;
      }
    },
    [repo, toast],
  );

  const remove = useCallback(
    async (col: Collection, id: Id) => {
      setSnap((s) => ({ ...s, [col]: (s[col] as unknown as Doc[]).filter((d) => d.id !== id) }));
      try {
        await repo.remove(col, id);
      } catch (e) {
        toast((e as Error).message, "error");
      }
    },
    [repo, toast],
  );

  // Stałe terminy: brakujące sesje na kilka tygodni do przodu (id = seria + data, więc bez duplikatów
  // nawet przy dwóch otwartych panelach). Odwołane terminy zostają odwołane.
  const syncing = useRef(false);
  useEffect(() => {
    if (!ready || syncing.current || !snap.series.length) return;
    const missing = missingSeriesSessions(snap.series, snap.sessions, Date.now());
    if (!missing.length) return;
    syncing.current = true;
    setSnap((x) => ({ ...x, sessions: [...x.sessions.filter((o) => !missing.some((m) => m.id === o.id)), ...missing] }));
    repo
      .saveMany("sessions", missing)
      .catch((e: Error) => toast(`Nie udało się dodać sesji ze stałych terminów: ${e.message}`, "error"))
      .finally(() => (syncing.current = false));
  }, [ready, snap.series, snap.sessions, repo, toast]);

  const dropFuture = useCallback(
    async (seriesId: Id) => {
      const fut = futureSeriesSessions(seriesId, snap.sessions, Date.now());
      for (const f of fut) await remove("sessions", f.id);
    },
    [snap.sessions, remove],
  );

  const value = useMemo<StoreValue>(
    () => ({
      ...snap,
      repo,
      ready,
      loadError,
      toasts,
      toast,
      saveExercise: (e) => upsert("exercises", e),
      removeExercise: (id) => remove("exercises", id),
      saveClient: (c) => upsert("clients", c),
      saveProgram: (p) => upsert("programs", { ...p, updatedAt: Date.now() }),
      removeProgram: (id) => remove("programs", id),
      saveLog: (l) => upsert("logs", l),
      saveSession: (x) => upsert("sessions", { ...x, updatedAt: Date.now() }),
      removeSession: (id) => remove("sessions", id),
      saveAvailability: (a) => upsert("settings", a),
      savePackage: (p) => upsert("packages", p),
      removePackage: (id) => remove("packages", id),
      async saveSeries(sr) {
        const prev = snap.series.find((x) => x.id === sr.id);
        const changed =
          !!prev &&
          (prev.weekday !== sr.weekday || prev.time !== sr.time || prev.durationMin !== sr.durationMin || prev.kind !== sr.kind || prev.endDate !== sr.endDate || JSON.stringify(prev.partnerIds ?? []) !== JSON.stringify(sr.partnerIds ?? []) || prev.status !== sr.status);
        if (changed || sr.status !== "active") await dropFuture(sr.id);
        await upsert("series", { ...sr, updatedAt: Date.now() });
      },
      async endSeries(id) {
        const sr = snap.series.find((x) => x.id === id);
        if (!sr) return;
        await dropFuture(id);
        await upsert("series", { ...sr, status: "ended", endDate: toLocal(Date.now()).slice(0, 10), endedBy: "trainer", updatedAt: Date.now() });
      },
      async deleteClientForever(id) {
        const strip = <T extends { partnerIds?: Id[]; absentIds?: Id[]; lateCancelIds?: Id[] }>(x: T): T => ({
          ...x,
          partnerIds: (x.partnerIds ?? []).filter((p) => p !== id),
          ...(x.absentIds ? { absentIds: x.absentIds.filter((p) => p !== id) } : {}),
          ...(x.lateCancelIds ? { lateCancelIds: x.lateCancelIds.filter((p) => p !== id) } : {}),
        });
        const withPartner = <T extends { clientId?: Id | null; partnerIds?: Id[] }>(list: T[]) => list.filter((x) => x.clientId !== id && (x.partnerIds ?? []).includes(id));
        // najpierw pary u innych klientów (inaczej baza nie pozwoli wskazać nieistniejącej osoby)
        for (const x of withPartner(snap.packages)) await upsert("packages", strip(x));
        for (const x of withPartner(snap.sessions)) await upsert("sessions", strip(x));
        for (const x of withPartner(snap.series)) await upsert("series", strip(x));
        const own = <T extends { id: Id; clientId?: Id | null }>(list: T[]) => list.filter((x) => x.clientId === id).map((x) => x.id);
        const related: [Collection, Id[]][] = [
          ["programs", own(snap.programs)],
          ["logs", own(snap.logs)],
          ["sessions", own(snap.sessions)],
          ["packages", own(snap.packages)],
          ["series", own(snap.series)],
          ["waitlist", own(snap.waitlist)],
        ];
        // w chmurze resztę usuwa baza (powiązania „on delete cascade”), w trybie demo usuwamy po kolei
        if (repo.mode !== "cloud") for (const [col, ids] of related) for (const x of ids) await repo.remove(col, x);
        await repo.remove("clients", id);
        setSnap((s) => {
          const n = { ...s, clients: s.clients.filter((c) => c.id !== id) } as Snapshot;
          for (const [col, ids] of related) (n as unknown as Record<string, Doc[]>)[col] = (s[col] as unknown as Doc[]).filter((d) => !ids.includes(d.id));
          return n;
        });
      },
      async importStarter(exercises, programs) {
        await repo.saveMany("exercises", exercises);
        await repo.saveMany("programs", programs);
        setSnap((s) => ({ ...s, exercises: [...s.exercises, ...exercises], programs: [...s.programs, ...programs] }));
      },
    }),
    [snap, repo, ready, loadError, toasts, toast, upsert, remove, dropFuture],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
