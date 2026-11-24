import { StrictMode, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Session } from "@supabase/supabase-js";
import { createCloudAthlete, createDemoAthlete } from "../shared/athlete";
import { supabase } from "../shared/supabase";
import { AthleteApp } from "./AthleteApp";
import { sendEmailCode, signInWithGoogle, verifyEmailCode } from "../shared/auth";
import { registerServiceWorker } from "./util";
import "./app.css";

function Root() {
  const sb = supabase();
  const [session, setSession] = useState<Session | null | undefined>(sb ? undefined : null);

  useEffect(() => {
    if (!sb) return;
    sb.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = sb.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, [sb]);

  const demo = useMemo(() => (sb ? null : createDemoAthlete()), [sb]);
  const cloud = useMemo(() => (sb && session ? createCloudAthlete(sb, session.user.email ?? "") : null), [sb, session?.user.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const demoSwitch = useMemo(() => (demo ? { list: () => demo.clients(), pick: (id: string) => demo.pick(id) } : undefined), [demo]);

  if (sb && session === undefined) return <div className="boot">Ładuję…</div>;
  if (sb && !session) return <Login />;
  const backend = demo ?? cloud;
  if (!backend) return null;
  return <AthleteApp key={session?.user.id ?? "demo"} backend={backend} email={session?.user.email ?? null} onSignOut={sb ? () => void sb.auth.signOut() : undefined} demoSwitch={demoSwitch} />;
}

/** Logowanie podopiecznego: Google albo 6-cyfrowy kod z e-maila podanego trenerowi. */
function Login() {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setErr("");
    try {
      await fn();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="wrap">
      <div className="login">
        <div className="brand big">
          Move<b>you</b>
        </div>
        <p className="muted">Zaloguj się kontem Google albo adresem e-mail, który podałeś trenerowi.</p>
        <button className="btn primary block" disabled={busy} onClick={() => run(signInWithGoogle)}>
          Zaloguj przez Google
        </button>
        <div className="or">
          <span>albo przez e-mail</span>
        </div>
        {step === "email" ? (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                await sendEmailCode(email);
                setStep("code");
              });
            }}
          >
            <input id="login-email" className="input" type="email" required autoComplete="email" placeholder="adres e-mail" value={email} onChange={(e) => setEmail(e.target.value)} />
            <button className="btn ghost block" disabled={busy}>
              {busy ? "Wysyłam…" : "Wyślij link logowania"}
            </button>
          </form>
        ) : (
          <form className="stack" onSubmit={(e) => (e.preventDefault(), void run(() => verifyEmailCode(email, code)))}>
            <p className="muted small">
              Wysłaliśmy e-mail na <b>{email}</b>. Kliknij w nim link logowania na tym telefonie. Jeśli w mailu jest 6-cyfrowy kod, możesz wpisać go poniżej.
            </p>
            <input id="login-code" className="input code" inputMode="numeric" autoComplete="one-time-code" required maxLength={8} placeholder="000000" value={code} onChange={(e) => setCode(e.target.value)} />
            <button className="btn primary block" disabled={busy}>
              {busy ? "Sprawdzam…" : "Zaloguj"}
            </button>
            <button type="button" className="linkbtn" onClick={() => (setStep("email"), setCode(""))}>
              Zmień adres albo wyślij ponownie
            </button>
          </form>
        )}
        {err && <p className="err">{err}</p>}
      </div>
    </div>
  );
}

registerServiceWorker();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
