import { supabase } from "./supabase";
import { createLocalRepo } from "./local";
import type { Client, Package, Program, Session, WorkoutLog } from "./domain/types";

export interface StudioTrainer {
  id: string;
  name: string;
  email: string;
}
export type StudioSession = Session & { trainerId: string; clientName: string | null };
export type StudioPackage = Package & { trainerId: string; clientName: string | null };
export interface StudioData {
  trainers: StudioTrainer[];
  sessions: StudioSession[];
  packages: StudioPackage[];
}

/** Dane całego studia w zakresie [from, to) (YYYY-MM-DD…) – tylko administrator. Tryb demo: jeden trener. */
export async function loadStudio(from: string, to: string): Promise<StudioData> {
  const sb = supabase();
  if (!sb) {
    const s = await createLocalRepo().loadAll();
    const name = (id: string | null) => s.clients.find((c) => c.id === id)?.name ?? null;
    return {
      trainers: [{ id: "demo", name: "Ty (demo)", email: "" }],
      sessions: s.sessions.filter((x) => x.start >= from && x.start < to).map((x) => ({ ...x, trainerId: "demo", clientName: name(x.clientId) })),
      packages: s.packages.filter((p) => p.purchasedAt >= from.slice(0, 10) && p.purchasedAt < to.slice(0, 10)).map((p) => ({ ...p, trainerId: "demo", clientName: name(p.clientId) })),
    };
  }
  const { data, error } = await sb.rpc("studio_overview", { p_from: from, p_to: to });
  if (error) throw new Error(error.message);
  return data as StudioData;
}

export interface TrainerStats {
  done: number;
  noShow: number;
  cancelledFree: number;
  cancelledLate: number;
  planned: number;
  sold: number;
  revenue: number;
  paid: number;
  unpaid: number;
}

/** Podsumowanie miesiąca na trenera. */
export function studioStats(d: StudioData, now = Date.now()): Map<string, TrainerStats> {
  const m = new Map<string, TrainerStats>();
  const get = (id: string) => {
    let x = m.get(id);
    if (!x) m.set(id, (x = { done: 0, noShow: 0, cancelledFree: 0, cancelledLate: 0, planned: 0, sold: 0, revenue: 0, paid: 0, unpaid: 0 }));
    return x;
  };
  for (const t of d.trainers) get(t.id);
  for (const s of d.sessions) {
    if (!s.clientId) continue;
    const x = get(s.trainerId);
    // potwierdzona sesja, której czas minął, liczy się jak odbyta (tak samo jak w saldzie pakietów)
    const ended = s.status === "confirmed" && Date.parse(s.start) + (s.durationMin ?? 60) * 60_000 <= now;
    if (s.status === "done" || ended) x.done++;
    else if (s.status === "no-show") x.noShow++;
    else if (s.status === "cancelled") s.lateCancel ? x.cancelledLate++ : x.cancelledFree++;
    else if (s.status === "confirmed" && Date.parse(s.start) >= now - 864e5) x.planned++;
  }
  for (const p of d.packages) {
    if (p.status === "pending") continue;
    const x = get(p.trainerId);
    x.sold++;
    x.revenue += p.price;
    if (p.paid) x.paid += p.price;
    else x.unpaid += p.price;
  }
  return m;
}

// ---------- klienci całego studia (administrator, tylko odczyt) ----------
export interface StudioClientRow {
  id: string;
  name: string;
  status: string;
  goal: string | null;
  trainerId: string;
  trainerName: string | null;
  appLinked: boolean;
  logs: number;
  lastLog: number | null;
  nextSession: string | null;
  toReview?: number;
  plan?: { name: string; startDate: string | null; weeks: number } | null;
}
export interface StudioClientDetail {
  client: Client & { trainerId: string };
  trainerName: string | null;
  programs: Program[];
  logs: WorkoutLog[];
  sessions: Session[];
  packages: Package[];
  exercises: { id: string; name: string }[];
}

export async function loadStudioClients(): Promise<StudioClientRow[]> {
  const sb = supabase();
  if (!sb) {
    const s = await createLocalRepo().loadAll();
    return s.clients.map((c) => {
      const logs = s.logs.filter((l) => l.clientId === c.id);
      const next = s.sessions.filter((x) => x.clientId === c.id && (x.status === "confirmed" || x.status === "requested") && x.start >= toLocalNow()).map((x) => x.start).sort()[0] ?? null;
      return { id: c.id, name: c.name, status: c.status, goal: c.goal, trainerId: "demo", trainerName: "Ty (demo)", appLinked: !!c.appLinked, logs: logs.length, lastLog: logs.length ? Math.max(...logs.map((l) => l.startedAt)) : null, nextSession: next };
    });
  }
  const { data, error } = await sb.rpc("studio_clients", { p_client: null });
  if (error) throw new Error(error.message);
  return (data ?? []) as StudioClientRow[];
}

