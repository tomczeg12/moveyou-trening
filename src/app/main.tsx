import { StrictMode, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Session } from "@supabase/supabase-js";
import { createCloudAthlete, createDemoAthlete } from "../shared/athlete";
import { supabase } from "../shared/supabase";
import { AthleteApp } from "./AthleteApp";
import { appleAvailable, googleAvailable, MIN_PASSWORD, saveRole, savedRole, sendEmailCode, setPassword, signInWithApple, signInWithGoogle, signInWithPassword, verifyEmailCode, type LoginRole } from "../shared/auth";
import { DemoLogins, showStagingFlag } from "../shared/staging";
import { isNativeApp, startNativeShell } from "../shared/nativeShell";
import { InstallGuide } from "./Install";
import { registerServiceWorker } from "./util";
import { detachPush, startNativePush, syncPush } from "../shared/push";
import { startDeviceDetection } from "../shared/device";
import { startErrorReporting } from "../shared/feedback";
import { ErrorBoundary } from "../shared/ErrorBoundary";
import { initTheme } from "../shared/theme";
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
  return <AthleteApp key={session?.user.id ?? "demo"} backend={backend} email={session?.user.email ?? null} onSignOut={sb ? () => void detachPush().finally(() => sb.auth.signOut()) : undefined} demoSwitch={demoSwitch} />;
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
  const [pw, setPw] = useState("");
  const [newPw, setNewPw] = useState("");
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
          <button className="btn primary block" disabled={busy} onClick={() => run(() => signInWithGoogle(target()))}>
            Zaloguj przez Google
          </button>
        )}
        {appleAvailable() && (
          <button className="btn block apple" disabled={busy} onClick={() => run(() => signInWithApple(target()))}>
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="currentColor">
              <path d="M16.37 12.6c.02 2.4 2.1 3.2 2.13 3.21-.02.06-.33 1.14-1.1 2.26-.66.97-1.35 1.94-2.43 1.96-1.07.02-1.41-.63-2.63-.63s-1.6.61-2.61.65c-1.04.04-1.84-1.05-2.5-2.02-1.37-1.97-2.41-5.57-1-8 .7-1.21 1.95-1.97 3.3-1.99 1.03-.02 2 .69 2.63.69.63 0 1.81-.86 3.05-.73.52.02 1.98.21 2.92 1.58-.08.05-1.74 1.02-1.72 3.02M14.36 4.9c.56-.67.93-1.6.83-2.53-.8.03-1.77.53-2.34 1.2-.51.6-.96 1.55-.84 2.46.9.07 1.8-.45 2.35-1.13" />
            </svg>
            Zaloguj przez Apple
          </button>
        )}
        {(googleAvailable() || appleAvailable()) && (
          <div className="or">
            <span>albo przez e-mail</span>
          </div>
        )}
        {step === "email" ? (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                if (pw) {
                  // konto z hasłem: bez czekania na e-mail
                  await signInWithPassword(email, pw);
                  if (trainer) location.assign(panelUrl());
                  return;
                }
                await sendEmailCode(email, target());
                setStep("code");
              });
            }}
          >
            <input id="login-email" className="input" type="email" required autoComplete="email" placeholder={trainer ? "adres e-mail trenera" : "adres e-mail"} value={email} onChange={(e) => setEmail(e.target.value)} />
            <input id="login-password" className="input" type="password" autoComplete="current-password" placeholder="hasło (jeśli już masz)" value={pw} onChange={(e) => setPw(e.target.value)} />
            <button className={`btn ${pw ? "primary" : "ghost"} block`} disabled={busy}>
              {busy ? (pw ? "Loguję…" : "Wysyłam…") : pw ? "Zaloguj" : "Wyślij kod na e-mail"}
            </button>
            {pw ? (
              <button type="button" className="linkbtn" disabled={busy} onClick={() => void run(async () => (await sendEmailCode(email, target()), setPw(""), setStep("code")))}>
                Nie pamiętam hasła – wyślij kod na e-mail
              </button>
            ) : (
              <p className="muted small">Pierwszy raz? Zostaw hasło puste – wyślemy kod na e-mail, a przy logowaniu ustawisz hasło na następne razy.</p>
            )}
          </form>
        ) : (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void run(async () => {
                await verifyEmailCode(email, code);
                // hasło na następne logowania (opcjonalne); błąd hasła nie blokuje logowania
                if (newPw) await setPassword(newPw).catch(() => undefined);
                if (trainer) location.assign(panelUrl());
              });
            }}
          >
            <p className="muted small">
              Wysłaliśmy e-mail na <b>{email}</b>. Wpisz 6-cyfrowy kod z wiadomości albo kliknij w niej link logowania na tym {isNativeApp() ? "telefonie – otworzy się aplikacja" : "urządzeniu"}.
            </p>
            <input id="login-code" className="input code" inputMode="numeric" autoComplete="one-time-code" required maxLength={8} placeholder="000000" value={code} onChange={(e) => setCode(e.target.value)} />
            <input
              id="login-new-password"
              className="input"
              type="password"
              autoComplete="new-password"
              minLength={MIN_PASSWORD}
              placeholder={`ustaw hasło – opcjonalnie, min. ${MIN_PASSWORD} znaków`}
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
            />
            <p className="muted small">Z hasłem następnym razem zalogujesz się od razu, bez czekania na e-mail. Możesz je też ustawić później w menu konta.</p>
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
initTheme();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary source="app">
      <Root />
    </ErrorBoundary>
  </StrictMode>,
);
