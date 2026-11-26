import { describe, expect, it } from "vitest";
import { HEALTH_QUESTIONS, emptyIntake, goalSummary, healthFlags, intakeMissing } from "./intake";

describe("wywiad z klientem", () => {
  it("pusty wywiad wskazuje, czego brakuje", () => {
    expect(intakeMissing(emptyIntake())).toEqual(["cel", "doświadczenie", "liczba treningów w tygodniu", "ankieta zdrowotna", "potwierdzenie"]);
  });
  it("kompletny wywiad można wysłać, a „tak” w ankiecie daje flagę dla trenera", () => {
    const health = Object.fromEntries(HEALTH_QUESTIONS.map((q) => [q.id, q.id === "joints"]));
    const i = { ...emptyIntake(), goals: ["Siła"], goalNote: "maraton w maju", experience: "lt1" as const, perWeek: "2" as const, health, confirmed: true };
    expect(intakeMissing(i)).toEqual([]);
    expect(healthFlags(i)).toHaveLength(1);
    expect(goalSummary(i)).toBe("Siła – maraton w maju");
  });
});
