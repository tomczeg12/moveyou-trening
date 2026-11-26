import { StrictMode, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Session } from "@supabase/supabase-js";
import { createCloudAthlete, createDemoAthlete } from "../shared/athlete";
import { supabase } from "../shared/supabase";
import { AthleteApp } from "./AthleteApp";
import { googleAvailable, saveRole, savedRole, sendEmailCode, signInWithGoogle, verifyEmailCode, type LoginRole } from "../shared/auth";
import { DemoLogins, showStagingFlag } from "../shared/staging";
import { isNativeApp, startNativeShell } from "../shared/nativeShell";
import { InstallGuide } from "./Install";
import { registerServiceWorker } from "./util";
import { disablePush, startNativePush, syncPush } from "../shared/push";
import { startDeviceDetection } from "../shared/device";
import { startErrorReporting } from "../shared/feedback";
import { ErrorBoundary } from "../shared/ErrorBoundary";
import "./app.css";

function Root() {
  const sb = supabase();
  const [session, setSession] = useState<Session | null | undefined>(sb ? undefined : null);

  // po zalogowaniu: subskrypcja push tego urządzenia należy do zalogowanej osoby
  useEffect(() => {
    if (session?.user.id) void syncPush();
  }, [session?.user.id]);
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
  return <AthleteApp key={session?.user.id ?? "demo"} backend={backend} email={session?.user.email ?? null} onSignOut={sb ? () => void disablePush().finally(() => sb.auth.signOut()) : undefined} demoSwitch={demoSwitch} />;
}

/** Adres z linku zaproszenia od trenera (…/?email=anna@example.com). */
const invitedEmail = () => {
  try {
    return new URLSearchParams(location.search).get("email")?.trim().toLowerCase() ?? "";
  } catch {
    return "";
  }
};

/** Panel trenera leży pod /panel/ obok aplikacji (w aplikacji na telefon jako plik index.html). */
const panelUrl = () => new URL("./panel/index.html", location.href.split("#")[0].split("?")[0]).href;

/**
 * Wspólne wejście: najpierw wybór „Podopieczny” albo „Trener”.
 * Podopieczny zostaje w aplikacji, trener po zalogowaniu trafia do panelu
 * (panel i tak wpuszcza tylko adresy z listy trenerów prowadzonej przez administratora).
 */
function Login() {
  const invited = invitedEmail();
  const [role, setRole] = useState<LoginRole>(invited ? "client" : (savedRole() ?? "client"));
  const [email, setEmail] = useState(invited);
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [guide, setGuide] = useState(false);
  const trainer = role === "trainer";
  const target = () => (trainer ? panelUrl() : location.href.split("#")[0]);
  const pick = (r: LoginRole) => {
    setRole(r);
    saveRole(r);
    setErr("");
  };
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
        <div className="seg role-pick" role="group" aria-label="Kim jesteś">
          <button aria-pressed={!trainer} onClick={() => pick("client")}>
            <strong>Podopieczny</strong>
            <small>mój plan i treningi</small>
          </button>
          <button aria-pressed={trainer} onClick={() => pick("trainer")}>
            <strong>Trener</strong>
            <small>panel trenera</small>
          </button>
        </div>
        {trainer ? (
          <p className="muted">Panel jest tylko dla trenerów dodanych przez administratora studia. Zaloguj się swoim adresem trenera.</p>
        ) : invited ? (
          <p className="muted">
            Trener zaprosił Cię do aplikacji. Zaloguj się adresem <b>{invited}</b>
            {/@(gmail|googlemail)\.com$/.test(invited) ? " – najszybciej przez Google." : " – przez Google albo e-mailem."}
          </p>
        ) : (
          <p className="muted">Zaloguj się kontem Google albo adresem e-mail podanym trenerowi.</p>
        )}
        {googleAvailable() && (
          <>
            <button className="btn primary block" disabled={busy} onClick={() => run(() => signInWithGoogle(target()))}>
              Zaloguj przez Google
            </button>
            <div className="or">
              <span>albo przez e-mail</span>
            </div>
          </>
        )}
        {step === "email" ? (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                await sendEmailCode(email, target());
                setStep("code");
              });
            }}
          >
            <input id="login-email" className="input" type="email" required autoComplete="email" placeholder={trainer ? "adres e-mail trenera" : "adres e-mail"} value={email} onChange={(e) => setEmail(e.target.value)} />
            <button className="btn ghost block" disabled={busy}>
              {busy ? "Wysyłam…" : "Wyślij link logowania"}
            </button>
          </form>
        ) : (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                await verifyEmailCode(email, code);
                if (trainer) location.assign(panelUrl());
              });
            }}
          >
            <p className="muted small">
              Wysłaliśmy e-mail na <b>{email}</b>. Kliknij w nim link logowania na tym {isNativeApp() ? "telefonie – otworzy się aplikacja" : "urządzeniu"}. Jeśli w mailu jest 6-cyfrowy kod, możesz wpisać go poniżej.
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
        {!isNativeApp() && (
          <button type="button" className="linkbtn" onClick={() => setGuide(true)}>
            Jak zainstalować aplikację na telefonie?
          </button>
        )}
        {guide && <InstallGuide onClose={() => setGuide(false)} />}
        <DemoLogins show="all" onTrainer={() => (saveRole("trainer"), location.assign(panelUrl()))} onClient={() => saveRole("client")} />
      </div>
    </div>
  );
}

startDeviceDetection();
showStagingFlag();
if (isNativeApp()) {
  // po zalogowaniu w karcie Chrome: trener trafia do panelu, podopieczny zostaje w aplikacji
  void startNativeShell({ afterLogin: () => savedRole() === "trainer" && location.assign(panelUrl()) });
  void startNativePush();
} else registerServiceWorker();
startErrorReporting("app");
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary source="app">
      <Root />
    </ErrorBoundary>
  </StrictMode>,
);
