import type { Id, LoggedSet } from "./types";

/**
 * Trening na żywo: podopieczny (aplikacja) i trener (tryb sesji w panelu) prowadzą ten sam trening.
 * Stan w bazie (live_workouts) scala serie obu stron; ta sama logika działa w trybie demo (localStorage).
 */
export interface LiveWorkout {
  /** Id treningu, który zostanie zapisany (ten sam po obu stronach, więc nie powstaną dwa wpisy). */
  logId: Id;
  clientId: Id;
  programId: Id;
  trainingId: Id;
  week: number;
  startedAt: number;
  startedBy?: LiveBy;
  trainerJoinedAt?: number;
  sets: LoggedSet[];
  updatedAt: number;
  updatedBy: LiveBy;
  finished?: { by: LiveBy; at: number; logId: Id; saved: boolean };
}
export type LiveBy = "client" | "trainer";

const key = (s: Pick<LoggedSet, "itemId" | "n">) => `${s.itemId}#${s.n}`;

/** Unia serii po (itemId, n); przy tej samej serii nowsza zmiana („at”). Cofnięte serie zostają jako znacznik. */
export function mergeSets(a: LoggedSet[], b: LoggedSet[]): LoggedSet[] {
  const m = new Map<string, LoggedSet>();
  for (const s of [...a, ...b]) {
    const k = key(s);
    const cur = m.get(k);
    if (!cur || (s.at ?? 0) > (cur.at ?? 0)) m.set(k, s);
  }
  return [...m.values()].sort((x, y) => x.itemId.localeCompare(y.itemId) || x.n - y.n);
}

/** Serie do pokazania i zapisu (bez cofniętych). */
export const liveSets = (sets: LoggedSet[]) => sets.filter((s) => !s.removed);

/** Czy lista serii się zmieniła (żeby nie odświeżać widoku bez potrzeby). */
export const sameSets = (a: LoggedSet[], b: LoggedSet[]) => JSON.stringify(mergeSets(a, [])) === JSON.stringify(mergeSets(b, []));

/** Trening uważamy za „żywy”, dopóki nie jest zakończony i był zmieniany w ciągu 12 h. */
export const isLive = (w: LiveWorkout | null | undefined, now = Date.now()): w is LiveWorkout => !!w && !w.finished && now - w.updatedAt < 12 * 3600e3;
