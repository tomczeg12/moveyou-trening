import { defaultAvailability } from "./domain/calendar";
import { defaultOffers } from "./domain/packages";
import { demoData, demoPackages, demoSessions, seedExercises, seedTemplate } from "./domain/seed";
import type { Id } from "./domain/types";
import { emptySnapshot, type Collection, type Doc, type Repo, type Snapshot } from "./repo";

/** Wspólny klucz panelu i aplikacji podopiecznego: w trybie demo obie strony pracują na tych samych danych. */
export const DEMO_KEY = "moveyou-panel-demo-v1";
const KEY = DEMO_KEY;

function read(): Snapshot | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Snapshot>;
    const s = { ...emptySnapshot(), ...parsed } as Snapshot;
    // dane demo zapisane przed dodaniem pakietów: przykładowy pakiet klienta demo
    if (!("packages" in parsed) && s.clients.some((c) => c.id === "demo-klient-tomek")) s.packages = demoPackages();
    // dane demo zapisane przed dodaniem kalendarza: uzupełniamy godziny pracy i przykładowe sesje
    // cennik w ustawieniach (klient kupuje pakiety z cennika trenera)
    s.settings = s.settings.map((x) => (x.id === "availability" && !x.offers?.length ? { ...x, offers: defaultOffers() } : x));
    if (!s.settings.length) {
      s.settings = [{ ...defaultAvailability(), offers: defaultOffers() }];
      if (!s.sessions.length && s.clients.some((c) => c.id === "demo-klient-tomek")) s.sessions = demoSessions();
    }
    return s;
  } catch {
    return null;
  }
}

/** Tryb demo: wszystko w localStorage tej przeglądarki, na start dane przykładowe. */
export function createLocalRepo(): Repo & { reset(): void } {
  let snap: Snapshot = read() ?? seeded();
  const write = () => {
    try {
      localStorage.setItem(KEY, JSON.stringify(snap));
    } catch {
      /* prywatne okno lub zablokowana pamięć – dane zostają tylko w tej karcie */
    }
  };
  write();

  function seeded(): Snapshot {
    const demo = demoData();
    return {
      ...emptySnapshot(),
      exercises: seedExercises,
      programs: [{ ...seedTemplate, updatedAt: Date.now() }, ...demo.programs],
      clients: demo.clients,
      logs: demo.logs,
      sessions: demoSessions(),
      settings: [{ ...defaultAvailability(), offers: defaultOffers() }],
      packages: demoPackages(),
      series: [],
      waitlist: [],
    };
  }

  // Panel i aplikacja mogą być otwarte jednocześnie w dwóch kartach: przed każdym odczytem i zapisem
  // bierzemy najnowszy stan z localStorage, żeby nie nadpisać zmian z drugiej karty.
  const refresh = () => {
    snap = read() ?? snap;
  };
  const list = (col: Collection) => snap[col] as unknown as Doc[];

  return {
    mode: "demo",
    async loadAll() {
      refresh();
      return JSON.parse(JSON.stringify(snap)) as Snapshot;
    },
    async save(col, doc) {
      refresh();
      const arr = list(col);
      const i = arr.findIndex((d) => d.id === doc.id);
      if (i >= 0) arr[i] = doc;
      else arr.push(doc);
      write();
    },
    async saveMany(col, docs) {
      for (const d of docs) await this.save(col, d);
    },
    async remove(col: Collection, id: Id) {
      refresh();
      (snap as unknown as Record<Collection, Doc[]>)[col] = list(col).filter((d) => d.id !== id);
      write();
    },
    reset() {
      snap = seeded();
      write();
    },
  };
}
