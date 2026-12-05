import { supabase } from "./supabase";

/**
 * Powiadomienia push dla aplikacji podopiecznego i panelu trenera.
 * Przeglądarka: Web Push (Chrome / Edge / Firefox na Androidzie i komputerze, iPhone po dodaniu do ekranu początkowego).
 * Aplikacja na Androida (APK): Firebase Cloud Messaging – włączone, gdy APK zbudowano z google-services.json (VITE_FCM=1).
 */
export const VAPID_PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined;
/** APK z konfiguracją Firebase (bez niej rejestracja w Firebase zakończyłaby aplikację błędem). */
const FCM_ENABLED = import.meta.env.VITE_FCM === "1";
const TOKEN_KEY = "moveyou-fcm-token";

export type PushState = "unsupported" | "ios-install" | "denied" | "off" | "on";

const ua = () => (typeof navigator === "undefined" ? "" : navigator.userAgent);
const isIOS = () => /iPhone|iPad|iPod/i.test(ua()) || (/Macintosh/i.test(ua()) && typeof document !== "undefined" && "ontouchend" in document);
const standalone = () => window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const nativeApp = () => !!(window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();
const browserSupport = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

function keyBytes(b64: string): Uint8Array {
  const s = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

/** Service worker z głównego katalogu (obsługuje i aplikację, i panel). */
async function registration(): Promise<ServiceWorkerRegistration> {
  const reg = (await navigator.serviceWorker.getRegistration("/")) ?? (await navigator.serviceWorker.register("/sw.js", { scope: "/" }));
  if (!reg.active) await navigator.serviceWorker.ready;
  return reg;
}

// ---------- aplikacja na Androida (Firebase) ----------
const storedToken = () => {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
};
const storeToken = (t: string | null) => {
  try {
    if (t) localStorage.setItem(TOKEN_KEY, t);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignoruj */
  }
};

async function nativeState(): Promise<PushState> {
  if (!FCM_ENABLED || !supabase()) return "unsupported";
  const { PushNotifications } = await import("@capacitor/push-notifications");
  const { receive } = await PushNotifications.checkPermissions();
  if (receive === "denied") return "denied";
  return receive === "granted" && storedToken() ? "on" : "off";
}

/** Token urządzenia z Firebase (rejestracja po zgodzie na powiadomienia). */
async function nativeToken(): Promise<string> {
  const { PushNotifications } = await import("@capacitor/push-notifications");
  let finish: (err: Error | null, token?: string) => void = () => undefined;
  const result = new Promise<string>((resolve, reject) => (finish = (err, token) => (err ? reject(err) : resolve(token!))));
  const handles = [
    await PushNotifications.addListener("registration", (t) => finish(null, t.value)),
    await PushNotifications.addListener("registrationError", (e) => finish(new Error(e.error))),
  ];
  const timer = setTimeout(() => finish(new Error("Firebase nie odpowiedział. Sprawdź internet i spróbuj ponownie.")), 20000);
  try {
    await PushNotifications.register();
    return await result;
  } finally {
    clearTimeout(timer);
    for (const h of handles) void h.remove();
  }
}

async function saveNative(token: string) {
  const { error } = (await supabase()?.rpc("save_fcm_token", { p_token: token, p_ua: ua() })) ?? { error: null };
  if (error) throw new Error(error.message);
  storeToken(token);
}

async function nativeEnable(): Promise<PushState> {
  if (!FCM_ENABLED) return "unsupported";
  const { PushNotifications } = await import("@capacitor/push-notifications");
  await PushNotifications.createChannel({ id: "moveyou", name: "Terminy i trening", description: "Potwierdzenia, odwołania, komentarze trenera, przypomnienia", importance: 4, visibility: 1, lightColor: "#C8F27C" }).catch(() => undefined);
  const { receive } = await PushNotifications.requestPermissions();
  if (receive !== "granted") return receive === "denied" ? "denied" : "off";
  await saveNative(await nativeToken());
  return "on";
}

async function nativeDisable() {
  const token = storedToken();
  if (!token) return;
  try {
    await supabase()?.rpc("remove_push_subscription", { p_endpoint: `fcm:${token}` });
    const { PushNotifications } = await import("@capacitor/push-notifications");
    await PushNotifications.unregister();
  } catch {
    /* bez sieci: token wygaśnie po stronie serwera */
  }
  storeToken(null);
}

let nativeStarted = false;
/** Dotknięcie powiadomienia i powiadomienie przy otwartej aplikacji (Android z Firebase). */
export async function startNativePush(): Promise<void> {
  if (nativeStarted || !nativeApp() || !FCM_ENABLED) return;
  nativeStarted = true;
  const { PushNotifications } = await import("@capacitor/push-notifications");
  const open = (url: string | undefined) => {
    if (!url) return;
    const panel = url.startsWith("/panel/");
    const hash = url.includes("#") ? url.slice(url.indexOf("#")) : "";
    const here = location.pathname.includes("/panel/");
    if (panel === here) {
      if (hash) location.hash = hash;
    } else location.href = (panel ? "/panel/index.html" : "/index.html") + hash;
  };
  void PushNotifications.addListener("pushNotificationActionPerformed", (a) => open((a.notification.data as { url?: string } | undefined)?.url));
  // przy otwartej aplikacji Android nie pokazuje powiadomienia z Firebase sam: pokazujemy je lokalnie
  void PushNotifications.addListener("pushNotificationReceived", async (n) => {
    try {
      const { LocalNotifications } = await import("@capacitor/local-notifications");
      await LocalNotifications.schedule({
        notifications: [{ id: Math.floor(Date.now() % 2147483000), title: n.title ?? "MOVEYOU", body: n.body ?? "", channelId: "moveyou", smallIcon: "ic_stat_moveyou", extra: n.data }],
      });
    } catch {
      /* bez zgody na powiadomienia lokalne */
    }
  });
  try {
    const { LocalNotifications } = await import("@capacitor/local-notifications");
    void LocalNotifications.addListener("localNotificationActionPerformed", (a) => open((a.notification.extra as { url?: string } | undefined)?.url));
  } catch {
    /* ignoruj */
  }
}

export async function pushState(): Promise<PushState> {
  if (nativeApp()) return nativeState();
  if (!VAPID_PUBLIC_KEY || !supabase()) return "unsupported";
  if (!browserSupport()) return isIOS() && !standalone() ? "ios-install" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  try {
    const reg = await navigator.serviceWorker.getRegistration("/");
    const sub = await reg?.pushManager.getSubscription();
    return sub && Notification.permission === "granted" ? "on" : "off";
  } catch {
    return "off";
  }
}

async function save(sub: PushSubscription) {
  const sb = supabase();
  if (!sb) return;
  const j = sub.toJSON() as { keys?: { p256dh?: string; auth?: string } };
  const { error } = await sb.rpc("save_push_subscription", { p_endpoint: sub.endpoint, p_p256dh: j.keys?.p256dh ?? "", p_auth: j.keys?.auth ?? "", p_ua: ua() });
  if (error) throw new Error(error.message);
}

/** Włączenie na tym urządzeniu (pyta o zgodę – wywołać z kliknięcia). */
export async function enablePush(): Promise<PushState> {
  if (nativeApp()) return nativeEnable();
  if (!VAPID_PUBLIC_KEY || !browserSupport()) return pushState();
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return perm === "denied" ? "denied" : "off";
  const reg = await registration();
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) as BufferSource }));
  await save(sub);
  return "on";
}

