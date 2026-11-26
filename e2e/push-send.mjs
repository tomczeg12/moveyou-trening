// Test funkcji push-send (supabase/functions/push-send) bez Supabase i bez prawdziwych telefonów:
// lokalny Postgres ze wszystkimi migracjami, testowe API (e2e/server.mjs) z kluczem serwisowym i udawana usługa push
// (HTTPS), która odszyfrowuje wiadomości tak jak przeglądarka. Sprawdza: wysyłkę na każde urządzenie odbiorcy,
// szyfrowanie i podpis VAPID, usuwanie wygasłych urządzeń (410) i brak podwójnej wysyłki.
//   npm run test:push   (wymaga PGHOST/PGUSER/PGPASSWORD i openssl)
import { execFileSync, spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";
import https from "node:https";
import fs from "node:fs";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import pg from "pg";
const require = createRequire(import.meta.url);
const webpush = require("web-push");
const ece = require("http_ece");
const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.resolve(here, "..");
const env = { ...process.env, PGHOST: process.env.PGHOST ?? "127.0.0.1", PGUSER: process.env.PGUSER ?? "postgres", PGDATABASE: "postgres" };
const psql = (args) => execFileSync("psql", ["-q", "-v", "ON_ERROR_STOP=1", ...args], { env, stdio: ["ignore", "ignore", "inherit"] });
psql(["-c", "drop database if exists pushtest"]);
psql(["-c", "create database pushtest"]);
psql(["-d", "pushtest", "-f", path.join(root, "supabase/tests/00_supabase_stub.sql")]);
psql(["-d", "pushtest", "-f", path.join(root, "supabase/setup.sql")]);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "push-"));
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", path.join(tmp, "key.pem"), "-out", path.join(tmp, "cert.pem"), "-days", "1", "-subj", "/CN=localhost"], { stdio: "ignore" });
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // tylko udawana usługa push na localhost z certyfikatem testowym
const api = spawn(process.execPath, [path.join(here, "server.mjs")], { env: { ...env, DB: "pushtest", DIST: tmp }, stdio: ["ignore", "pipe", "inherit"] });
await new Promise((res) => api.stdout.on("data", (d) => String(d).includes("API") && res()));
const db = new pg.Client({ database: "pushtest", host: env.PGHOST, user: env.PGUSER, password: process.env.PGPASSWORD });
await db.connect();

// urządzenia: dwa działające (klucze jak w przeglądarce) i jedno wygasłe
const dev = () => { const e = crypto.createECDH("prime256v1"); e.generateKeys(); return { e, auth: crypto.randomBytes(16) }; };
const d1 = dev(), d2 = dev(), d3 = dev();
const got = [];
const fcm = [];
// konto serwisowe Firebase (testowe): klucz RSA jak w pliku JSON z konsoli Firebase
const saKeys = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const sa = { project_id: "moveyou-test", client_email: "push@moveyou-test.iam.gserviceaccount.com", private_key: saKeys.privateKey.export({ type: "pkcs8", format: "pem" }), token_uri: "https://localhost:9999/token" };
const srv = https.createServer({ key: fs.readFileSync(path.join(tmp, "key.pem")), cert: fs.readFileSync(path.join(tmp, "cert.pem")) }, (req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const body = Buffer.concat(chunks);
    if (req.url === "/gone") { res.writeHead(410); return res.end(); }
    if (req.url === "/token") {
      // Google OAuth: JWT konta serwisowego podpisany jego kluczem prywatnym
      const jwt = new URLSearchParams(body.toString()).get("assertion") ?? "";
      const [h, c, sig] = jwt.split(".");
      const valid = crypto.verify("RSA-SHA256", Buffer.from(`${h}.${c}`), saKeys.publicKey, Buffer.from(sig, "base64url"));
      const claims = JSON.parse(Buffer.from(c, "base64url").toString());
      fcm.push({ oauth: valid && claims.scope.includes("firebase.messaging") && claims.iss === sa.client_email });
      res.writeHead(valid ? 200 : 401, { "content-type": "application/json" });
      return res.end(JSON.stringify(valid ? { access_token: "token-dostepu-testowy", expires_in: 3600 } : { error_description: "zły podpis" }));
    }
    if (req.url === "/v1/projects/moveyou-test/messages:send") {
      const m = JSON.parse(body.toString()).message;
      const authOk = req.headers.authorization === "Bearer token-dostepu-testowy";
      if (m.token === "fcm-wygasly-token-0000000000") {
        res.writeHead(404, { "content-type": "application/json" });
        return res.end(JSON.stringify({ error: { status: "NOT_FOUND", details: [{ errorCode: "UNREGISTERED" }] } }));
      }
      fcm.push({ token: m.token, authOk, title: m.notification.title, channel: m.android.notification.channel_id, url: m.data.url });
      res.writeHead(authOk ? 200 : 401, { "content-type": "application/json" });
      return res.end(JSON.stringify({ name: "projects/moveyou-test/messages/1" }));
    }
    const d = req.url === "/d1" ? d1 : d2;
    const plain = ece.decrypt(body, { version: "aes128gcm", privateKey: d.e, authSecret: d.auth }).toString();
    got.push({ url: req.url, vapid: /^vapid t=/.test(req.headers.authorization ?? ""), ttl: req.headers.ttl, plain: JSON.parse(plain) });
    res.writeHead(201); res.end();
  });
}).listen(9999);

