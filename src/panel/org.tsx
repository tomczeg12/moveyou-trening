import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { supabase } from "../shared/supabase";
import { loadStudioPeople } from "../shared/studio";
import { loadFeedback } from "../shared/feedback";

/**
 * Struktura organizacji (wspólna dla całego panelu): role zalogowanej osoby i trenerzy studia.
 * Interfejs dopasowuje się sam, bez ręcznego przełącznika:
 * • samodzielny trener (jedna osoba z rolami trenera i administratora) – bez filtrów i etykiet trenerów;
 * • studio z kilkoma trenerami – administrator widzi wszystkich, z filtrem i kolorem trenera;
 * • administrator bez roli trenera – widzi studio, ale nie jest „dostępnym trenerem”.
 * Dostęp do danych pilnuje baza (RLS i funkcje administratora); ten kontekst decyduje tylko o widoku.
 */
export interface OrgTrainer {
  id: string;
  name: string;
}
export interface OrgClient {
  id: string;
  name: string;
  trainerId: string;
}
export interface Org {
  ready: boolean;
  /** Zalogowany: id konta. */
  me: string | null;
  admin: boolean;
  trainer: boolean;
  /** Trenerzy studia (tylko z rolą trenera; administrator bez tej roli nie jest „dostępnym trenerem”). */
  trainers: OrgTrainer[];
  /** Klienci całego studia (dla administratora; trener ma swoich w magazynie danych). */
  clients: OrgClient[];
  /** Filtr trenerów (administrator, co najmniej dwóch trenerów). */
  showFilters: boolean;
  /** Etykiety „trener: …” przy klientach i sesjach. */
  showLabels: boolean;
  /** Samodzielny trener: jedyny trener to zalogowana osoba. */
  solo: boolean;
  /** Otwarte zgłoszenia (administrator) – znacznik przy „Ustawienia”. */
  openRequests: number;
  trainerName(id: string): string;
  /** Sesja należy do zalogowanego trenera (administrator ma w magazynie także sesje innych trenerów). */
  mine(x: { ownerId?: string }): boolean;
  color(id: string): string;
  reload(): void;
}

const COLORS = ["#C8F27C", "#8EC5FF", "#D8BC8E", "#FF9E8E", "#C9A7FF", "#7FE0C2", "#F5D76E", "#FFB0D9"];

const Ctx = createContext<Org | null>(null);
export const useOrg = (): Org => {
  const v = useContext(Ctx);
  if (!v) throw new Error("useOrg poza OrgProvider");
  return v;
};

export function OrgProvider({ admin, trainer, children }: { admin: boolean; trainer: boolean; children: ReactNode }) {
  const [me, setMe] = useState<string | null>(null);
  const [trainers, setTrainers] = useState<OrgTrainer[]>([]);
  const [clients, setClients] = useState<OrgClient[]>([]);
  const [openRequests, setOpen] = useState(0);
  const [ready, setReady] = useState(!admin);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    let stop = false;
    void (async () => {
      const uid = (await supabase()?.auth.getSession())?.data.session?.user.id ?? (supabase() ? null : "demo");
      if (stop) return;
      setMe(uid);
      if (!admin) {
        setReady(true);
        return;
      }
      const [people, feedback] = await Promise.all([loadStudioPeople().catch(() => null), loadFeedback().catch(() => [])]);
      if (stop) return;
      setTrainers(people?.trainers ?? []);
      setClients(people?.clients ?? []);
      setOpen(feedback.filter((f) => !f.done).length);
      setReady(true);
    })();
    return () => {
      stop = true;
    };
  }, [admin, tick]);

  const value = useMemo<Org>(() => {
    const list = admin ? trainers : me ? [{ id: me, name: "Ty" }] : [];
    const multi = list.length > 1;
    const index = new Map(list.map((t, i) => [t.id, i]));
    return {
      ready,
      me,
      admin,
      trainer,
      trainers: list,
      clients,
      showFilters: admin && multi,
      showLabels: admin && (multi || !trainer),
      // samodzielny trener: administrator i jedyny trener w jednym (zwykły trener nie zna składu studia)
      solo: admin && trainer && list.length <= 1,
      openRequests,
      trainerName: (id) => (id === me && trainer && !multi ? "Ty" : (list.find((t) => t.id === id)?.name ?? "Trener")),
      color: (id) => COLORS[(index.get(id) ?? 0) % COLORS.length],
      mine: (x) => !x.ownerId || !me || x.ownerId === me,
      reload,
    };
  }, [admin, trainer, trainers, clients, me, ready, openRequests, reload]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
