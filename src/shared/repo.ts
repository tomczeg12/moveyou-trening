import type { Availability, Client, Exercise, Id, Package, Program, Session, SessionSeries, WaitEntry, WorkoutLog } from "./domain/types";

export type Collection = "exercises" | "clients" | "programs" | "logs" | "sessions" | "settings" | "packages" | "series" | "waitlist";

export interface Doc {
  id: Id;
}

export interface Snapshot {
  exercises: Exercise[];
  clients: Client[];
  programs: Program[];
  logs: WorkoutLog[];
  sessions: Session[];
  /** Ustawienia trenera; dziś jeden dokument: godziny pracy i zasady rezerwacji. */
  settings: Availability[];
  packages: Package[];
  /** Stałe terminy (cotygodniowe sesje). */
  series: SessionSeries[];
  /** Lista oczekujących na zajęte godziny. */
  waitlist: WaitEntry[];
}

/** Wspólny interfejs dla trybu demo (przeglądarka) i chmury (Supabase). */
export interface Repo {
  mode: "demo" | "cloud";
  loadAll(): Promise<Snapshot>;
  save<T extends Doc>(col: Collection, doc: T): Promise<void>;
  saveMany<T extends Doc>(col: Collection, docs: T[]): Promise<void>;
  remove(col: Collection, id: Id): Promise<void>;
}

export const emptySnapshot = (): Snapshot => ({ exercises: [], clients: [], programs: [], logs: [], sessions: [], settings: [], packages: [], series: [], waitlist: [] });
