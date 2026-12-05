import { useState } from "react";
import { supabase } from "./supabase";

/**
 * Środowisko testowe (staging): budowa `npm run build:staging` z `.env.staging` (VITE_STAGING=1).
 * Osobna baza z danymi przykładowymi, odświeżanymi co noc (scripts/staging-demo.ts). Konta demo logują się hasłem,
 * żeby prezentacja nie zależała od maili. Na produkcji nic z tego pliku się nie pokazuje.
 */
export const IS_STAGING = import.meta.env.VITE_STAGING === "1";
/** Jawne z założenia: konta demo istnieją tylko w bazie testowej, z danymi przykładowymi. */
const DEMO_PASSWORD = "moveyou-demo";

export interface DemoAccount {
  email: string;
  name: string;
  who: string;
  trainer: boolean;
}
export const DEMO_ACCOUNTS: DemoAccount[] = [
  { email: "anna@demo.moveyou.pl", name: "Anna Kowalska", who: "trenerka · 5 klientów, para, prośby", trainer: true },
  { email: "bartek@demo.moveyou.pl", name: "Bartek Zieliński", who: "trener · 2 klientów", trainer: true },
  { email: "studio@demo.moveyou.pl", name: "Studio MOVEYOU", who: "właściciel · klienci i kalendarz całego studia", trainer: true },
  { email: "kasia@demo.moveyou.pl", name: "Kasia Nowak", who: "podopieczna · plan, treningi, pakiet", trainer: false },
  { email: "ewa@demo.moveyou.pl", name: "Ewa Dąbrowska", who: "podopieczna · trening w parze", trainer: false },
  { email: "piotr@demo.moveyou.pl", name: "Piotr Mazur", who: "podopieczny trenera Bartka", trainer: false },
];

export async function signInDemo(email: string): Promise<void> {
  const sb = supabase();
  if (!sb) throw new Error("Brak połączenia z bazą testową");
  const { error } = await sb.auth.signInWithPassword({ email, password: DEMO_PASSWORD });
  if (error) throw new Error(`Nie udało się zalogować na konto demo: ${error.message}`);
}

/** Pomarańczowy pasek na górze ekranu i „[TEST]” w tytule karty: nikt nie pomyli środowiska testowego z prawdziwym studiem. */
export function showStagingFlag(): void {
  if (!IS_STAGING || typeof document === "undefined") return;
  const el = document.createElement("div");
  el.className = "staging-flag";
  el.title = "Środowisko testowe – dane przykładowe";
  el.style.cssText = "position:fixed;left:0;right:0;top:0;height:3px;z-index:9999;pointer-events:none;background:#ffb547";
  document.body.appendChild(el);
  document.title = `[TEST] ${document.title}`;
}

/** Przyciski logowania na konta demo (tylko na stagingu). trainers / clients: które konta pokazać. */
export function DemoLogins({ show, onTrainer, onClient }: { show: "all" | "trainers"; onTrainer?: () => void; onClient?: () => void }) {
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  if (!IS_STAGING) return null;
  const list = DEMO_ACCOUNTS.filter((a) => show === "all" || a.trainer);
  return (
    <div className="demo-logins" style={{ display: "grid", gap: 8, marginTop: 18, paddingTop: 16, borderTop: "1px dashed rgba(255,181,71,.5)" }}>
      <p className="muted small" style={{ margin: 0 }}>
        <b style={{ color: "var(--staging-ink, #ffb547)" }}>Środowisko testowe.</b> Zaloguj się jednym kliknięciem na konto przykładowe (dane fikcyjne, odświeżane co noc):
      </p>
      {list.map((a) => (
        <button
          key={a.email}
          type="button"
          className="btn ghost block"
          disabled={!!busy}
          style={{ textAlign: "left", display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 2, textTransform: "none", letterSpacing: 0 }}
          onClick={() => {
            setBusy(a.email);
            setErr("");
            signInDemo(a.email)
              .then(() => (a.trainer ? onTrainer?.() : onClient?.()))
              .catch((e: Error) => setErr(e.message))
              .finally(() => setBusy(""));
          }}
        >
          <span>{busy === a.email ? "Loguję…" : a.name}</span>
          <small className="muted" style={{ fontSize: 11 }}>
            {a.who}
          </small>
        </button>
      ))}
      {err && <p className="error-text err small">{err}</p>}
    </div>
  );
}
