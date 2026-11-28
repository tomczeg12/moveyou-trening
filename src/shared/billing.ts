import { supabase } from "./supabase";
import { emptyInvoice } from "./domain/payment";
import type { InvoiceData } from "./domain/types";

/**
 * Dane do faktury podopiecznego: na koncie (tabela billing_profiles, migracja 36) – dostępne na każdym urządzeniu –
 * oraz kopia w tym urządzeniu (tryb demo, brak zasięgu).
 */
const KEY = "moveyou-invoice";

function local(): InvoiceData | null {
  try {
    const x = JSON.parse(localStorage.getItem(KEY) ?? "null") as InvoiceData | null;
    return x && typeof x.name === "string" ? { ...emptyInvoice(), ...x } : null;
  } catch {
    return null;
  }
}
function keepLocal(i: InvoiceData) {
  try {
    localStorage.setItem(KEY, JSON.stringify(i));
  } catch {
    /* tryb prywatny */
  }
}

/** Zapisane dane do faktury (konto, potem urządzenie); bez danych – pusty formularz z e-mailem konta. */
export async function loadInvoiceProfile(email: string | null): Promise<InvoiceData> {
  const sb = supabase();
  if (sb) {
    const uid = (await sb.auth.getSession()).data.session?.user.id;
    if (uid) {
      const { data } = await sb.from("billing_profiles").select("data").eq("user_id", uid).maybeSingle();
      const d = (data as { data?: Partial<InvoiceData> } | null)?.data;
      if (d && typeof d.name === "string") return { ...emptyInvoice(), ...d };
    }
  }
  return local() ?? { ...emptyInvoice(), email: email ?? "" };
}

/** Zapisuje dane do faktury na koncie (i w tym urządzeniu). */
export async function saveInvoiceProfile(i: InvoiceData): Promise<void> {
  keepLocal(i);
  const sb = supabase();
  if (!sb) return;
  const uid = (await sb.auth.getSession()).data.session?.user.id;
  if (!uid) return;
  const { error } = await sb.from("billing_profiles").upsert({ user_id: uid, data: i, updated_at: new Date().toISOString() });
  if (error) throw new Error(`Nie udało się zapisać danych do faktury: ${error.message}`);
}
