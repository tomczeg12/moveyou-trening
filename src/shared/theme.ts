/**
 * Motyw: ciemny (domyślny, identyfikacja MOVEYOU), jasny albo jak w systemie. Wybór zapisany w tym urządzeniu
 * (wspólny dla aplikacji i panelu – ta sama domena). Atrybut <html data-theme="dark|light"> ustawia już skrypt
 * w index.html przed pierwszym malowaniem (bez mignięcia); ten moduł zmienia go po wyborze w ustawieniach
 * i przy zmianie motywu systemu.
 */
export type ThemePref = "dark" | "light" | "system";
export const THEME_KEY = "moveyou-theme";

export const THEME_OPTIONS: { value: ThemePref; label: string }[] = [
  { value: "dark", label: "Ciemny" },
  { value: "light", label: "Jasny" },
  { value: "system", label: "Jak w systemie" },
];

export function themePref(): ThemePref {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === "light" || v === "system" ? v : "dark";
  } catch {
    return "dark";
  }
}

const systemLight = () => typeof matchMedia === "function" && matchMedia("(prefers-color-scheme: light)").matches;

/** Motyw, który faktycznie obowiązuje teraz. */
export function activeTheme(pref: ThemePref = themePref()): "dark" | "light" {
  return pref === "system" ? (systemLight() ? "light" : "dark") : pref;
}

const BG = { dark: "#0A0A0B", light: "#F4F3EF" };

export function applyTheme(pref: ThemePref = themePref()) {
  const t = activeTheme(pref);
  const root = document.documentElement;
  root.dataset.theme = t;
  root.style.colorScheme = t;
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", BG[t]));
  document.querySelectorAll('meta[name="color-scheme"]').forEach((m) => m.setAttribute("content", t));
  // iPhone (aplikacja z ekranu początkowego): styl paska stanu obowiązuje od następnego uruchomienia; do tego czasu
  // pod białym zegarem zostaje ciemny pas (CSS: body::before)
  document.querySelectorAll('meta[name="apple-mobile-web-app-status-bar-style"]').forEach((m) => m.setAttribute("content", t === "light" ? "default" : "black-translucent"));
  void nativeStatusBar(t);
}

/** Aplikacja na Androida: ciemne ikony paska stanu na jasnym motywie. */
async function nativeStatusBar(t: "dark" | "light") {
  const cap = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  if (!cap?.isNativePlatform?.()) return;
  try {
    const { StatusBar, Style } = await import("@capacitor/status-bar");
    await StatusBar.setStyle({ style: t === "light" ? Style.Light : Style.Dark });
  } catch {
    /* starsza wersja aplikacji bez wtyczki */
  }
}

export function setThemePref(pref: ThemePref) {
  try {
    localStorage.setItem(THEME_KEY, pref);
  } catch {
    /* tryb prywatny: motyw tylko do zamknięcia karty */
  }
  applyTheme(pref);
  window.dispatchEvent(new CustomEvent("moveyou-theme", { detail: pref }));
}

let watching = false;
/** Start aplikacji: zastosuj zapisany motyw i reaguj na zmianę motywu systemu oraz na wybór w drugiej karcie. */
export function initTheme() {
  applyTheme();
  if (watching) return;
  watching = true;
  if (typeof matchMedia === "function") matchMedia("(prefers-color-scheme: light)").addEventListener?.("change", () => themePref() === "system" && applyTheme());
  window.addEventListener("storage", (e) => e.key === THEME_KEY && applyTheme());
}
