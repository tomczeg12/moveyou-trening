import { supabase } from "./supabase";

/**
 * Powiadomienia push (Web Push) dla aplikacji podopiecznego i panelu trenera.
 * Działa w Chrome / Edge / Firefox (Android, komputer) i na iPhonie po dodaniu aplikacji do ekranu początkowego (iOS 16.4+).
 * Aplikacja na Androida (APK) nie ma Web Push w swoim widoku – tam potrzebny jest Firebase (README).
 */
export const VAPID_PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined;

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

export async function pushState(): Promise<PushState> {
  if (!VAPID_PUBLIC_KEY || !supabase() || nativeApp()) return "unsupported";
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
  if (!VAPID_PUBLIC_KEY || !browserSupport()) return pushState();
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return perm === "denied" ? "denied" : "off";
  const reg = await registration();
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) as BufferSource }));
  await save(sub);
  return "on";
}

/** Wyłączenie na tym urządzeniu (także przy wylogowaniu: kolejna osoba nie dostanie cudzych powiadomień). */
export async function disablePush(): Promise<void> {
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

/** Po zalogowaniu: przypisuje subskrypcję tego urządzenia do aktualnego konta (np. po zmianie osoby). */
export async function syncPush(): Promise<void> {
  if ((await pushState()) !== "on") return;
  try {
    const reg = await navigator.serviceWorker.getRegistration("/");
    const sub = await reg?.pushManager.getSubscription();
    if (sub) await save(sub);
  } catch {
    /* spróbujemy przy następnym otwarciu */
  }
}
