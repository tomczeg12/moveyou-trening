import { trainingMode, uid } from "./domain/plan";
import type { Exercise, Id, PlanItem, Program, Variant } from "./domain/types";

/** Komórka arkusza: tekst i ewentualny link. */
export interface SheetCell {
  text: string;
  link?: string;
}
export type SheetRow = SheetCell[];
export interface Sheet {
  name: string;
  rows: SheetRow[];
}

export interface ParsedItem {
  row: number;
  group: string;
  variantNo: number | null;
  name: string;
  sets: number;
  reps: string;
  perSide: boolean;
  restSec: number;
  restNote: string;
  rir: string;
  targetKg: number | null;
  videoUrl: string;
  /** Link stał w wierszu z numerem treningu, przypisany do pierwszego ćwiczenia bloku. */
  linkFromHeader: boolean;
}

export interface ParsedTraining {
  name: string;
  items: ParsedItem[];
}

export interface ParsedPlan {
  title: string;
  weeks: number;
  trainings: ParsedTraining[];
  warnings: string[];
}

/** Tekst bez polskich znaków, małymi literami, bez interpunkcji. */
export function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/ł/g, "l")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const EX_ROW = /^\s*([A-Za-z])\s*(\d)?\s*[.)]?\s+(.+)$/;
const isUrl = (s: string) => /^https?:\/\//i.test(s.trim());

type Col = "ex" | "sets" | "reps" | "rest" | "kg" | "rir" | "link";

function headerMap(row: SheetRow): { cols: Partial<Record<Col, number>>; weeks: number; rpe: boolean } | null {
  const cols: Partial<Record<Col, number>> = {};
  let weeks = 0, rpe = false;
  row.forEach((c, i) => {
    const t = norm(c?.text ?? "");
    if (!t) return;
    if (t.startsWith("cwiczeni")) cols.ex = i;
    else if (/^seri/.test(t)) cols.sets = i;
    else if (/^powt/.test(t)) cols.reps = i;
    else if (/^przerw/.test(t)) cols.rest = i;
    else if (/^ciezar|^kg$|^obciazeni/.test(t)) cols.kg = i;
    else if (/^rir|^rpe|^intensywn/.test(t)) {
      cols.rir = i;
      rpe = t.startsWith("rpe");
    } else if (/^(link|film|video|wideo)/.test(t)) cols.link = i;
    const w = t.match(/^tydzien (\d+)/);
    if (w) weeks = Math.max(weeks, Number(w[1]));
  });
  return cols.ex !== undefined ? { cols, weeks, rpe } : null;
}

/** "2min" → 120, "1,5min" → 90, "30-60 sek między rękami" → 45 + uwaga. */
export function parseRest(text: string): { sec: number; note: string } {
  const t = text.toLowerCase().replace(",", ".");
  const note = /mi[eę]dzy|r[eę]k|nog|stron/.test(t) ? text.trim() : "";
  const range = t.match(/(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)/);
  const one = t.match(/(\d+(?:\.\d+)?)/);
  if (!one) return { sec: 90, note };
  const val = range ? (Number(range[1]) + Number(range[2])) / 2 : Number(one[1]);
  const isMin = /min|'/.test(t) || (!/s|sek/.test(t) && val <= 5);
  return { sec: Math.round(isMin ? val * 60 : val), note };
}

/** "8-12 na rękę" → { reps: "8-12", perSide: true }. */
export function parseReps(text: string): { reps: string; perSide: boolean } {
  const t = text.trim();
  const perSide = /r[eę]k|nog|stron/i.test(t);
  const range = t.match(/(\d+)\s*[-–]\s*(\d+)/);
  if (range) return { reps: `${range[1]}-${range[2]}`, perSide };
  const one = t.match(/\d+/);
  return { reps: one ? one[0] : "8-12", perSide };
}

/**
 * Kolumna RIR w arkuszach trenerów bywa skalą 1–10 („8-9” = zostaw 1–2 powtórzenia).
 * Wartości powyżej 5 albo nagłówek RPE zamieniamy na zapas powtórzeń.
 */
export function parseIntensity(text: string, rpeHeader: boolean): string {
  const nums = (text.replace(",", ".").match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
  if (!nums.length) return "1-2";
  const lo = Math.min(...nums), hi = Math.max(...nums);
  if (rpeHeader || hi > 5) {
    const a = Math.max(0, Math.round(10 - hi)), b = Math.max(0, Math.round(10 - lo));
    return a === b ? String(a) : `${a}-${b}`;
  }
  return lo === hi ? String(lo) : `${lo}-${hi}`;
}

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : s);

