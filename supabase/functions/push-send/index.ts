// MOVEYOU · wysyłka powiadomień push (Supabase Edge Function, Deno).
// Pobiera kolejkę `notifications` (claim_notifications oznacza wpisy jako wysłane, więc dwa równoległe wywołania
// nie wyślą tego samego) i wysyła na każde urządzenie odbiorcy:
//   • przeglądarki (iPhone z ekranu początkowego, Chrome, komputer) – Web Push z kluczami VAPID,
//   • aplikacja na Androida – Firebase Cloud Messaging (HTTP v1, konto serwisowe Firebase).
// Urządzenia, które wygasły, są usuwane. Wywołanie nie przyjmuje danych z zewnątrz (tylko „budzi” wysyłkę),
// więc nie wymaga logowania (verify_jwt = false).
// Ten sam przebieg wysyła też e-maile (claim_emails, migracja 41) przez Resend – tylko rodzaje powiadomień, które
// odbiorca wybrał w ustawieniach; bez sekretu RESEND_API_KEY e-maile są pomijane.
// Sekrety funkcji: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, FCM_SERVICE_ACCOUNT (JSON konta serwisowego; bez niego
// telefony z Androidem są pomijane), RESEND_API_KEY i opcjonalnie EMAIL_FROM (domyślnie
// „MOVEYOU <powiadomienia@moveyou.pl>”), APP_URL (domyślnie https://trening.moveyou.pl).
// SUPABASE_URL i SUPABASE_SERVICE_ROLE_KEY daje Supabase.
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
  kind: "web" | "fcm";
}
interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri?: string;
}

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });

// ---------- e-mail (Resend) ----------
interface Mail {
  id: number;
  email: string;
  name: string;
  title: string;
  body: string;
  url: string;
  category: string;
}
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/** Adres w aplikacji: panel trenera („/panel/#…”) albo aplikacja podopiecznego. */
const link = (app: string, url: string) => (/^https?:/.test(url) ? url : `${app}/${url.replace(/^\.?\//, "")}`);
function mailHtml(app: string, m: Mail): string {
  const panel = m.url.includes("panel");
  const settings = panel ? `${app}/panel/` : `${app}/`;
  return `<!doctype html><html lang="pl"><body style="margin:0;padding:0;background:#0a0a0b;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0a0a0b;padding:32px 16px;"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#141416;border:1px solid #2a2a2e;font-family:Arial,Helvetica,sans-serif;color:#c9c8c4;">
<tr><td style="padding:28px 28px 8px;"><div style="font-size:26px;font-weight:800;font-style:italic;color:#f3f1ec;">MOVE<span style="color:#c8f27c;">YOU</span></div></td></tr>
<tr><td style="padding:8px 28px 0;">
<h1 style="margin:0 0 10px;font-size:20px;color:#f3f1ec;">${esc(m.title)}</h1>
<p style="margin:0 0 22px;font-size:15px;line-height:1.5;">${esc(m.body)}</p>
<p style="margin:0 0 24px;"><a href="${esc(link(app, m.url))}" style="display:inline-block;padding:13px 24px;background:#c8f27c;color:#0a0a0b;font-weight:700;font-size:13px;letter-spacing:1px;text-decoration:none;">${panel ? "OTWÓRZ PANEL" : "OTWÓRZ APLIKACJĘ"}</a></p>
</td></tr>
<tr><td style="padding:16px 28px 24px;border-top:1px solid #2a2a2e;font-size:12px;line-height:1.5;color:#8d8d92;">
Nie chcesz takich wiadomości? Zmień to w <a href="${settings}" style="color:#c9c8c4;">${panel ? "panelu: menu konta → Powiadomienia" : "aplikacji: Konto → Powiadomienia"}</a>.<br>MOVEYOU · trening.moveyou.pl
</td></tr></table></td></tr></table></body></html>`;
}
async function sendEmails(sb: ReturnType<typeof createClient>): Promise<{ emails: number; emailFailed: number }> {
  const key = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("EMAIL_FROM") ?? "MOVEYOU <powiadomienia@moveyou.pl>";
  const app = (Deno.env.get("APP_URL") ?? "https://trening.moveyou.pl").replace(/\/$/, "");
  let emails = 0, emailFailed = 0;
  if (!key) return { emails, emailFailed };
  for (let round = 0; round < 5; round++) {
    const { data, error } = await sb.rpc("claim_emails", { p_limit: 100 });
    if (error) {
      console.error("claim_emails", error.message);
      break;
    }
    const list = (data ?? []) as Mail[];
    if (!list.length) break;
    // Resend: do 100 wiadomości w jednym wywołaniu
    const res = await fetch("https://api.resend.com/emails/batch", {
      method: "POST",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify(
        list.map((m) => ({
          from,
          to: [m.email],
          subject: m.title,
          html: mailHtml(app, m),
          text: `${m.title}\n\n${m.body}\n\n${link(app, m.url)}\n\nZmień powiadomienia: ${m.url.includes("panel") ? "panel → menu konta → Powiadomienia" : "aplikacja → Konto → Powiadomienia"}`,
        })),
      ),
    });
    if (res.ok) emails += list.length;
    else {
      emailFailed += list.length;
      console.error("resend", res.status, (await res.text()).slice(0, 300));
    }
  }
  return { emails, emailFailed };
}

