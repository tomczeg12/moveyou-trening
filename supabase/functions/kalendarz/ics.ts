// MOVEYOU · kalendarz w formacie iCal (RFC 5545): budowa linku z sesjami i odczyt zajętych terminów z Google.
// Bez zależności (biblioteka ical.js przekazywana z zewnątrz), więc ten sam kod działa w funkcji Supabase (Deno)
// i w testach (Node, vitest).

export const TZ = "Europe/Warsaw";
/** UID sesji MOVEYOU w kalendarzu – po nim pomijamy nasze własne sesje, gdyby wróciły z kalendarza Google. */
export const UID_SUFFIX = "@trening.moveyou.pl";

export interface FeedRow {
  scope: "trainer" | "client";
  id: string;
  start: string; // YYYY-MM-DDTHH:mm, czas lokalny studia
  duration_min: number;
  status: string; // confirmed | requested | cancelled | done | no_show
  kind: string;
  note: string;
  updated_at: number;
  people: { name: string; absent: boolean }[];
  trainer_name: string | null;
  me_absent: boolean;
}

export interface Busy {
  start: string; // YYYY-MM-DDTHH:mm w czasie Europe/Warsaw
  durationMin: number;
  title: string;
  allDay: boolean;
}

// ---------- pomocnicze ----------
const pad = (n: number) => String(n).padStart(2, "0");
/** Tekst w iCal: \ ; , i nowe linie. */
export const icsText = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
/** Zawijanie linii do 75 bajtów (kolejne zaczynają się spacją), bez cięcia znaków UTF-8. */
export function fold(line: string): string {
  const enc = new TextEncoder();
  if (enc.encode(line).length <= 75) return line;
  const out: string[] = [];
  let cur = "";
  let len = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (len + b > (out.length ? 74 : 75)) {
      out.push(cur);
      cur = "";
      len = 0;
    }
    cur += ch;
    len += b;
  }
  out.push(cur);
  return out.join("\r\n ");
}
/** "2026-11-28T10:00" → "20261128T100000" */
const icsLocal = (s: string) => s.replace(/[-:]/g, "").slice(0, 13) + "00";
const icsUtc = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
/** Dodanie minut do czasu lokalnego (bez strefy): kalendarz sam rozstrzyga zmianę czasu. */
export function addMinutesLocal(start: string, min: number): string {
  const [d, t] = start.split("T");
  const [y, mo, da] = d.split("-").map(Number);
  const [h, mi] = t.split(":").map(Number);
  const x = new Date(Date.UTC(y, mo - 1, da, h, mi + min));
  return `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}T${pad(x.getUTCHours())}:${pad(x.getUTCMinutes())}`;
}

/** Czas UTC → czas lokalny w strefie (YYYY-MM-DDTHH:mm). */
export function localIn(ms: number, tz = TZ): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date(ms))
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}
/** Czas na zegarze w strefie → UTC (ms). */
export function utcOfWall(y: number, mo: number, d: number, h: number, mi: number, tz = TZ): number {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  let ms = guess;
  for (let i = 0; i < 3; i++) {
    const shown = localIn(ms, tz);
    const [sd, st] = shown.split("T");
    const [sy, smo, sda] = sd.split("-").map(Number);
    const [sh, smi] = st.split(":").map(Number);
    ms += guess - Date.UTC(sy, smo - 1, sda, sh, smi);
  }
  return ms;
}
const validTz = (tz: string) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

// ---------- MOVEYOU → kalendarz ----------
const VTIMEZONE = [
  "BEGIN:VTIMEZONE",
  "TZID:Europe/Warsaw",
  "X-LIC-LOCATION:Europe/Warsaw",
  "BEGIN:DAYLIGHT",
  "TZOFFSETFROM:+0100",
  "TZOFFSETTO:+0200",
  "TZNAME:CEST",
  "DTSTART:19700329T020000",
  "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU",
  "END:DAYLIGHT",
  "BEGIN:STANDARD",
  "TZOFFSETFROM:+0200",
  "TZOFFSETTO:+0100",
  "TZNAME:CET",
  "DTSTART:19701025T030000",
  "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU",
  "END:STANDARD",
  "END:VTIMEZONE",
];

