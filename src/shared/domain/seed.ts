import { DAY, itemsForWeek, todayISO, parseDate, mondayOf } from "./plan";
import { addDays, toLocal } from "./calendar";
import type { Client, Exercise, Package, PlanItem, Program, Session, Variant, WorkoutLog } from "./types";

type ExSeed = [id: string, name: string, muscles: string, pattern: string, equipment: string, unilateral?: boolean, videoUrl?: string, aliases?: string];

// Ćwiczenia z planu trenera (arkusz "Tomek_Sz") + najczęstsze ćwiczenia siłowe.
const EX: ExSeed[] = [
  ["podciaganie-neutralne-maszyna", "Podciąganie chwytem neutralnym na maszynie", "plecy, biceps", "przyciąganie pionowe", "maszyna", false, "https://www.youtube.com/shorts/TaSRADnU-Vc"],
  ["sciaganie-drazka-szeroko", "Ściąganie drążka szeroko nachwytem", "plecy, biceps", "przyciąganie pionowe", "wyciąg"],
  ["wyciskanie-hantli-skos-naprzemiennie", "Wyciskanie hantli na dużym skosie dodatnim, naprzemiennie", "klatka, barki, triceps", "wypychanie skośne", "hantle"],
  ["landmine-press", "Landmine press", "barki, klatka, triceps", "wypychanie skośne", "landmine", true, "https://www.youtube.com/watch?v=fx6lSVNvu-4"],
  ["leg-press", "Leg press", "czworogłowe, pośladki", "przysiad", "maszyna", false, "https://www.youtube.com/watch?v=qCR9bN3G1t4", "suwnica"],
  ["odwrotne-rozpietki-maszyna", "Odwrotne rozpiętki na maszynie siedząc", "tylny akton barków, plecy", "odwodzenie poziome", "maszyna", false, "https://www.youtube.com/shorts/7tJ5ozfR6bk", "reverse fly"],
  ["face-pull", "Face pull", "tylny akton barków, czworoboczny", "przyciąganie poziome", "wyciąg"],
  ["uginanie-hantli-mlotkowe", "Uginanie hantli młotkowo na zmianę", "biceps, ramienno-promieniowy", "uginanie łokcia", "hantle", true, "", "hammer curl"],
  ["prostowanie-lokci-wyciag-gorny", "Prostowanie łokci z wyciągu górnego", "triceps", "prostowanie łokcia", "wyciąg", false, "https://www.youtube.com/watch?v=k-Hdngym3DI", "pushdown"],
  ["wyciskanie-sztangi-plaska", "Wyciskanie sztangi na ławce płaskiej", "klatka, triceps, barki", "wypychanie poziome", "sztanga", false, "", "bench press"],
  ["wyciskanie-hantli-plaska", "Wyciskanie hantli na ławce płaskiej", "klatka, triceps, barki", "wypychanie poziome", "hantle"],
  ["wioslowanie-hantli-lawka", "Wiosłowanie hantlami naprzemiennie, leżąc na ławce", "plecy, tylny akton barków", "przyciąganie poziome", "hantle", false, "", "chest supported row"],
  ["przyciaganie-jednoracz-wyciag", "Przyciąganie jednorącz linki wyciągu poziomo, siedząc", "plecy", "przyciąganie poziome", "wyciąg", true],
  ["rdl", "RDL – rumuński martwy ciąg", "dwugłowe uda, pośladki, prostowniki", "zawias biodrowy", "sztanga", false, "", "romanian deadlift"],
  ["wznosy-hantli-bokiem", "Wznosy hantli bokiem", "boczny akton barków", "odwodzenie ramienia", "hantle", false, "", "lateral raise"],
  ["wznosy-wyciag-dolny-bokiem", "Wznosy ramienia bokiem z wyciągu dolnego", "boczny akton barków", "odwodzenie ramienia", "wyciąg", true],
  ["uginanie-hantli-skos", "Uginanie hantli siedząc na skosie", "biceps", "uginanie łokcia", "hantle", false, "", "incline curl"],
  ["skull-crusher", "Skull crusher", "triceps", "prostowanie łokcia", "sztanga łamana", false, "", "francuskie wyciskanie leżąc"],
  ["przysiad-sztanga", "Przysiad ze sztangą", "czworogłowe, pośladki", "przysiad", "sztanga", false, "", "back squat"],
  ["przysiad-goblet", "Przysiad goblet", "czworogłowe, pośladki", "przysiad", "hantle / kettlebell"],
  ["martwy-ciag", "Martwy ciąg klasyczny", "prostowniki, pośladki, dwugłowe uda", "zawias biodrowy", "sztanga", false, "", "deadlift"],
  ["hip-thrust", "Hip thrust", "pośladki", "wyprost biodra", "sztanga"],
  ["bulgarski-przysiad", "Bułgarski przysiad wykroczny", "czworogłowe, pośladki", "wykrok", "hantle", true, "", "split squat"],
  ["wykroki-hantle", "Wykroki z hantlami", "czworogłowe, pośladki", "wykrok", "hantle", true],
  ["prostowanie-nog-maszyna", "Prostowanie nóg na maszynie", "czworogłowe", "prostowanie kolana", "maszyna", false, "", "leg extension"],
  ["uginanie-nog-maszyna", "Uginanie nóg na maszynie leżąc", "dwugłowe uda", "uginanie kolana", "maszyna", false, "", "leg curl"],
  ["wspiecia-na-palce", "Wspięcia na palce stojąc", "łydki", "zgięcie podeszwowe", "maszyna"],
  ["wyciskanie-zolnierskie", "Wyciskanie żołnierskie", "barki, triceps", "wypychanie pionowe", "sztanga", false, "", "OHP"],
  ["wyciskanie-hantli-siedzac", "Wyciskanie hantli nad głowę siedząc", "barki, triceps", "wypychanie pionowe", "hantle"],
  ["wioslowanie-sztanga", "Wiosłowanie sztangą w opadzie", "plecy, tylny akton barków", "przyciąganie poziome", "sztanga"],
  ["podciaganie-nachwytem", "Podciąganie nachwytem", "plecy, biceps", "przyciąganie pionowe", "drążek", false, "", "pull-up"],
  ["pompki-porecze", "Pompki na poręczach", "klatka, triceps", "wypychanie pionowe w dół", "poręcze", false, "", "dipy"],
  ["pompki", "Pompki", "klatka, triceps, barki", "wypychanie poziome", "masa ciała"],
  ["rozpietki-brama", "Rozpiętki na bramie", "klatka", "przywodzenie poziome", "wyciąg"],
  ["uginanie-sztangi-lamanej", "Uginanie ramion ze sztangą łamaną", "biceps", "uginanie łokcia", "sztanga łamana"],
  ["plank", "Plank", "brzuch, core", "antyprost", "masa ciała"],
  ["pallof-press", "Pallof press", "core, skośne brzucha", "antyrotacja", "wyciąg", true],
  ["farmer-walk", "Spacer farmera", "przedramiona, core, czworoboczny", "noszenie", "hantle / kettlebell"],
];

