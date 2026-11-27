import { describe, expect, it } from "vitest";
import { isLive, liveSets, mergeSets, type LiveWorkout } from "./live";
import type { LoggedSet } from "./types";

const set = (itemId: string, n: number, kg: number, at: number, removed = false): LoggedSet => ({ itemId, exerciseId: "ex", n, kg, reps: 10, rir: null, at, ...(removed ? { removed } : {}) });

describe("trening na żywo: scalanie serii", () => {
  it("serie obu stron razem, przy tej samej serii nowsza zmiana", () => {
    const app = [set("A1", 1, 40, 100), set("A1", 2, 40, 150)];
    const panel = [set("A1", 1, 42.5, 200), set("B1", 1, 20, 120)];
    const m = mergeSets(app, panel);
    expect(m.map((x) => `${x.itemId}/${x.n}/${x.kg}`)).toEqual(["A1/1/42.5", "A1/2/40", "B1/1/20"]);
  });
  it("cofnięta seria nie wraca ze starszej kopii i nie liczy się do treningu", () => {
    const m = mergeSets([set("A1", 1, 40, 100)], [set("A1", 1, 40, 300, true)]);
    expect(m).toHaveLength(1);
    expect(liveSets(m)).toHaveLength(0);
    expect(liveSets(mergeSets(m, [set("A1", 1, 40, 100)]))).toHaveLength(0);
  });
  it("trening na żywo tylko niezakończony i zmieniany w ciągu 12 h", () => {
    const w: LiveWorkout = { logId: "L", clientId: "c", programId: "p", trainingId: "t", week: 1, startedAt: 0, sets: [], updatedAt: 1_000, updatedBy: "client" };
    expect(isLive(w, 2_000)).toBe(true);
    expect(isLive({ ...w, finished: { by: "trainer", at: 1_500, logId: "L", saved: true } }, 2_000)).toBe(false);
    expect(isLive(w, 1_000 + 13 * 3600e3)).toBe(false);
  });
});