const KIND: Record<string, string> = { "1:1": "trening", para: "trening w parze", konsultacja: "konsultacja", blokada: "blokada" };

/** Tytuł i opis jednej sesji. */
export function describe(r: FeedRow, appUrl: string): { summary: string; description: string; status: "CONFIRMED" | "TENTATIVE" | "CANCELLED" } {
  const cancelled = r.status === "cancelled" || r.me_absent;
  const status = cancelled ? "CANCELLED" : r.status === "requested" ? "TENTATIVE" : "CONFIRMED";
  const tag = r.status === "requested" ? " (prośba, do potwierdzenia)" : cancelled ? " (odwołana)" : "";
  if (r.scope === "trainer") {
    const present = r.people.filter((p) => !p.absent).map((p) => p.name);
    const absent = r.people.filter((p) => p.absent).map((p) => p.name);
    const who = r.people.length ? (present.length ? present : r.people.map((p) => p.name)).join(" + ") : "Blokada";
    const lines = [`MOVEYOU · ${KIND[r.kind] ?? "sesja"}`];
    if (absent.length && r.status !== "cancelled") lines.push(`Nie przyjdzie: ${absent.join(", ")}`);
    if (r.note) lines.push(`Notatka: ${r.note}`);
    lines.push(`${appUrl}/panel/#kalendarz`);
    return { summary: `${who}${absent.length && r.status !== "cancelled" && present.length ? ` (bez: ${absent.join(", ")})` : ""}${tag}`, description: lines.join("\n"), status };
  }
  const what = r.kind === "konsultacja" ? "Konsultacja" : r.kind === "para" ? "Trening w parze" : "Trening";
  return {
    summary: `${what} MOVEYOU${tag}`,
    description: [`${what} z: ${r.trainer_name ?? "trener"}`, r.me_absent ? "Zrezygnowałeś(-aś) z tej sesji." : "", `${appUrl}/#sesje`].filter(Boolean).join("\n"),
    status,
  };
}

