import type { SupabaseClient } from "@supabase/supabase-js";
import { activeProgram, logsFor } from "./domain/plan";
import type { Exercise, Id, Program, WorkoutLog } from "./domain/types";
import { createLocalRepo } from "./local";

export interface AthleteData {
  client: { id: Id; name: string };
  program: Program | undefined;
  exercises: Exercise[];
  logs: WorkoutLog[];
}

export type AthleteLoad = { kind: "ok"; data: AthleteData } | { kind: "unlinked"; email: string } | { kind: "no-clients" };

/** Dostęp do danych z perspektywy podopiecznego: tylko jego plan, ćwiczenia trenera i jego treningi. */
export interface AthleteBackend {
  mode: "demo" | "cloud";
  load(): Promise<AthleteLoad>;
  /** Zapis zakończonego treningu. Ponowienie tego samego id nie tworzy duplikatu. */
  insertLog(log: WorkoutLog): Promise<void>;
  /**
   * Poprawka zakończonego treningu. Komentarz trenera zostaje, a trening wraca do „do przejrzenia”,
   * żeby trener zobaczył zmianę.
   */
  updateLog(log: WorkoutLog): Promise<void>;
  /** Usunięcie treningu wpisanego przez pomyłkę. */
  deleteLog(id: Id): Promise<void>;
}

/** Wspólna reguła poprawki: podopieczny nie zmienia komentarza trenera, a poprawiony trening trener widzi jako nowy. */
export function applyClientEdit(edited: WorkoutLog, current: WorkoutLog | undefined): WorkoutLog {
  return {
    ...edited,
    clientId: current?.clientId ?? edited.clientId,
    programId: current?.programId ?? edited.programId,
    trainerComment: current?.trainerComment ?? edited.trainerComment,
    reviewed: false,
    editedAt: edited.editedAt ?? Date.now(),
  };
}

const DEMO_CLIENT_KEY = "moveyou-app-demo-client";

/**
 * Tryb demo: te same dane co panel trenera w tej przeglądarce (wspólny localStorage na jednej domenie).
 * Plan zmieniony w panelu widać w aplikacji, a trening zapisany w aplikacji trafia do panelu.
 */
export function createDemoAthlete(): AthleteBackend & { clients(): Promise<{ id: Id; name: string }[]>; pick(id: Id): void } {
  const repo = createLocalRepo();
  const picked = () => {
    try {
      return localStorage.getItem(DEMO_CLIENT_KEY);
    } catch {
      return null;
    }
  };
  return {
    mode: "demo",
    async clients() {
      const s = await repo.loadAll();
      return s.clients.filter((c) => c.status === "active" && activeProgram(s.programs, c.id)).map((c) => ({ id: c.id, name: c.name }));
    },
    pick(id) {
      try {
        localStorage.setItem(DEMO_CLIENT_KEY, id);
      } catch {
        /* bez pamięci przeglądarki wybór obowiązuje do odświeżenia */
      }
    },
    async load() {
      const s = await repo.loadAll();
      const withPlan = s.clients.filter((c) => c.status === "active" && activeProgram(s.programs, c.id));
      const client = withPlan.find((c) => c.id === picked()) ?? withPlan[0];
      if (!client) return { kind: "no-clients" };
      return {
        kind: "ok",
        data: { client: { id: client.id, name: client.name }, program: activeProgram(s.programs, client.id), exercises: s.exercises, logs: logsFor(s.logs, client.id) },
      };
    },
    async insertLog(log) {
      await repo.save("logs", log);
    },
    async updateLog(log) {
      const s = await repo.loadAll();
      await repo.save("logs", applyClientEdit(log, s.logs.find((l) => l.id === log.id)));
    },
    async deleteLog(id) {
      await repo.remove("logs", id);
    },
  };
}

/**
 * Tryb chmury. Po zalogowaniu funkcja claim_client łączy konto z profilem klienta,
 * który trener założył z tym samym adresem e-mail. Reguły RLS ograniczają odczyt do własnych danych.
 */
export function createCloudAthlete(sb: SupabaseClient, email: string): AthleteBackend {
  return {
    mode: "cloud",
    async load() {
      const claim = await sb.rpc("claim_client");
      if (claim.error) throw new Error(`Nie udało się połączyć konta: ${claim.error.message}`);
      const me = ((claim.data ?? []) as { id: string; name: string }[])[0];
      if (!me) return { kind: "unlinked", email };
      const [programs, exercises, logs] = await Promise.all([
        sb.from("programs").select("id, data").eq("client_id", me.id),
        sb.from("exercises").select("id, data").limit(5000),
        sb.from("workout_logs").select("id, data").eq("client_id", me.id).limit(5000),
      ]);
      for (const r of [programs, exercises, logs]) if (r.error) throw new Error(`Nie udało się wczytać planu: ${r.error.message}`);
      const map = <T,>(rows: unknown) => ((rows ?? []) as { id: string; data: T }[]).map((r) => ({ ...r.data, id: r.id }) as T);
      const progs = map<Program>(programs.data);
      return {
        kind: "ok",
        data: {
          client: { id: me.id, name: me.name },
          program: activeProgram(progs, me.id),
          exercises: map<Exercise>(exercises.data),
          logs: logsFor(map<WorkoutLog>(logs.data), me.id),
        },
      };
    },
    async insertLog(log) {
      const { error } = await sb.from("workout_logs").insert({ id: log.id, client_id: log.clientId, data: log });
      // 23505 = taki trening już jest (poprzednia próba doszła, ale odpowiedź się zgubiła)
      if (error && error.code !== "23505") throw new Error(error.message);
    },
    async updateLog(log) {
      // funkcja w bazie zachowuje komentarz trenera i oznacza trening do ponownego przejrzenia
      const { error } = await sb.rpc("update_my_log", { p_id: log.id, p_data: log });
      if (error) throw new Error(error.message);
    },
    async deleteLog(id) {
      const { error } = await sb.rpc("delete_my_log", { p_id: id });
      if (error) throw new Error(error.message);
    },
  };
}
