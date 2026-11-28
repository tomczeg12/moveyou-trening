import { createRequire } from "node:module";
import { execSync } from "node:child_process";

// Playwright: zainstalowany globalnie (środowisko z gotową przeglądarką) albo lokalnie (CI)
function loadPlaywright() {
  for (const base of [execSync("npm root -g").toString().trim() + "/", import.meta.url]) {
    try {
      return createRequire(base)("playwright");
    } catch {
      /* następne miejsce */
    }
  }
  throw new Error("Brak Playwright: npm i -D playwright && npx playwright install chromium");
}
const { chromium, devices } = loadPlaywright();
export { devices };
import fs from "node:fs";

export const WEB = "http://localhost:4173";
export const API = "http://localhost:54321";
export const SHOTS = new URL("./zrzuty/", import.meta.url).pathname;
fs.mkdirSync(SHOTS, { recursive: true });

export const problems = [];
export function problem(where, msg) {
  problems.push(`${where}: ${msg}`);
  console.log(`  !! ${where}: ${msg}`);
}

let browser;
export async function launch() {
  browser ??= await chromium.launch();
  return browser;
}

/** Nowy kontekst (osobna przeglądarka) dla jednej osoby. */
export async function person(name, { phone = false } = {}) {
  const b = await launch();
  const ctx = await b.newContext(phone ? { ...devices["Pixel 7"], locale: "pl-PL", timezoneId: "Europe/Warsaw" } : { viewport: { width: 1360, height: 900 }, locale: "pl-PL", timezoneId: "Europe/Warsaw" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => problem(name, `błąd strony: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error" && !/favicon|ERR_FILE|Failed to load resource/.test(m.text())) problem(name, `console: ${m.text().slice(0, 200)}`);
  });
  page.on("response", async (r) => {
    if (r.url().startsWith(API) && r.status() >= 400 && r.request().method() !== "OPTIONS") {
      let body = "";
      try {
        body = (await r.text()).slice(0, 200);
      } catch {}
      problem(name, `API ${r.status()} ${r.request().method()} ${r.url().replace(API, "")} ${body}`);
    }
  });
  page.on("dialog", (d) => d.accept());
  return { ctx, page, name };
}

export async function loginPanel(p, email) {
  await p.page.goto(`${WEB}/panel/`);
  await p.page.fill("#login-email", email);
  await p.page.click("button:has-text('Wyślij kod na e-mail')");
  await p.page.fill("#login-code", "123456");
  await p.page.click("form button:has-text('Zaloguj')");
  await p.page.waitForTimeout(1200);
}

export async function loginApp(p, email, { consent = true } = {}) {
  await p.page.goto(`${WEB}/`);
  await p.page.waitForTimeout(500);
  const pod = p.page.locator("button:has-text('Podopieczny')");
  if (await pod.count()) await pod.first().click().catch(() => {});
  await p.page.fill("input[type=email]", email);
  await p.page.locator("form button").first().click();
  await p.page.fill("input[autocomplete=one-time-code]", "123456");
  await p.page.locator("form button:has-text('Zaloguj')").first().click();
  await p.page.waitForTimeout(1500);
  if (consent && (await p.page.locator("#consent-health").count())) await acceptConsent(p);
}

/** Zgoda RODO przy pierwszym wejściu do aplikacji. */
export async function acceptConsent(p) {
  await p.page.check("#consent-health");
  await p.page.check("#consent-terms");
  await p.page.click("button:has-text('Akceptuję')");
  await p.page.waitForTimeout(1200);
}

export async function shot(p, name) {
  await p.page.screenshot({ path: `${SHOTS}${name}.png`, fullPage: true });
}

/** Sprawdza, czy strona nie przewija się w poziomie (rozjechany układ na telefonie). */
export async function noHScroll(p, where) {
  const w = await p.page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  if (w[0] > w[1] + 1) problem(p.name, `${where}: poziome przewijanie ${w[0]} > ${w[1]}`);
}

/** Wywołanie API jako dana osoba (te same reguły RLS co w aplikacji). */
export async function api(email, method, path, body, prefer) {
  const s = await (await fetch(`${API}/auth/v1/verify`, { method: "POST", body: JSON.stringify({ email, token: "123456" }) })).json();
  const r = await fetch(`${API}${path}`, { method, headers: { authorization: `Bearer ${s.access_token}`, "content-type": "application/json", ...(prefer ? { prefer } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  return { status: r.status, data: t ? JSON.parse(t) : null };
}

export async function close() {
  await browser?.close();
}