/** Odczyt planu z arkusza w układzie trenera (bloki treningów, wiersze „A1. Nazwa”). */
export function parsePlanSheet(sheet: Sheet): ParsedPlan {
  const warnings: string[] = [];
  const trainings: ParsedTraining[] = [];
  let header: ReturnType<typeof headerMap> = null;
  let weeks = 0;
  let title = "";
  let current: ParsedTraining | null = null;
  let pendingLink = "";

  const cell = (row: SheetRow, i: number | undefined) => (i === undefined ? "" : (row[i]?.text ?? "").trim());
  const rowLink = (row: SheetRow) => row.find((c) => c?.link)?.link ?? row.map((c) => c?.text ?? "").find(isUrl) ?? "";

  sheet.rows.forEach((row, idx) => {
    if (!row) return;
    const texts = row.map((c) => (c?.text ?? "").trim());
    const filled = texts.filter(Boolean);
    if (!filled.length) return;

    const h = headerMap(row);
    if (h) {
      header = h;
      weeks = Math.max(weeks, h.weeks);
      return;
    }
    const exCol = header?.cols.ex ?? 0;
    const first = texts[exCol] || filled[0];
    const m = first.match(EX_ROW);
    const nonLink = filled.filter((t) => !isUrl(t));

    if (m && nonLink.length >= 2) {
      if (!current) {
        current = { name: `Trening ${trainings.length + 1}`, items: [] };
        trainings.push(current);
      }
      const cols = header?.cols ?? { ex: 0, sets: 1, reps: 2, rest: 3, kg: 4, rir: 5 };
      const reps = parseReps(cell(row, cols.reps));
      const rest = parseRest(cell(row, cols.rest));
      const kgText = cell(row, cols.kg).replace(",", ".");
      const kg = kgText ? parseFloat(kgText) : NaN;
      let link = (cols.link !== undefined ? row[cols.link]?.link || cell(row, cols.link) : "") || rowLink(row);
      let fromHeader = false;
      if (!link && pendingLink && current.items.length === 0) {
        link = pendingLink;
        fromHeader = true;
      }
      if (current.items.length === 0) pendingLink = "";
      current.items.push({
        row: idx + 1,
        group: m[1].toUpperCase(),
        variantNo: m[2] ? Number(m[2]) : null,
        name: m[3].replace(/\s+/g, " ").trim(),
        sets: Math.max(1, parseInt(cell(row, cols.sets), 10) || 3),
        reps: reps.reps,
        perSide: reps.perSide,
        restSec: rest.sec,
        restNote: rest.note,
        rir: parseIntensity(cell(row, cols.rir), header?.rpe ?? false),
        targetKg: Number.isFinite(kg) && kg > 0 ? kg : null,
        videoUrl: isUrl(link) ? link.trim() : "",
        linkFromHeader: fromHeader,
      });
      return;
    }

    // wiersz z samym numerem lub nazwą treningu („1”, „Trening 2”, „Dzień A”) zaczyna nowy blok;
    // rodzaj treningu w drugiej kolumnie („Trening 2” | „z trenerem”) trafia do nazwy
    const modeCell = nonLink.length === 2 && /^(z\s+trenerem|samodzielnie)$/i.test(nonLink[1]) ? nonLink[1].toLowerCase().replace(/\s+/g, " ") : null;
    if ((nonLink.length === 1 || modeCell) && nonLink[0].length <= 40) {
      const t = modeCell ? `${nonLink[0]} · ${modeCell}` : nonLink[0];
      if (!title && !header && !/^\d+$/.test(t)) {
        title = cap(t);
        return;
      }
      const label = /^\d+$/.test(t) ? `Trening ${t}` : t;
      current = { name: label, items: [] };
      trainings.push(current);
      pendingLink = rowLink(row);
      return;
    }
  });

  const out = trainings.filter((t) => t.items.length);
  for (const t of out) {
    const groups = new Map<string, Set<number>>();
    for (const i of t.items) {
      const g = groups.get(i.group) ?? new Set<number>();
      if (i.variantNo) g.add(i.variantNo);
      groups.set(i.group, g);
      if (i.variantNo && i.variantNo > 2) warnings.push(`${t.name}: ${i.group}${i.variantNo} – obsługiwane są 2 warianty (tygodnie nieparzyste i parzyste), to ćwiczenie będzie na każdym treningu.`);
    }
    for (const i of t.items) if (i.linkFromHeader) warnings.push(`${t.name}: link z wiersza nagłówka przypisano do „${i.group}${i.variantNo ?? ""}. ${i.name}”. Sprawdź, czy to właściwe ćwiczenie.`);
  }
  if (!out.length) warnings.push("Nie znaleziono ćwiczeń. Oczekiwany układ: wiersze typu „A1. Nazwa ćwiczenia” z kolumnami Seria, Powtórzenia, Przerwa, RIR.");
  return { title, weeks: weeks || 8, trainings: out, warnings };
}

/** Wariant pozycji: grupa z ćwiczeniami 1 i 2 rotuje co tydzień, pojedyncze ćwiczenie jest na każdym treningu. */
export function variantOf(t: ParsedTraining, i: ParsedItem): Variant {
  const nums = new Set(t.items.filter((x) => x.group === i.group && x.variantNo).map((x) => x.variantNo));
  if (nums.has(1) && nums.has(2) && (i.variantNo === 1 || i.variantNo === 2)) return i.variantNo as Variant;
  return 0;
}

