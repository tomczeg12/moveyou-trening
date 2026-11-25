// Funkcje dostępne tylko w aplikacji na iPhone'a (Capacitor). W przeglądarce każda z nich nic nie robi,
// a wtyczki ładują się dopiero na urządzeniu, więc wersja webowa nie pobiera ich kodu.
import { Capacitor } from "@capacitor/core";

export const isNative = () => Capacitor.isNativePlatform();

const REST_ID = 7001;

export type NativeNotify = "granted" | "denied" | "default";

export async function nativeNotifyState(): Promise<NativeNotify> {
  if (!isNative()) return "denied";
  const { LocalNotifications } = await import("@capacitor/local-notifications");
  const { display } = await LocalNotifications.checkPermissions();
  return display === "granted" ? "granted" : display === "denied" ? "denied" : "default";
}

export async function nativeRequestNotify(): Promise<NativeNotify> {
  if (!isNative()) return "denied";
  const { LocalNotifications } = await import("@capacitor/local-notifications");
  const { display } = await LocalNotifications.requestPermissions();
  return display === "granted" ? "granted" : display === "denied" ? "denied" : "default";
}

/**
 * Powiadomienie o końcu przerwy planowane w systemie: przyjdzie także wtedy,
 * gdy aplikacja jest w tle albo telefon jest zablokowany (iOS wstrzymuje wtedy JavaScript).
 */
export async function scheduleRestEnd(at: number, title: string, body: string): Promise<void> {
  if (!isNative()) return;
  try {
    const { LocalNotifications } = await import("@capacitor/local-notifications");
    await LocalNotifications.cancel({ notifications: [{ id: REST_ID }] });
    if (at <= Date.now() + 1000) return;
    const { display } = await LocalNotifications.checkPermissions();
    if (display !== "granted") return;
    await LocalNotifications.schedule({
      notifications: [{ id: REST_ID, title, body, schedule: { at: new Date(at), allowWhileIdle: true } }],
    });
  } catch {
    /* bez powiadomienia zostaje dźwięk i wibracja po powrocie do aplikacji */
  }
}

export async function cancelRestEnd(): Promise<void> {
  if (!isNative()) return;
  try {
    const { LocalNotifications } = await import("@capacitor/local-notifications");
    await LocalNotifications.cancel({ notifications: [{ id: REST_ID }] });
  } catch {
    /* ignoruj */
  }
}

/** Wyraźne „puknięcie” telefonu na koniec przerwy (iPhone nie obsługuje navigator.vibrate). */
export async function hapticRestEnd(): Promise<void> {
  if (!isNative()) return;
  try {
    const { Haptics, NotificationType } = await import("@capacitor/haptics");
    await Haptics.notification({ type: NotificationType.Success });
  } catch {
    /* ignoruj */
  }
}

/** Krótki sygnał przy odliczaniu ostatnich sekund. */
export async function hapticTick(): Promise<void> {
  if (!isNative()) return;
  try {
    const { Haptics, ImpactStyle } = await import("@capacitor/haptics");
    await Haptics.impact({ style: ImpactStyle.Light });
  } catch {
    /* ignoruj */
  }
}

/** Jasne ikony paska statusu na ciemnym tle aplikacji. */
export async function initNative(): Promise<void> {
  if (!isNative()) return;
  document.documentElement.classList.add("native");
  try {
    const { StatusBar, Style } = await import("@capacitor/status-bar");
    await StatusBar.setStyle({ style: Style.Dark });
  } catch {
    /* ignoruj */
  }
}