export async function loadStudioClient(id: string): Promise<StudioClientDetail | null> {
  const sb = supabase();
  if (!sb) {
    const s = await createLocalRepo().loadAll();
    const c = s.clients.find((x) => x.id === id);
    if (!c) return null;
    const mine = (x: { clientId: string | null; partnerIds?: string[] }) => x.clientId === id || (x.partnerIds ?? []).includes(id);
    return {
      client: { ...c, trainerId: "demo" },
      trainerName: "Ty (demo)",
      programs: s.programs.filter((p) => p.clientId === id),
      logs: s.logs.filter((l) => l.clientId === id).sort((a, b) => b.startedAt - a.startedAt),
      sessions: s.sessions.filter(mine).sort((a, b) => b.start.localeCompare(a.start)),
      packages: s.packages.filter(mine),
      exercises: s.exercises.map((e) => ({ id: e.id, name: e.name })),
    };
  }
  const { data, error } = await sb.rpc("studio_clients", { p_client: id });
  if (error) throw new Error(error.message);
  return (data as StudioClientDetail | null) ?? null;
}
const toLocalNow = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16);

/** Trenerzy i klienci (aktywni) do formularzy właściciela: kalendarz studia, własny cennik. */
export interface StudioPeople {
  trainers: { id: string; name: string }[];
  clients: { id: string; name: string; trainerId: string }[];
}
export async function loadStudioPeople(): Promise<StudioPeople> {
  const sb = supabase();
  if (!sb) {
    const s = await createLocalRepo().loadAll();
    return { trainers: [{ id: "demo", name: "Ty (demo)" }], clients: s.clients.filter((c) => c.status !== "archived").map((c) => ({ id: c.id, name: c.name, trainerId: "demo" })) };
  }
  const { data, error } = await sb.rpc("studio_people");
  if (error) throw new Error(error.message);
  return data as StudioPeople;
}

/** Zapis sesji przez właściciela w kalendarzu dowolnego trenera (baza: reguła „wlasciciel_sesje”). */
export async function saveStudioSession(trainerId: string, s: Session): Promise<void> {
  const sb = supabase();
  if (!sb) {
    await createLocalRepo().save("sessions", s);
    return;
  }
  const { error } = await sb.from("sessions").upsert({ id: s.id, trainer_id: trainerId, client_id: s.clientId, data: s });
  if (error) throw new Error(error.message);
}

/** Administrator dodaje podopiecznych przypisanych do wybranego trenera (dane podstawowe; plan i pakiet ustala trener). */
export async function adminCreateClients(trainerId: string, list: Client[]): Promise<void> {
  const sb = supabase();
  if (!sb) throw new Error("Przypisywanie innym trenerom działa po połączeniu z chmurą");
  const { error } = await sb.rpc("admin_create_clients", {
    p_trainer: trainerId,
    p_clients: list.map((c) => ({ id: c.id, name: c.name, email: c.email, phone: c.phone, goal: c.goal, injuries: c.injuries, notes: c.notes })),
  });
  if (error) throw new Error(error.message);
}

/** Dane do listy klientów studia (administrator): plany i treningi bez szczegółów, pakiety, sesje. */
export interface StudioStats {
  programs: Program[];
  logs: WorkoutLog[];
  packages: (Package & { trainerId: string })[];
  sessions: (Session & { trainerId: string })[];
  noShowCounts: Record<string, boolean>;
}
export async function loadStudioStats(): Promise<StudioStats | null> {
  const sb = supabase();
  if (!sb) return null;
  const { data, error } = await sb.rpc("studio_client_stats");
  if (error) throw new Error(error.message);
  return data as StudioStats;
}

/** Administrator: status klienta dowolnego trenera (aktywny / pauza / archiwum). */
export async function adminSetClientStatus(clientId: string, status: "active" | "paused" | "archived"): Promise<void> {
  const sb = supabase();
  if (!sb) throw new Error("Tylko w wersji z bazą danych");
  const { error } = await sb.rpc("admin_set_client_status", { p_client: clientId, p_status: status });
  if (error) throw new Error(error.message);
}
/** Administrator: usunięcie klienta na stałe (RODO) – tylko z archiwum. */
export async function adminDeleteClient(clientId: string): Promise<void> {
  const sb = supabase();
  if (!sb) throw new Error("Tylko w wersji z bazą danych");
  const { error } = await sb.rpc("admin_delete_client", { p_client: clientId });
  if (error) throw new Error(error.message);
}
