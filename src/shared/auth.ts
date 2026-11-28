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

/**
 * Logowanie przez Apple (Supabase OAuth „apple”). Przycisk pojawia się dopiero po konfiguracji w Apple Developer
 * i Supabase (README → „Logowanie przez Apple”) i ustawieniu VITE_APPLE_LOGIN=1 – bez tego Supabase zwróciłby błąd.
 */
export const appleAvailable = () => import.meta.env.VITE_APPLE_LOGIN === "1";
export async function signInWithApple(redirectTo: string = back()): Promise<void> {
  const sb = supabase();
  if (!sb) throw new Error("Brak konfiguracji Supabase");
  if (native()) {
    // jak przy Google: logowanie w karcie przeglądarki, Supabase wraca do aplikacji (nativeShell.ts)
    const { data, error } = await sb.auth.signInWithOAuth({ provider: "apple", options: { redirectTo: NATIVE_REDIRECT, skipBrowserRedirect: true } });
    if (error || !data.url) throw new Error(error?.message ?? "Nie udało się otworzyć logowania Apple");
    const { Browser } = await import("@capacitor/browser");
    await Browser.open({ url: data.url, presentationStyle: "popover" });
    return;
  }
  const { error } = await sb.auth.signInWithOAuth({ provider: "apple", options: { redirectTo } });
  if (error) throw new Error(error.message);
}

/** Wysyła 6-cyfrowy kod (i link) na e-mail. Konto powstaje przy pierwszym logowaniu. */
export async function sendEmailCode(email: string, redirectTo: string = back()): Promise<void> {
  const sb = supabase();
  if (!sb) throw new Error("Brak konfiguracji Supabase");
  const { error } = await sb.auth.signInWithOtp({ email: email.trim().toLowerCase(), options: { emailRedirectTo: native() ? NATIVE_REDIRECT : redirectTo, shouldCreateUser: true } });
  if (error)
    throw new Error(
      /rate limit/i.test(error.message)
        ? "Wysłaliśmy ostatnio zbyt wiele maili z kodem. Spróbuj za kilka minut – albo zaloguj się hasłem, jeśli je masz."
        : /security purposes|after \d+ seconds/i.test(error.message)
          ? "Kod został właśnie wysłany. Nowy możesz zamówić za minutę – sprawdź skrzynkę (także spam)."
          : error.message,
    );
}

/** Potwierdza kod z e-maila i zakłada sesję. */
export async function verifyEmailCode(email: string, code: string): Promise<void> {
  const sb = supabase();
  if (!sb) throw new Error("Brak konfiguracji Supabase");
  const { error } = await sb.auth.verifyOtp({ email: email.trim().toLowerCase(), token: code.replace(/\s/g, ""), type: "email" });
  if (error) throw new Error(error.message.includes("expired") || error.message.includes("invalid") ? "Kod jest nieprawidłowy albo wygasł. Wyślij nowy." : error.message);
}

/** Minimalna długość hasła (Supabase wymaga co najmniej 6 znaków; prosimy o 8). */
export const MIN_PASSWORD = 8;

/** Logowanie adresem e-mail i hasłem (hasło ustawia się w koncie po pierwszym logowaniu kodem). */
export async function signInWithPassword(email: string, password: string): Promise<void> {
  const sb = supabase();
  if (!sb) throw new Error("Brak konfiguracji Supabase");
  const { error } = await sb.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
  if (error)
    throw new Error(
      /invalid login credentials/i.test(error.message)
        ? "Nieprawidłowy e-mail albo hasło. Nie masz jeszcze hasła albo go nie pamiętasz? Zaloguj się kodem z e-maila i ustaw hasło w koncie."
        : /email not confirmed/i.test(error.message)
          ? "Adres e-mail nie jest jeszcze potwierdzony – zaloguj się kodem z e-maila."
          : error.message,
    );
}

/** Ustawia (albo zmienia) hasło zalogowanego konta. */
export async function setPassword(password: string): Promise<void> {
  const sb = supabase();
  if (!sb) throw new Error("Brak konfiguracji Supabase");
  if (password.length < MIN_PASSWORD) throw new Error(`Hasło musi mieć co najmniej ${MIN_PASSWORD} znaków.`);
  // has_password: tylko do opisu w menu konta („Zmień hasło” zamiast „Ustaw hasło”)
  const { error } = await sb.auth.updateUser({ password, data: { has_password: true } });
  if (error)
    throw new Error(
      /same.*password|different from the old/i.test(error.message)
        ? "To hasło już jest ustawione."
        : /weak|at least/i.test(error.message)
          ? "Hasło jest za słabe – użyj co najmniej 8 znaków, w tym liter i cyfr."
          : /reauthenticat|recent/i.test(error.message)
            ? "Ze względów bezpieczeństwa zaloguj się ponownie kodem z e-maila i ustaw hasło od razu po zalogowaniu."
            : error.message,
    );
}

/** Czy zalogowane konto (e-mail) ma już ustawione hasło – Supabase tego nie zdradza, więc pamiętamy to w metadanych. */
export async function hasPassword(): Promise<boolean> {
  const sb = supabase();
  const u = (await sb?.auth.getUser())?.data.user;
  return !!(u?.user_metadata as { has_password?: boolean } | undefined)?.has_password;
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
