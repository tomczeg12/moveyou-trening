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
  | { page: "cwiczenia" }
  | { page: "kalendarz" }
  | { page: "pakiety" }
  /** Lista trenerów (tylko administrator). */
  | { page: "trenerzy" }
  /** Widok właściciela studia i zgłoszenia (tylko administrator). */
  | { page: "studio" }
  | { page: "zgloszenia" }
  /** Klienci całego studia (administrator, tylko odczyt). */
  | { page: "studio-klienci" }
  | { page: "studio-klient"; id: string }
  /** Kalendarz wszystkich trenerów i ustawienia studia (administrator). */
  | { page: "studio-kalendarz" }
  | { page: "studio-ustawienia" }
  | { page: "studio-cwiczenia" }
  /** Tryb sesji: id sesji z kalendarza albo „klient-<id>” dla treningu bez sesji w kalendarzu. */
  | { page: "sesja"; id: string };

export function parseHash(hash: string): Route {
  const h = hash.replace(/^#/, "");
  if (h.startsWith("studio-klient-")) return { page: "studio-klient", id: h.slice(14) };
  if (h === "studio-klienci" || h === "studio-kalendarz" || h === "studio-ustawienia" || h === "studio-cwiczenia") return { page: h };
  if (h.startsWith("klient-")) return { page: "klient", id: h.slice(7) };
  if (h.startsWith("plan-")) return { page: "plan", id: h.slice(5) };
  if (h.startsWith("sesja-")) return { page: "sesja", id: h.slice(6) };
  if (h === "klienci" || h === "plany" || h === "cwiczenia" || h === "kalendarz" || h === "pakiety" || h === "trenerzy" || h === "studio" || h === "zgloszenia") return { page: h };
  return { page: "pulpit" };
}

export function href(r: Route): string {
  if (r.page === "klient") return `#klient-${r.id}`;
  if (r.page === "plan") return `#plan-${r.id}`;
  if (r.page === "sesja") return `#sesja-${r.id}`;
  if (r.page === "studio-klient") return `#studio-klient-${r.id}`;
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
