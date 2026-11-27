import { Capacitor } from "@capacitor/core";
import { supabase } from "./supabase";
import { NATIVE_REDIRECT } from "./nativeShell";

const native = () => Capacitor.isNativePlatform();
/** Adres powrotu po logowaniu: bieżąca strona bez hasha (panel albo aplikacja); w aplikacji na telefon jej własny adres. */
const back = () => (native() ? NATIVE_REDIRECT : location.href.split("#")[0]);

/** Logowanie przez Google w aplikacji: na iPhonie Apple wymagałoby wtedy także „Zaloguj się przez Apple”, więc tylko Android. */
export const googleAvailable = () => Capacitor.getPlatform() !== "ios";

/** Logowanie przez Google (Supabase OAuth). Przeglądarka wraca z sesją na podany adres (domyślnie tę samą stronę). */
export async function signInWithGoogle(redirectTo: string = back()): Promise<void> {
  const sb = supabase();
  if (!sb) throw new Error("Brak konfiguracji Supabase");
  if (native()) {
    // Google nie pozwala logować się w widoku aplikacji: otwieramy kartę Chrome, a Supabase wraca do aplikacji (nativeShell.ts)
    const { data, error } = await sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: NATIVE_REDIRECT, skipBrowserRedirect: true } });
    if (error || !data.url) throw new Error(error?.message ?? "Nie udało się otworzyć logowania Google");
    const { Browser } = await import("@capacitor/browser");
    await Browser.open({ url: data.url, presentationStyle: "popover" });
    return;
  }
  const { error } = await sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo } });
  if (error) throw new Error(error.message);
}

/** Wysyła 6-cyfrowy kod (i link) na e-mail. Konto powstaje przy pierwszym logowaniu. */
export async function sendEmailCode(email: string, redirectTo: string = back()): Promise<void> {
  const sb = supabase();
  if (!sb) throw new Error("Brak konfiguracji Supabase");
  const { error } = await sb.auth.signInWithOtp({ email: email.trim().toLowerCase(), options: { emailRedirectTo: native() ? NATIVE_REDIRECT : redirectTo, shouldCreateUser: true } });
  if (error) throw new Error(error.message);
}

/** Potwierdza kod z e-maila i zakłada sesję. */
export async function verifyEmailCode(email: string, code: string): Promise<void> {
  const sb = supabase();
  if (!sb) throw new Error("Brak konfiguracji Supabase");
  const { error } = await sb.auth.verifyOtp({ email: email.trim().toLowerCase(), token: code.replace(/\s/g, ""), type: "email" });
  if (error) throw new Error(error.message.includes("expired") || error.message.includes("invalid") ? "Kod jest nieprawidłowy albo wygasł. Wyślij nowy." : error.message);
}

/** Czy zalogowane konto jest na liście trenerów (migracja 0006). */
export async function isTrainer(): Promise<boolean> {
  const sb = supabase();
  if (!sb) return true;
  const { data, error } = await sb.rpc("is_trainer");
  if (error) throw new Error(error.message);
  return data === true;
}

/** Czy zalogowane konto jest administratorem (dodaje trenerów; migracja 0010). */
export async function isAdmin(): Promise<boolean> {
  const sb = supabase();
  if (!sb) return false;
  const { data, error } = await sb.rpc("is_admin");
  if (error) return false;
  return data === true;
}

export interface TrainerRow {
  email: string;
  name: string | null;
  phone: string | null;
  is_admin: boolean;
  /** Prowadzi własnych klientów (panel trenera). Administrator nie musi być trenerem. */
  is_trainer: boolean;
  created_at: string;
  /** Czy ta osoba już się zalogowała. */
  joined: boolean;
}

const need = () => {
  const sb = supabase();
  if (!sb) throw new Error("Brak konfiguracji Supabase");
  return sb;
};

export async function listTrainers(): Promise<TrainerRow[]> {
  const { data, error } = await need().rpc("list_trainers");
  if (error) throw new Error(error.message);
  return (data ?? []) as TrainerRow[];
}

export async function addTrainer(email: string, name: string, trainer = true, admin = false): Promise<void> {
  const { error } = await need().rpc("add_trainer", { p_email: email, p_name: name, p_trainer: trainer, p_admin: admin });
  if (error) throw new Error(error.message);
}

/** Dane kontaktowe osoby z zespołu; e-mail to też adres logowania (konto przechodzi na nowy adres razem z danymi). */
export async function updateStaffMember(email: string, newEmail: string, name: string, phone: string): Promise<void> {
  const { error } = await need().rpc("update_staff_member", { p_email: email, p_new_email: newEmail, p_name: name, p_phone: phone });
  if (error) throw new Error(error.message);
}

/** Wylogowanie osoby ze wszystkich urządzeń (dane zostają; przy następnym wejściu loguje się od nowa). */
export async function staffSignOut(email: string): Promise<void> {
  const { error } = await need().rpc("staff_sign_out", { p_email: email });
  if (error) throw new Error(error.message);
}

/** Role osoby z zespołu (ostatniemu administratorowi baza nie pozwoli odebrać uprawnień). */
export async function setStaffRoles(email: string, trainer: boolean, admin: boolean): Promise<void> {
  const { error } = await need().rpc("set_staff_roles", { p_email: email, p_trainer: trainer, p_admin: admin });
  if (error) throw new Error(error.message);
}

export async function removeTrainer(email: string): Promise<void> {
  const { error } = await need().rpc("remove_trainer", { p_email: email });
  if (error) throw new Error(error.message);
}

/** Wybór na ekranie logowania: panel trenera czy aplikacja podopiecznego. Zapamiętany na tym urządzeniu. */
export type LoginRole = "client" | "trainer";
const ROLE_KEY = "moveyou-login-role";
export function savedRole(): LoginRole | null {
  try {
    const r = localStorage.getItem(ROLE_KEY);
    return r === "trainer" || r === "client" ? r : null;
  } catch {
    return null;
  }
}
export function saveRole(r: LoginRole) {
  try {
    localStorage.setItem(ROLE_KEY, r);
  } catch {
    /* bez pamięci przeglądarki wybór obowiązuje do odświeżenia */
  }
}

/** Imię i nazwisko zalogowanego trenera z listy trenerów (do menu konta). */
export async function myTrainerName(): Promise<string | null> {
  const sb = supabase();
  if (!sb) return null;
  const { data } = await sb.from("trainers").select("name").maybeSingle();
  return (data as { name?: string | null } | null)?.name?.trim() || null;
}
