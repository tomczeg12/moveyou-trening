import { describe, expect, it } from "vitest";
import { copyFromLibrary, type LibraryPlan } from "./library";
import type { Exercise, Program } from "./domain/types";

const ex = (id: string, name: string, aliases: string[] = []): Exercise => ({ id, name, aliases, muscles: ["plecy"], pattern: "", equipment: "", unilateral: false, videoUrl: "", cues: "" });
const program: Program = {
  id: "src",
  name: "Siła 8 tyg.",
  description: "",
  weeks: 8,
  kind: "template",
  clientId: null,
  startDate: null,
  sourceId: null,
  shared: true,
  updatedAt: 1,
  trainings: [
    {
      id: "t1",
      name: "Trening 1",
      note: "",
      items: [
        { id: "a", exerciseId: "leg-press" },
        { id: "b", exerciseId: "x-rdl" },
        { id: "c", exerciseId: "x-nowe" },
        { id: "d", exerciseId: "x-nowe" },
      ].map((i) => ({ ...i, group: "A", variant: 0, sets: 3, reps: "8-12", rir: "1-2", restSec: 90, note: "" })) as Program["trainings"][number]["items"],
    },
  ],
};
const lib: LibraryPlan = {
  program,
  author: "Ania",
  mine: false,
  updatedAt: 1,
  exercises: [ex("leg-press", "Leg press"), ex("x-rdl", "RDL"), ex("x-nowe", "Hip thrust na maszynie")],
};

describe("kopiowanie planu z biblioteki", () => {
  it("dopasowuje ćwiczenia po id i nazwie, brakujące dodaje raz", () => {
    const mine = [ex("leg-press", "Leg press"), ex("rdl", "RDL – rumuński martwy ciąg", ["RDL"])];
    const { program: p, newExercises } = copyFromLibrary(lib, mine);
    const ids = p.trainings[0].items.map((i) => i.exerciseId);
    expect(ids[0]).toBe("leg-press");
    expect(ids[1]).toBe("rdl");
    expect(newExercises.map((e) => e.name)).toEqual(["Hip thrust na maszynie"]);
    expect(ids[2]).toBe(newExercises[0].id);
    expect(ids[3]).toBe(newExercises[0].id);
  });
  it("kopia jest prywatnym szablonem z nowymi id i podpisem autora", () => {
    const { program: p } = copyFromLibrary(lib, []);
    expect(p).toMatchObject({ kind: "template", shared: false, sourceId: "src", libraryAuthor: "Ania", name: "Siła 8 tyg." });
    expect(p.id).not.toBe("src");
    expect(p.trainings[0].id).not.toBe("t1");
  });
});

import { partnerFilter } from "./athlete";
describe("filtr pary w zapytaniach do bazy", () => {
  it("wartość dla kolumny jsonb jest JSON-em, nie tablicą Postgresa", () => {
    expect(partnerFilter("c1")).toBe('["c1"]');
    expect(() => JSON.parse(partnerFilter("abc"))).not.toThrow();
  });
});
