import { addDaysISO } from "./packages";
import { toLocal, toMs } from "./calendar";
import type { Id, Session, SessionSeries } from "./types";

const DAY_NAMES = ["poniedziałek", "wtorek", "środa", "czwartek", "piątek", "sobota", "niedziela"];
const DAY_EVERY = ["co poniedziałek", "co wtorek", "co środę", "co czwartek", "co piątek", "co sobotę", "co niedzielę"];

/** „co wtorek, 18:00” */
export const seriesLabel = (s: Pick<SessionSeries, "weekday" | "time">) => `${DAY_EVERY[s.weekday - 1] ?? "co tydzień"}, ${s.time}`;
export const weekdayName = (d: number) => DAY_NAMES[d - 1] ?? "";

/** Dzień tygodnia daty YYYY-MM-DD: 1 (pon) … 7 (niedz). */
export function isoWeekday(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return w === 0 ? 7 : w;
}

/** Id sesji ze stałego terminu: seria + data. Ten sam termin zawsze ma to samo id, więc nie powstają duplikaty. */
export const occurrenceId = (seriesId: Id, date: string) => `${seriesId}-${date}`;

/** Ile tygodni do przodu panel trzyma gotowe sesje ze stałych terminów. */
export const SERIES_WEEKS = 10;

export const seriesActive = (s: SessionSeries) => s.status === "active";

/**
 * Sesje do utworzenia ze stałych terminów: od dziś (albo daty startu) na weeks tygodni do przodu,
 * tylko przyszłe i tylko te, których jeszcze nie ma (także odwołane zostają odwołane).
 */
export function missingSeriesSessions(series: SessionSeries[], sessions: Session[], now: number, weeks = SERIES_WEEKS): Session[] {
  const have = new Set(sessions.map((s) => s.id));
  const today = toLocal(now).slice(0, 10);
  const out: Session[] = [];
  for (const sr of series.filter(seriesActive)) {
    let date = sr.startDate > today ? sr.startDate : today;
    // pierwszy dzień o właściwym dniu tygodnia
    date = addDaysISO(date, (sr.weekday - isoWeekday(date) + 7) % 7);
    const until = addDaysISO(today, weeks * 7);
    for (; date <= until; date = addDaysISO(date, 7)) {
      if (sr.endDate && date > sr.endDate) break;
      const id = occurrenceId(sr.id, date);
      const start = `${date}T${sr.time}`;
      if (have.has(id) || toMs(start) <= now) continue;
      out.push({
        id,
        clientId: sr.clientId,
        ...(sr.partnerIds?.length ? { partnerIds: [...sr.partnerIds] } : {}),
        start,
        durationMin: sr.durationMin,
        kind: sr.kind,
        status: "confirmed",
        note: sr.note,
        createdBy: "trainer",
        seriesId: sr.id,
        updatedAt: now,
      });
    }
  }
  return out;
}

/** Przyszłe, jeszcze nieodwołane sesje stałego terminu (do przebudowy po zmianie godziny albo zakończeniu). */
export const futureSeriesSessions = (seriesId: Id, sessions: Session[], now: number) =>
  sessions.filter((s) => s.seriesId === seriesId && (s.status === "confirmed" || s.status === "requested") && toMs(s.start) > now);
