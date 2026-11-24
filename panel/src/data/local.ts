import { demoData, seedExercises, seedTemplate } from "../domain/seed";
import type { Id } from "../domain/types";
import { emptySnapshot, type Collection, type Doc, type Repo, type Snapshot } from "./repo";

const KEY = "moveyou-panel-demo-v1";

function read(): Snapshot | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Snapshot) : null;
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
    return { ...emptySnapshot(), exercises: seedExercises, programs: [{ ...seedTemplate, updatedAt: Date.now() }, ...demo.programs], clients: demo.clients, logs: demo.logs };
  }

  const list = (col: Collection) => snap[col] as unknown as Doc[];

  return {
    mode: "demo",
    async loadAll() {
      return JSON.parse(JSON.stringify(snap)) as Snapshot;
    },
    async save(col, doc) {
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
      (snap as unknown as Record<Collection, Doc[]>)[col] = list(col).filter((d) => d.id !== id);
      write();
    },
    reset() {
      snap = seeded();
      write();
    },
  };
}
