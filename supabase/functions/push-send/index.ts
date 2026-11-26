// MOVEYOU · wysyłka powiadomień push (Supabase Edge Function, Deno).
// Pobiera kolejkę `notifications` (claim_notifications oznacza wpisy jako wysłane, więc dwa równoległe wywołania
// nie wyślą tego samego), wysyła Web Push na każde urządzenie odbiorcy i usuwa urządzenia, które wygasły (404/410).
// Nie przyjmuje danych z zewnątrz: wywołanie tylko „budzi” wysyłkę, więc nie wymaga logowania (verify_jwt = false).
// Sekrety funkcji: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY (SUPABASE_URL i SUPABASE_SERVICE_ROLE_KEY daje Supabase).
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

interface Note {
  id: number;
  user_id: string;
  title: string;
  body: string;
  url: string;
  tag: string | null;
}
interface Sub {
  endpoint: string;
  user_id: string;
  p256dh: string;
  auth: string;
}

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

Deno.serve(async () => {
  const pub = Deno.env.get("VAPID_PUBLIC_KEY");
  const priv = Deno.env.get("VAPID_PRIVATE_KEY");
  if (!pub || !priv) return json({ error: "brak kluczy VAPID" }, 500);
  // kontakt dla usług push (Google, Apple, Mozilla): adres aplikacji
  webpush.setVapidDetails("https://trening.moveyou.pl", pub, priv);
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  let sent = 0, gone = 0, failed = 0, notes = 0;
  for (let round = 0; round < 10; round++) {
    const { data: batch, error } = await sb.rpc("claim_notifications", { p_limit: 100 });
    if (error) return json({ error: error.message }, 500);
    const list = (batch ?? []) as Note[];
    if (!list.length) break;
    notes += list.length;
    const users = [...new Set(list.map((n) => n.user_id))];
    const { data: subs, error: e2 } = await sb.from("push_subscriptions").select("endpoint, user_id, p256dh, auth").in("user_id", users);
    if (e2) return json({ error: e2.message }, 500);
    const dead = new Set<string>();
    await Promise.all(
      list.flatMap((n) =>
        ((subs ?? []) as Sub[])
          .filter((s) => s.user_id === n.user_id)
          .map(async (s) => {
            try {
              await webpush.sendNotification(
                { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
                JSON.stringify({ title: n.title, body: n.body, url: n.url, tag: n.tag }),
                { TTL: 60 * 60 * 12, urgency: "normal" },
              );
              sent++;
            } catch (e) {
              const code = (e as { statusCode?: number }).statusCode;
              if (code === 404 || code === 410) dead.add(s.endpoint);
              else {
                failed++;
                console.error("push", code, (e as Error).message);
              }
            }
          }),
      ),
    );
    if (dead.size) {
      gone += dead.size;
      await sb.from("push_subscriptions").delete().in("endpoint", [...dead]);
    }
  }
  return json({ notes, sent, gone, failed });
});
