// MOVEYOU · synchronizacja kalendarza (Supabase Edge Function, Deno).
//   GET  ?t=<token>          – kalendarz iCal z sesjami (link do subskrypcji w Google / Apple / Outlook).
//   POST z tokenem trenera   – pobranie teraz jego kalendarza Google (przycisk „Synchronizuj teraz”).
//   POST bez logowania       – pobranie kalendarzy nieodświeżanych od 10 minut (harmonogram co 15 minut).
// Tokeny linków i adresy kalendarzy są w bazie; funkcja działa jako service_role tylko przez funkcje
// calendar_feed_events / calendars_to_sync / save_external_busy. Wywołanie nie przyjmuje adresów z zewnątrz,
// więc nie wymaga logowania (verify_jwt = false).
import ICAL from "npm:ical.js@2.2.1";
import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import { buildFeed, busyFromIcs, type FeedRow } from "./ics.ts";

const APP_URL = "https://trening.moveyou.pl";
const ALLOWED = /^(calendar\.google\.com|outlook\.office365\.com|outlook\.live\.com|p\d+-caldav\.icloud\.com)$/i;
const MAX_BYTES = 8 * 1024 * 1024;
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, apikey, content-type, x-client-info", "access-control-allow-methods": "GET, POST, OPTIONS" };
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...cors, "content-type": "application/json" } });

/** Pobranie kalendarza z limitem czasu i rozmiaru; tylko znane usługi kalendarzy (także po przekierowaniu). */
async function download(url: string): Promise<string> {
  const host = (u: string) => new URL(u).hostname;
  if (!url.startsWith("https://") || !ALLOWED.test(host(url))) throw new Error("Nieobsługiwany adres kalendarza");
  // tylko testy e2e: zamiast Google lokalny serwer z udawanym kalendarzem (w Supabase zmienna nie istnieje)
  const test = Deno.env.get("ICS_TEST_ORIGIN");
  if (test) url = url.replace(/^https:\/\/[^/]+/, test);
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 20000);
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { accept: "text/calendar, */*" }, redirect: "follow" });
    if (!test && !ALLOWED.test(host(res.url || url))) throw new Error("Kalendarz przekierował na nieznany adres");
    if (res.status === 404 || res.status === 401 || res.status === 403) throw new Error("Google nie udostępnia kalendarza pod tym adresem. Skopiuj ponownie adres prywatny w formacie iCal.");
    if (!res.ok) throw new Error(`Kalendarz odpowiedział błędem ${res.status}`);
    const reader = res.body!.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_BYTES) throw new Error("Kalendarz jest za duży (ponad 8 MB)");
      chunks.push(value);
    }
    const all = new Uint8Array(size);
    let at = 0;
    for (const c of chunks) {
      all.set(c, at);
      at += c.length;
    }
    const text = new TextDecoder().decode(all);
    if (!text.includes("BEGIN:VCALENDAR")) throw new Error("Pod tym adresem nie ma kalendarza iCal");
    return text;
  } catch (e) {
    if ((e as Error).name === "AbortError") throw new Error("Kalendarz nie odpowiedział w ciągu 20 sekund");
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const url = new URL(req.url);

  // ---------- link z sesjami ----------
  if (req.method === "GET") {
    const token = (url.searchParams.get("t") ?? "").replace(/\.ics$/, "");
    if (!/^[a-f0-9]{40,128}$/.test(token)) return new Response("Nieprawidłowy link", { status: 404, headers: cors });
    const { data, error } = await sb.rpc("calendar_feed_events", { p_token: token });
    if (error) return new Response("Błąd serwera", { status: 500, headers: cors });
    const rows = (data ?? []) as FeedRow[];
    // nieznany token i pusty kalendarz wyglądają tak samo (nie zdradzamy, czy link istniał)
    const scope = rows[0]?.scope ?? (url.searchParams.get("k") === "1" ? "client" : "trainer");
    const body = buildFeed(rows, { name: scope === "client" ? "MOVEYOU – moje treningi" : "MOVEYOU – sesje", appUrl: APP_URL });
    return new Response(body, {
      headers: { ...cors, "content-type": "text/calendar; charset=utf-8", "cache-control": "private, max-age=300", "content-disposition": 'inline; filename="moveyou.ics"' },
    });
  }
  if (req.method !== "POST") return json({ error: "Metoda nieobsługiwana" }, 405);

  // ---------- pobranie kalendarzy Google ----------
  let trainer: string | null = null;
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (jwt.split(".").length === 3) {
    const { data } = await sb.auth.getUser(jwt);
    // klucz publiczny (anon) to też JWT, ale bez użytkownika: wtedy zwykłe wywołanie z harmonogramu
    if (data?.user) trainer = data.user.id;
  }
  const { data: list, error } = await sb.rpc("calendars_to_sync", { p_trainer: trainer });
  if (error) return json({ error: error.message }, 500);
  const now = Date.now();
  const results: { events: number; error: string | null }[] = [];
  for (const c of (list ?? []) as { trainer_id: string; url: string }[]) {
    try {
      const text = await download(c.url);
      const busy = busyFromIcs(ICAL, text, now - 864e5, now + 120 * 864e5);
      const { error: e2 } = await sb.rpc("save_external_busy", { p_trainer: c.trainer_id, p_rows: busy, p_error: null });
      if (e2) throw new Error(e2.message);
      results.push({ events: busy.length, error: null });
    } catch (e) {
      const msg = (e as Error).message || "Nie udało się pobrać kalendarza";
      await sb.rpc("save_external_busy", { p_trainer: c.trainer_id, p_rows: null, p_error: msg });
      results.push({ events: 0, error: msg });
    }
  }
  if (trainer) return json(results[0] ?? { events: 0, error: "Najpierw podaj adres kalendarza Google" });
  return json({ calendars: results.length, failed: results.filter((r) => r.error).length });
});
