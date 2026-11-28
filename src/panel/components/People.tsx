import type { Session } from "../../shared/domain/types";
import { sessionPeople } from "../../shared/domain/packages";
import { namesOf, type Named } from "../names";

/**
 * Osoby na sesji; kto z pary nie przyjdzie, jest przekreślony (z podpowiedzią).
 * `short`: same imiona (wąski kafelek w kalendarzu tygodnia).
 */
export function SessionPeople({ clients, s, short = false }: { clients: Named[]; s: Pick<Session, "clientId" | "partnerIds" | "absentIds" | "start">; short?: boolean }) {
  if (!s.clientId) return <>Blokada</>;
  const future = new Date(s.start).getTime() > Date.now();
  const ids = sessionPeople(s);
  return (
    <>
      {ids.map((id, i) => {
        const full = namesOf(clients, [id]);
        const name = short && ids.length > 1 ? full.split(" ")[0] : full;
        const gone = (s.absentIds ?? []).includes(id);
        return (
          <span key={id}>
            {i > 0 && " + "}
            {gone ? (
              <s className="gone" title={future ? `${full} nie przyjdzie` : `${full}: nieobecność`}>
                {name}
              </s>
            ) : (
              name
            )}
          </span>
        );
      })}
    </>
  );
}

/** Osoby z pary, które nie przyjdą (pełne imiona), np. do pulpitu. */
export const absentNames = (clients: Named[], s: Pick<Session, "absentIds">) => namesOf(clients, s.absentIds ?? []);
