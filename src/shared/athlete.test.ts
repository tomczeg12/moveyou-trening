import { describe, expect, it } from "vitest";
import { applyClientEdit } from "./athlete";
import type { WorkoutLog } from "./domain/types";

const base: WorkoutLog = {
  id: "l1", clientId: "c1", programId: "p1", trainingId: "t1", week: 2, startedAt: 1, endedAt: 2,
  sets: [{ itemId: "i1", exerciseId: "e1", n: 1, kg: 40, reps: 8, rir: null }],
  reviewed: true, trainerComment: "Dobrze, +2,5 kg", source: "app",
};

describe("poprawka treningu przez podopiecznego", () => {
  it("zachowuje komentarz trenera i wraca do przejrzenia", () => {
    const edited = applyClientEdit({ ...base, trainerComment: "", sets: [{ ...base.sets[0], kg: 42.5 }] }, base);
    expect(edited.trainerComment).toBe("Dobrze, +2,5 kg");
    expect(edited.reviewed).toBe(false);
    expect(edited.sets[0].kg).toBe(42.5);
    expect(edited.editedAt).toBeGreaterThan(0);
  });
  it("nie pozwala przenieść treningu do innego klienta ani planu", () => {
    const edited = applyClientEdit({ ...base, clientId: "obcy", programId: "inny" }, base);
    expect(edited.clientId).toBe("c1");
    expect(edited.programId).toBe("p1");
  });
});
