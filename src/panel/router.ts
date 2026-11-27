import { useEffect, useState } from "react";

/**
 * Routing na hashu. Jedna nawigacja dla trenera i studia:
 *   Pulpit · Kalendarz · Klienci · Pakiety · Plany · Ustawienia (organizacja, zespół, zgłoszenia, biblioteka ćwiczeń).
 * Stare adresy (#studio, #studio-kalendarz, #trenerzy, #cwiczenia…) przekierowują do nowych miejsc.
 * Tylko litery, cyfry i myślniki, więc linki działają też w podglądzie artefaktu.
 */
export type SettingsTab = "organizacja" | "zespol" | "zgloszenia" | "cwiczenia";
export type Route =
  | { page: "pulpit" }
  | { page: "klienci" }
  | { page: "klient"; id: string }
  | { page: "plany" }
  | { page: "plan"; id: string }
  | { page: "kalendarz" }
  | { page: "pakiety" }
  | { page: "ustawienia"; tab?: SettingsTab }
  /** Tryb sesji: id sesji z kalendarza albo „klient-<id>” dla treningu bez sesji w kalendarzu. */
  | { page: "sesja"; id: string };

const TABS: SettingsTab[] = ["organizacja", "zespol", "zgloszenia", "cwiczenia"];
/** Dawne adresy → nowe miejsca (zakładki, zapisane linki, powiadomienia). */
const OLD: Record<string, Route> = {
  studio: { page: "pulpit" },
  "studio-kalendarz": { page: "kalendarz" },
  "studio-klienci": { page: "klienci" },
  "studio-ustawienia": { page: "ustawienia", tab: "organizacja" },
  "studio-cwiczenia": { page: "ustawienia", tab: "cwiczenia" },
  cwiczenia: { page: "ustawienia", tab: "cwiczenia" },
  trenerzy: { page: "ustawienia", tab: "zespol" },
  zgloszenia: { page: "ustawienia", tab: "zgloszenia" },
};

export function parseHash(hash: string): Route {
  const h = hash.replace(/^#/, "");
  if (h.startsWith("studio-klient-")) return { page: "klient", id: h.slice(14) };
  if (h.startsWith("klient-")) return { page: "klient", id: h.slice(7) };
  if (h.startsWith("plan-")) return { page: "plan", id: h.slice(5) };
  if (h.startsWith("sesja-")) return { page: "sesja", id: h.slice(6) };
  if (h === "ustawienia") return { page: "ustawienia" };
  if (h.startsWith("ustawienia-") && TABS.includes(h.slice(11) as SettingsTab)) return { page: "ustawienia", tab: h.slice(11) as SettingsTab };
  if (OLD[h]) return OLD[h];
  if (h === "klienci" || h === "plany" || h === "kalendarz" || h === "pakiety") return { page: h };
  return { page: "pulpit" };
}

export function href(r: Route): string {
  if (r.page === "klient") return `#klient-${r.id}`;
  if (r.page === "plan") return `#plan-${r.id}`;
  if (r.page === "sesja") return `#sesja-${r.id}`;
  if (r.page === "ustawienia") return r.tab ? `#ustawienia-${r.tab}` : "#ustawienia";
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
