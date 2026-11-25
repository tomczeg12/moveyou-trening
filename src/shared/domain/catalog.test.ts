import { describe, expect, it } from "vitest";
import { exerciseVocab, filterChoices, uniqueSorted } from "./catalog";
import { seedExercises } from "./seed";

describe("słowniki ćwiczeń", () => {
  it("bez duplikatów w pisowni i z ujednoliceniem znanych wariantów", () => {
    expect(uniqueSorted(["Pośladki", "pośladki", "posladki ", "hantla / kettlebell", "hantle / kettlebell"])).toEqual(["hantle / kettlebell", "Pośladki"]);
  });
  it("wyszukiwanie ignoruje polskie znaki, najpierw dopasowania od początku", () => {
    const { matches, exact } = filterChoices(["pośladki", "łydki", "czworogłowe", "dwugłowe uda"], "glow");
    expect(matches).toEqual(["czworogłowe", "dwugłowe uda"]);
    expect(exact).toBeUndefined();
    expect(filterChoices(["łydki", "klatka"], "ly").matches).toEqual(["łydki"]);
    expect(filterChoices(["pośladki"], "POSLADKI").exact).toBe("pośladki");
  });
  it("literówka podpowiada podobną pozycję", () => {
    const opts = ["hantle", "hantle / kettlebell", "sztanga", "wyciąg"];
    expect(filterChoices(opts, "hantla")).toMatchObject({ matches: ["hantle", "hantle / kettlebell"], similar: true });
    expect(filterChoices(opts, "sztnga")).toMatchObject({ matches: ["sztanga"], similar: true });
    expect(filterChoices(opts, "trx")).toMatchObject({ matches: [], similar: false });
  });
  it("wybrane wartości znikają z listy", () => {
    expect(filterChoices(["barki", "biceps", "brzuch"], "b", ["biceps"]).matches).toEqual(["barki", "brzuch"]);
  });
  it("słownik zawiera wszystko z bazy startowej", () => {
    const v = exerciseVocab(seedExercises);
    for (const e of seedExercises) {
      for (const m of e.muscles) expect(v.muscles).toContain(m);
      expect(v.equipment).toContain(e.equipment);
      expect(v.patterns).toContain(e.pattern);
    }
  });
});
