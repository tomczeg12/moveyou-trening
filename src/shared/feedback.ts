import { supabase } from "./supabase";
import { uid } from "./domain/plan";

/** Zgłoszenie z aplikacji albo panelu: problem, pomysł albo automatycznie złapany błąd. */
export interface FeedbackData {
  kind: "problem" | "idea" | "error";
  text: string;
  source: "app" | "panel";
  /** Ekran / adres, na którym powstało zgłoszenie. */
  page: string;
  email: string | null;
  version: string;
  device: string;
  createdAt: number;
  /** Błąd: stos wywołań (skrócony). */
  stack?: string;
  /** Administrator oznaczył jako załatwione. */
  done?: boolean;
}

export interface FeedbackRow extends FeedbackData {
  id: string;
}

const DEMO_KEY = "moveyou-feedback-demo";

/** Wersja aplikacji: nazwa głównego pliku JS z hashem (to samo co wykrywanie nowej wersji). */
export function appVersion(): string {
  for (const s of Array.from(document.querySelectorAll<HTMLScriptElement>("script[type=module][src]"))) {
    const m = s.getAttribute("src")?.match(/assets\/((?:app|panel)-[\w-]+)\.js/);
    if (m) return m[1];
  }
  return "dev";
}

const device = () => {
  const ua = navigator.userAgent;
  const os = /Android/i.test(ua) ? "Android" : /iPhone|iPad/i.test(ua) ? "iOS" : /Windows/i.test(ua) ? "Windows" : /Mac/i.test(ua) ? "macOS" : "inne";
  const native = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.() ? " · aplikacja" : "";
  return `${os}${native} · ${window.innerWidth}×${window.innerHeight}`;
};

export async function sendFeedback(kind: FeedbackData["kind"], text: string, source: FeedbackData["source"], extra: Partial<FeedbackData> = {}): Promise<void> {
  const sb = supabase();
  const session = sb ? (await sb.auth.getSession()).data.session : null;
  const data: FeedbackData = {
    kind,
    text: text.trim().slice(0, 4000),
    source,
    page: `${location.pathname}${location.hash}`.slice(0, 200),
    email: session?.user.email ?? null,
    version: appVersion(),
    device: device(),
    createdAt: Date.now(),
    ...extra,
  };
  if (!sb) {
    // tryb demo: zgłoszenia zostają w tej przeglądarce (widać je w panelu → Zgłoszenia)
    try {
      const list = JSON.parse(localStorage.getItem(DEMO_KEY) ?? "[]") as FeedbackRow[];
      localStorage.setItem(DEMO_KEY, JSON.stringify([{ id: uid(), ...data }, ...list].slice(0, 200)));
    } catch {
      /* ignoruj */
    }
    return;
  }
  if (!session) throw new Error("Zaloguj się, żeby wysłać zgłoszenie.");
  const { error } = await sb.from("feedback").insert({ id: uid(), data });
  if (error) throw new Error(error.message);
}

export async function loadFeedback(): Promise<FeedbackRow[]> {
  const sb = supabase();
  if (!sb) {
    try {
      return JSON.parse(localStorage.getItem(DEMO_KEY) ?? "[]") as FeedbackRow[];
    } catch {
      return [];
    }
  }
  const { data, error } = await sb.from("feedback").select("id, data").order("created_at", { ascending: false }).limit(300);
  if (error) throw new Error(error.message);
  return ((data ?? []) as { id: string; data: FeedbackData }[]).map((r) => ({ ...r.data, id: r.id }));
}

export async function markFeedback(row: FeedbackRow, done: boolean): Promise<void> {
  const sb = supabase();
  const { id, ...data } = row;
  if (!sb) {
    const list = await loadFeedback();
    localStorage.setItem(DEMO_KEY, JSON.stringify(list.map((x) => (x.id === id ? { ...x, done } : x))));
    return;
  }
  const { error } = await sb.from("feedback").update({ data: { ...data, done } }).eq("id", id);
  if (error) throw new Error(error.message);
}

// ---- automatyczne zbieranie błędów ----
const sent = new Set<string>();
let count = 0;

/** Zgłasza błąd raz na sesję (te same treści się nie powtarzają, najwyżej 10 na otwarcie strony). */
export function reportError(err: unknown, source: FeedbackData["source"], where = ""): void {
  const e = err instanceof Error ? err : new Error(String(err));
  const key = `${e.message}|${(e.stack ?? "").split("\n")[1] ?? ""}`;
  if (sent.has(key) || count >= 10) return;
  // szum przeglądarek i rozszerzeń, bez znaczenia dla aplikacji
  if (/ResizeObserver loop|Script error\.?$|Load failed|NetworkError|Failed to fetch/i.test(e.message)) return;
  sent.add(key);
  count++;
  void sendFeedback("error", `${where ? `${where}: ` : ""}${e.message}`.slice(0, 500), source, { stack: (e.stack ?? "").slice(0, 1500) }).catch(() => undefined);
}

export function startErrorReporting(source: FeedbackData["source"]): void {
  window.addEventListener("error", (ev) => reportError(ev.error ?? ev.message, source, "błąd strony"));
  window.addEventListener("unhandledrejection", (ev) => reportError(ev.reason, source, "błąd w tle"));
}
