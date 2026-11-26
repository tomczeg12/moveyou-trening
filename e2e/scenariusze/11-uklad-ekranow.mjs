// Przegląd układu wszystkich ekranów panelu i aplikacji: komputer, Android (Pixel 7) i iPhone (390 px).
// Na każdej wysokości przewinięcia: nachodzące na siebie przyciski i pola, tekst ucięty w przycisku,
// elementy wychodzące poza ekran, przewijanie w bok. Okna i arkusze sprawdzane osobno (tylko wierzchnia warstwa).
import { launch, loginPanel, loginApp, close, problems, problem, api, SHOTS } from "../lib.mjs";
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
const { devices } = createRequire(execSync("npm root -g").toString().trim() + "/")("playwright");
const W = "http://localhost:4173";
const A = "anna@studio.test";

const VIEWS = {
  komputer: { viewport: { width: 1366, height: 860 } },
  android: devices["Pixel 7"],
  iphone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: devices["iPhone 13"].userAgent },
};

/** Sprawdzenie bieżącego widoku (w obrębie wierzchniej warstwy, jeśli otwarte jest okno). */
async function check(p, where) {
  const found = await p.page.evaluate(() => {
    const out = [];
    const W = innerWidth, H = innerHeight;
    if (document.documentElement.scrollWidth > W + 1) out.push(`przewijanie w bok (${document.documentElement.scrollWidth} > ${W})`);
    const layer = [...document.querySelectorAll(".ss-sheet-bg, .sheet-ov, .sheet-bg, .modal-bg")].pop() ?? document.body;
    const vis = (el) => {
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || r.bottom <= 0 || r.top >= H) return null;
      const cs = getComputedStyle(el);
      if (cs.visibility === "hidden" || Number(cs.opacity) === 0) return null;
      return r;
    };
    const fixedAnc = (el) => {
      for (let e = el; e && e !== document.body; e = e.parentElement) {
        const pos = getComputedStyle(e).position;
        if (pos === "fixed" || pos === "sticky") return e;
      }
      return null;
    };
    const scroller = (el) => {
      for (let e = el.parentElement; e && e !== document.body; e = e.parentElement) {
        const o = getComputedStyle(e).overflowX;
        if ((o === "auto" || o === "scroll") && e.scrollWidth > e.clientWidth) return e;
      }
      return null;
    };
    const name = (el) => (el.getAttribute("aria-label") || el.textContent || el.id || el.tagName).trim().replace(/\s+/g, " ").slice(0, 40);
    const els = [...layer.querySelectorAll("button, a[href], input:not([type=hidden]), select, textarea, [role=tab]")]
      // zawartość zwiniętej sekcji <details> nie jest widoczna
      .filter((el) => !el.closest("details:not([open]) > :not(summary)"))
      .map((el) => ({ el, r: vis(el), fx: fixedAnc(el) }))
      .filter((x) => x.r);
    for (const { el, r } of els) {
      // tekst ucięty w przycisku
      if ((el.tagName === "BUTTON" || el.classList.contains("btn")) && el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflow !== "visible")
        out.push(`ucięty tekst w przycisku „${name(el)}”`);
      // poza ekranem (o ile nie jest w poziomym przewijaku)
      if ((r.right > W + 1 || r.left < -1) && !scroller(el)) out.push(`poza ekranem: „${name(el)}” (${Math.round(r.left)}–${Math.round(r.right)})`);
    }
    for (let i = 0; i < els.length; i++)
      for (let j = i + 1; j < els.length; j++) {
        const a = els[i], b = els[j];
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
        // pasek przyklejony nad przewijaną treścią to nie kolizja
        if ((a.fx || b.fx) && a.fx !== b.fx) continue;
        // pole w etykiecie z przyciskiem obok (np. ± przy liczbie) – liczy się tylko realne nachodzenie
        const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
        const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
        if (w > 3 && h > 3) out.push(`nachodzą: „${name(a.el)}” i „${name(b.el)}” (${Math.round(w)}×${Math.round(h)} px)`);
      }
    return [...new Set(out)];
  });
  for (const f of found) problem(p.name, `${where}: ${f}`);
  return found.length;
}

