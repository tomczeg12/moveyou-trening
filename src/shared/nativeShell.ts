// Wspólna obsługa aplikacji na telefon (panel i aplikacja podopiecznego): pasek statusu,
// powrót z logowania (Google, link z maila) i systemowy przycisk Wstecz na Androidzie.
import { Capacitor } from "@capacitor/core";
import { supabase } from "./supabase";
import { activeTheme } from "./theme";

/** Adres powrotu po logowaniu w przeglądarce systemowej (zarejestrowany w AndroidManifest i w Supabase). */
export const NATIVE_REDIRECT = "pl.moveyou.trening://login";

export const isNativeApp = () => Capacitor.isNativePlatform();

/** Zdarzenie „Wstecz”: strona może je przechwycić (preventDefault), inaczej domyślne zachowanie. */
export const BACK_EVENT = "moveyou:wstecz";

let started = false;

export async function startNativeShell(opts: { afterLogin?: () => void } = {}): Promise<void> {
  if (started || !isNativeApp()) return;
  started = true;
  document.documentElement.classList.add("native", `native-${Capacitor.getPlatform()}`);

  try {
    const { StatusBar, Style } = await import("@capacitor/status-bar");
    // ikony paska stanu: jasne na ciemnym motywie, ciemne na jasnym (zmiana motywu: theme.ts)
    await StatusBar.setStyle({ style: activeTheme() === "light" ? Style.Light : Style.Dark });
  } catch {
    /* ignoruj */
  }

  const { App } = await import("@capacitor/app");

  // powrót z logowania: pl.moveyou.trening://login?code=… (PKCE) albo z błędem
  const handleUrl = async (url: string) => {
    if (!url.startsWith(NATIVE_REDIRECT)) return;
    try {
      const { Browser } = await import("@capacitor/browser");
      await Browser.close();
    } catch {
      /* karta mogła się już zamknąć */
    }
    const sb = supabase();
    if (!sb) return;
    const u = new URL(url.replace(/^pl\.moveyou\.trening:\/\//, "https://app/"));
    const hash = new URLSearchParams(u.hash.replace(/^#/, ""));
    const err = u.searchParams.get("error_description") ?? hash.get("error_description");
    if (err) {
      alert(`Logowanie nie powiodło się: ${err}`);
      return;
    }
    const code = u.searchParams.get("code");
    if (code) {
      const { error } = await sb.auth.exchangeCodeForSession(code);
      if (error) alert(`Logowanie nie powiodło się: ${error.message}. Spróbuj jeszcze raz na tym telefonie.`);
      else opts.afterLogin?.();
      return;
    }
    const access_token = hash.get("access_token"), refresh_token = hash.get("refresh_token");
    if (access_token && refresh_token) {
      const { error } = await sb.auth.setSession({ access_token, refresh_token });
      if (!error) opts.afterLogin?.();
    }
  };
  App.addListener("appUrlOpen", ({ url }) => void handleUrl(url));
  const launch = await App.getLaunchUrl();
  if (launch?.url) void handleUrl(launch.url);

  // Wstecz: zamknij okno, potem strona decyduje (aplikacja: powrót do „Trening”), na końcu historia albo zminimalizowanie
  App.addListener("backButton", ({ canGoBack }) => {
    if (document.querySelector(".modal, .sheet, .choice.open")) {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      document.querySelector<HTMLElement>(".sheet-bg")?.click();
      (document.activeElement as HTMLElement | null)?.blur?.();
      return;
    }
    const ev = new Event(BACK_EVENT, { cancelable: true });
    if (!window.dispatchEvent(ev)) return;
    if (canGoBack && location.hash) history.back();
    else void App.minimizeApp();
  });
}
