export type Id = string;

export interface Exercise {
  id: Id;
  name: string;
  aliases: string[];
  muscles: string[];
  pattern: string;
  equipment: string;
  /** Ćwiczenie jednostronne: zapis i przerwa "na rękę / nogę". */
  unilateral: boolean;
  videoUrl: string;
  cues: string;
}

/**
 * Wariant pozycji w planie:
 * 0 – na każdym treningu,
 * 1 – tygodnie nieparzyste (A1, B1…),
 * 2 – tygodnie parzyste (A2, B2…).
 */
export type Variant = 0 | 1 | 2;

export interface PlanItem {
  id: Id;
  exerciseId: Id;
  /** Litera grupy, np. "A". Etykieta to grupa + numer wariantu (A1, A2). */
  group: string;
  variant: Variant;
  sets: number;
  /** Zakres powtórzeń, np. "8-12". */
  reps: string;
  /** Powtórzenia w zapasie (RIR), np. "1-2". */
  rir: string;
  restSec: number;
  note: string;
  /** Ciężar ustalony przez trenera (kg). Aplikacja klienta zaczyna od niego kolejny trening. */
  targetKg?: number | null;
}

export interface Training {
  id: Id;
  name: string;
  note: string;
  items: PlanItem[];
}

export interface Program {
  id: Id;
  name: string;
  description: string;
  weeks: number;
  trainings: Training[];
  kind: "template" | "client";
  clientId: Id | null;
  /** Data startu planu klienta (YYYY-MM-DD). */
  startDate: string | null;
  sourceId: Id | null;
  updatedAt: number;
}

export type ClientStatus = "active" | "paused" | "archived";

export interface Client {
  id: Id;
  name: string;
  email: string;
  phone: string;
  goal: string;
  injuries: string;
  notes: string;
  status: ClientStatus;
  createdAt: number;
  /** Tylko do odczytu: klient zalogował się w aplikacji (konto połączone). Nie jest zapisywane. */
  appLinked?: boolean;
}

export interface LoggedSet {
  itemId: Id;
  exerciseId: Id;
  n: number;
  kg: number;
  reps: number;
  rir: number | null;
}

export interface WorkoutLog {
  id: Id;
  clientId: Id;
  programId: Id;
  trainingId: Id;
  week: number;
  startedAt: number;
  endedAt: number | null;
  sets: LoggedSet[];
  reviewed: boolean;
  trainerComment: string;
  /** Notatka podopiecznego dla trenera, dodana przy zakończeniu treningu. */
  clientNote?: string;
  /** Kto zapisał trening: podopieczny w aplikacji czy trener w panelu. */
  source?: "app" | "trainer";
  /** Ostatnia poprawka treningu przez podopiecznego (po zakończeniu). */
  editedAt?: number;
  /** Dane przykładowe z trybu demo. */
  demo?: boolean;
}