/** Cała strona: sprawdzenie na każdej wysokości przewinięcia. */
async function sweep(p, where) {
  await p.page.evaluate(() => window.scrollTo(0, 0));
  const total = await p.page.evaluate(() => document.documentElement.scrollHeight);
  const step = Math.round(p.page.viewportSize().height * 0.8);
  for (let y = 0; y < total; y += step) {
    await p.page.evaluate((yy) => window.scrollTo(0, yy), y);
    await p.page.waitForTimeout(60);
    await check(p, `${where} (y=${y})`);
  }
  await p.page.evaluate(() => window.scrollTo(0, 0));
}

/** Okno/arkusz: przewijanie wewnątrz warstwy. */
async function sweepLayer(p, where) {
  const sel = ".ss-sheet-bg, .sheet-ov, .sheet-bg, .modal-bg";
  const h = await p.page.evaluate((s) => [...document.querySelectorAll(s)].pop()?.scrollHeight ?? 0, sel);
  const step = Math.round(p.page.viewportSize().height * 0.8);
  for (let y = 0; y < Math.max(h, 1); y += step) {
    await p.page.evaluate(([s, yy]) => [...document.querySelectorAll(s)].pop()?.scrollTo(0, yy), [sel, y]);
    await p.page.waitForTimeout(60);
    await check(p, `${where} (y=${y})`);
  }
}

async function person(name, opts) {
  const b = await launch();
  const ctx = await b.newContext({ ...opts, locale: "pl-PL", timezoneId: "Europe/Warsaw" });
  const page = await ctx.newPage();
  page.on("dialog", (d) => d.accept());
  page.on("pageerror", (e) => problem(name, `błąd strony: ${e.message}`));
  return { ctx, page, name };
}
const esc = (p) => p.page.keyboard.press("Escape").then(() => p.page.waitForTimeout(150));
const closeLayer = async (p) => {
  const x = p.page.locator(".modal-head .icon-btn, .sheet-x, .ss-sheet .icon-btn").last();
  if (await x.count()) await x.click().catch(() => esc(p));
  else await esc(p);
  await p.page.waitForTimeout(200);
};

