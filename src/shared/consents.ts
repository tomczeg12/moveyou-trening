import { supabase } from "./supabase";

export interface ConsentInfo {
  version: string;
  givenAt: string;
}

/** Zgody RODO klientów zalogowanego trenera (id klienta → zgoda). Tryb demo i brak migracji: pusta mapa. */
export async function loadClientConsents(): Promise<Map<string, ConsentInfo>> {
  const sb = supabase();
  if (!sb) return new Map();
  const { data, error } = await sb.rpc("client_consents");
  if (error) return new Map();
  return new Map(((data ?? []) as { client_id: string; version: string; given_at: string }[]).map((r) => [r.client_id, { version: r.version, givenAt: r.given_at }]));
}
