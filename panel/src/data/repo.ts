import type { Client, Exercise, Id, Program, WorkoutLog } from "../domain/types";

export type Collection = "exercises" | "clients" | "programs" | "logs";

export interface Doc {
  id: Id;
}

export interface Snapshot {
  exercises: Exercise[];
  clients: Client[];
  programs: Program[];
  logs: WorkoutLog[];
}

/** Wspólny interfejs dla trybu demo (przeglądarka) i chmury (Supabase). */
export interface Repo {
  mode: "demo" | "cloud";
  loadAll(): Promise<Snapshot>;
  save<T extends Doc>(col: Collection, doc: T): Promise<void>;
  saveMany<T extends Doc>(col: Collection, docs: T[]): Promise<void>;
  remove(col: Collection, id: Id): Promise<void>;
}

export const emptySnapshot = (): Snapshot => ({ exercises: [], clients: [], programs: [], logs: [] });
