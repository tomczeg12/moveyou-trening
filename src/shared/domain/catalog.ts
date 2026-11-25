import { norm } from "../importPlan";
import type { Exercise } from "./types";

/**
 * Słowniki do opisu ćwiczeń: partie mięśniowe, sprzęt, wzorce ruchu.
 * Trener wybiera z listy (albo świadomie dodaje nową pozycję), więc filtr „Partie” i wyszukiwanie
 * nie rozjeżdżają się przez literówki i warianty pisowni.
 */
export const MUSCLES = [
  "klatka", "plecy", "najszerszy grzbietu", "czworoboczny", "prostowniki", "barki", "boczny akton barków", "tylny akton barków",
  "biceps", "triceps", "przedramiona", "ramienno-promieniowy", "brzuch", "skośne brzucha", "core",
  "czworogłowe", "dwugłowe uda", "pośladki", "przywodziciele", "odwodziciele biodra", "łydki",
];

export const EQUIPMENT = [
  "sztanga", "sztanga łamana", "hantle", "hantle / kettlebell", "kettlebell", "maszyna", "wyciąg", "landmine",
  "drążek", "poręcze", "ławka", "guma oporowa", "TRX", "piłka lekarska", "masa ciała",
];

export const PATTERNS = [
  "przysiad", "wykrok", "zawias biodrowy", "wyprost biodra", "prostowanie kolana", "uginanie kolana", "zgięcie podeszwowe",
  "wypychanie poziome", "wypychanie skośne", "wypychanie pionowe", "wypychanie pionowe w dół", "przyciąganie poziome", "przyciąganie pionowe",
  "przywodzenie poziome", "odwodzenie poziome", "odwodzenie ramienia", "uginanie łokcia", "prostowanie łokcia",
  "antyprost", "antyrotacja", "noszenie",
];

/** Znane warianty pisowni sprowadzane do jednej nazwy. */
const SAME: Record<string, string> = { "hantla / kettlebell": "hantle / kettlebell" };
export const canonical = (v: string) => SAME[v.trim().toLowerCase()] ?? v.trim().replace(/\s+/g, " ");

/** Lista bez duplikatów (wielkość liter i polskie znaki nie mają znaczenia), posortowana po polsku. */
export function uniqueSorted(values: string[]): string[] {
  const seen = new Map<string, string>();
  for (const raw of values) {
    const v = canonical(raw);
    const k = norm(v);
    if (k && !seen.has(k)) seen.set(k, v);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b, "pl"));
}

export function exerciseVocab(exercises: Exercise[]) {
  return {
    muscles: uniqueSorted([...MUSCLES, ...exercises.flatMap((e) => e.muscles)]),
    equipment: uniqueSorted([...EQUIPMENT, ...exercises.map((e) => e.equipment)]),
    patterns: uniqueSorted([...PATTERNS, ...exercises.map((e) => e.pattern)]),
  };
}

/** Odległość edycyjna (ile liter trzeba zmienić, dodać albo usunąć). */
function distance(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return d[b.length];
}

/**
 * Pozycje pasujące do wpisanego tekstu: najpierw zaczynające się od niego, potem zawierające.
 * Gdy nic nie pasuje, podobne pozycje (literówka: „hantla” → „hantle”) jako similar.
 */
export function filterChoices(options: string[], query: string, exclude: string[] = []): { matches: string[]; exact: string | undefined; similar: boolean } {
  const q = norm(query);
  const ex = new Set(exclude.map(norm));
  const pool = options.filter((o) => !ex.has(norm(o)));
  const exact = options.find((o) => norm(o) === q);
  if (!q) return { matches: pool, exact, similar: false };
  const starts = pool.filter((o) => norm(o).startsWith(q));
  const contains = pool.filter((o) => !norm(o).startsWith(q) && norm(o).includes(q));
  if (starts.length || contains.length || q.length < 3) return { matches: [...starts, ...contains], exact, similar: false };
  const limit = q.length >= 6 ? 2 : 1;
  const near = pool
    .map((o) => {
      const n = norm(o);
      // porównanie z początkiem nazwy tej samej długości i z każdym słowem
      const parts = [n.slice(0, q.length), ...n.split(" ")];
      return { o, d: Math.min(...parts.map((p) => distance(q, p))) };
    })
    .filter((x) => x.d <= limit)
    .sort((a, b) => a.d - b.d)
    .map((x) => x.o);
  return { matches: near, exact, similar: near.length > 0 };
}
