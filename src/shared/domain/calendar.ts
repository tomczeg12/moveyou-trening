import type { Availability, Session } from "./types";

export const DAY_MS = 864e5;
export const WEEKDAYS = ["pon", "wt", "śr", "czw", "pt", "sob", "niedz"];

export const defaultAvailability = (): Availability => ({
  id: "availability",
  days: { "1": ["07:00", "21:00"], "2": ["07:00", "21:00"], "3": ["07:00", "21:00"], "4": ["07:00", "21:00"], "5": ["07:00", "21:00"], "6": ["08:00", "14:00"] },
  slotMin: 60,
  bookingDays: 14,
  minNoticeHours: 12,
  cancelHours: 24,
  selfBooking: true,
});

const pad = (n: number) => String(n).padStart(2, "0");

/** "2026-11-25T17:00" → znacznik czasu (czas lokalny urządzenia). */
export function toMs(local: string): number {
  const [d, t = "00:00"] = local.split("T");
  const [y, m, day] = d.split("-").map(Number);
  const [h, min] = t.split(":").map(Number);
  return new Date(y, m - 1, day, h, min).getTime();
}

export function toLocal(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const dateOf = (local: string) => local.slice(0, 10);
export const timeOf = (local: string) => local.slice(11, 16);
export const minutesOf = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};
export const hhmm = (min: number) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;

/**
 * Godzina wpisana ręcznie → „GG:MM” (zawsze 24 h, niezależnie od języka systemu) albo null.
 * Przyjmuje m.in. „7”, „07”, „730”, „0730”, „7:30”, „7.30”, „19,5” (→ 19:05), „7h”.
 */
export function parseTime(text: string): string | null {
  const t = text.trim().toLowerCase().replace(/\s+/g, "").replace(/h$/, "");
  let h: number;
  let m: number;
  const sep = /^(\d{1,2})[:.,h](\d{1,2})$/.exec(t);
  if (sep) {
    h = Number(sep[1]);
    m = Number(sep[2]);
  } else if (/^\d{1,2}$/.test(t)) {
    h = Number(t);
    m = 0;
  } else if (/^\d{3,4}$/.test(t)) {
    h = Number(t.slice(0, t.length - 2));
    m = Number(t.slice(-2));
  } else return null;
  if (h > 23 || m > 59) return null;
  return `${pad(h)}:${pad(m)}`;
}

/** Dzień tygodnia 1 (pon) … 7 (niedz). */
export function weekday(ms: number): 1 | 2 | 3 | 4 | 5 | 6 | 7 {
  return (((new Date(ms).getDay() + 6) % 7) + 1) as 1 | 2 | 3 | 4 | 5 | 6 | 7;
}