// ---------- Firebase Cloud Messaging (HTTP v1) ----------
const b64url = (data: ArrayBuffer | Uint8Array | string) => {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data);
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
const pemToDer = (pem: string) => Uint8Array.from(atob(pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "")), (c) => c.charCodeAt(0));

/** Token dostępu Google dla konta serwisowego (JWT podpisany RS256 → oauth2), ważny godzinę. */
async function googleAccessToken(sa: ServiceAccount): Promise<string> {
  const aud = sa.token_uri ?? "https://oauth2.googleapis.com/token";
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(JSON.stringify({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud, iat: now, exp: now + 3600 }));
  const key = await crypto.subtle.importKey("pkcs8", pemToDer(sa.private_key), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${head}.${claims}`));
  const res = await fetch(aud, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${claims}.${b64url(sig)}` }),
  });
  const out = (await res.json()) as { access_token?: string; error_description?: string };
  if (!res.ok || !out.access_token) throw new Error(`Google OAuth: ${out.error_description ?? res.status}`);
  return out.access_token;
}

/** Wysyłka na telefon z Androidem. Zwraca „gone”, gdy token wygasł (aplikacja odinstalowana, dane wyczyszczone). */
async function sendFcm(sa: ServiceAccount, access: string, token: string, n: Note): Promise<"ok" | "gone" | "failed"> {
  const base = Deno.env.get("FCM_API_URL") ?? "https://fcm.googleapis.com";
  const res = await fetch(`${base}/v1/projects/${sa.project_id}/messages:send`, {
    method: "POST",
    headers: { authorization: `Bearer ${access}`, "content-type": "application/json" },
    body: JSON.stringify({
      message: {
        token,
        notification: { title: n.title, body: n.body },
        data: { url: n.url, tag: n.tag ?? "" },
        android: { priority: "high", ttl: "43200s", notification: { channel_id: "moveyou", icon: "ic_stat_moveyou", color: "#C8F27C", ...(n.tag ? { tag: n.tag } : {}) } },
      },
    }),
  });
  if (res.ok) return "ok";
  const text = await res.text();
  if (res.status === 404 || /UNREGISTERED|registration token is not a valid/i.test(text)) return "gone";
  console.error("fcm", res.status, text.slice(0, 300));
  return "failed";
}

Deno.serve(async () => {
  const pub = Deno.env.get("VAPID_PUBLIC_KEY");
  const priv = Deno.env.get("VAPID_PRIVATE_KEY");
  if (pub && priv) webpush.setVapidDetails("https://trening.moveyou.pl", pub, priv);
  let sa: ServiceAccount | null = null;
  try {
    const raw = Deno.env.get("FCM_SERVICE_ACCOUNT");
    if (raw) sa = JSON.parse(raw) as ServiceAccount;
  } catch {
    console.error("FCM_SERVICE_ACCOUNT: nieprawidłowy JSON");
  }
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  let sent = 0, gone = 0, failed = 0, skipped = 0, notes = 0;
  let access: string | null = null;
  for (let round = 0; round < 10; round++) {
    const { data: batch, error } = await sb.rpc("claim_notifications", { p_limit: 100 });
    if (error) return json({ error: error.message }, 500);
    const list = (batch ?? []) as Note[];
    if (!list.length) break;
    notes += list.length;
    const users = [...new Set(list.map((n) => n.user_id))];
    const { data: subs, error: e2 } = await sb.from("push_subscriptions").select("endpoint, user_id, p256dh, auth, kind").in("user_id", users);
    if (e2) return json({ error: e2.message }, 500);
    const all = (subs ?? []) as Sub[];
    if (sa && !access && all.some((s) => s.kind === "fcm")) {
      try {
        access = await googleAccessToken(sa);
      } catch (e) {
        console.error((e as Error).message);
        sa = null; // bez tokenu: telefony z Androidem pomijamy w tym wywołaniu
      }
    }
    const dead = new Set<string>();
    await Promise.all(
      list.flatMap((n) =>
        all
          .filter((s) => s.user_id === n.user_id)
          .map(async (s) => {
            if (s.kind === "fcm") {
              if (!sa || !access) return void skipped++;
              const r = await sendFcm(sa, access, s.endpoint.slice(4), n);
              if (r === "ok") sent++;
              else if (r === "gone") dead.add(s.endpoint);
              else failed++;
              return;
            }
            if (!pub || !priv) return void skipped++;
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
  const mail = await sendEmails(sb);
  return json({ notes, sent, gone, failed, skipped, ...mail });
});