const keys = webpush.generateVAPIDKeys();
const kasia = "77777777-7777-7777-7777-777777777777", anna = "66666666-6666-6666-6666-666666666666";
await db.query("insert into auth.users values ($1,'kasia@x'),($2,'anna@x') on conflict do nothing", [kasia, anna]);
await db.query("delete from push_subscriptions; delete from notifications");
const sub = (ep, u, d) => db.query("insert into push_subscriptions (endpoint, user_id, p256dh, auth) values ($1,$2,$3,$4)", [ep, u, d.e.getPublicKey().toString("base64url"), d.auth.toString("base64url")]);
await sub("https://localhost:9999/d1", kasia, d1);
await sub("https://localhost:9999/d2", kasia, d2);
await sub("https://localhost:9999/gone", anna, d3);
await db.query("insert into push_subscriptions (endpoint, user_id, p256dh, auth, kind) values ($1,$2,'','','fcm'),($3,$4,'','','fcm')", ["fcm:fcm-telefon-kasi-1234567890", kasia, "fcm:fcm-wygasly-token-0000000000", anna]);
await db.query("insert into notifications (user_id, title, body, url, tag) values ($1,'Termin potwierdzony','sob., 28 lis, 10:00','/','ses-1'),($2,'Zwolnił się termin','pt., 27 lis, 09:00','/','w-1')", [kasia, anna]);

// funkcja jak w Supabase: Deno.env i Deno.serve
let handler;
const fnEnv = { VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey, SUPABASE_URL: "http://localhost:54321", SUPABASE_SERVICE_ROLE_KEY: "service-role-test", FCM_SERVICE_ACCOUNT: JSON.stringify(sa), FCM_API_URL: "https://localhost:9999" };
globalThis.Deno = { env: { get: (k) => fnEnv[k] }, serve: (h) => (handler = h) };
await import(path.join(root, "supabase/functions/push-send/index.ts"));
const r1 = await (await handler(new Request("http://x/", { method: "POST" }))).json();
const r2 = await (await handler(new Request("http://x/", { method: "POST" }))).json();
const left = (await db.query("select endpoint from push_subscriptions order by 1")).rows.map((x) => x.endpoint);
console.log("1. wywołanie:", JSON.stringify(r1));
console.log("2. wywołanie (pusta kolejka):", JSON.stringify(r2));
console.log("odebrane i odszyfrowane:", JSON.stringify(got));
console.log("urządzenia po wysyłce:", left.join(", "));
console.log("Firebase:", JSON.stringify(fcm));
const android = fcm.filter((x) => x.token);
const ok =
  r1.sent === 3 && r1.gone === 2 && r1.failed === 0 && r1.skipped === 0 && r2.notes === 0 &&
  got.length === 2 && got.every((g) => g.vapid && g.plain.title === "Termin potwierdzony") &&
  fcm.some((x) => x.oauth) && android.length === 1 && android[0].authOk && android[0].title === "Termin potwierdzony" && android[0].channel === "moveyou" &&
  !left.includes("https://localhost:9999/gone") && !left.includes("fcm:fcm-wygasly-token-0000000000") && left.includes("fcm:fcm-telefon-kasi-1234567890");
console.log(ok ? "WYNIK: OK" : "WYNIK: BŁĄD");
srv.close(); api.kill(); await db.end(); process.exit(ok ? 0 : 1);
