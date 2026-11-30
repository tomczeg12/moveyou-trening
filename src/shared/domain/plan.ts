import type { Client, Exercise, Id, PlanItem, Program, Training, Variant, WorkoutLog, TrainingMode } from "./types";

export const DAY = 864e5;

export function uid(): Id {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return "id-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

/** Tygodnie nieparzyste = wariant 1, parzyste = wariant 2. */
export function variantForWeek(week: number): 1 | 2 {
  return week % 2 === 1 ? 1 : 2;
}

export function itemLabel(item: Pick<PlanItem, "group" | "variant">): string {
  return `${item.group}${item.variant === 2 ? 2 : 1}`;
}

export function variantName(v: Variant): string {
  return v === 0 ? "Co tydzień" : v === 1 ? "Tyg. nieparzyste" : "Tyg. parzyste";
}

export function itemsForWeek(training: Training, week: number): PlanItem[] {
  const v = variantForWeek(week);
  return training.items.filter((i) => i.variant === 0 || i.variant === v);
}

export function parseDate(d: string): number {
  const [y, m, day] = d.split("-").map(Number);
  return new Date(y, m - 1, day).getTime();
}

export function todayISO(now = Date.now()): string {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Bieżący tydzień planu (1..weeks) liczony od daty startu; 0 = plan jeszcze się nie zaczął. */
/** Poniedziałek (00:00, czas lokalny) tygodnia, w którym jest podana chwila. */
export function mondayOf(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

/**
 * Tydzień planu według tygodni kalendarzowych: tydzień 1 to tydzień (pon–niedz), w którym plan wystartował,
 * a każdy kolejny poniedziałek zaczyna następny – także gdy start wypadł w środku tygodnia.
 * 0 = plan jeszcze się nie zaczął; po ostatnim tygodniu zostaje ostatni.
 */
export function currentWeek(program: Pick<Program, "startDate" | "weeks">, now = Date.now()): number {
  if (!program.startDate) return 1;
  const start = parseDate(program.startDate);
  if (now < start) return 0;
  // różnica w dniach kalendarzowych (zaokrąglenie: zmiana czasu letniego/zimowego)
  const days = Math.round((mondayOf(now) - mondayOf(start)) / DAY);
  return Math.min(program.weeks, Math.floor(days / 7) + 1);
}

/** Koniec planu: poniedziałek po ostatnim tygodniu kalendarzowym planu. */
export function planEndsAt(program: Program): number | null {
  if (!program.startDate) return null;
  const d = new Date(mondayOf(parseDate(program.startDate)));
  d.setDate(d.getDate() + program.weeks * 7);
  return d.getTime();
}

export function e1rm(kg: number, reps: number): number {
  return kg * (1 + reps / 30);
}

export function volume(log: WorkoutLog): number {
  return log.sets.reduce((s, x) => s + x.kg * x.reps, 0);
}

/** Aktualny plan klienta = najpóźniej rozpoczęty plan przypisany do klienta. */
export function activeProgram(programs: Program[], clientId: Id): Program | undefined {
  return programs
    .filter((p) => p.kind === "client" && p.clientId === clientId)
    .sort((a, b) => (b.startDate ?? "").localeCompare(a.startDate ?? "") || b.updatedAt - a.updatedAt)[0];
}

export function logsFor(logs: WorkoutLog[], clientId: Id): WorkoutLog[] {
  return logs.filter((l) => l.clientId === clientId).sort((a, b) => b.startedAt - a.startedAt);
}

/**
 * Wykonanie planu: zrobione treningi ÷ zaplanowane do dziś (łącznie z bieżącym tygodniem).
 * Zwraca null, gdy nic jeszcze nie było zaplanowane.
 */
export function compliance(program: Program, logs: WorkoutLog[], now = Date.now()): number | null {
  const week = currentWeek(program, now);
  if (week === 0) return null;
  const planned = week * program.trainings.length;
  if (!planned) return null;
  const done = logs.filter((l) => l.programId === program.id && l.endedAt).length;
  return Math.min(1, done / planned);
}

export interface PR {
  exerciseId: Id;
  kg: number;
  reps: number;
  e1rm: number;
  at: number;
  logId: Id;
}

/** Najlepsza seria (szacowany 1RM) per ćwiczenie. */
export function personalRecords(logs: WorkoutLog[]): Map<Id, PR> {
  const best = new Map<Id, PR>();
  for (const l of [...logs].sort((a, b) => a.startedAt - b.startedAt)) {
    for (const s of l.sets) {
      if (s.kg <= 0 || s.reps <= 0) continue;
      const v = e1rm(s.kg, s.reps);
      const cur = best.get(s.exerciseId);
      if (!cur || v > cur.e1rm + 1e-9) best.set(s.exerciseId, { exerciseId: s.exerciseId, kg: s.kg, reps: s.reps, e1rm: v, at: l.startedAt, logId: l.id });
    }
  }
  return best;
}

/** Ćwiczenia, w których dany trening pobił wcześniejszy rekord klienta. */
export function prsInLog(log: WorkoutLog, allClientLogs: WorkoutLog[]): Id[] {
  const before = personalRecords(allClientLogs.filter((l) => l.startedAt < log.startedAt));
  const out = new Set<Id>();
  for (const s of log.sets) {
    if (s.kg <= 0) continue;
    const prev = before.get(s.exerciseId);
    if (prev && e1rm(s.kg, s.reps) > prev.e1rm + 1e-9) out.add(s.exerciseId);
  }
  return [...out];
}

/** Najlepszy szacowany 1RM ćwiczenia na każdym treningu – dane do wykresu. */
export function progressSeries(logs: WorkoutLog[], exerciseId: Id): { at: number; e1rm: number; kg: number }[] {
  return [...logs]
    .sort((a, b) => a.startedAt - b.startedAt)
    .map((l) => {
      const ss = l.sets.filter((s) => s.exerciseId === exerciseId && s.kg > 0);
      if (!ss.length) return null;
      return { at: l.startedAt, e1rm: Math.max(...ss.map((s) => e1rm(s.kg, s.reps))), kg: Math.max(...ss.map((s) => s.kg)) };
    })
    .filter((x): x is { at: number; e1rm: number; kg: number } => x !== null);
}

export interface Progression {
  item: PlanItem;
  /** Najcięższa seria tej pozycji na ostatnim treningu. */
  lastKg: number;
}

/**
 * Pozycje gotowe do dołożenia ciężaru: na ostatnim treningu wszystkie serie doszły do góry zakresu.
 * Gdy trener już ustawił ciężar wyższy niż ostatnio wykonany, pozycja znika z listy
 * i wraca dopiero, gdy klient zrobi górę zakresu na nowym ciężarze.
 */
export function readyToProgress(program: Program, logs: WorkoutLog[]): Progression[] {
  const out: Progression[] = [];
  for (const t of program.trainings) {
    for (const item of t.items) {
      const hi = parseInt(item.reps.split("-")[1] ?? item.reps, 10);
      if (!hi) continue;
      const last = logs
        .filter((l) => l.programId === program.id && l.sets.some((s) => s.itemId === item.id))
        .sort((a, b) => b.startedAt - a.startedAt)[0];
      if (!last) continue;
      const ss = last.sets.filter((s) => s.itemId === item.id);
      const lastKg = Math.max(...ss.map((s) => s.kg));
      if (lastKg <= 0) continue;
      if (item.targetKg != null && item.targetKg > lastKg) continue;
      if (ss.length >= item.sets && ss.every((s) => s.reps >= hi)) out.push({ item, lastKg });
    }
  }
  return out;
}

/** Domyślny krok progresji: 5 kg dla nóg i ciągów na sztandze lub maszynie, 2,5 kg dla reszty. */
export function defaultStep(ex: Exercise | undefined): number {
  if (!ex) return 2.5;
  const heavy = ["przysiad", "zawias biodrowy", "wyprost biodra"].includes(ex.pattern);
  const big = ["maszyna", "sztanga"].includes(ex.equipment);
  return heavy && big ? 5 : 2.5;
}

export const PROGRESSION_STEPS = [1, 2, 2.5, 5] as const;

/** Ustawia ciężar od trenera na pozycji planu. */
export function withTargetKg(program: Program, itemId: Id, kg: number | null): Program {
  return {
    ...program,
    trainings: program.trainings.map((t) => ({ ...t, items: t.items.map((i) => (i.id === itemId ? { ...i, targetKg: kg } : i)) })),
  };
}

/** Zaokrąglenie do 0,25 kg, żeby nie powstawały ciężary typu 42,49999. */
export const roundKg = (kg: number) => Math.round(kg * 4) / 4;

export interface Alert {
  kind: "inactive" | "ending" | "no-plan";
  clientId: Id;
  text: string;
}

/** Alerty z pulpitu: klient bez treningu od 7+ dni, kończący się plan, aktywny klient bez planu. */
export function alerts(clients: Client[], programs: Program[], logs: WorkoutLog[], now = Date.now()): Alert[] {
  const out: Alert[] = [];
  for (const c of clients.filter((x) => x.status === "active")) {
    const p = activeProgram(programs, c.id);
    if (!p) {
      out.push({ kind: "no-plan", clientId: c.id, text: "Brak przypisanego planu" });
      continue;
    }
    const last = logsFor(logs, c.id)[0];
    const since = last ? now - last.startedAt : p.startDate ? now - parseDate(p.startDate) : 0;
    const days = Math.floor(since / DAY);
    if (days >= 7) out.push({ kind: "inactive", clientId: c.id, text: last ? `Bez treningu od ${days} dni` : `Nie zaczął planu (${days} dni)` });
    const end = planEndsAt(p);
    if (end && end - now <= 14 * DAY && end > now) out.push({ kind: "ending", clientId: c.id, text: `Plan kończy się za ${Math.ceil((end - now) / DAY)} dni` });
  }
  return out;
}

export function exerciseName(exercises: Exercise[], id: Id): string {
  return exercises.find((e) => e.id === id)?.name ?? "Nieznane ćwiczenie";
}

/** Kopia szablonu jako plan klienta (nowe id pozycji, żeby historia klienta nie zależała od szablonu). */
export function assignTemplate(template: Program, clientId: Id, startDate: string): Program {
  return {
    ...structuredCloneSafe(template),
    id: uid(),
    kind: "client",
    clientId,
    startDate,
    sourceId: template.id,
    updatedAt: Date.now(),
    trainings: template.trainings.map((t) => ({ ...t, id: uid(), items: t.items.map((i) => ({ ...i, id: uid() })) })),
  };
}

export function duplicateProgram(p: Program, name: string): Program {
  return {
    ...structuredCloneSafe(p),
    id: uid(),
    name,
    kind: "template",
    clientId: null,
    startDate: null,
    sourceId: p.id,
    updatedAt: Date.now(),
    trainings: p.trainings.map((t) => ({ ...t, id: uid(), items: t.items.map((i) => ({ ...i, id: uid() })) })),
  };
}

export function structuredCloneSafe<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

export const fmtKg = (n: number) => n.toLocaleString("pl-PL", { maximumFractionDigits: 2 });
export const fmtDate = (ts: number) => new Date(ts).toLocaleDateString("pl-PL", { day: "numeric", month: "short" });
export const fmtRest = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

/**
 * Podpowiedź serii: ciężar od trenera (gdy wyższy niż ostatnio wykonany), w przeciwnym razie ostatni wynik
 * tej serii. Przy nowym ciężarze powtórzenia od dołu zakresu.
 */
export function suggestSet(item: PlanItem, clientLogs: WorkoutLog[], n: number): { kg: number; reps: number; fromTrainer: boolean } {
  const low = parseInt(item.reps, 10) || 8;
  const last = [...clientLogs].sort((a, b) => b.startedAt - a.startedAt).find((l) => l.sets.some((s) => s.exerciseId === item.exerciseId));
  const ls = last ? last.sets.filter((s) => s.exerciseId === item.exerciseId).sort((a, b) => a.n - b.n) : [];
  const lastMax = ls.length ? Math.max(...ls.map((s) => s.kg)) : 0;
  if (item.targetKg != null && (!ls.length || item.targetKg > lastMax)) return { kg: item.targetKg, reps: low, fromTrainer: true };
  const prev = ls.find((s) => s.n === n) ?? ls.at(-1);
  return prev ? { kg: prev.kg, reps: prev.reps, fromTrainer: false } : { kg: 0, reps: low, fromTrainer: false };
}

/** Zakres dat na wykresie postępu. */
export type ChartRange = "1m" | "6m" | "1y" | "all";
export const CHART_RANGES: { v: ChartRange; label: string }[] = [
  { v: "1m", label: "Miesiąc" },
  { v: "6m", label: "6 miesięcy" },
  { v: "1y", label: "Rok" },
  { v: "all", label: "Od początku" },
];
/** Początek zakresu (ms): miesiąc / pół roku / rok wstecz od dziś (kalendarzowo); „od początku” = 0. */
export function rangeStart(r: ChartRange, now = Date.now()): number {
  if (r === "all") return 0;
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setMonth(d.getMonth() - (r === "1m" ? 1 : r === "6m" ? 6 : 12));
  return d.getTime();
}
export const inRange = <T extends { at: number }>(pts: T[], r: ChartRange, now = Date.now()) => pts.filter((p) => p.at >= rangeStart(r, now));

// ---------- rodzaj treningu: z trenerem / samodzielnie ----------
const MODE_SUFFIX = /\s*(?:[·\-–—,:(]\s*)?(z\s+trenerem|samodzielnie)\s*\)?\s*$/i;
export const MODE_LABEL: Record<TrainingMode, string> = { trainer: "z trenerem", self: "samodzielnie" };
/** Rodzaj treningu: zapisany w planie albo odczytany z nazwy („Trening 2 · z trenerem”, „Dzień A (samodzielnie)”). */
export function trainingMode(t: Pick<Training, "name" | "mode">): TrainingMode | undefined {
  if (t.mode) return t.mode;
  const m = MODE_SUFFIX.exec(t.name);
  if (!m) return undefined;
  return /trener/i.test(m[1]) ? "trainer" : "self";
}
/** Nazwa z dopiskiem rodzaju („Trening 1 · samodzielnie”); bez rodzaju – sama nazwa. */
export function nameWithMode(name: string, mode: TrainingMode | undefined): string {
  const base = name.replace(MODE_SUFFIX, "").trim() || name.trim();
  return mode ? `${base} · ${MODE_LABEL[mode]}` : base;
}
