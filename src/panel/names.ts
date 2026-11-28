import { useMemo } from "react";
import type { Id, Package, Session } from "../shared/domain/types";
import { useStore } from "./data/store";
import { useOrg } from "./org";

/** Osoba z imieniem: klient trenera (magazyn danych) albo klient studia (administrator). */
export type Named = { id: Id; name: string };

/**
 * Wszyscy klienci, których imiona może zobaczyć zalogowana osoba: własni (trener) i całego studia (administrator –
 * sesje, prośby i pakiety innych trenerów nie mają klientów w magazynie danych, stąd wcześniej „Klient”).
 */
export function usePeople(): Named[] {
  const s = useStore();
  const org = useOrg();
  return useMemo(() => {
    const own = new Set(s.clients.map((c) => c.id));
    return [...s.clients, ...org.clients.filter((c) => !own.has(c.id))];
  }, [s.clients, org.clients]);
}
export const nameOf = (people: Named[], id: Id | null | undefined) => people.find((c) => c.id === id)?.name ?? "Klient";
import { packageMembers, sessionPeople } from "../shared/domain/packages";

/** Imiona osób (para: „Tomasz + Anna”). */
export function namesOf(clients: Named[], ids: Id[]): string {
  return ids.map((id) => nameOf(clients, id)).join(" + ");
}

/** Kto jest na sesji: klient, druga osoba z pary albo „Blokada”. */
export const sessionWho = (clients: Named[], x: Pick<Session, "clientId" | "partnerIds" | "absentIds"> & { start?: string }) =>
  x.clientId
    ? sessionPeople(x)
        .map((id) => `${namesOf(clients, [id])}${(x.absentIds ?? []).includes(id) ? (x.start && new Date(x.start).getTime() > Date.now() ? " (nie przyjdzie)" : " (nieob.)") : ""}`)
        .join(" + ")
    : "Blokada";

/** Kto korzysta z pakietu (kupujący + druga osoba). */
export const packageWho = (clients: Named[], p: Pick<Package, "clientId" | "partnerIds">) => namesOf(clients, packageMembers(p));
