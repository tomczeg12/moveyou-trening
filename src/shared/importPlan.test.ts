import { describe, expect, it } from "vitest";
import { seedExercises } from "./domain/seed";
import { buildProgram, matchExercise, parseIntensity, parsePlanSheet, parseReps, parseRest, proposeMatches, type Sheet } from "./importPlan";

const r = (...cells: (string | [string, string])[]) => cells.map((c) => (Array.isArray(c) ? { text: c[0], link: c[1] } : { text: c }));
const head = r("Ćwiczenie", "Seria", "Powtórzenia ", "Przerwa", "Ciężar", "RIR", "tydzień 1", "tydzień 2", "tydzień 12");
const yt = "https://www.youtube.com/shorts/abc";

// Układ jak w arkuszu trenera: tytuł, nagłówek NAD numerem treningu, link w wierszu numeru.
const sheet: Sheet = {
  name: "Arkusz1",
  rows: [
    r("TOMEK"),
    head,
    r("1", "", "", "", "", "", "", "", "", [yt, yt]),
    r("A1. Podciaganie chwytem neutralnym na maszynie", "3", "6-8", "2min", "", "8-9"),
    r("A2. Ściąganie drążka szeroko nachwytem", "3", "8-12", "2min", "", "8-9"),
    r("B1. Wyciskanie hantli duży skos dodatni naprzemiennie", "3", "8-12", "1,5min", "", "8-9"),
    r("C1. Leg press", "3", "8-12", "1,5min", "120", "7-8"),
    r("E1. Uginannie hantli młotkowo na zmianę", "2", "8-12 na ręke", "1,5min", "", "9-10"),
    [],
    r("2"),
    head,
    r("A1. Wyciskanie sztnagi płaska", "3", "6-8", "2min", "", "8-9"),
    r("A2. Wyciskanie hantli płaska", "3", "8-12", "2min", "", "8-9"),
    r("C1. RDL", "3", "8-12", "1,5min", "", "7-8"),
    r("D2. Wznosy ramienia do boku z wyciągu dolnego", "2", "8-12 na ręke", "30-60 sek między rękami", "", "9-10"),
    r("Z1. Zupełnie nowe ćwiczenie", "2", "10", "60s", "", "1-2"),
  ],
};

