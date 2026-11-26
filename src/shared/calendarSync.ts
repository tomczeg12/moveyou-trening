import { supabase, supabaseUrl } from "./supabase";

/**
 * Synchronizacja z kalendarzem Google (i każdym obsługującym iCal: Apple, Outlook).
 * MOVEYOU → Google: prywatny link z sesjami (subskrypcja). Google → MOVEYOU: adres prywatny iCal trenera,
 * pobierany co 15 minut przez funkcję „kalendarz” (supabase/functions/kalendarz).
 */
export type FeedScope = "trainer" | "client";

export interface ExternalBusy {
  id: number;
  start: string;
  durationMin: number;
  title: string;
  allDay: boolean;
}
export interface ExternalCalendar {
  url: string;
  lastSync: string | null;
  lastError: string | null;
  events: number;
}

export const calendarSyncAvailable = () => !!supabase() && !!supabaseUrl;

/** Adres linku (https) – do wklejenia w Google: Inne kalendarze → Z adresu URL. */
export const feedUrl = (token: string, scope: FeedScope) => `${supabaseUrl}/functions/v1/kalendarz?t=${token}${scope === "client" ? "&k=1" : ""}`;
/** Jedno kliknięcie: Google Calendar otwiera okno „Dodaj kalendarz” z tym adresem. */
export const googleAddUrl = (feed: string) => `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(feed.replace(/^https:/, "webcal:"))}`;
/** iPhone / Mac: kalendarz Apple otwiera subskrypcję po adresie webcal://. */
export const webcalUrl = (feed: string) => feed.replace(/^https?:/, "webcal:");

export async function getFeedToken(scope: FeedScope, reset = false): Promise<string> {
  const sb = supabase();
  if (!sb) throw new Error("Synchronizacja działa po połączeniu z chmurą");
  const { data, error } = await sb.rpc("my_calendar_feed", { p_scope: scope, p_reset: reset });
  if (error) throw new Error(error.message);
  return data as string;
}
export async function dropFeed(scope: FeedScope): Promise<void> {
  const { error } = (await supabase()?.rpc("drop_calendar_feed", { p_scope: scope })) ?? { error: null };
  if (error) throw new Error(error.message);
}

// ---------- kalendarz Google trenera ----------
export async function loadExternal(): Promise<{ cal: ExternalCalendar | null; busy: ExternalBusy[] }> {
  const sb = supabase();
  if (!sb) return { cal: null, busy: [] };
  const [c, b] = await Promise.all([
    sb.from("external_calendars").select("url, last_sync, last_error, events").limit(1),
    sb.from("external_busy").select("id, start, duration_min, title, all_day").order("start").limit(3000),
  ]);
  if (c.error) throw new Error(c.error.message);
  if (b.error) throw new Error(b.error.message);
  const row = (c.data ?? [])[0] as { url: string; last_sync: string | null; last_error: string | null; events: number } | undefined;
  return {
    cal: row ? { url: row.url, lastSync: row.last_sync, lastError: row.last_error, events: row.events } : null,
    busy: ((b.data ?? []) as { id: number; start: string; duration_min: number; title: string; all_day: boolean }[]).map((x) => ({ id: x.id, start: x.start, durationMin: x.duration_min, title: x.title, allDay: x.all_day })),
  };
}

export async function setExternalCalendar(url: string): Promise<void> {
  const { error } = (await supabase()?.rpc("set_external_calendar", { p_url: url })) ?? { error: null };
  if (error) throw new Error(error.message);
}
export async function removeExternalCalendar(): Promise<void> {
  const { error } = (await supabase()?.rpc("remove_external_calendar")) ?? { error: null };
  if (error) throw new Error(error.message);
}
/** Pobranie kalendarza Google teraz (zamiast czekać do 15 minut). */
export async function syncExternalNow(): Promise<{ events: number; error: string | null }> {
  const sb = supabase();
  if (!sb) throw new Error("Brak połączenia z chmurą");
  const { data, error } = await sb.functions.invoke("kalendarz", { body: { action: "sync" } });
  if (error) throw new Error("Nie udało się połączyć z serwerem synchronizacji. Spróbuj za chwilę.");
  return data as { events: number; error: string | null };
}
