import { StrictMode, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Session } from "@supabase/supabase-js";
import { App } from "./App";
import { createLocalRepo } from "../shared/local";
import { StoreProvider } from "./data/store";
import { createSupabaseRepo, supabase } from "../shared/supabase";
import { Login, NotTrainer } from "./pages/Login";
import { isAdmin, isTrainer } from "../shared/auth";
import { startDeviceDetection } from "../shared/device";
import { startErrorReporting } from "../shared/feedback";
import { ErrorBoundary } from "../shared/ErrorBoundary";
import { initTheme } from "../shared/theme";
import { startNativeShell } from "../shared/nativeShell";
import { savedRole } from "../shared/auth";
import { detachPush, startNativePush, syncPush } from "../shared/push";
import { showStagingFlag } from "../shared/staging";
import "./styles.css";

function Root() {
  const sb = supabase();
  const [session, setSession] = useState<Session | null | undefined>(sb ? undefined : null);

  // po zalogowaniu: subskrypcja push tego urządzenia należy do zalogowanego trenera
  useEffect(() => {
    if (session?.user.id) void syncPush();
  }, [session?.user.id]);
  useEffect(() => {
    if (!sb) return;
    sb.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = sb.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, [sb]);

  // w trybie chmury panel jest tylko dla adresów z listy trenerów (migracja 0006)
  const [trainer, setTrainer] = useState<boolean | undefined>(sb ? undefined : true);
  const [admin, setAdmin] = useState<boolean | undefined>(sb ? undefined : true);
  const [checkError, setCheckError] = useState("");
  useEffect(() => {
    if (!sb || !session) return;
    setTrainer(undefined);
    setAdmin(undefined);
    isTrainer()
      .then(setTrainer)
      .catch((e: Error) => setCheckError(e.message));
    void isAdmin().then(setAdmin);
  }, [sb, session?.user.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const repo = useMemo(() => {
    if (!sb) return createLocalRepo();
    return session ? createSupabaseRepo(sb) : null;
    // repo tworzony na nowo po zalogowaniu innego użytkownika
  }, [sb, session?.user.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (sb && session === undefined) return <div className="boot">Ładuję…</div>;
  if (sb && !session) return <Login />;
  if (checkError) return <div className="boot">Nie udało się sprawdzić uprawnień: {checkError}</div>;
  if (sb && session && (trainer === undefined || admin === undefined)) return <div className="boot">Sprawdzam uprawnienia…</div>;
  // administrator nie musi być trenerem: wchodzi do części „Studio”
  if (sb && session && trainer === false && !admin) return <NotTrainer email={session.user.email ?? ""} onSignOut={() => void sb.auth.signOut()} />;
  if (!repo) return null;
  return (
    <StoreProvider repo={repo} key={session?.user.id ?? "demo"}>
      <App userEmail={session?.user.email ?? null} admin={!!admin} trainer={trainer !== false} onSignOut={sb ? () => void detachPush().finally(() => sb.auth.signOut()) : undefined} />
    </StoreProvider>
  );
}

startDeviceDetection();
showStagingFlag();
void startNativeShell({ afterLogin: () => savedRole() === "client" && location.assign("../index.html") });
void startNativePush();
startErrorReporting("panel");
initTheme();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary source="panel">
      <Root />
    </ErrorBoundary>
  </StrictMode>,
);
