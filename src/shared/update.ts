import { useEffect, useState } from "react";

/**
 * Wykrywanie nowej wersji strony. Panel i aplikacja bywają otwarte godzinami, a przejścia między
 * zakładkami nie przeładowują strony, więc po wdrożeniu przeglądarka dalej pokazuje stary wygląd.
 * Co kilka minut (i po powrocie do karty) pobieramy świeży index.html i porównujemy nazwę głównego
 * pliku JS (ma hash w nazwie). Inna nazwa = nowa wersja → pokazujemy „Odśwież”.
 */
const ENTRY = /assets\/(?:app|panel)-[\w-]+\.js/;

function currentEntry(): string | null {
  for (const s of Array.from(document.querySelectorAll<HTMLScriptElement>("script[type=module][src]"))) {
    const m = s.getAttribute("src")?.match(ENTRY);
    if (m) return m[0];
  }
  return null; // tryb deweloperski (pliki z /src) – nic nie sprawdzamy
}

export async function newVersionAvailable(): Promise<boolean> {
  const mine = currentEntry();
  if (!mine) return false;
  try {
    const res = await fetch(location.pathname, { cache: "no-store", headers: { Accept: "text/html" } });
    if (!res.ok) return false;
    const latest = (await res.text()).match(ENTRY)?.[0];
    return !!latest && latest !== mine;
  } catch {
    return false; // bez zasięgu sprawdzimy później
  }
}

export function useNewVersion(intervalMs = 5 * 60 * 1000): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!currentEntry()) return;
    let stop = false;
    const check = () => {
      if (!stop && document.visibilityState === "visible") void newVersionAvailable().then((x) => !stop && x && setReady(true));
    };
    const t = setInterval(check, intervalMs);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    check();
    return () => {
      stop = true;
      clearInterval(t);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
    };
  }, [intervalMs]);
  return ready;
}
