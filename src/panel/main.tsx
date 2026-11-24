import { StrictMode, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Session } from "@supabase/supabase-js";
import { App } from "./App";
import { createLocalRepo } from "../shared/local";
import { StoreProvider } from "./data/store";
import { createSupabaseRepo, supabase } from "../shared/supabase";
import { Login } from "./pages/Login";
import "./styles.css";

function Root() {
  const sb = supabase();
  const [session, setSession] = useState<Session | null | undefined>(sb ? undefined : null);

  useEffect(() => {
    if (!sb) return;
    sb.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = sb.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, [sb]);

  const repo = useMemo(() => {
    if (!sb) return createLocalRepo();
    return session ? createSupabaseRepo(sb) : null;
    // repo tworzony na nowo po zalogowaniu innego użytkownika
  }, [sb, session?.user.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (sb && session === undefined) return <div className="boot">Ładuję…</div>;
  if (sb && !session) return <Login />;
  if (!repo) return null;
  return (
    <StoreProvider repo={repo} key={session?.user.id ?? "demo"}>
      <App userEmail={session?.user.email ?? null} onSignOut={sb ? () => sb.auth.signOut() : undefined} />
    </StoreProvider>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
