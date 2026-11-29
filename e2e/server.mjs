// Testowy zamiennik API Supabase (PostgREST + Auth) na lokalnym Postgresie. TYLKO do testów (npm run e2e):
// tokeny nie są podpisywane, a kod logowania to zawsze 123456.
// Obsługuje tylko to, czego używa aplikacja MOVEYOU. Każde zapytanie idzie jako rola authenticated
// z request.jwt.claims – tak jak w Supabase, więc działają prawdziwe reguły RLS i funkcje.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import pg from "pg";

const DB = process.env.DB ?? "e2e";
const API_PORT = 54321;
const WEB_PORT = 4173;
const DIST = process.env.DIST;
// połączenie z bazy testowej: zmienne PGHOST, PGUSER, PGPASSWORD (domyślnie postgres@127.0.0.1)
const pool = new pg.Pool({ database: DB, host: process.env.PGHOST ?? "127.0.0.1", user: process.env.PGUSER ?? "postgres", password: process.env.PGPASSWORD });
const log = [];

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (claims) => `${b64({ alg: "HS256", typ: "JWT" })}.${b64(claims)}.sig`;
const decode = (tok) => {
  try {
    return JSON.parse(Buffer.from(tok.split(".")[1], "base64url").toString());
  } catch {
    return null;
  }
};
const uuidFor = (email) => {
  const h = crypto.createHash("sha1").update(email).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
async function session(email) {
  email = email.toLowerCase();
  // istniejące konto (np. demo ze stałym id) albo nowe z id wyliczonym z adresu
  const id = (await pool.query("select id from auth.users where email = $1", [email])).rows[0]?.id ?? uuidFor(email);
  await pool.query("insert into auth.users (id, email) values ($1, $2) on conflict do nothing", [id, email]);
  const exp = Math.floor(Date.now() / 1000) + 3600 * 24;
  const user = { id, aud: "authenticated", role: "authenticated", email, app_metadata: { provider: "email" }, user_metadata: {}, created_at: new Date().toISOString() };
  return { access_token: jwt({ sub: id, email, role: "authenticated", aud: "authenticated", exp }), token_type: "bearer", expires_in: 3600 * 24, expires_at: exp, refresh_token: `rt-${email}`, user };
}

const IDENT = /^[a-z_][a-z0-9_]*$/;
const col = (k) => {
  const m = k.match(/^([a-z_][a-z0-9_]*)(?:->([A-Za-z_][A-Za-z0-9_]*))?$/);
  if (!m) throw new Error(`zła kolumna ${k}`);
  return m[2] ? `"${m[1]}"->'${m[2]}'` : `"${m[1]}"`;
};
function where(params, vals) {
  const out = [];
  for (const [k, v] of params) {
    if (["select", "limit", "order", "on_conflict", "columns"].includes(k)) continue;
    const i = v.indexOf(".");
    const op = v.slice(0, i);
    const val = v.slice(i + 1);
    if (op === "eq") {
      vals.push(val);
      out.push(`${col(k)}::text = $${vals.length}`);
    } else if (op === "cs") {
      vals.push(val);
      out.push(`${col(k)} @> $${vals.length}::jsonb`);
    } else if (op === "in") {
      vals.push(val.replace(/^\(|\)$/g, "").split(","));
      out.push(`${col(k)}::text = any($${vals.length})`);
    } else throw new Error(`nieobsługiwany operator ${op}`);
  }
  return out.length ? ` where ${out.join(" and ")}` : "";
}

// testowy klucz serwisowy (jak service_role w Supabase): zapytania bez reguł RLS, np. funkcja push-send
const SERVICE = { service: true };
async function asUser(claims, fn) {
  const c = await pool.connect();
  try {
    await c.query("begin");
    if (claims !== SERVICE) await c.query(`set local role ${claims ? "authenticated" : "anon"}`);
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify(claims ?? {})]);
    const r = await fn(c);
    await c.query("commit");
    return r;
  } catch (e) {
    await c.query("rollback").catch(() => undefined);
    throw e;
  } finally {
    c.release();
  }
}

const fnMeta = new Map();
async function meta(name) {
  if (!fnMeta.has(name)) {
    const r = await pool.query("select proretset, prorettype::regtype::text as rt from pg_proc where proname = $1 and pronamespace = 'public'::regnamespace limit 1", [name]);
    fnMeta.set(name, r.rows[0]);
  }
  return fnMeta.get(name);
}

const body = (req) =>
  new Promise((res) => {
    let s = "";
    req.on("data", (d) => (s += d));
    req.on("end", () => res(s ? JSON.parse(s) : null));
  });

