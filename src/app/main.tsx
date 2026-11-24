import { StrictMode, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Session } from "@supabase/supabase-js";
import { createCloudAthlete, createDemoAthlete } from "../shared/athlete";
import { supabase } from "../shared/supabase";
import { AthleteApp } from "./AthleteApp";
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

/** Logowanie podopiecznego linkiem na e-mail podany trenerowi. */
function Login() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [err, setErr] = useState("");
  return (
    <div className="wrap">
      <div className="login">
        <div className="brand big">
          Move<b>you</b>
        </div>
        {state === "sent" ? (
          <p>
            Wysłaliśmy link na <b>{email}</b>. Otwórz go na tym telefonie, a od razu zobaczysz swój plan.
          </p>
        ) : (
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault();
              const sb = supabase();
              if (!sb) return;
              setState("sending");
              const { error } = await sb.auth.signInWithOtp({ email: email.trim(), options: { emailRedirectTo: location.href.split("#")[0] } });
              if (error) {
                setErr(error.message);
                setState("error");
              } else setState("sent");
            }}
          >
            <p className="muted">Wpisz adres e-mail, który podałeś trenerowi. Wyślemy Ci link do logowania, bez hasła.</p>
            <input id="login-email" className="input" type="email" required autoComplete="email" placeholder="adres e-mail" value={email} onChange={(e) => setEmail(e.target.value)} />
            <button className="btn primary block" disabled={state === "sending"}>
              {state === "sending" ? "Wysyłam…" : "Wyślij link"}
            </button>
            {state === "error" && <p className="err">Nie udało się wysłać linku: {err}</p>}
          </form>
        )}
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
