import { describe, expect, it } from "vitest";
import { canCancel, defaultAvailability, fmtPlDate, freeSlots, parsePlDate, parseTime, toLocal, toMs, weekStart, weekday } from "./calendar";
import type { Session } from "./types";

// wtorek 24.11.2026, 10:00
const now = toMs("2026-11-24T10:00");
const s = (start: string, status: Session["status"] = "confirmed", durationMin = 60) => ({ start, status, durationMin });

describe("kalendarz", () => {
  it("dzień tygodnia, początek tygodnia, zapis czasu", () => {
    expect(weekday(now)).toBe(2);
    expect(toLocal(weekStart(now))).toBe("2026-11-23T00:00");
    expect(toLocal(toMs("2026-11-25T17:30"))).toBe("2026-11-25T17:30");
  });
  it("wolne terminy: 12 h wyprzedzenia, co godzinę w godzinach pracy, bez niedzieli", () => {
    const days = freeSlots(defaultAvailability(), [], now);
    expect(days[0].date).toBe("2026-11-25"); // dziś po 22:00 już nie ma godzin pracy
    expect(days[0].slots[0]).toBe("2026-11-25T07:00");
    expect(days[0].slots.at(-1)).toBe("2026-11-25T20:00"); // ostatnia godzina kończy się o 21:00
    const sat = days.find((d) => d.date === "2026-11-28")!;
    expect(sat.slots).toEqual(["08:00", "09:00", "10:00", "11:00", "12:00", "13:00"].map((h) => `2026-11-28T${h}`));
    expect(days.some((d) => d.date === "2026-11-29")).toBe(false);
    expect(days.length).toBeLessThanOrEqual(14);
  });
  it("zajęte terminy znikają, odwołane wracają, prośby też blokują", () => {
    const busy = [s("2026-11-25T17:00"), s("2026-11-25T18:30", "requested"), s("2026-11-25T09:00", "cancelled")];
    const day = freeSlots(defaultAvailability(), busy, now)[0].slots;
    expect(day).not.toContain("2026-11-25T17:00");
    expect(day).not.toContain("2026-11-25T18:00"); // nachodzi na 18:30
    expect(day).not.toContain("2026-11-25T19:00");
    expect(day).toContain("2026-11-25T09:00");
  });
  it("odwołanie najpóźniej 24 h przed, prośbę zawsze", () => {
    expect(canCancel(s("2026-11-25T11:00"), now, 24)).toBe(true);
    expect(canCancel(s("2026-11-25T09:00"), now, 24)).toBe(false);
    expect(canCancel(s("2026-11-24T12:00", "requested"), now, 24)).toBe(true);
    expect(canCancel(s("2026-11-20T12:00", "done"), now, 24)).toBe(false);
  });
});

describe("układ nakładających się sesji", () => {
  it("sesje o tej samej godzinie stoją obok siebie, osobne zajmują całą szerokość", async () => {
    const { eventLanes } = await import("./calendar");
    const s = (id: string, start: string, durationMin = 60) => ({ id, start: `2026-11-26T${start}`, durationMin });
    const l = eventLanes([s("a", "21:00"), s("b", "21:00"), s("c", "21:30", 30), s("d", "09:00")]);
    expect(l.get("d")).toEqual({ col: 0, cols: 1 });
    expect(l.get("a")!.cols).toBe(3);
    expect(new Set([l.get("a")!.col, l.get("b")!.col, l.get("c")!.col]).size).toBe(3);
    const k = eventLanes([s("x", "10:00"), s("y", "10:30"), s("z", "11:00")]);
    expect(k.get("z")!.col).toBe(0);
    expect(k.get("y")!.col).toBe(1);
  });
});

describe("godzina wpisana ręcznie (24 h)", () => {
  it("rozumie typowe zapisy", () => {
    for (const [inp, out] of [["7", "07:00"], ["07", "07:00"], ["730", "07:30"], ["0730", "07:30"], ["7:30", "07:30"], ["7.30", "07:30"], ["19,5", "19:05"], ["18h", "18:00"], [" 21:00 ", "21:00"], ["0", "00:00"], ["23:59", "23:59"]] as const)
      expect(parseTime(inp)).toBe(out);
  });
  it("odrzuca błędne", () => {
    for (const inp of ["", "24", "25:00", "7:60", "abc", "7:30 PM", "12345"]) expect(parseTime(inp)).toBeNull();
  });
});

describe("data w polskim zapisie", () => {
  const today = new Date(2026, 10, 28);
  it("rozumie typowe zapisy (dzień przed miesiącem)", () => {
    for (const [inp, out] of [["28.11.2026", "2026-11-28"], ["1.2.2027", "2027-02-01"], ["28.11.26", "2026-11-28"], ["28/11/2026", "2026-11-28"], ["28-11-2026", "2026-11-28"], ["5.12", "2026-12-05"], ["28112026", "2026-11-28"], ["2026-11-28", "2026-11-28"], ["29.02.2028", "2028-02-29"]] as const)
      expect(parsePlDate(inp, today)).toBe(out);
  });
  it("odrzuca nieistniejące i błędne", () => {
    for (const inp of ["", "31.02.2026", "29.02.2027", "13.13.2026", "0.5.2026", "jutro", "11/28/2026"]) expect(parsePlDate(inp, today)).toBeNull();
  });
  it("wyświetla ISO po polsku", () => {
    expect(fmtPlDate("2026-11-28")).toBe("28.11.2026");
    expect(fmtPlDate(null)).toBe("");
  });
});