/** Wyłączenie na tym urządzeniu (przełącznik w koncie): usuwa subskrypcję z serwera i z telefonu. */
export async function disablePush(): Promise<void> {
  if (nativeApp()) return nativeDisable();
  if (!browserSupport()) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration("/");
    const sub = await reg?.pushManager.getSubscription();
    if (!sub) return;
    await supabase()?.rpc("remove_push_subscription", { p_endpoint: sub.endpoint });
    await sub.unsubscribe();
  } catch {
    /* bez sieci: subskrypcja wygaśnie po stronie serwera */
  }
}

/**
 * Wylogowanie: odłącza to urządzenie od konta na serwerze (wylogowana osoba nie dostaje tu powiadomień), ale zostawia
 * zgodę i subskrypcję w telefonie – po ponownym zalogowaniu syncPush przypisze je do konta bez ponownego włączania.
 * Wyłączenie na stałe: przełącznik „Powiadomienia na tym telefonie” (disablePush).
 */
export async function detachPush(): Promise<void> {
  try {
    if (nativeApp()) {
      const t = storedToken();
      if (t) await supabase()?.rpc("remove_push_subscription", { p_endpoint: `fcm:${t}` });
      return;
    }
    if (!browserSupport()) return;
    const reg = await navigator.serviceWorker.getRegistration("/");
    const sub = await reg?.pushManager.getSubscription();
    if (sub) await supabase()?.rpc("remove_push_subscription", { p_endpoint: sub.endpoint });
  } catch {
    /* bez sieci: wpis zniknie przy następnym zalogowaniu na tym urządzeniu */
  }
}

/** Po zalogowaniu: przypisuje subskrypcję tego urządzenia do aktualnego konta (np. po zmianie osoby). */
export async function syncPush(): Promise<void> {
  if ((await pushState()) !== "on") return;
  if (nativeApp()) {
    const t = storedToken();
    if (t) await saveNative(t).catch(() => undefined);
    return;
  }
  try {
    const reg = await navigator.serviceWorker.getRegistration("/");
    const sub = await reg?.pushManager.getSubscription();
    if (sub) await save(sub);
  } catch {
    /* spróbujemy przy następnym otwarciu */
  }
}

// ---------- koniec przerwy z serwera (aplikacja w tle) ----------
/**
 * Zamawia na serwerze powiadomienie push o końcu przerwy (migracja 38). iPhone usypia aplikację w tle, więc
 * odliczanie na telefonie nie pokaże powiadomienia – wyśle je serwer. Bez subskrypcji push serwer nic nie zamawia.
 * Aplikacja natywna ma własne lokalne powiadomienie (native.ts), więc tam to pomijamy.
 */
export async function scheduleRestPush(at: number, body: string): Promise<void> {
  const sb = supabase();
  if (!sb || nativeApp()) return;
  const seconds = Math.round((at - Date.now()) / 1000);
  try {
    await sb.rpc("schedule_rest_push", { p_seconds: seconds, p_body: body });
  } catch {
    /* bez zasięgu: zostaje dźwięk i wibracja po powrocie do aplikacji */
  }
}
export async function cancelRestPush(): Promise<void> {
  const sb = supabase();
  if (!sb || nativeApp()) return;
  try {
    await sb.rpc("cancel_rest_push");
  } catch {
    /* ignoruj */
  }
}
