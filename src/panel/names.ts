import type { Client, Id, Package, Session } from "../shared/domain/types";
import { packageMembers, sessionPeople } from "../shared/domain/packages";

/** Imiona osób (para: „Tomasz + Anna”). */
export function namesOf(clients: Client[], ids: Id[]): string {
  return ids.map((id) => clients.find((c) => c.id === id)?.name ?? "Klient").join(" + ");
}

/** Kto jest na sesji: klient, druga osoba z pary albo „Blokada”. */
export const sessionWho = (clients: Client[], x: Pick<Session, "clientId" | "partnerIds">) => (x.clientId ? namesOf(clients, sessionPeople(x)) : "Blokada");

/** Kto korzysta z pakietu (kupujący + druga osoba). */
export const packageWho = (clients: Client[], p: Pick<Package, "clientId" | "partnerIds">) => namesOf(clients, packageMembers(p));