const clients = (await api(A, "GET", "/rest/v1/clients?select=id,data")).data;
const kasia = clients.find((c) => c.data.name.startsWith("Kasia")).id;
const tpl = (await api(A, "GET", "/rest/v1/programs?select=id,data")).data.find((x) => x.data.kind === "template").id;
// sesja dziś wieczorem: okno sesji z klientem (z „Odwołaj termin”, „Prowadź sesję” i „Zapisz”)
const pad = (n) => String(n).padStart(2, "0");
const d = new Date();
const ses = "uklad-sesja";
await api(A, "POST", "/rest/v1/sessions", { id: ses, client_id: kasia, data: { id: ses, clientId: kasia, start: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T21:00`, durationMin: 60, kind: "1:1", status: "confirmed", note: "", createdBy: "trainer", updatedAt: Date.now() } }, "resolution=merge-duplicates");

for (const [view, opts] of Object.entries(VIEWS)) {
  const n = problems.length;
  // ---------- panel trenera ----------
  const t = await person(`panel/${view}`, opts);
  await loginPanel(t, A);
  for (const sec of ["pulpit", "kalendarz", "klienci", `klient-${kasia}`, "pakiety", "plany", `plan-${tpl}`, "cwiczenia", `sesja-klient-${kasia}`, `sesja-${ses}`]) {
    await t.page.goto(`${W}/panel/#${sec}`);
    await t.page.waitForTimeout(600);
    await sweep(t, `#${sec}`);
  }
  // okna
  const modals = [
    ["pulpit", "Nowy podopieczny", () => t.page.locator("button:has-text('+ Podopieczny')").first().click()],
    ["kalendarz", "Nowa sesja", () => t.page.locator("button:has-text('Dodaj sesję')").first().click()],
    ["kalendarz", "Godziny pracy", () => t.page.locator("button:has-text('Godziny pracy')").first().click()],
    ["kalendarz", "Okno sesji", () => t.page.locator(view === "komputer" ? ".cal-ev" : ".agenda-ev").first().click()],
    [`klient-${kasia}`, "Edycja klienta", () => t.page.locator("button:has-text('Edytuj dane')").first().click()],
    ["pakiety", "Sprzedaż pakietu", () => t.page.locator("button:has-text('Sprzedaj pakiet')").first().click()],
  ];
  for (const [sec, label, open] of modals) {
    await t.page.goto(`${W}/panel/#${sec}`);
    await t.page.waitForTimeout(500);
    try {
      await open();
      await t.page.waitForTimeout(400);
      await sweepLayer(t, `okno „${label}”`);
      if (label === "Okno sesji") await t.page.screenshot({ path: `${SHOTS}110-okno-sesji-${view}.png` });
    } catch (e) {
      problem(t.name, `nie otwiera się okno „${label}”: ${e.message.slice(0, 80)}`);
    }
    await closeLayer(t);
  }
  // menu konta
  if (view === "komputer") {
    await t.page.click(".acc-card");
    await t.page.waitForTimeout(200);
    await check(t, "menu konta");
  } else {
    await t.page.click(".bottombar button");
    await t.page.waitForTimeout(250);
    await check(t, "arkusz „Więcej”");
  }
  await t.page.goto(`${W}/panel/#sesja-klient-${kasia}`);
  await t.page.waitForTimeout(500);
  await t.page.screenshot({ path: `${SHOTS}111-tryb-sesji-${view}.png` });
  await t.ctx.close();

  // ---------- aplikacja podopiecznego ----------
  const k = await person(`aplikacja/${view}`, opts);
  await loginApp(k, "kasia@klient.test");
  const tabs = view === "komputer" ? ".topnav button" : "nav.tabs button";
  for (const tab of ["Trening", "Sesje", "Statystyki", "Historia"]) {
    await k.page.click(`${tabs}:has-text('${tab}')`);
    await k.page.waitForTimeout(400);
    await sweep(k, tab);
  }
  // zakup pakietu i rezerwacja
  await k.page.click(`${tabs}:has-text('Sesje')`);
  await k.page.waitForTimeout(300);
  const buy = k.page.locator("button:has-text('Wybierz pakiet')");
  if (await buy.count()) {
    await buy.click();
    await k.page.locator(".offer").first().click();
    await sweep(k, "Sesje: zakup pakietu");
  }
  const slot = k.page.locator(".slot-grid button:not(.taken)").first();
  if (await slot.count()) {
    await slot.click();
    await sweep(k, "Sesje: rezerwacja");
  }
  // konto, wywiad, trening
  await k.page.click(".acc-btn");
  await k.page.waitForTimeout(250);
  await sweepLayer(k, "arkusz konta");
  const intake = k.page.locator("button.acc-row:has-text('wywiad')");
  if (await intake.count()) {
    await intake.click();
    await k.page.waitForTimeout(300);
    await sweepLayer(k, "wywiad");
  }
  await closeLayer(k);
  await k.page.click(`${tabs}:has-text('Trening')`);
  await k.page.click("text=/Zaczynamy trening/i");
  await k.page.waitForTimeout(500);
  await sweep(k, "trening w toku");
  await k.ctx.close();
  console.log(`${view}: ${problems.length - n} uwag`);
}

await close();
console.log("PROBLEMY", problems.length, "\n" + problems.join("\n"));
process.exitCode = problems.length ? 1 : 0;
