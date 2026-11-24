import { useEffect, useState } from "react";

/**
 * Prosty routing na hashu (#pulpit, #klienci, #klient-<id>, #plany, #plan-<id>, #cwiczenia).
 * Tylko litery, cyfry i myślniki, więc linki działają też w podglądzie artefaktu.
 */
export type Route =
  | { page: "pulpit" }
  | { page: "klienci" }
  | { page: "klient"; id: string }
  | { page: "plany" }
  | { page: "plan"; id: string }
  | { page: "cwiczenia" };

export function parseHash(hash: string): Route {
  const h = hash.replace(/^#/, "");
  if (h.startsWith("klient-")) return { page: "klient", id: h.slice(7) };
  if (h.startsWith("plan-")) return { page: "plan", id: h.slice(5) };
  if (h === "klienci" || h === "plany" || h === "cwiczenia") return { page: h };
  return { page: "pulpit" };
}

export function href(r: Route): string {
  if (r.page === "klient") return `#klient-${r.id}`;
  if (r.page === "plan") return `#plan-${r.id}`;
  return `#${r.page}`;
}

export function go(r: Route) {
  const h = href(r);
  if (location.hash !== h) location.hash = h;
  window.scrollTo(0, 0);
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseHash(location.hash));
  useEffect(() => {
    const on = () => setRoute(parseHash(location.hash));
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}
