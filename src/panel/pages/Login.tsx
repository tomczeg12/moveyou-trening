import { useState } from "react";
import { appleAvailable, googleAvailable, MIN_PASSWORD, saveRole, sendEmailCode, setPassword, signInWithApple, signInWithGoogle, signInWithPassword, verifyEmailCode } from "../../shared/auth";
import { DemoLogins } from "../../shared/staging";

/** Logowanie trenera: Google, e-mail i hasło albo kod z e-maila. Wybór „Podopieczny” przenosi do aplikacji. */
export function Login() {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [pw, setPw] = useState("");
  const [newPw, setNewPw] = useState("");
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
        {/* ten sam wybór co na ekranie logowania aplikacji (wygląd 1:1) */}
        <div className="role-pick" role="group" aria-label="Kim jesteś">
          <button
            aria-pressed={false}
            onClick={() => {
              saveRole("client");
              location.assign("../index.html");
            }}
          >
            <strong>Podopieczny</strong>
            <small>mój plan i treningi</small>
          </button>
          <button aria-pressed>
            <strong>Trener</strong>
            <small>panel trenera</small>
          </button>
        </div>
        <p className="muted small">Panel jest tylko dla trenerów dodanych przez administratora studia.</p>
        <button className="btn block google" hidden={!googleAvailable()} disabled={busy} onClick={() => (saveRole("trainer"), run(() => signInWithGoogle()))}>
          Zaloguj przez Google
        </button>
        {appleAvailable() && (
          <button className="btn ghost block apple" disabled={busy} onClick={() => (saveRole("trainer"), run(() => signInWithApple()))}>
            Zaloguj przez Apple
          </button>
        )}
        <div className="or">
          <span>albo przez e-mail</span>
        </div>
        {step === "email" ? (
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                if (pw) return signInWithPassword(email, pw);
                await sendEmailCode(email);
                setStep("code");
              });
            }}
          >
            <label className="field">
              <span className="field-label">E-mail trenera</span>
              <input id="login-email" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">Hasło (jeśli już masz)</span>
              <input id="login-password" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
            </label>
            <button className={`btn ${pw ? "" : "ghost"} block`} disabled={busy}>
              {busy ? (pw ? "Loguję…" : "Wysyłam…") : pw ? "Zaloguj" : "Wyślij kod na e-mail"}
            </button>
            {pw ? (
              <button type="button" className="link" disabled={busy} onClick={() => void run(async () => (await sendEmailCode(email), setPw(""), setStep("code")))}>
                Nie pamiętam hasła – wyślij kod na e-mail
              </button>
            ) : (
              <p className="muted small">Pierwszy raz? Zostaw hasło puste – wyślemy kod na e-mail, a przy logowaniu ustawisz hasło na następne razy.</p>
            )}
          </form>
        ) : (
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                await verifyEmailCode(email, code);
                // hasło na następne logowania (opcjonalne); błąd hasła nie blokuje logowania
                if (newPw) await setPassword(newPw).catch(() => undefined);
              });
            }}
          >
            <p className="muted small">
              Wysłaliśmy e-mail na <b>{email}</b>. Wpisz 6-cyfrowy kod z wiadomości albo kliknij w niej link logowania na tym urządzeniu.
            </p>
            <label className="field">
              <span className="field-label">Kod z e-maila</span>
              <input id="login-code" inputMode="numeric" autoComplete="one-time-code" required maxLength={8} value={code} onChange={(e) => setCode(e.target.value)} />
            </label>
            <label className="field">
              <span className="field-label">Ustaw hasło (opcjonalnie)</span>
              <input id="login-new-password" type="password" autoComplete="new-password" minLength={MIN_PASSWORD} placeholder={`min. ${MIN_PASSWORD} znaków`} value={newPw} onChange={(e) => setNewPw(e.target.value)} />
              <span className="field-hint muted small">Z hasłem następnym razem zalogujesz się od razu. Możesz je też ustawić później w menu konta.</span>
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
