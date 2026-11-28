import { createClient, type SupabaseClient, type SupportedStorage } from "@supabase/supabase-js";
import { Capacitor } from "@capacitor/core";
import type { Id } from "./domain/types";
import type { Collection, Doc, Repo, Snapshot } from "./repo";

const TABLE: Record<Collection, string> = {
  exercises: "exercises",
  clients: "clients",
  programs: "programs",
  logs: "workout_logs",
  sessions: "sessions",
  settings: "trainer_settings",
  packages: "packages",
  series: "session_series",
  waitlist: "waitlist",
};

export const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
/** Klucz publiczny projektu: nowy „publishable” (sb_publishable_…) albo starszy „anon”. Dane chronią reguły RLS. */
export const supabaseKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? import.meta.env.VITE_SUPABASE_ANON_KEY) as string | undefined;

/**
 * W aplikacji na telefon sesję trzymamy w natywnych Preferences: system potrafi wyczyścić localStorage aplikacji
 * przy braku miejsca, a wtedy podopieczny musiałby logować się od nowa.
 */
const nativeStorage: SupportedStorage = {
  async getItem(key) {
    const { Preferences } = await import("@capacitor/preferences");
    return (await Preferences.get({ key })).value;
  },
  async setItem(key, value) {
    const { Preferences } = await import("@capacitor/preferences");
    await Preferences.set({ key, value });
  },
  async removeItem(key) {
    const { Preferences } = await import("@capacitor/preferences");
    await Preferences.remove({ key });
  },
};

let client: SupabaseClient | null = null;
export function supabase(): SupabaseClient | null {
  if (!supabaseUrl || !supabaseKey) return null;
  const native = Capacitor.isNativePlatform();
  client ??= createClient(supabaseUrl, supabaseKey, {
    // aplikacja na telefon: PKCE – do aplikacji wraca jednorazowy kod, a nie tokeny, więc nikt ich nie przechwyci
    auth: { persistSession: true, detectSessionInUrl: !native, ...(native ? { storage: nativeStorage, flowType: "pkce" as const } : {}) },
  });
  return client;
}

/**
 * Tryb chmury. Każdy rekord to wiersz { id, trainer_id, client_id, data }.
 * Dostęp pilnują reguły RLS w bazie (supabase/migrations): trener widzi tylko swoje wiersze.
 */
export function createSupabaseRepo(sb: SupabaseClient): Repo {
  const row = (col: Collection, doc: Doc) => {
    const { appLinked: _skip, ownerId: _owner, ...data } = doc as Doc & { appLinked?: boolean; ownerId?: string };
    return {
      id: doc.id,
      client_id: col === "clients" ? doc.id : ((doc as unknown as { clientId?: string | null }).clientId ?? null),
      data,
      updated_at: new Date().toISOString(),
      // ćwiczenie z bazy studia (zapisuje je tylko właściciel; reguła w bazie)
      ...(col === "exercises" && (doc as unknown as { studio?: boolean }).studio ? { studio: true } : {}),
    };
  };

  async function list<T>(col: Collection): Promise<T[]> {
    const cols = col === "clients" ? "id, data, user_id" : col === "exercises" ? "id, data, studio" : col === "sessions" ? "id, data, trainer_id" : "id, data";
    const { data, error } = await sb.from(TABLE[col]).select(cols).limit(5000);
    if (error) throw new Error(`Nie udało się wczytać (${col}): ${error.message}`);
    return ((data ?? []) as unknown as { id: string; data: T; user_id?: string | null; studio?: boolean; trainer_id?: string }[]).map((r) =>
      col === "sessions"
        ? ({ ...r.data, id: r.id, ownerId: r.trainer_id } as T)
        : col === "clients"
        ? ({ ...r.data, id: r.id, appLinked: !!r.user_id } as T)
        : col === "exercises"
          ? ({ ...r.data, id: r.id, studio: !!r.studio } as T)
          : ({ ...r.data, id: r.id } as T),
    );
  }

  return {
    mode: "cloud",
    async loadAll(): Promise<Snapshot> {
      const [exercises, clients, programs, logs, sessions, settings, packages, series, waitlist] = await Promise.all([
        list<Snapshot["exercises"][number]>("exercises"),
        list<Snapshot["clients"][number]>("clients"),
        list<Snapshot["programs"][number]>("programs"),
        list<Snapshot["logs"][number]>("logs"),
        list<Snapshot["sessions"][number]>("sessions"),
        list<Snapshot["settings"][number]>("settings"),
        list<Snapshot["packages"][number]>("packages"),
        list<Snapshot["series"][number]>("series"),
        list<Snapshot["waitlist"][number]>("waitlist"),
      ]);
      return { exercises, clients, programs, logs, sessions, settings, packages, series, waitlist };
    },
    async save(col, doc) {
      const { error } = await sb.from(TABLE[col]).upsert(row(col, doc));
      if (error) throw new Error(`Nie udało się zapisać: ${error.message}`);
    },
    async saveMany(col, docs) {
      if (!docs.length) return;
      const { error } = await sb.from(TABLE[col]).upsert(docs.map((d) => row(col, d)));
      if (error) throw new Error(`Nie udało się zapisać: ${error.message}`);
    },
    async remove(col: Collection, id: Id) {
      const { error } = await sb.from(TABLE[col]).delete().eq("id", id);
      if (error) throw new Error(`Nie udało się usunąć: ${error.message}`);
    },
  };
}