export const seedExercises: Exercise[] = EX.map(([id, name, muscles, pattern, equipment, unilateral = false, videoUrl = "", aliases = ""]) => ({
  id,
  name,
  aliases: aliases ? aliases.split(",").map((s) => s.trim()) : [],
  muscles: muscles.split(",").map((s) => s.trim()),
  pattern,
  equipment,
  unilateral,
  videoUrl,
  cues: "",
}));

// "8-9" w arkuszu = intensywność w skali 10 → zapas powtórzeń (RIR) "1-2".
const reserve = (rpe: string) => {
  const [a, b] = rpe.split("-").map(Number);
  return `${10 - b}-${10 - a}`;
};

type ItemSeed = [group: string, variant: Variant, exerciseId: string, sets: number, reps: string, restSec: number, rpe: string, note?: string];

const item = (tid: string, i: number, [group, variant, exerciseId, sets, reps, restSec, rpe, note = ""]: ItemSeed): PlanItem => ({
  id: `${tid}-${i}`,
  exerciseId,
  group,
  variant,
  sets,
  reps,
  rir: reserve(rpe),
  restSec,
  note,
});

const T1: ItemSeed[] = [
  ["A", 1, "podciaganie-neutralne-maszyna", 3, "6-8", 120, "8-9"],
  ["A", 2, "sciaganie-drazka-szeroko", 3, "8-12", 120, "8-9"],
  ["B", 1, "wyciskanie-hantli-skos-naprzemiennie", 3, "8-12", 90, "8-9"],
  ["B", 2, "landmine-press", 3, "8-12", 60, "8-9", "1 min przerwy między rękami"],
  ["C", 0, "leg-press", 3, "8-12", 90, "7-8"],
  ["D", 1, "odwrotne-rozpietki-maszyna", 2, "12-15", 90, "9-10"],
  ["D", 2, "face-pull", 2, "12-15", 90, "9-10"],
  ["E", 0, "uginanie-hantli-mlotkowe", 2, "8-12", 90, "9-10", "Powtórzenia na rękę"],
  ["F", 0, "prostowanie-lokci-wyciag-gorny", 2, "12-15", 90, "9-10"],
];
const T2: ItemSeed[] = [
  ["A", 1, "wyciskanie-sztangi-plaska", 3, "6-8", 120, "8-9"],
  ["A", 2, "wyciskanie-hantli-plaska", 3, "8-12", 120, "8-9"],
  ["B", 1, "wioslowanie-hantli-lawka", 3, "8-12", 90, "8-9"],
  ["B", 2, "przyciaganie-jednoracz-wyciag", 3, "8-12", 60, "8-9", "1 min przerwy między rękami"],
  ["C", 0, "rdl", 3, "8-12", 90, "7-8"],
  ["D", 1, "wznosy-hantli-bokiem", 2, "12-15", 90, "9-10"],
  ["D", 2, "wznosy-wyciag-dolny-bokiem", 2, "8-12", 45, "9-10", "Na rękę, 30–60 s między rękami"],
  ["E", 0, "uginanie-hantli-skos", 2, "12-15", 90, "9-10"],
  ["F", 0, "skull-crusher", 2, "12-15", 90, "9-10"],
];

