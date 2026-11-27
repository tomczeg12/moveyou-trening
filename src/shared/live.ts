import { supabase } from "./supabase";
import { mergeSets, type LiveBy, type LiveWorkout } from "./domain/live";

/**
 * Odczyt i zapis treningu na żywo. W chmurze: funkcje live_get / live_put / live_end (migracja 0027).
 * W trybie demo: localStorage tej przeglądarki (aplikacja i panel w dwóch kartach widzą ten sam stan).
 * Błąd sieci nie przerywa treningu: zwracamy null, a stan wyśle się przy następnej serii.
 */
const DEMO = "moveyou-live-demo";
type Store = Record<string, LiveWorkout>;
const read = (): Store => {
  try {
    return JSON.parse(localStorage.getItem(DEMO) ?? "{}") as Store;
  } catch {
    return {};
  }
};
const write = (s: Store) => {
  try {
    localStorage.setItem(DEMO, JSON.stringify(s));
  } catch {
    /* brak miejsca */
  }
};
const fresh = (w: LiveWorkout | undefined) => !!w && !w.finished && Date.now() - w.updatedAt < 12 * 3600e3;

export type LivePut = Pick<LiveWorkout, "logId" | "programId" | "trainingId" | "week" | "startedAt" | "sets">;

export async function liveGet(clientId: string): Promise<LiveWorkout | null> {
  const sb = supabase();
  if (!sb) {
    const w = read()[clientId];
    return w && Date.now() - w.updatedAt < 12 * 3600e3 ? w : null;
  }
  try {
    const { data, error } = await sb.rpc("live_get", { p_client: clientId });
    return error ? null : ((data as LiveWorkout | null) ?? null);
  } catch {
    return null;
  }
}

/** Zapis serii; zwraca stan po scaleniu (może to być trening zaczęty przez drugą stronę – wtedy do niego dołączamy). */
export async function livePut(clientId: string, w: LivePut, by: LiveBy): Promise<LiveWorkout | null> {
  const sb = supabase();
  if (!sb) {
    const all = read();
    const cur = all[clientId];
    const now = Date.now();
    let next: LiveWorkout;
    if (!cur || cur.logId !== w.logId) {
      if (fresh(cur)) return cur!;
      next = { ...w, clientId, startedBy: by, sets: mergeSets([], w.sets), updatedAt: now, updatedBy: by };
    } else if (cur.finished) return cur;
    else next = { ...cur, trainingId: w.trainingId, week: w.week, sets: mergeSets(cur.sets, w.sets), updatedAt: now, updatedBy: by, ...(by === "trainer" && !cur.trainerJoinedAt ? { trainerJoinedAt: now } : {}) };
    write({ ...all, [clientId]: next });
    return next;
  }
  try {
    const { data, error } = await sb.rpc("live_put", { p_client: clientId, p_data: w, p_by: by });
    return error ? null : (data as LiveWorkout);
  } catch {
    return null;
  }
}

export async function liveEnd(clientId: string, logId: string, by: LiveBy, saved = true): Promise<void> {
  const sb = supabase();
  if (!sb) {
    const all = read();
    const cur = all[clientId];
    if (cur && cur.logId === logId && !cur.finished) write({ ...all, [clientId]: { ...cur, finished: { by, at: Date.now(), logId, saved } } });
    return;
  }
  try {
    await sb.rpc("live_end", { p_client: clientId, p_log_id: logId, p_by: by, p_saved: saved });
  } catch {
    /* bez sieci: druga strona zobaczy koniec po 12 h */
  }
}
