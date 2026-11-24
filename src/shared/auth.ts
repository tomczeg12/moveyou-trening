import { supabase } from "./supabase";

/** Adres powrotu po logowaniu: bieżąca strona bez hasha (panel albo aplikacja). */
const back = () => location.href.split("#")[0];

/** Logowanie przez Google (Supabase OAuth). Przeglądarka wraca na tę samą stronę z sesją. */
export async function signInWithGoogle(): Promise<void> {
  const sb = supabase();
  if (!sb) throw new Error("Brak konfiguracji Supabase");
  const { error } = await sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: back() } });
  if (error) throw new Error(error.message);
}

/** Wysyła 6-cyfrowy kod (i link) na e-mail. Konto powstaje przy pierwszym logowaniu. */
export async function sendEmailCode(email: string): Promise<void> {
  const sb = supabase();
  if (!sb) throw new Error("Brak konfiguracji Supabase");
  const { error } = await sb.auth.signInWithOtp({ email: email.trim().toLowerCase(), options: { emailRedirectTo: back(), shouldCreateUser: true } });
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