const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PATCH,DELETE,PUT,OPTIONS", "access-control-expose-headers": "*" };
function send(res, status, data) {
  res.writeHead(status, { ...cors, "content-type": "application/json" });
  res.end(data === undefined ? "" : JSON.stringify(data));
}

// Funkcja Deno w Node: Deno.env i Deno.serve (wymaga uruchomienia z --experimental-strip-types i e2e/npm-register.mjs).
let kalendarzHandler = null;
async function kalendarz(req, res, url) {
  if (!kalendarzHandler) {
    const env = { SUPABASE_URL: `http://localhost:${API_PORT}`, SUPABASE_SERVICE_ROLE_KEY: "service-role-test", ICS_TEST_ORIGIN: `http://localhost:${API_PORT}/__google` };
    globalThis.Deno = { ...(globalThis.Deno ?? {}), env: { get: (k) => env[k] }, serve: (h) => (kalendarzHandler = h) };
    await import(new URL("../supabase/functions/kalendarz/index.ts", import.meta.url).href);
  }
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const r = await kalendarzHandler(new Request(`http://localhost:${API_PORT}${url.pathname}${url.search}`, { method: req.method, headers: req.headers, body: ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks) }));
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(Buffer.from(await r.arrayBuffer()));
}
const pad2 = (n) => String(n).padStart(2, "0");
/** Kalendarz „Google” trenera: pojutrze 12:00–13:30 „Basen” (co tydzień) i za 3 dni „Urlop” całodniowy. */
function googleIcs() {
  const day = (n) => {
    const d = new Date(Date.now() + n * 864e5);
    while (d.getDay() === 0) d.setDate(d.getDate() + 1);
    return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`;
  };
  const d2 = day(2), d3 = day(3);
  const next = (x) => { const y = new Date(+x.slice(0, 4), +x.slice(4, 6) - 1, +x.slice(6) + 1); return `${y.getFullYear()}${pad2(y.getMonth() + 1)}${pad2(y.getDate())}`; };
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Google Inc//Google Calendar 70.9054//EN",
    "BEGIN:VEVENT", `DTSTART;TZID=Europe/Warsaw:${d2}T120000`, `DTEND;TZID=Europe/Warsaw:${d2}T133000`, "RRULE:FREQ=WEEKLY;COUNT=4", "UID:basen@google.com", "SUMMARY:Basen", "END:VEVENT",
    "BEGIN:VEVENT", `DTSTART;VALUE=DATE:${d3 === d2 ? next(d3) : d3}`, `DTEND;VALUE=DATE:${next(d3 === d2 ? next(d3) : d3)}`, "UID:urlop@google.com", "SUMMARY:Urlop", "TRANSP:OPAQUE", "END:VEVENT",
    "END:VCALENDAR"].join("\r\n");
}


// ---- Supabase Storage (uproszczony): pliki w pamięci serwera testowego; reguły dostępu sprawdza baza Supabase ----
const files = new Map();
const raw = (req) =>
  new Promise((res) => {
    const chunks = [];
    req.on("data", (d) => chunks.push(d));
    req.on("end", () => res(Buffer.concat(chunks)));
  });
/** Plik z multipart/form-data (supabase-js wysyła Blob w FormData) albo surowe ciało. */
function filePart(buf, type) {
  const m = /boundary=([^;]+)/.exec(type ?? "");
  if (!m) return { type: type || "application/octet-stream", data: buf };
  const b = Buffer.from(`--${m[1]}`);
  let i = buf.indexOf(b);
  while (i !== -1) {
    const next = buf.indexOf(b, i + b.length);
    if (next === -1) break;
    const part = buf.subarray(i + b.length + 2, next - 2);
    const head = part.indexOf("\r\n\r\n");
    const headers = part.subarray(0, head).toString();
    if (/filename=/i.test(headers)) return { type: /content-type:\s*([^\r\n]+)/i.exec(headers)?.[1] ?? "application/octet-stream", data: part.subarray(head + 4) };
    i = next;
  }
  return { type: "application/octet-stream", data: buf };
}

/** Hasła ustawione przez użytkowników w trakcie testu (jak w Supabase Auth: updateUser({ password })). */
const passwords = new Map();

http
  .createServer(async (req, res) => {
    if (req.method === "OPTIONS") return send(res, 204);
    const url = new URL(req.url, "http://x");
    const tok = (req.headers.authorization ?? "").replace(/^Bearer /, "");
    const claims = tok.split(".").length === 3 ? decode(tok) : null;
    const authed = tok === "service-role-test" ? SERVICE : claims?.sub ? claims : null;
    const entry = { m: req.method, p: url.pathname + url.search, who: authed === SERVICE ? "service" : (authed?.email ?? "anon") };
    log.push(entry);
    try {
      // ---- Auth ----
      if (url.pathname === "/auth/v1/otp") return send(res, 200, {});
      if (url.pathname === "/auth/v1/verify") {
        const b = await body(req);
        if (b.token !== "123456") return send(res, 403, { code: 403, error_code: "otp_expired", msg: "Token has expired or is invalid" });
        return send(res, 200, await session(b.email));
      }
      if (url.pathname === "/auth/v1/token") {
        const b = await body(req);
        // konta demo środowiska testowego (scripts/staging-demo.ts): logowanie hasłem
        // konta z hasłem ustawionym w aplikacji (PUT /auth/v1/user)
        if (url.searchParams.get("grant_type") === "password")
          return (b.password === "moveyou-demo" && /@demo\.moveyou\.pl$/.test(b.email)) || (passwords.get(String(b.email).toLowerCase()) ?? null) === b.password
            ? send(res, 200, await session(b.email))
            : send(res, 400, { error: "invalid_grant", error_description: "Invalid login credentials" });
        return send(res, 200, await session(String(b.refresh_token).replace(/^rt-/, "")));
      }
      if (url.pathname === "/auth/v1/user") {
        if (!authed) return send(res, 401, { msg: "no" });
        if (req.method === "PUT") {
          const b = await body(req);
          if (b.password) {
            if (String(b.password).length < 6) return send(res, 422, { code: 422, error_code: "weak_password", msg: "Password should be at least 6 characters." });
            passwords.set(String(authed.email).toLowerCase(), b.password);
          }
        }
        return send(res, 200, (await session(authed.email)).user);
      }
      if (url.pathname === "/auth/v1/logout") return send(res, 204);
      if (url.pathname.startsWith("/auth/")) return send(res, 404, { msg: `brak ${url.pathname}` });

      // ---- Storage ----
      const pub = /^\/storage\/v1\/object\/public\/([^/]+)\/(.+)$/.exec(url.pathname);
      if (pub && req.method === "GET") {
        const f = files.get(`${pub[1]}/${decodeURIComponent(pub[2])}`);
        if (!f) return send(res, 400, { statusCode: "404", error: "not_found", message: "Object not found" });
        res.writeHead(200, { ...cors, "content-type": f.type, "content-length": f.data.length });
        return res.end(f.data);
      }
      const obj = /^\/storage\/v1\/object\/([^/]+)\/(.+)$/.exec(url.pathname);
      if (obj && (req.method === "POST" || req.method === "PUT")) {
        if (!authed) return send(res, 401, { message: "Unauthorized" });
        const f = filePart(await raw(req), req.headers["content-type"]);
        files.set(`${obj[1]}/${decodeURIComponent(obj[2])}`, f);
        return send(res, 200, { Key: `${obj[1]}/${obj[2]}`, Id: crypto.randomUUID() });
      }
      const del = /^\/storage\/v1\/object\/([^/]+)$/.exec(url.pathname);
      if (del && req.method === "DELETE") {
        const b = await body(req);
        for (const p of b?.prefixes ?? []) files.delete(`${del[1]}/${p}`);
        return send(res, 200, []);
      }

      // ---- Edge Function „kalendarz” (supabase/functions/kalendarz) uruchomiona tutaj, jak w Supabase ----
      if (url.pathname === "/functions/v1/kalendarz") return kalendarz(req, res, url);
      // udawany Google Calendar: adres prywatny iCal trenera (wydarzenia względem dzisiejszej daty)
      if (url.pathname.startsWith("/__google/")) {
        res.writeHead(url.pathname.includes("zly") ? 404 : 200, { "content-type": "text/calendar; charset=utf-8" });
        return res.end(googleIcs());
      }
      // ---- funkcje ----
      const rpc = url.pathname.match(/^\/rest\/v1\/rpc\/([a-z_]+)$/);
      if (rpc) {
        const name = rpc[1];
        const args = (await body(req)) ?? {};
        const m = await meta(name);
        if (!m) return send(res, 404, { code: "PGRST202", message: `Could not find the function public.${name}` });
        const vals = [];
        const list = Object.entries(args).map(([k, v]) => {
          if (!IDENT.test(k)) throw new Error("zły argument");
          vals.push(v === null ? null : typeof v === "object" ? JSON.stringify(v) : String(v));
          return `${k} => $${vals.length}`;
        });
        const call = `public.${name}(${list.join(", ")})`;
        const sql = m.proretset ? `select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) as v from ${call} t` : `select to_jsonb(${call}) as v`;
        const r = await asUser(authed, (c) => c.query(sql, vals));
        return send(res, 200, r.rows[0].v);
      }

      // ---- tabele ----
      const t = url.pathname.match(/^\/rest\/v1\/([a-z_]+)$/);
      if (!t) return send(res, 404, { message: "brak" });
      const table = `public."${t[1]}"`;
      const params = [...url.searchParams.entries()];
      const vals = [];
      if (req.method === "GET") {
        const sel = (url.searchParams.get("select") ?? "*").split(",").map((s) => s.trim());
        const cols = sel.map((s) => (s === "*" ? "*" : col(s))).join(", ");
        let sql = `select ${cols} from ${table}${where(params, vals)}`;
        const order = url.searchParams.get("order");
        if (order) {
          const [c, dir] = order.split(".");
          sql += ` order by ${col(c)} ${dir === "desc" ? "desc" : "asc"}`;
        }
        const limit = Number(url.searchParams.get("limit"));
        if (limit) sql += ` limit ${limit}`;
        const r = await asUser(authed, (c) => c.query(sql, vals));
        return send(res, 200, r.rows);
      }
      if (req.method === "POST") {
        const b = await body(req);
        const rows = Array.isArray(b) ? b : [b];
        const keys = [...new Set(rows.flatMap((x) => Object.keys(x)))];
        keys.forEach((k) => {
          if (!IDENT.test(k)) throw new Error("zła kolumna");
        });
        const upsert = /resolution=merge-duplicates/.test(req.headers.prefer ?? "");
        const pk = (await pool.query("select string_agg(quote_ident(a.attname), ', ') as k from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey) where i.indrelid = $1::regclass and i.indisprimary", [table])).rows[0].k;
        await asUser(authed, async (c) => {
          for (const row of rows) {
            const v = keys.map((k) => (row[k] !== null && typeof row[k] === "object" ? JSON.stringify(row[k]) : row[k] ?? null));
            const ks = keys.filter((k) => row[k] !== undefined);
            const vs = ks.map((k) => v[keys.indexOf(k)]);
            let sql = `insert into ${table} (${ks.map((k) => `"${k}"`).join(", ")}) values (${ks.map((_, i) => `$${i + 1}`).join(", ")})`;
            if (upsert) sql += ` on conflict (${pk}) do update set ${ks.filter((k) => `"${k}"` !== pk).map((k) => `"${k}" = excluded."${k}"`).join(", ")}`;
            await c.query(sql, vs);
          }
        });
        return send(res, 201);
      }
      if (req.method === "PATCH") {
        const b = await body(req);
        const ks = Object.keys(b);
        ks.forEach((k) => {
          if (!IDENT.test(k)) throw new Error("zła kolumna");
        });
        ks.forEach((k) => vals.push(b[k] !== null && typeof b[k] === "object" ? JSON.stringify(b[k]) : b[k]));
        const sql = `update ${table} set ${ks.map((k, i) => `"${k}" = $${i + 1}`).join(", ")}${where(params, vals)}`;
        const r = await asUser(authed, (c) => c.query(sql, vals));
        entry.rows = r.rowCount;
        return send(res, 204);
      }
      if (req.method === "DELETE") {
        const r = await asUser(authed, (c) => c.query(`delete from ${table}${where(params, vals)}`, vals));
        entry.rows = r.rowCount;
        return send(res, 204);
      }
      return send(res, 405, { message: "metoda" });
    } catch (e) {
      entry.err = e.message;
      const code = e.code ?? "XX000";
      return send(res, code === "42501" ? 403 : 400, { code, message: e.message, details: e.detail ?? null, hint: e.hint ?? null });
    }
  })
  .listen(API_PORT, () => console.log(`API :${API_PORT}`));

// statyczne pliki aplikacji
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2", ".pdf": "application/pdf", ".ico": "image/x-icon" };
http
  .createServer((req, res) => {
    if (req.url === "/__log") {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify(log.splice(0)));
    }
    let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (p.endsWith("/")) p += "index.html";
    let f = path.join(DIST, p);
    if (!f.startsWith(DIST) || !fs.existsSync(f)) f = path.join(DIST, "index.html");
    res.writeHead(200, { "content-type": TYPES[path.extname(f)] ?? "application/octet-stream" });
    fs.createReadStream(f).pipe(res);
  })
  .listen(WEB_PORT, () => console.log(`WEB :${WEB_PORT}`));
