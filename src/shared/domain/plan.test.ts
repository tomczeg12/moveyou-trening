import { describe, expect, it } from "vitest";
import { alerts, assignTemplate, compliance, currentWeek, planEndsAt, DAY, e1rm, itemLabel, itemsForWeek, parseDate, personalRecords, prsInLog, readyToProgress, variantForWeek, withTargetKg, roundKg, defaultStep } from "./plan";
import { demoData, seedExercises, seedTemplate } from "./seed";
import type { Program, WorkoutLog } from "./types";

const now = parseDate("2026-11-24") + 12 * 3600e3;

describe("rotacja tygodni", () => {
  it("tygodnie nieparzyste to wariant 1, parzyste wariant 2", () => {
    expect([1, 2, 3, 12].map(variantForWeek)).toEqual([1, 2, 1, 2]);
  });
  it("tydzień 1 trening 1 = A1, B1, C1, D1, E1, F1", () => {
    const labels = itemsForWeek(seedTemplate.trainings[0], 1).map(itemLabel);
    expect(labels).toEqual(["A1", "B1", "C1", "D1", "E1", "F1"]);
  });
  it("tydzień 2 trening 1 = A2, B2, C1, D2, E1, F1", () => {
    const labels = itemsForWeek(seedTemplate.trainings[0], 2).map(itemLabel);
    expect(labels).toEqual(["A2", "B2", "C1", "D2", "E1", "F1"]);
  });
});

describe("szablon z arkusza trenera", () => {
  it("każda pozycja wskazuje istniejące ćwiczenie", () => {
    const ids = new Set(seedExercises.map((e) => e.id));
    for (const t of seedTemplate.trainings) for (const i of t.items) expect(ids.has(i.exerciseId)).toBe(true);
  });
  it("intensywność 8-9 z arkusza zamienia się na zapas 1-2 powtórzeń", () => {
    expect(seedTemplate.trainings[0].items[0].rir).toBe("1-2");
    expect(seedTemplate.trainings[0].items.find((i) => i.group === "C")!.rir).toBe("2-3");
  });
});

describe("tydzień planu klienta", () => {
  const plan: Program = { ...seedTemplate, kind: "client", clientId: "c", startDate: "2026-11-02" };
  it("liczy tydzień od daty startu", () => {
    expect(currentWeek(plan, parseDate("2026-11-02"))).toBe(1);
    expect(currentWeek(plan, parseDate("2026-11-09"))).toBe(2);
    expect(currentWeek(plan, now)).toBe(4);
  });
  it("start w środku tygodnia: kolejny tydzień zaczyna się w poniedziałek", () => {
    const wed: Program = { ...plan, startDate: "2026-11-25" }; // środa
    expect(currentWeek(wed, parseDate("2026-11-25") + 8 * 3600e3)).toBe(1);
    expect(currentWeek(wed, parseDate("2026-11-29") + 20 * 3600e3)).toBe(1); // niedziela
    expect(currentWeek(wed, parseDate("2026-11-30") + 6 * 3600e3)).toBe(2); // poniedziałek
    expect(currentWeek(wed, parseDate("2026-12-07"))).toBe(3);
    expect(currentWeek(wed, parseDate("2026-11-24"))).toBe(0); // dzień przed startem
    expect(new Date(planEndsAt(wed)!).toDateString()).toBe(new Date(2027, 1, 15).toDateString()); // pon. po 12 tyg. od 23.11
  });
  it("zmiana czasu (koniec marca) nie przesuwa tygodnia", () => {
    const spring: Program = { ...plan, startDate: "2027-03-24" };
    expect(currentWeek(spring, parseDate("2027-03-29") + 3600e3)).toBe(2);
  });
  it("0 przed startem i maksymalnie liczba tygodni", () => {
    expect(currentWeek(plan, parseDate("2026-11-01"))).toBe(0);
    expect(currentWeek(plan, parseDate("2027-06-01"))).toBe(12);
  });
  it("przypisanie szablonu tworzy niezależną kopię", () => {
    const p = assignTemplate(seedTemplate, "c1", "2026-11-24");
    expect(p.kind).toBe("client");
    expect(p.sourceId).toBe(seedTemplate.id);
    expect(p.trainings[0].items[0].id).not.toBe(seedTemplate.trainings[0].items[0].id);
    p.trainings[0].items[0].sets = 9;
    expect(seedTemplate.trainings[0].items[0].sets).toBe(3);
  });
});

