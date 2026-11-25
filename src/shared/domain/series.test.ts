import { describe, expect, it } from "vitest";
import { toMs } from "./calendar";
import { isoWeekday, missingSeriesSessions, occurrenceId, seriesLabel } from "./series";
import type { SessionSeries } from "./types";

const sr: SessionSeries = { id: "ser", clientId: "tomek", weekday: 2, time: "18:00", durationMin: 60, kind: "1:1", status: "active", startDate: "2026-11-01", endDate: null, note: "", createdBy: "trainer", createdAt: 1, updatedAt: 1 };
const now = toMs("2026-11-25T12:00"); // środa

describe("stałe terminy", () => {
  it("dzień tygodnia i opis", () => {
    expect(isoWeekday("2026-11-24")).toBe(2);
    expect(isoWeekday("2026-11-29")).toBe(7);
    expect(seriesLabel(sr)).toBe("co wtorek, 18:00");
  });
  it("tworzy przyszłe wtorki na 10 tygodni, od razu potwierdzone", () => {
    const list = missingSeriesSessions([sr], [], now);
    expect(list.length).toBe(10);
    expect(list[0]).toMatchObject({ id: "ser-2026-12-01", start: "2026-12-01T18:00", status: "confirmed", seriesId: "ser", clientId: "tomek" });
    expect(list.every((s) => isoWeekday(s.start.slice(0, 10)) === 2)).toBe(true);
  });
  it("nie dubluje istniejących (także odwołanych) i nie tworzy przeszłych", () => {
    const cancelled = { ...missingSeriesSessions([sr], [], now)[0], status: "cancelled" as const };
    const list = missingSeriesSessions([sr], [cancelled], now);
    expect(list.map((s) => s.id)).not.toContain(occurrenceId("ser", "2026-12-01"));
    expect(missingSeriesSessions([{ ...sr, weekday: 3, time: "10:00" }], [], now)[0].start).toBe("2026-12-02T10:00");
  });
  it("koniec, prośba i para", () => {
    expect(missingSeriesSessions([{ ...sr, endDate: "2026-12-10" }], [], now).length).toBe(2);
    expect(missingSeriesSessions([{ ...sr, status: "requested" }], [], now)).toEqual([]);
    expect(missingSeriesSessions([{ ...sr, kind: "para", partnerIds: ["anna"] }], [], now)[0]).toMatchObject({ kind: "para", partnerIds: ["anna"] });
  });
});
