import { supabase } from "./supabase";
import type { Intake } from "./domain/intake";

/** Tryb demo: wywiady w tej przeglądarce (wspólne dla panelu i aplikacji). */
export const INTAKE_DEMO_KEY = "moveyou-intake-demo";

export function demoIntakes(): Record<string, Intake> {
  try {
    return JSON.parse(localStorage.getItem(INTAKE_DEMO_KEY) ?? "{}") as Record<string, Intake>;
  } catch {
    return {};
  }
}

export function saveDemoIntake(clientId: string, intake: Intake) {
  try {
    localStorage.setItem(INTAKE_DEMO_KEY, JSON.stringify({ ...demoIntakes(), [clientId]: intake }));
  } catch {
    /* prywatne okno */
  }
}

/** Wywiady klientów zalogowanego trenera (id klienta → wywiad). Brak migracji 0018: pusta mapa. */
export async function loadIntakes(): Promise<Map<string, Intake>> {
  const sb = supabase();
  if (!sb) return new Map(Object.entries(demoIntakes()));
  const { data, error } = await sb.from("intakes").select("client_id, data").limit(5000);
  if (error) return new Map();
  return new Map(((data ?? []) as { client_id: string; data: Intake }[]).map((r) => [r.client_id, r.data]));
}

/** Trener oznacza wywiad jako przeczytany. */
export async function markIntakeReviewed(clientId: string, intake: Intake): Promise<void> {
  const next = { ...intake, reviewed: true };
  const sb = supabase();
  if (!sb) return saveDemoIntake(clientId, next);
  const { error } = await sb.from("intakes").update({ data: next }).eq("client_id", clientId);
  if (error) throw new Error(error.message);
}