export const seedTemplate: Program = {
  id: "szablon-12tyg-2x-ab",
  name: "Siła i sylwetka · 12 tygodni · 2× w tygodniu",
  description: "Trening 1 robi klient sam, Trening 2 z trenerem. Tygodnie nieparzyste: wariant 1 (A1, B1, D1), parzyste: wariant 2. C, E, F na każdym treningu.",
  weeks: 12,
  kind: "template",
  clientId: null,
  startDate: null,
  sourceId: null,
  updatedAt: 0,
  trainings: [
    { id: "t1", name: "Trening 1 · samodzielnie", note: "", items: T1.map((s, i) => item("t1", i, s)) },
    { id: "t2", name: "Trening 2 · z trenerem", note: "", items: T2.map((s, i) => item("t2", i, s)) },
  ],
};

/** Dane przykładowe do trybu demo: jeden klient z planem w 3. tygodniu i 5 treningami. */
export function demoData(now = Date.now()): { clients: Client[]; programs: Program[]; logs: WorkoutLog[] } {
  // start w poniedziałek dwa tygodnie temu: plan jest zawsze w 3. tygodniu (tygodnie kalendarzowe)
  const start = todayISO(mondayOf(now) - 14 * DAY + 12 * 3600e3);
  const client: Client = {
    id: "demo-klient-tomek",
    name: "Tomek Sz.",
    email: "",
    phone: "",
    goal: "Siła i sylwetka, 2 treningi w tygodniu",
    injuries: "",
    notes: "Klient przykładowy z trybu demo.",
    status: "active",
    createdAt: now - 20 * DAY,
  };
  const plan: Program = {
    ...JSON.parse(JSON.stringify(seedTemplate)),
    id: "demo-plan-tomek",
    kind: "client",
    clientId: client.id,
    startDate: start,
    sourceId: seedTemplate.id,
    updatedAt: now - 17 * DAY,
  };
  const base: Record<string, number> = {
    "podciaganie-neutralne-maszyna": 40, "sciaganie-drazka-szeroko": 45, "wyciskanie-hantli-skos-naprzemiennie": 18, "landmine-press": 15,
    "leg-press": 120, "odwrotne-rozpietki-maszyna": 25, "face-pull": 20, "uginanie-hantli-mlotkowe": 12, "prostowanie-lokci-wyciag-gorny": 22.5,
    "wyciskanie-sztangi-plaska": 60, "wyciskanie-hantli-plaska": 22, "wioslowanie-hantli-lawka": 24, "przyciaganie-jednoracz-wyciag": 30,
    rdl: 70, "wznosy-hantli-bokiem": 8, "wznosy-wyciag-dolny-bokiem": 5, "uginanie-hantli-skos": 10, "skull-crusher": 20,
  };
  // [dzień od startu, indeks treningu]
  const schedule: [number, number][] = [[1, 0], [4, 1], [7, 0], [10, 1], [14, 0]];
  const logs: WorkoutLog[] = schedule.map(([day, ti], k) => {
    const training = plan.trainings[ti];
    const week = Math.floor(day / 7) + 1;
    // ostatni trening najpóźniej 3 godziny przed „teraz” (gdy demo otwarto w poniedziałek rano)
    const startedAt = Math.min(parseDate(start) + day * DAY + 17 * 3600e3, now - 3 * 3600e3 - (schedule.length - 1 - k) * 60e3);
    const sets = itemsForWeek(training, week).flatMap((it) => {
      const lo = parseInt(it.reps, 10);
      const kg = (base[it.exerciseId] ?? 20) + (week >= 3 ? 2.5 : 0);
      return Array.from({ length: it.sets }, (_, n) => ({
        itemId: it.id,
        exerciseId: it.exerciseId,
        n: n + 1,
        kg,
        reps: lo + 2 - n + (week - 1),
        rir: 2,
      }));
    });
    return {
      id: `demo-log-${k + 1}`,
      clientId: client.id,
      programId: plan.id,
      trainingId: training.id,
      week,
      startedAt,
      endedAt: startedAt + 55 * 60e3,
      sets,
      reviewed: k < 3,
      trainerComment: k === 0 ? "Dobry start. Na leg pressie spokojnie możesz dołożyć 5 kg." : "",
      demo: true,
    };
  });
  return { clients: [client], programs: [plan], logs };
}

