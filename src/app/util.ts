import { isNative, nativeNotifyState, nativeRequestNotify } from "./native";
import type { Id, LoggedSet, WorkoutLog } from "../shared/domain/types";

/** Trening w toku – trzymany na telefonie do czasu zakończenia. */
export interface ActiveWorkout {
  id: Id;
  programId: Id;
  trainingId: Id;
  week: number;
  startedAt: number;
  exIdx: number;
  sets: LoggedSet[];
  /** Zamiany ćwiczeń: id pozycji planu → id ćwiczenia zastępczego. */
  swaps: Record<Id, Id>;
}

export interface RestState {
  endAt: number;
  total: number;
  next: string;
  /** pozycja planu, po której jest ta przerwa – zmiana długości zapamiętywana dla tego ćwiczenia */
  itemId?: Id;
  /** przerwa zwinięta do paska z odliczaniem – widać ekran treningu (następne ćwiczenie, ciężar) */
  mini?: boolean;
}

export interface LocalState {
  active: ActiveWorkout | null;
  /** Zakończone treningi czekające na wysłanie (brak zasięgu). */
  queue: WorkoutLog[];
  /** Poprawki wysłanych już treningów, czekające na wysłanie. */
  edits: WorkoutLog[];
  /** Treningi do usunięcia, czekające na wysłanie. */
  deletes: Id[];
  rest: RestState | null;
  sound: boolean;
  /** Przerwy zmienione przez podopiecznego: id pozycji planu → sekundy. */
  restOverride: Record<Id, number>;
}

const KEY = "moveyou-app-v2";
const empty = (): LocalState => ({ active: null, queue: [], edits: [], deletes: [], rest: null, sound: true, restOverride: {} });

export function loadLocal(): LocalState {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...empty(), ...(JSON.parse(raw) as Partial<LocalState>) } : empty();
  } catch {
    return empty();
  }
}

export function saveLocal(s: LocalState) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* prywatne okno: stan zostaje tylko w tej karcie */
  }
}

/** Po wylogowaniu: trening w toku i kolejka należą do poprzedniej osoby, więc ich nie przenosimy (zostaje tylko dźwięk). */
export function resetLocal() {
  saveLocal({ ...empty(), sound: loadLocal().sound });
}

let ac: AudioContext | null = null;
let wired = false;
/** Wznowienie dźwięku. iPhone po zablokowaniu ekranu, rozmowie albo innym dźwięku przełącza go w stan „interrupted”
 *  (nie tylko „suspended”) i bez wznowienia sygnał przerwy milknie do końca treningu. */
function wake() {
  if (!ac) return;
  if (ac.state === "closed") {
    ac = null;
    return audioInit();
  }
  if (ac.state !== "running") void ac.resume().catch(() => undefined);
}
export function audioInit() {
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    // iPhone (Safari 16.4+): dźwięk jak z odtwarzacza – słychać sygnał końca przerwy także przy wyciszonym telefonie
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session && session.type !== "playback") session.type = "playback";
    ac ??= new Ctor();
    wake();
    if (!wired) {
      wired = true;
      // każde dotknięcie i powrót do aplikacji wznawiają dźwięk (przeglądarka pozwala tylko po geście użytkownika)
      const again = () => wake();
      window.addEventListener("pointerdown", again, { capture: true, passive: true });
      window.addEventListener("touchend", again, { capture: true, passive: true });
      document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && wake());
      window.addEventListener("pageshow", again);
    }
  } catch {
    /* brak dźwięku */
  }
}

function tone(freq: number, dur: number) {
  if (!ac) return;
  const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
  o.type = "sine";
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.5, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ac.destination);
  o.start(t);
  o.stop(t + dur + 0.03);
}

export function beep(freq = 880, dur = 0.14) {
  if (!ac) return;
  try {
    if (ac.state === "running") return tone(freq, dur);
    // dźwięk wstrzymany (np. po zablokowaniu ekranu): najpierw wznowienie, potem sygnał
    if (ac.state === "closed") wake();
    void ac
      ?.resume()
      .then(() => tone(freq, dur))
      .catch(() => undefined);
  } catch {
    /* ignoruj */
  }
}

export function vibrate(pattern: number[]) {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* ignoruj */
  }
}

let wakeLock: WakeLockSentinel | null = null;
export async function keepAwake() {
  try {
    if ("wakeLock" in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request("screen");
      wakeLock.addEventListener("release", () => (wakeLock = null));
    }
  } catch {
    /* przeglądarka odmówiła */
  }
}
export function releaseAwake() {
  void wakeLock?.release().catch(() => undefined);
  wakeLock = null;
}

/** Powiadomienia o końcu przerwy, gdy aplikacja jest w tle (przeglądarka: service worker, iPhone: powiadomienia systemowe). */
export type NotifyState = NotificationPermission | "unsupported";
export const notifySupported = () => typeof window !== "undefined" && "Notification" in window && "serviceWorker" in navigator;
export const notifyState = (): NotifyState => (isNative() ? "unsupported" : notifySupported() ? Notification.permission : "unsupported");
/** Pełny stan, także w aplikacji na iPhone'a (tam sprawdzenie jest asynchroniczne). */
export const notifyStateAsync = async (): Promise<NotifyState> => (isNative() ? nativeNotifyState() : notifyState());

export async function requestNotify(): Promise<NotifyState> {
  if (isNative()) return nativeRequestNotify();
  if (!notifySupported()) return "unsupported";
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export async function notify(title: string, body: string) {
  if (notifyState() !== "granted") return;
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    if (reg) await reg.showNotification(title, { body, tag: "rest", icon: "./apple-touch-icon.png", requireInteraction: false });
    else new Notification(title, { body, tag: "rest" });
  } catch {
    /* ignoruj */
  }
}

export function registerServiceWorker() {
  if (!("serviceWorker" in navigator) || location.protocol !== "https:") return;
  navigator.serviceWorker.register("./sw.js").catch(() => undefined);
}

export const fmtT = (s: number) => {
  s = Math.max(0, Math.round(s));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
export const fmtNum = (n: number, d = 1) => Number(n || 0).toLocaleString("pl-PL", { maximumFractionDigits: d });
export const fmtKg = (n: number) => fmtNum(n, 2);
export const fmtDay = (ts: number) => new Date(ts).toLocaleDateString("pl-PL", { weekday: "short", day: "numeric", month: "short" });
export const parseNum = (v: string) => {
  const n = parseFloat(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : 0;
};

export function funFact(kg: number): string {
  const items: [number, string, string][] = [
    [6000, "słoni afrykańskich", "słonia afrykańskiego"],
    [1400, "samochodów osobowych", "samochodu osobowego"],
    [400, "fortepianów", "fortepianu"],
    [100, "pand wielkich", "pandy wielkiej"],
  ];
  for (const [w, many, one] of items)
    if (kg >= w) {
      const n = kg / w;
      return n < 10 ? `To tyle, co ${n.toLocaleString("pl-PL", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ${one}.` : `To tyle, co ${fmtNum(n, 0)} ${many}.`;
    }
  return "Każdy kilogram się liczy.";
}
