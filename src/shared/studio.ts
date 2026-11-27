import { supabase } from "./supabase";
import { createLocalRepo } from "./local";
import type { Package, Session } from "./domain/types";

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