/** Przykładowe sesje klienta demo: odbyte, dzisiejsza, przyszłe i jedna prośba o termin. */
export function demoSessions(now = Date.now()): Session[] {
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  const at = (offset: number, hh: string) => `${toLocal(addDays(day.getTime(), offset)).slice(0, 10)}T${hh}`;
  const mk = (id: string, start: string, status: Session["status"], createdBy: Session["createdBy"] = "trainer", note = ""): Session => ({
    id,
    clientId: "demo-klient-tomek",
    start,
    durationMin: 60,
    kind: "1:1",
    status,
    note,
    createdBy,
    updatedAt: now,
  });
  return [
    mk("demo-sesja-0", at(-13, "17:00"), "done"),
    mk("demo-sesja-1", at(-6, "17:00"), "done"),
    mk("demo-sesja-2", at(0, "18:00"), "confirmed", "trainer", "Trening 2 z planu"),
    mk("demo-sesja-3", at(3, "18:00"), "requested", "client", "Pasuje mi czwartek po pracy"),
    mk("demo-sesja-4", at(7, "18:00"), "confirmed"),
  ];
}

/** Przykładowy pakiet klienta demo: 4 sesje, 2 odbyte, dzisiejsza i za tydzień zaplanowane. */
export function demoPackages(now = Date.now()): Package[] {
  const d = new Date(now);
  d.setDate(d.getDate() - 20);
  const iso = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
  const until = new Date(d);
  until.setDate(until.getDate() + 45);
  return [
    {
      id: "demo-pakiet-1",
      clientId: "demo-klient-tomek",
      name: "Pakiet 4 sesji",
      sessions: 4,
      kind: "1:1",
      price: 720,
      purchasedAt: iso(d),
      validUntil: iso(until),
      paid: true,
      paidAt: iso(d),
      note: "Przykład z trybu demo",
      status: "active",
      createdAt: d.getTime(),
    },
  ];
}

/**
 * Baza startowa dla konta w chmurze. Identyfikatory wierszy są wspólne dla całej bazy, więc każdy trener
 * dostaje własne kopie z dopiskiem (inaczej drugi trener nie mógłby wczytać bazy: wiersze o tych id należą już do pierwszego).
 */
export function starterFor(tag: string): { exercises: Exercise[]; template: Program } {
  const id = (x: string) => `${x}-${tag}`;
  return {
    exercises: seedExercises.map((e) => ({ ...e, id: id(e.id) })),
    template: {
      ...seedTemplate,
      id: id(seedTemplate.id),
      updatedAt: Date.now(),
      trainings: seedTemplate.trainings.map((t) => ({ ...t, items: t.items.map((i) => ({ ...i, exerciseId: id(i.exerciseId) })) })),
    },
  };
}
