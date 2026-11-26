import { useState } from "react";
import { googleAvailable, saveRole, sendEmailCode, signInWithGoogle, verifyEmailCode } from "../../shared/auth";
import { DemoLogins } from "../../shared/staging";

/** Logowanie trenera: Google albo kod z e-maila. Wybór „Podopieczny” przenosi do aplikacji. */
export function Login() {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <div className="login-card">
        <div className="brand big">
          Move<b>you</b>
          <small>Panel trenera</small>
        </div>
        <div className="seg-switch" role="group" aria-label="Kim jesteś">
          <button
            aria-pressed={false}
            onClick={() => {
              saveRole("client");
              location.assign("../index.html");
            }}
          >
            Podopieczny
          </button>
          <button aria-pressed>Trener</button>
        </div>
        <p className="muted small">Panel jest tylko dla trenerów dodanych przez administratora studia.</p>
        <button className="btn block google" hidden={!googleAvailable()} disabled={busy} onClick={() => (saveRole("trainer"), run(() => signInWithGoogle()))}>
          Zaloguj przez Google
        </button>
        <div className="or">
          <span>albo przez e-mail</span>
        </div>
        {step === "email" ? (
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                await sendEmailCode(email);
                setStep("code");
              });
            }}
          >
            <label className="field">
              <span className="field-label">E-mail trenera</span>
              <input id="login-email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <button className="btn ghost block" disabled={busy}>
              {busy ? "Wysyłam…" : "Wyślij link logowania"}
            </button>
          </form>
        ) : (
          <form className="form" onSubmit={(e) => (e.preventDefault(), void run(() => verifyEmailCode(email, code)))}>
            <p className="muted small">
              Wysłaliśmy e-mail na <b>{email}</b>. Kliknij w nim link logowania na tym urządzeniu. Jeśli w mailu jest 6-cyfrowy kod, możesz wpisać go poniżej.
            </p>
            <label className="field">
              <span className="field-label">Kod z e-maila</span>
              <input id="login-code" inputMode="numeric" autoComplete="one-time-code" required maxLength={8} value={code} onChange={(e) => setCode(e.target.value)} />
            </label>
            <button className="btn block" disabled={busy}>
              {busy ? "Sprawdzam…" : "Zaloguj"}
            </button>
            <button type="button" className="link" onClick={() => (setStep("email"), setCode(""))}>
              Zmień adres albo wyślij kod ponownie
            </button>
          </form>
        )}
        {error && <p className="error-text">{error}</p>}
        <DemoLogins show="trainers" onTrainer={() => saveRole("trainer")} />
      </div>
    </div>
  );
}

/** Zalogowane konto spoza listy trenerów. */
export function NotTrainer({ email, onSignOut }: { email: string; onSignOut: () => void }) {
  return (
    <div className="login">
      <div className="login-card">
        <div className="brand big">
          Move<b>you</b>
          <small>Panel trenera</small>
        </div>
        <p>
          Konto <b>{email}</b> nie ma dostępu do panelu trenera.
        </p>
        <p className="muted small">Trenerów dodaje administrator studia. Jeśli jesteś podopiecznym, Twój plan jest w aplikacji.</p>
        <a className="btn block" href="../index.html">
          Przejdź do aplikacji
        </a>
        <button className="btn ghost block" onClick={onSignOut}>
          Wyloguj
        </button>
      </div>
    </div>
  );
}