// ---------- dopasowanie nazw do bazy ćwiczeń ----------

const STOP = new Set(["na", "z", "do", "w", "i", "ze", "o", "od"]);
const tokens = (s: string) => norm(s).split(" ").filter((t) => t && !STOP.has(t));

function lev(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

/** Ten sam wyraz mimo literówki albo innej końcówki („skos”/„skosie”, „sztnagi”/„sztangi”). */
function sameWord(a: string, b: string): boolean {
  if (a === b) return true;
  const pre = (() => {
    let k = 0;
    while (k < a.length && k < b.length && a[k] === b[k]) k++;
    return k;
  })();
  if (pre >= 5 || (pre >= 3 && Math.min(a.length, b.length) <= 4 && pre === Math.min(a.length, b.length))) return true;
  return Math.min(a.length, b.length) >= 5 && lev(a, b) <= 2;
}

function score(a: string, b: string): number {
  const ta = tokens(a), tb = tokens(b);
  if (!ta.length || !tb.length) return 0;
  const used = new Set<number>();
  let hit = 0;
  for (const x of ta) {
    const j = tb.findIndex((y, k) => !used.has(k) && sameWord(x, y));
    if (j >= 0) {
      used.add(j);
      hit++;
    }
  }
  return hit / Math.max(ta.length, tb.length);
}

/** Najlepsze ćwiczenie z bazy dla nazwy z arkusza albo undefined, gdy nic nie jest dość podobne. */
export function matchExercise(name: string, exercises: Exercise[]): { exercise: Exercise; score: number } | undefined {
  const n = norm(name);
  let best: { exercise: Exercise; score: number } | undefined;
  for (const e of exercises) {
    const names = [e.name, ...e.aliases, ...e.name.split(/[–(),]/).map((x) => x.trim()).filter(Boolean)];
    if (names.some((x) => norm(x) === n)) return { exercise: e, score: 1 };
    const sc = Math.max(...names.map((x) => score(name, x)));
    if (sc >= 0.6 && (!best || sc > best.score)) best = { exercise: e, score: sc };
  }
  return best;
}

export interface ImportRow {
  training: number;
  item: ParsedItem;
  /** Id ćwiczenia z bazy albo null = utwórz nowe. */
  exerciseId: Id | null;
}

/** Wstępne dopasowanie wszystkich pozycji (trener może je zmienić w podglądzie). */
export function proposeMatches(plan: ParsedPlan, exercises: Exercise[]): ImportRow[] {
  return plan.trainings.flatMap((t, ti) => t.items.map((item) => ({ training: ti, item, exerciseId: matchExercise(item.name, exercises)?.exercise.id ?? null })));
}

/** Szablon planu z zaimportowanych pozycji + nowe ćwiczenia i uzupełnione filmy w bazie. */
export function buildProgram(
  plan: ParsedPlan,
  rows: ImportRow[],
  exercises: Exercise[],
  opts: { name: string; weeks: number },
): { program: Program; newExercises: Exercise[]; updatedExercises: Exercise[] } {
  const created = new Map<string, Exercise>();
  const updated = new Map<Id, Exercise>();
  const exFor = (r: ImportRow): Id => {
    if (r.exerciseId) {
      const e = exercises.find((x) => x.id === r.exerciseId);
      if (e && !e.videoUrl && r.item.videoUrl) updated.set(e.id, { ...(updated.get(e.id) ?? e), videoUrl: r.item.videoUrl });
      return r.exerciseId;
    }
    const key = norm(r.item.name);
    const existing = created.get(key);
    if (existing) return existing.id;
    const e: Exercise = { id: uid(), name: r.item.name, aliases: [], muscles: [], pattern: "", equipment: "", unilateral: r.item.perSide, videoUrl: r.item.videoUrl, cues: "" };
    created.set(key, e);
    return e.id;
  };
  const program: Program = {
    id: uid(),
    name: opts.name.trim() || "Plan z Excela",
    description: "",
    weeks: Math.max(1, Math.min(52, opts.weeks)),
    kind: "template",
    clientId: null,
    startDate: null,
    sourceId: null,
    updatedAt: Date.now(),
    trainings: plan.trainings.map((t, ti) => ({
      id: uid(),
      name: t.name,
      note: "",
      ...(trainingMode(t) ? { mode: trainingMode(t) } : {}),
      items: rows
        .filter((r) => r.training === ti)
        .map(
          (r): PlanItem => ({
            id: uid(),
            exerciseId: exFor(r),
            group: r.item.group,
            variant: variantOf(t, r.item),
            sets: r.item.sets,
            reps: r.item.reps,
            rir: r.item.rir,
            restSec: r.item.restSec,
            note: [r.item.perSide ? "Powtórzenia na stronę" : "", r.item.restNote ? `Przerwa: ${r.item.restNote}` : ""].filter(Boolean).join(". "),
            targetKg: r.item.targetKg,
          }),
        ),
    })),
  };
  return { program, newExercises: [...created.values()], updatedExercises: [...updated.values()] };
}
