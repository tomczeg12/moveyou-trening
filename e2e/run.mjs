// Testy end-to-end MOVEYOU na prawdziwej bazie (lokalny Postgres + wszystkie migracje):
// administrator, 2 trenerów, 8 klientów, pary, zamówienia, stałe terminy, telefon i komputer.
//
//   npm run e2e                 – wszystkie scenariusze
//   npm run e2e -- 04 05        – wybrane (po numerze)
//
// Wymaga: Postgres (PGHOST/PGUSER/PGPASSWORD, użytkownik z prawem tworzenia baz), psql, Playwright z Chromium.
// Zrzuty ekranu lądują w e2e/zrzuty/.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const dist = path.join(here, ".dist");
const env = { ...process.env, PGHOST: process.env.PGHOST ?? "127.0.0.1", PGUSER: process.env.PGUSER ?? "postgres", PGDATABASE: "postgres" };
const psql = (args, input) => execFileSync("psql", ["-q", "-v", "ON_ERROR_STOP=1", ...args], { env, input, stdio: ["pipe", "ignore", "inherit"] });

console.log("· baza testowa e2e (stub Supabase + supabase/setup.sql + trenerzy)");
psql(["-c", "drop database if exists e2e"]);
psql(["-c", "create database e2e"]);
psql(["-d", "e2e", "-f", path.join(root, "supabase/tests/00_supabase_stub.sql")]);
psql(["-d", "e2e", "-f", path.join(root, "supabase/setup.sql")]);
psql(["-d", "e2e", "-f", path.join(here, "seed.sql")]);

console.log("· budowa aplikacji wskazującej na testowe API");
execFileSync("npx", ["vite", "build", "--outDir", dist, "--emptyOutDir", "--logLevel", "error"], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, VITE_SUPABASE_URL: "http://localhost:54321", VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test" },
});

const server = spawn(process.execPath, ["--experimental-strip-types", "--no-warnings", "--import", path.join(here, "npm-register.mjs"), path.join(here, "server.mjs")], { env: { ...env, DIST: dist }, stdio: ["ignore", "pipe", "inherit"] });
await new Promise((res) => server.stdout.on("data", (d) => String(d).includes("WEB") && res()));

const only = process.argv.slice(2);
const files = fs
  .readdirSync(path.join(here, "scenariusze"))
  .filter((f) => f.endsWith(".mjs") && (!only.length || only.some((o) => f.startsWith(o))))
  .sort();
let failed = 0;
for (const f of files) {
  const t = Date.now();
  try {
    execFileSync(process.execPath, [path.join(here, "scenariusze", f)], { cwd: here, stdio: "inherit", env });
    console.log(`✓ ${f} (${Math.round((Date.now() - t) / 1000)} s)`);
  } catch {
    failed++;
    console.log(`✗ ${f}`);
  }
}
server.kill();
console.log(failed ? `\n${failed} z ${files.length} scenariuszy z błędami` : `\nWszystkie scenariusze (${files.length}) przeszły`);
process.exit(failed ? 1 : 0);
