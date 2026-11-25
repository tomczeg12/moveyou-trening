import { norm } from "./importPlan";
import { uid } from "./domain/plan";
import type { Exercise, Id, Program } from "./domain/types";
import { supabase } from "./supabase";
import { createLocalRepo } from "./local";

/** Szablon z wspólnej biblioteki MOVEYOU. */
export interface LibraryPlan {
  program: Program;
  author: string;
  /** Szablon zalogowanego trenera. */
  mine: boolean;
  /** Ćwiczenia autora użyte w planie (do kopiowania). */
  exercises: Exercise[];
  updatedAt: number;
}

/** Udostępnione szablony wszystkich trenerów (tryb demo: własne udostępnione z tej przeglądarki). */
export async function loadLibrary(): Promise<LibraryPlan[]> {
  const sb = supabase();
  if (!sb) {
    const s = await createLocalRepo().loadAll();
    return s.programs
      .filter((p) => p.kind === "template" && p.shared)
      .map((p) => ({ program: p, author: "Ty", mine: true, exercises: s.exercises, updatedAt: p.updatedAt }));
  }
  const { data, error } = await sb.rpc("shared_templates");
  if (error) throw new Error(error.message);
  return ((data ?? []) as { id: string; data: Program; author: string; mine: boolean; exercises: Exercise[]; updated_at: string }[]).map((r) => ({
    program: { ...r.data, id: r.id },
    author: r.author,
    mine: r.mine,
    exercises: r.exercises ?? [],
    updatedAt: Date.parse(r.updated_at),
  }));
}

/**
 * Kopia planu z biblioteki do własnych szablonów. Ćwiczenia dopasowujemy do własnej bazy
 * (to samo id z bazy startowej albo ta sama nazwa / inna nazwa), brakujące dodajemy jako nowe.
 */
export function copyFromLibrary(lp: LibraryPlan, mine: Exercise[]): { program: Program; newExercises: Exercise[] } {
  const byId = new Map(mine.map((e) => [e.id, e]));
  const byName = new Map<string, Exercise>();
  for (const e of mine) for (const n of [e.name, ...e.aliases]) byName.set(norm(n), e);
  const source = new Map(lp.exercises.map((e) => [e.id, e]));
  const created = new Map<Id, Exercise>();
  const newExercises: Exercise[] = [];

  const map = (exId: Id): Id => {
    if (byId.has(exId)) return exId;
    const src = source.get(exId);
    if (!src) return exId;
    const same = [src.name, ...(src.aliases ?? [])].map(norm).map((n) => byName.get(n)).find(Boolean);
    if (same) return same.id;
    const done = created.get(exId);
    if (done) return done.id;
    const copy: Exercise = { ...src, id: uid() };
    created.set(exId, copy);
    newExercises.push(copy);
    return copy.id;
  };

  const p = lp.program;
  const program: Program = {
    ...JSON.parse(JSON.stringify(p)),
    id: uid(),
    kind: "template",
    clientId: null,
    startDate: null,
    sourceId: p.id,
    shared: false,
    libraryAuthor: lp.mine ? undefined : lp.author,
    updatedAt: Date.now(),
    trainings: p.trainings.map((t) => ({ ...t, id: uid(), items: t.items.map((i) => ({ ...i, id: uid(), exerciseId: map(i.exerciseId) })) })),
  };
  return { program, newExercises };
}
