/** Wywiad z nowym klientem: wypełnia go klient w aplikacji, trener czyta w profilu. */
export interface Intake {
  goals: string[];
  goalNote: string;
  experience: "" | "start" | "lt1" | "1to3" | "gt3";
  perWeek: "" | "1" | "2" | "3" | "4";
  times: string[];
  injuries: string;
  /** Ankieta zdrowotna: id pytania → odpowiedź (true = tak). */
  health: Record<string, boolean>;
  medications: string;
  other: string;
  /** Klient potwierdza, że odpowiedzi są zgodne z prawdą i powie trenerowi o zmianach. */
  confirmed: boolean;
  submittedAt?: number;
  /** Trener przeczytał (znika z pulpitu). */
  reviewed?: boolean;
}

export const GOALS = ["Siła", "Sylwetka i redukcja", "Masa mięśniowa", "Zdrowie i sprawność", "Powrót po kontuzji", "Przygotowanie do sportu"] as const;

export const EXPERIENCE: { v: Intake["experience"]; label: string }[] = [
  { v: "start", label: "Zaczynam" },
  { v: "lt1", label: "Do roku" },
  { v: "1to3", label: "1–3 lata" },
  { v: "gt3", label: "Ponad 3 lata" },
];

export const PER_WEEK: { v: Intake["perWeek"]; label: string }[] = [
  { v: "1", label: "1×" },
  { v: "2", label: "2×" },
  { v: "3", label: "3×" },
  { v: "4", label: "4× i więcej" },
];

export const TIMES = ["Rano (do 10)", "W południe", "Po południu", "Wieczorem (po 18)"] as const;

/** Skrócona ankieta przed wysiłkiem (na wzór PAR-Q). „Tak” = warto porozmawiać przed pierwszym treningiem. */
export const HEALTH_QUESTIONS: { id: string; text: string }[] = [
  { id: "heart", text: "Czy lekarz stwierdził u Ciebie chorobę serca albo zalecił aktywność tylko pod nadzorem?" },
  { id: "chest", text: "Czy podczas wysiłku czujesz ból w klatce piersiowej?" },
  { id: "dizzy", text: "Czy zdarzają Ci się zawroty głowy albo utrata przytomności?" },
  { id: "joints", text: "Czy masz problemy z kośćmi lub stawami, które wysiłek może nasilić?" },
  { id: "pressure", text: "Czy przyjmujesz leki na ciśnienie albo serce?" },
  { id: "pregnancy", text: "Czy jesteś w ciąży albo w ciągu 6 miesięcy po porodzie?" },
  { id: "otherRisk", text: "Czy znasz inny powód, dla którego wysiłek fizyczny może być dla Ciebie ryzykowny?" },
];

export const emptyIntake = (): Intake => ({
  goals: [],
  goalNote: "",
  experience: "",
  perWeek: "",
  times: [],
  injuries: "",
  health: {},
  medications: "",
  other: "",
  confirmed: false,
});

/** Pytania zdrowotne z odpowiedzią „tak”. */
export const healthFlags = (i: Intake): string[] => HEALTH_QUESTIONS.filter((q) => i.health[q.id]).map((q) => q.text);

/** Czego brakuje, żeby wysłać wywiad (pusta lista = można wysłać). */
export function intakeMissing(i: Intake): string[] {
  const out: string[] = [];
  if (!i.goals.length && !i.goalNote.trim()) out.push("cel");
  if (!i.experience) out.push("doświadczenie");
  if (!i.perWeek) out.push("liczba treningów w tygodniu");
  if (HEALTH_QUESTIONS.some((q) => i.health[q.id] === undefined)) out.push("ankieta zdrowotna");
  if (!i.confirmed) out.push("potwierdzenie");
  return out;
}

export const experienceLabel = (v: Intake["experience"]) => EXPERIENCE.find((x) => x.v === v)?.label ?? "–";
export const perWeekLabel = (v: Intake["perWeek"]) => PER_WEEK.find((x) => x.v === v)?.label ?? "–";

/** Krótki opis celu do profilu klienta („Siła, Masa mięśniowa – maraton w maju”). */
export const goalSummary = (i: Intake) => [i.goals.join(", "), i.goalNote.trim()].filter(Boolean).join(" – ");