describe("statystyki", () => {
  const demo = demoData(now);
  const plan = demo.programs[0];
  it("Epley: 100 kg × 10 ≈ 133 kg", () => {
    expect(Math.round(e1rm(100, 10))).toBe(133);
  });
  it("wykonanie planu: 5 treningów z 6 zaplanowanych do 3. tygodnia", () => {
    expect(currentWeek(plan, now)).toBe(3);
    expect(compliance(plan, demo.logs, now)).toBeCloseTo(5 / 6);
  });
  it("rekord: cięższy trening w 3. tygodniu bije wcześniejsze", () => {
    const last = demo.logs.at(-1)!;
    expect(prsInLog(last, demo.logs).length).toBeGreaterThan(0);
    expect(personalRecords(demo.logs).size).toBeGreaterThan(5);
  });
  it("progresja: wszystkie serie na górze zakresu", () => {
    const item = plan.trainings[0].items.find((i) => i.group === "C")!;
    const log: WorkoutLog = {
      id: "x", clientId: "demo-klient-tomek", programId: plan.id, trainingId: plan.trainings[0].id, week: 3,
      startedAt: now, endedAt: now, reviewed: false, trainerComment: "",
      sets: [1, 2, 3].map((n) => ({ itemId: item.id, exerciseId: item.exerciseId, n, kg: 130, reps: 12, rir: 1 })),
    };
    expect(readyToProgress(plan, [...demo.logs, log]).map((p) => p.item.id)).toContain(item.id);
  });
  it("progresja: po ustawieniu wyższego ciężaru podpowiedź znika, a wraca po górze zakresu na nowym ciężarze", () => {
    const item = plan.trainings[0].items.find((i) => i.group === "C")!;
    const mk = (id: string, at: number, kg: number, reps: number): WorkoutLog => ({
      id, clientId: "demo-klient-tomek", programId: plan.id, trainingId: plan.trainings[0].id, week: 3,
      startedAt: at, endedAt: at, reviewed: false, trainerComment: "",
      sets: [1, 2, 3].map((n) => ({ itemId: item.id, exerciseId: item.exerciseId, n, kg, reps, rir: 1 })),
    });
    const top = mk("a", now, 130, 12);
    const ready = readyToProgress(plan, [...demo.logs, top]).find((p) => p.item.id === item.id)!;
    expect(ready.lastKg).toBe(130);
    const raised = withTargetKg(plan, item.id, roundKg(ready.lastKg + defaultStep(seedExercises.find((e) => e.id === item.exerciseId))));
    expect(raised.trainings[0].items.find((i) => i.id === item.id)!.targetKg).toBe(135);
    expect(readyToProgress(raised, [...demo.logs, top]).some((p) => p.item.id === item.id)).toBe(false);
    const again = mk("b", now + DAY, 135, 12);
    expect(readyToProgress(raised, [...demo.logs, top, again]).some((p) => p.item.id === item.id)).toBe(true);
  });
  it("krok progresji: 5 kg dla leg pressu i RDL, 2,5 kg dla hantli", () => {
    const ex = (id: string) => seedExercises.find((e) => e.id === id);
    expect(defaultStep(ex("leg-press"))).toBe(5);
    expect(defaultStep(ex("rdl"))).toBe(5);
    expect(defaultStep(ex("wznosy-hantli-bokiem"))).toBe(2.5);
  });
  it("alert: klient bez treningu od 7+ dni", () => {
    const later = now + 10 * DAY;
    const a = alerts(demo.clients, demo.programs, demo.logs, later);
    expect(a.some((x) => x.kind === "inactive")).toBe(true);
    expect(alerts(demo.clients, demo.programs, demo.logs, now).some((x) => x.kind === "inactive")).toBe(false);
  });
});

describe("baza startowa w chmurze", () => {
  it("każdy trener dostaje własne id, a plan wskazuje jego ćwiczenia", async () => {
    const { starterFor } = await import("./seed");
    const a = starterFor("aaa111");
    const b = starterFor("bbb222");
    const ids = new Set(a.exercises.map((e) => e.id));
    expect(b.exercises.some((e) => ids.has(e.id))).toBe(false);
    expect(a.template.id).not.toBe(b.template.id);
    for (const t of a.template.trainings) for (const i of t.items) expect(ids.has(i.exerciseId)).toBe(true);
    expect(seedTemplate.trainings[0].items[0].exerciseId.endsWith("aaa111")).toBe(false);
  });
});

describe("zakres wykresu postępu", () => {
  it("liczy początek zakresu kalendarzowo i filtruje punkty", async () => {
    const { rangeStart, inRange } = await import("./plan");
    const now = new Date(2026, 10, 28, 15, 0).getTime();
    expect(new Date(rangeStart("1m", now)).toDateString()).toBe(new Date(2026, 9, 28).toDateString());
    expect(new Date(rangeStart("6m", now)).toDateString()).toBe(new Date(2026, 4, 28).toDateString());
    expect(new Date(rangeStart("1y", now)).toDateString()).toBe(new Date(2025, 10, 28).toDateString());
    expect(rangeStart("all", now)).toBe(0);
    const pts = [new Date(2025, 0, 1), new Date(2026, 6, 1), new Date(2026, 10, 20)].map((d) => ({ at: d.getTime() }));
    expect(inRange(pts, "1m", now)).toHaveLength(1);
    expect(inRange(pts, "6m", now)).toHaveLength(2);
    expect(inRange(pts, "all", now)).toHaveLength(3);
  });
});
