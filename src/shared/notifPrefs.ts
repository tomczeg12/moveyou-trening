import { supabase } from "./supabase";

/**
 * Wybór powiadomień (migracja 41): każdy rodzaj osobno push i e-mail. Rodzaje i ustawienia domyślne są takie same
 * jak w bazie (private.notif_category / notif_wanted): push – wszystko, e-mail – wszystko poza treningami
 * i końcem przerwy (ten tylko push).
 */
export type NotifCategory = "reminders" | "sessions" | "waitlist" | "packages" | "trainings" | "intake" | "rest";
export type NotifChannel = "push" | "email";
export type NotifPrefs = Partial<Record<NotifChannel, Partial<Record<NotifCategory, boolean>>>>;

export interface NotifRow {
  cat: NotifCategory;
  label: string;
  sub: string;
  /** Kanał niedostępny dla tego rodzaju (koniec przerwy tylko push). */
  noEmail?: boolean;
}

/** Rodzaje widoczne dla podopiecznego (aplikacja). */
export const CLIENT_ROWS: NotifRow[] = [
  { cat: "reminders", label: "Przypomnienia o treningu", sub: "2 dni i dzień przed sesją, także gdy termin czeka na potwierdzenie" },
  { cat: "sessions", label: "Terminy", sub: "potwierdzenie, odwołanie albo zmiana sesji przez trenera" },
  { cat: "waitlist", label: "Zwolniony termin", sub: "gdy zwolni się godzina, na którą czekasz" },
  { cat: "packages", label: "Pakiety", sub: "pakiet aktywny po potwierdzeniu wpłaty" },
  { cat: "trainings", label: "Treningi i komentarze trenera", sub: "trener zapisał trening albo go skomentował" },
  { cat: "rest", label: "Koniec przerwy", sub: "podczas treningu, gdy telefon jest zablokowany", noEmail: true },
];
/** Rodzaje widoczne dla trenera i administratora (panel). */
export const TRAINER_ROWS: NotifRow[] = [
  { cat: "sessions", label: "Prośby o termin i odwołania", sub: "prośby klientów, odwołania, zmiany i sesje dodane przez właściciela studia" },
  { cat: "reminders", label: "Niepotwierdzone prośby", sub: "dzień przed terminem, którego jeszcze nie potwierdzono" },
  { cat: "packages", label: "Zamówienia pakietów", sub: "klient zamówił pakiet w aplikacji" },
  { cat: "trainings", label: "Nowe treningi", sub: "klient zapisał trening do przejrzenia" },
  { cat: "intake", label: "Wywiady", sub: "nowy klient wypełnił wywiad" },
];

export const defaultWanted = (channel: NotifChannel, cat: NotifCategory) => (channel === "push" ? true : cat !== "trainings" && cat !== "rest");
export const wanted = (p: NotifPrefs, channel: NotifChannel, cat: NotifCategory) => p[channel]?.[cat] ?? defaultWanted(channel, cat);

const KEY = "moveyou-notif-prefs";
async function uid(): Promise<string | null> {
  return (await supabase()?.auth.getSession())?.data.session?.user.id ?? null;
}

export async function loadNotifPrefs(): Promise<NotifPrefs> {
  const sb = supabase();
  const id = await uid();
  if (!sb || !id) {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? "{}") as NotifPrefs;
    } catch {
      return {};
    }
  }
  const { data, error } = await sb.from("notification_prefs").select("prefs").eq("user_id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return ((data as { prefs?: NotifPrefs } | null)?.prefs ?? {}) as NotifPrefs;
}

export async function saveNotifPrefs(p: NotifPrefs): Promise<void> {
  const sb = supabase();
  const id = await uid();
  if (!sb || !id) {
    localStorage.setItem(KEY, JSON.stringify(p));
    return;
  }
  const { error } = await sb.from("notification_prefs").upsert({ user_id: id, prefs: p, updated_at: new Date().toISOString() });
  if (error) throw new Error(`Nie udało się zapisać ustawień powiadomień: ${error.message}`);
}
