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
const srv = https.createServer({ key: fs.readFileSync(path.join(tmp, "key.pem")), cert: fs.readFileSync(path.join(tmp, "cert.pem")) }, (req, res) => {
  const chunks = [];
  req.on("data", (c) => chunks.push(c));
  req.on("end", () => {
    const body = Buffer.concat(chunks);
    if (req.url === "/gone") { res.writeHead(410); return res.end(); }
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
await db.query("insert into notifications (user_id, title, body, url, tag) values ($1,'Termin potwierdzony','sob., 28 lis, 10:00','/','ses-1'),($2,'Zwolnił się termin','pt., 27 lis, 09:00','/','w-1')", [kasia, anna]);

// funkcja jak w Supabase: Deno.env i Deno.serve
let handler;
const fnEnv = { VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey, SUPABASE_URL: "http://localhost:54321", SUPABASE_SERVICE_ROLE_KEY: "service-role-test" };
globalThis.Deno = { env: { get: (k) => fnEnv[k] }, serve: (h) => (handler = h) };
await import(path.join(root, "supabase/functions/push-send/index.ts"));
const r1 = await (await handler(new Request("http://x/", { method: "POST" }))).json();
const r2 = await (await handler(new Request("http://x/", { method: "POST" }))).json();
const left = (await db.query("select endpoint from push_subscriptions order by 1")).rows.map((x) => x.endpoint);
console.log("1. wywołanie:", JSON.stringify(r1));
console.log("2. wywołanie (pusta kolejka):", JSON.stringify(r2));
console.log("odebrane i odszyfrowane:", JSON.stringify(got));
console.log("urządzenia po wysyłce:", left.join(", "));
const ok = r1.sent === 2 && r1.gone === 1 && r1.failed === 0 && r2.notes === 0 && got.length === 2 && got.every((g) => g.vapid && g.plain.title === "Termin potwierdzony") && !left.includes("https://localhost:9999/gone");
console.log(ok ? "WYNIK: OK" : "WYNIK: BŁĄD");
srv.close(); api.kill(); await db.end(); process.exit(ok ? 0 : 1);
