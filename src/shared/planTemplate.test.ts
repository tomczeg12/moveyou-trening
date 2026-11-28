import { describe, expect, it } from "vitest";
import { buildPlanTemplate, TEMPLATE_WEEKS } from "./planTemplate";
import { buildProgram, parsePlanSheet, proposeMatches } from "./importPlan";
import { readXlsx } from "./xlsx";
import { seedExercises } from "./domain/seed";

describe("szablon Excela do importu planu", () => {
  it("pobrany plik wczytuje się z powrotem bez ostrzeżeń", async () => {
    const sheets = await readXlsx(await buildPlanTemplate());
    expect(sheets.map((s) => s.name)).toEqual(["Plan", "Instrukcja"]);
    const plan = parsePlanSheet(sheets[0]);
    expect(plan.warnings).toEqual([]);
    expect(plan.title).toBe("Imię klienta");
    expect(plan.weeks).toBe(TEMPLATE_WEEKS);
    expect(plan.trainings.map((t) => [t.name, t.items.length])).toEqual([
      ["Trening 1 · samodzielnie", 6],
      ["Trening 2 · z trenerem", 6],
    ]);
    const leg = plan.trainings[0].items.find((i) => i.name === "Leg press")!;
    expect(leg).toMatchObject({ sets: 3, reps: "8-12", restSec: 90, rir: "2-3", targetKg: 100 });
    expect(plan.trainings[1].items.find((i) => i.group === "A" && i.variantNo === 2)).toMatchObject({ reps: "8-10", perSide: true });
    // arkusz z instrukcją nie jest brany za plan
    expect(parsePlanSheet(sheets[1]).trainings).toEqual([]);
  });

  it("wszystkie przykładowe ćwiczenia są w bazie startowej", async () => {
    const plan = parsePlanSheet((await readXlsx(await buildPlanTemplate()))[0]);
    const rows = proposeMatches(plan, seedExercises);
    expect(rows.filter((r) => !r.exerciseId).map((r) => r.item.name)).toEqual([]);
    const { program, newExercises } = buildProgram(plan, rows, seedExercises, { name: "Test", weeks: plan.weeks });
    expect(newExercises).toEqual([]);
    expect(program.trainings.map((t) => t.mode)).toEqual(["self", "trainer"]);
  });
});