describe("import planu z Excela", () => {
  const plan = parsePlanSheet(sheet);
  it("rozpoznaje tytuł, tygodnie i dwa treningi", () => {
    expect(plan.title).toBe("Tomek");
    expect(plan.weeks).toBe(12);
    expect(plan.trainings.map((t) => t.name)).toEqual(["Trening 1", "Trening 2"]);
    expect(plan.trainings.map((t) => t.items.length)).toEqual([5, 5]);
  });
  it("czyta serie, powtórzenia, przerwy, RIR i ciężar", () => {
    const [a1, , b1, c1, e1] = plan.trainings[0].items;
    expect([a1.group, a1.variantNo, a1.sets, a1.reps, a1.restSec, a1.rir]).toEqual(["A", 1, 3, "6-8", 120, "1-2"]);
    expect(b1.restSec).toBe(90);
    expect(c1.rir).toBe("2-3");
    expect(c1.targetKg).toBe(120);
    expect(e1.perSide).toBe(true);
    expect(e1.rir).toBe("0-1");
  });
  it("link z wiersza numeru trafia do pierwszego ćwiczenia z ostrzeżeniem", () => {
    expect(plan.trainings[0].items[0].videoUrl).toBe(yt);
    expect(plan.trainings[0].items[0].linkFromHeader).toBe(true);
    expect(plan.warnings.some((w) => w.includes("link z wiersza nagłówka"))).toBe(true);
  });
  it("przerwy i zakresy w różnych zapisach", () => {
    expect(parseRest("30-60 sek między rękami")).toEqual({ sec: 45, note: "30-60 sek między rękami" });
    expect(parseRest("1min między rękami").sec).toBe(60);
    expect(parseRest("90s").sec).toBe(90);
    expect(parseReps("12-15")).toEqual({ reps: "12-15", perSide: false });
    expect(parseIntensity("1-2", false)).toBe("1-2");
    expect(parseIntensity("8", true)).toBe("2");
  });
  it("dopasowuje nazwy z literówkami do bazy", () => {
    const m = (n: string) => matchExercise(n, seedExercises)?.exercise.id;
    expect(m("Podciaganie chwytem neutralnym na maszynie")).toBe("podciaganie-neutralne-maszyna");
    expect(m("Wyciskanie hantli duży skos dodatni naprzemiennie")).toBe("wyciskanie-hantli-skos-naprzemiennie");
    expect(m("Uginannie hantli młotkowo na zmianę")).toBe("uginanie-hantli-mlotkowe");
    expect(m("Prostołowanie łokci z wyciagu górnego")).toBe("prostowanie-lokci-wyciag-gorny");
    expect(m("Wyciskanie sztnagi płaska")).toBe("wyciskanie-sztangi-plaska");
    expect(m("Wyciskanie hantli płaska")).toBe("wyciskanie-hantli-plaska");
    expect(m("Wiosłowanie hantli naprzemmienie leżąc na ławeczce")).toBe("wioslowanie-hantli-lawka");
    expect(m("Przyciąganie jenorącz wyciagu poziomo siedząc")).toBe("przyciaganie-jednoracz-wyciag");
    expect(m("RDL")).toBe("rdl");
    expect(m("Wznosy ramienia do boku z wyciągu dolnego")).toBe("wznosy-wyciag-dolny-bokiem");
    expect(m("Zupełnie nowe ćwiczenie")).toBeUndefined();
  });
  it("buduje szablon z rotacją A1/A2, nowym ćwiczeniem i ciężarem od trenera", () => {
    const rows = proposeMatches(plan, seedExercises);
    const { program, newExercises } = buildProgram(plan, rows, seedExercises, { name: "Plan Tomka", weeks: plan.weeks });
    const t1 = program.trainings[0].items;
    expect(t1.map((i) => i.variant)).toEqual([1, 2, 0, 0, 0]); // A1/A2 rotują, B1/C1/E1 bez pary = co tydzień
    expect(t1[3].targetKg).toBe(120);
    expect(newExercises.map((e) => e.name)).toEqual(["Zupełnie nowe ćwiczenie"]);
    expect(program.weeks).toBe(12);
  });
});

describe("rodzaj treningu (z trenerem / samodzielnie)", () => {
  it("czyta rodzaj z nazwy albo z kolumny obok nazwy treningu", async () => {
    const { trainingMode } = await import("./domain/plan");
    const plan = parsePlanSheet({
      name: "P",
      rows: [r("ANIA"), head, r("Dzień A", "z trenerem"), r("A1. Leg press", "3", "8-12", "90s"), r("Dzień B (samodzielnie)"), r("A1. RDL", "3", "8-12", "90s")],
    });
    expect(plan.trainings.map((t) => t.name)).toEqual(["Dzień A · z trenerem", "Dzień B (samodzielnie)"]);
    expect(plan.trainings.map((t) => trainingMode(t))).toEqual(["trainer", "self"]);
  });
  it("zmiana rodzaju podmienia dopisek w nazwie", async () => {
    const { nameWithMode, trainingMode } = await import("./domain/plan");
    expect(nameWithMode("Trening 1 · samodzielnie", "trainer")).toBe("Trening 1 · z trenerem");
    expect(nameWithMode("Trening 2", "self")).toBe("Trening 2 · samodzielnie");
    expect(nameWithMode("Trening 2 - z trenerem", undefined)).toBe("Trening 2");
    expect(trainingMode({ name: "Trening 3" })).toBeUndefined();
    expect(trainingMode({ name: "Trening 3", mode: "self" })).toBe("self");
  });
});