/** Początek tygodnia (poniedziałek 00:00) dla danej chwili. */
export function weekStart(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

export function addDays(ms: number, n: number): number {
  const d = new Date(ms);
  d.setDate(d.getDate() + n);
  return d.getTime();
}

/** Sesje, które zajmują czas (bez odwołanych). */
export const blocking = (s: Pick<Session, "status">) => s.status !== "cancelled";

export function overlaps(aStart: number, aMin: number, bStart: number, bMin: number): boolean {
  return aStart < bStart + bMin * 60e3 && bStart < aStart + aMin * 60e3;
}

export interface DaySlots {
  date: string;
  slots: string[];
  /** Godziny w czasie pracy, ale zajęte – można zapisać się na listę oczekujących. */
  taken: string[];
}

/**
 * Wolne terminy do rezerwacji: w godzinach pracy, co slotMin minut, nie wcześniej niż minNoticeHours od teraz,
 * bez nakładania się na istniejące sesje (prośby też blokują termin).
 */
export function freeSlots(av: Availability, busy: Pick<Session, "start" | "durationMin" | "status">[], now: number, durationMin = av.slotMin): DaySlots[] {
  const out: DaySlots[] = [];
  const taken = busy.filter(blocking).map((b) => ({ s: toMs(b.start), d: b.durationMin }));
  const earliest = now + av.minNoticeHours * 3600e3;
  const day0 = new Date(now);
  day0.setHours(0, 0, 0, 0);
  for (let i = 0; i < av.bookingDays; i++) {
    const dayMs = addDays(day0.getTime(), i);
    const win = av.days[String(weekday(dayMs)) as keyof Availability["days"]];
    if (!win) continue;
    const date = toLocal(dayMs).slice(0, 10);
    const slots: string[] = [];
    const busySlots: string[] = [];
    for (let m = minutesOf(win[0]); m + durationMin <= minutesOf(win[1]); m += av.slotMin) {
      const start = `${date}T${hhmm(m)}`;
      const ms = toMs(start);
      if (ms < earliest) continue;
      if (taken.some((t) => overlaps(ms, durationMin, t.s, t.d))) busySlots.push(start);
      else slots.push(start);
    }
    if (slots.length || busySlots.length) out.push({ date, slots, taken: busySlots });
  }
  return out;
}

/** Klient może odwołać sesję najpóźniej cancelHours przed początkiem. */
export function canCancel(s: Pick<Session, "start" | "status">, now: number, cancelHours: number): boolean {
  if (s.status === "cancelled" || s.status === "done" || s.status === "no-show") return false;
  if (s.status === "requested") return true;
  return toMs(s.start) - now >= cancelHours * 3600e3;
}

export function sessionsOn(sessions: Session[], date: string): Session[] {
  return sessions.filter((s) => dateOf(s.start) === date).sort((a, b) => a.start.localeCompare(b.start));
}

export function upcoming(sessions: Session[], now: number): Session[] {
  return sessions.filter((s) => toMs(s.start) + s.durationMin * 60e3 >= now && s.status !== "cancelled").sort((a, b) => a.start.localeCompare(b.start));
}

export const kindLabel = (k: Session["kind"]) => (k === "1:1" ? "Trening 1:1" : k === "para" ? "Trening w parze" : "Konsultacja");
export const statusLabel = (s: Session["status"]) =>
  ({ requested: "czeka na potwierdzenie", confirmed: "potwierdzona", done: "odbyta", cancelled: "odwołana", "no-show": "nieobecność" })[s];

export function fmtSessionDate(local: string): string {
  const ms = toMs(local);
  return `${new Date(ms).toLocaleDateString("pl-PL", { weekday: "short", day: "numeric", month: "short" })}, ${timeOf(local)}`;
}

/**
 * Układ nakładających się sesji w kolumnie dnia (jak w kalendarzu Google): sesje, które się nakładają,
 * stoją obok siebie. Zwraca dla każdej sesji numer kolumny i liczbę kolumn w jej grupie.
 */
export function eventLanes<T extends { id: string; start: string; durationMin: number }>(list: T[]): Map<string, { col: number; cols: number }> {
  const out = new Map<string, { col: number; cols: number }>();
  const mins = (x: T) => {
    const [h, m] = x.start.slice(11, 16).split(":").map(Number);
    return h * 60 + m;
  };
  const sorted = [...list].sort((a, b) => mins(a) - mins(b) || b.durationMin - a.durationMin);
  let group: { x: T; col: number }[] = [];
  let groupEnd = -1;
  const flush = () => {
    const cols = Math.max(1, ...group.map((g) => g.col + 1));
    for (const g of group) out.set(g.x.id, { col: g.col, cols });
    group = [];
  };
  for (const x of sorted) {
    const s = mins(x), e = s + Math.max(15, x.durationMin);
    if (group.length && s >= groupEnd) flush();
    // pierwsza kolumna, w której poprzednia sesja już się skończyła
    const ends: number[] = [];
    for (const g of group) ends[g.col] = Math.max(ends[g.col] ?? -1, mins(g.x) + Math.max(15, g.x.durationMin));
    let col = 0;
    while (ends[col] !== undefined && ends[col] > s) col++;
    group.push({ x, col });
    groupEnd = Math.max(groupEnd, e);
  }
  if (group.length) flush();
  return out;
}

/** Data ISO „RRRR-MM-DD” → polski zapis „DD.MM.RRRR” (pusty tekst dla pustej daty). */
export function fmtPlDate(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso ?? "");
  return m ? `${m[3]}.${m[2]}.${m[1]}` : "";
}

/**
 * Data wpisana ręcznie → ISO „RRRR-MM-DD” albo null. Zawsze dzień przed miesiącem (polski zapis), niezależnie od
 * języka systemu: „28.11.2026”, „28.11.26”, „28/11/2026”, „28-11-2026”, „28.11” (bieżący rok), „28112026”;
 * przyjmuje też zapis ISO „2026-11-28”. Sprawdza, czy taki dzień istnieje (np. 31.02 → null).
 */
export function parsePlDate(text: string, today = new Date()): string | null {
  const t = text.trim().replace(/\s+/g, "");
  let d: number;
  let m: number;
  let y: number;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  const pl = /^(\d{1,2})[./-](\d{1,2})(?:[./-](\d{2}|\d{4}))?\.?$/.exec(t);
  const digits = /^(\d{2})(\d{2})(\d{4})$/.exec(t);
  if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (pl) [d, m, y] = [Number(pl[1]), Number(pl[2]), pl[3] ? Number(pl[3]) : today.getFullYear()];
  else if (digits) [d, m, y] = [Number(digits[1]), Number(digits[2]), Number(digits[3])];
  else return null;
  if (y < 100) y += 2000;
  if (m < 1 || m > 12 || d < 1 || y < 1900 || y > 2200) return null;
  const check = new Date(Date.UTC(y, m - 1, d));
  if (check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}
