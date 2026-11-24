import { useState } from "react";
import { supabase } from "../../shared/supabase";

/** Logowanie trenera linkiem z e-maila (Supabase magic link). */
export function Login() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const sb = supabase();
    if (!sb) return;
    setState("sending");
    const { error } = await sb.auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: location.href.split("#")[0] } });
    if (error) {
      setError(error.message);
      setState("error");
    } else setState("sent");
  }

  return (
    <div className="login">
      <form className="login-card" onSubmit={submit}>
        <div className="brand big">
          Move<b>you</b>
          <small>Panel trenera</small>
        </div>
        {state === "sent" ? (
          <p>
            Wysłaliśmy link logowania na <b>{email}</b>. Otwórz go na tym urządzeniu.
          </p>
        ) : (
          <>
            <label className="field">
              <span className="field-label">E-mail trenera</span>
              <input id="login-email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <button className="btn block" disabled={state === "sending"}>
              {state === "sending" ? "Wysyłam…" : "Wyślij link logowania"}
            </button>
            {state === "error" && <p className="error-text">Nie udało się wysłać linku: {error}</p>}
          </>
        )}
      </form>
    </div>
  );
}