/** Cały kalendarz: sesje trenera albo podopiecznego. */
export function buildFeed(rows: FeedRow[], opts: { name: string; appUrl: string; now?: number }): string {
  const now = opts.now ?? Date.now();
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//MOVEYOU//Trening//PL",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsText(opts.name)}`,
    `X-WR-TIMEZONE:${TZ}`,
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
    ...VTIMEZONE,
  ];
  for (const r of rows) {
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(r.start)) continue;
    const d = describe(r, opts.appUrl);
    const end = addMinutesLocal(r.start.slice(0, 16), Math.max(5, r.duration_min || 60));
    lines.push(
      "BEGIN:VEVENT",
      `UID:${icsText(r.id)}${r.scope === "client" ? "-k" : ""}${UID_SUFFIX}`,
      `DTSTAMP:${icsUtc(now)}`,
      ...(r.updated_at > 0 ? [`LAST-MODIFIED:${icsUtc(r.updated_at)}`, `SEQUENCE:${Math.floor(r.updated_at / 1000) % 2147483647}`] : []),
      `DTSTART;TZID=${TZ}:${icsLocal(r.start)}`,
      `DTEND;TZID=${TZ}:${icsLocal(end)}`,
      `SUMMARY:${icsText(d.summary)}`,
      `DESCRIPTION:${icsText(d.description)}`,
      `STATUS:${d.status}`,
      `TRANSP:${d.status === "CANCELLED" ? "TRANSPARENT" : "OPAQUE"}`,
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

// ---------- kalendarz Google → zajęte terminy ----------
/* eslint-disable @typescript-eslint/no-explicit-any */
type Ical = any;

/**
 * Zajęte terminy z pliku iCal w oknie [from, to]: wydarzenia powtarzające się (z wyjątkami i usuniętymi
 * powtórzeniami), całodniowe, w dowolnej strefie. Pomija wydarzenia „wolny” (TRANSP:TRANSPARENT, np. domyślnie
 * całodniowe w Google), odwołane i sesje MOVEYOU (UID z naszą domeną).
 */
export function busyFromIcs(ICAL: Ical, text: string, from: number, to: number, limit = 3000): Busy[] {
  const root = new ICAL.Component(ICAL.parse(text));
  for (const tz of root.getAllSubcomponents("vtimezone")) {
    try {
      ICAL.TimezoneService.register(tz);
    } catch {
      /* uszkodzona strefa: czasy liczymy z TZID przez Intl */
    }
  }
  const all = root.getAllSubcomponents("vevent") as any[];
  const byUid = new Map<string, { master: any | null; exceptions: any[] }>();
  for (const c of all) {
    const uid = String(c.getFirstPropertyValue("uid") ?? Math.random());
    const g = byUid.get(uid) ?? { master: null, exceptions: [] };
    if (c.hasProperty("recurrence-id")) g.exceptions.push(c);
    else g.master = c;
    byUid.set(uid, g);
  }

  const toMs = (t: any): { ms: number; allDay: boolean; date: string } => {
    const date = `${t.year}-${pad(t.month)}-${pad(t.day)}`;
    if (t.isDate) return { ms: utcOfWall(t.year, t.month, t.day, 0, 0), allDay: true, date };
    const zone = t.zone;
    if (zone && zone.tzid && zone.tzid !== "floating") {
      if (zone.tzid === "UTC" || zone.tzid === "Z" || zone.tzid === "GMT") return { ms: Date.UTC(t.year, t.month - 1, t.day, t.hour, t.minute, t.second), allDay: false, date };
      if (zone.component || zone.changes?.length) return { ms: t.toUnixTime() * 1000, allDay: false, date };
    }
    const tzid = typeof t.timezone === "string" && validTz(t.timezone) ? t.timezone : zone?.tzid && validTz(zone.tzid) ? zone.tzid : TZ;
    return { ms: utcOfWall(t.year, t.month, t.day, t.hour, t.minute, tzid), allDay: false, date };
  };

  const out: Busy[] = [];
  const push = (item: any, start: any, end: any) => {
    const comp = item.component ?? item;
    if (String(comp.getFirstPropertyValue("transp") ?? "").toUpperCase() === "TRANSPARENT") return;
    if (String(comp.getFirstPropertyValue("status") ?? "").toUpperCase() === "CANCELLED") return;
    const s = toMs(start);
    let e = end ? toMs(end) : null;
    if (!e || e.ms <= s.ms) e = { ms: s.ms + (s.allDay ? 864e5 : 0), allDay: s.allDay, date: s.date };
    if (e.ms <= from || s.ms >= to) return;
    const title = String(comp.getFirstPropertyValue("summary") ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
    if (s.allDay) {
      // całodniowe: każdy dzień osobno od 00:00 do 24:00 (dni liczone po dacie, bez stref)
      const days = Math.max(1, Math.round((e.ms - s.ms) / 864e5));
      for (let i = 0; i < days && out.length < limit; i++) {
        const day = addMinutesLocal(`${s.date}T00:00`, i * 1440);
        out.push({ start: day, durationMin: 1440, title, allDay: true });
      }
      return;
    }
    const durationMin = Math.min(1440 * 14, Math.max(1, Math.round((e.ms - s.ms) / 60000)));
    out.push({ start: localIn(s.ms), durationMin, title, allDay: false });
  };

  for (const [uid, g] of byUid) {
    if (out.length >= limit) break;
    if (uid.endsWith(UID_SUFFIX)) continue;
    if (!g.master) {
      // same wyjątki bez wydarzenia głównego: zwykłe pojedyncze wydarzenia
      for (const x of g.exceptions) {
        const ev = new ICAL.Event(x);
        push(ev, ev.startDate, ev.endDate);
      }
      continue;
    }
    const ev = new ICAL.Event(g.master, { exceptions: g.exceptions });
    if (!ev.startDate) continue;
    if (!ev.isRecurring()) {
      push(ev, ev.startDate, ev.endDate);
      continue;
    }
    const it = ev.iterator();
    for (let n = 0, next = it.next(); next && n < 20000 && out.length < limit; n++, next = it.next()) {
      const occ = ev.getOccurrenceDetails(next);
      if (toMs(occ.startDate).ms >= to) break;
      push(occ.item, occ.startDate, occ.endDate);
    }
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}
