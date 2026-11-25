// Funkcje dostępne tylko w aplikacji na telefon (Capacitor: Android, później iPhone). W przeglądarce każda
// z nich nic nie robi, a wtyczki ładują się dopiero na urządzeniu, więc wersja webowa nie pobiera ich kodu.
import { Capacitor } from "@capacitor/core";

export const isNative = () => Capacitor.isNativePlatform();
export const isAndroid = () => Capacitor.getPlatform() === "android";

const REST_ID = 7001;

export type NativeNotify = "granted" | "denied" | "default";

async function exactAllowed(): Promise<boolean> {
  if (!isAndroid()) return true;
  const { LocalNotifications } = await import("@capacitor/local-notifications");
  try {
    return (await LocalNotifications.checkExactNotificationSetting()).exact_alarm === "granted";
  } catch {
    return false;
  }
}

/** Android: „granted” dopiero, gdy są i powiadomienia, i dokładne alarmy (inaczej koniec przerwy może się spóźnić). */
export async function nativeNotifyState(): Promise<NativeNotify> {
  if (!isNative()) return "denied";
  const { LocalNotifications } = await import("@capacitor/local-notifications");
  const { display } = await LocalNotifications.checkPermissions();
  if (display === "denied") return "denied";
  if (display !== "granted") return "default";
  return (await exactAllowed()) ? "granted" : "default";
}

export async function nativeRequestNotify(): Promise<NativeNotify> {
  if (!isNative()) return "denied";
  const { LocalNotifications } = await import("@capacitor/local-notifications");
  const { display } = await LocalNotifications.requestPermissions();
  if (display !== "granted") return display === "denied" ? "denied" : "default";
  // Android 12+: zgoda na „Alarmy i przypomnienia”, żeby koniec przerwy przyszedł co do sekundy
  if (isAndroid() && !(await exactAllowed())) {
    try {
      await LocalNotifications.changeExactNotificationSetting();
    } catch {
      /* starszy Android: dokładne alarmy są dozwolone */
    }
  }
  return nativeNotifyState();
}

/**
 * Powiadomienie o końcu przerwy planowane w systemie: przyjdzie także wtedy,
 * gdy aplikacja jest w tle albo telefon jest zablokowany.
 */
export async function scheduleRestEnd(at: number, title: string, body: string): Promise<void> {
  if (!isNative()) return;
  try {
    const { LocalNotifications } = await import("@capacitor/local-notifications");
    await LocalNotifications.cancel({ notifications: [{ id: REST_ID }] });
    if (at <= Date.now() + 1000) return;
    const { display } = await LocalNotifications.checkPermissions();
    if (display !== "granted") return;
    // bez zgody na dokładne alarmy planujemy zwykły alarm – bez otwierania ustawień w środku treningu
    const exact = await exactAllowed();
    await LocalNotifications.schedule({
      notifications: [{ id: REST_ID, title, body, schedule: { at: new Date(at), allowWhileIdle: true }, isExactNotification: exact }],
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

/** Wyraźne „puknięcie” telefonu na koniec przerwy. */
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
