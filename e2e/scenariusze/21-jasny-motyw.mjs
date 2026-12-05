// Jasny motyw: wybór w ustawieniach (aplikacja i panel), zapamiętanie po odświeżeniu, a potem przegląd wszystkich
// ekranów w jasnym motywie na komputerze, Androidzie (Pixel 7) i iPhonie (390 px): kontrast każdego widocznego
// tekstu (WCAG AA: 4,5:1, duży tekst 3:1), błędy strony i zrzuty ekranów do przejrzenia (zrzuty/21-*).
import { launch, loginPanel, loginApp, close, problems, problem, api, SHOTS, devices } from "../lib.mjs";
const W = "http://localhost:4173";
const A = "anna@studio.test";
const OWNER = "wlasciciel@studio.test";
const THEME = process.env.E2E_THEME ?? "light";

const VIEWS = {
  komputer: { viewport: { width: 1366, height: 860 } },
  android: devices["Pixel 7"],
  iphone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: devices["iPhone 13"].userAgent },
};

async function person(name, opts) {
  const b = await launch();
  // bez animacji: pomiar kontrastu nie trafia w środek wjeżdżania okna
  const ctx = await b.newContext({ ...opts, locale: "pl-PL", timezoneId: "Europe/Warsaw", reducedMotion: "reduce" });
  await ctx.addInitScript((t) => {
    try {
      if (!localStorage.getItem("moveyou-theme")) localStorage.setItem("moveyou-theme", t);
    } catch {}
  }, THEME);
  const page = await ctx.newPage();
  page.on("dialog", (d) => d.accept());
  page.on("pageerror", (e) => problem(name, `błąd strony: ${e.message}`));
  page.on("console", (m) => m.type() === "error" && !/favicon|Failed to load resource|ERR_/.test(m.text()) && problem(name, `console: ${m.text().slice(0, 160)}`));
  return { ctx, page, name };
}

/** Kontrast widocznego tekstu w wierzchniej warstwie (okno, arkusz albo cała strona). */
async function contrast(p, where) {
  const found = await p.page.evaluate(() => {
    const parse = (c) => {
      const m = c && c.match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const v = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
      return [v[0], v[1], v[2], v[3] === undefined ? 1 : v[3]];
    };
    const lum = ([r, g, b]) => {
      const f = (x) => ((x /= 255) <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const over = (top, bot) => [0, 1, 2].map((i) => top[i] * top[3] + bot[i] * (1 - top[3])).concat(1);
    const page = parse(getComputedStyle(document.body).backgroundColor) ?? [255, 255, 255, 1];
    /** Tło pod elementem: warstwy przodków aż do pierwszego kryjącego koloru; gradient/obraz – pomijamy element. */
    const bgOf = (el) => {
      const layers = [];
      for (let e = el; e; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (cs.backgroundImage && cs.backgroundImage !== "none" && !/^url\(/.test(cs.backgroundImage) && !/repeating-linear-gradient/.test(cs.backgroundImage)) return null;
        if (e.tagName === "VIDEO" || e.tagName === "IMG") return null;
        const c = parse(cs.backgroundColor);
        if (c && c[3] > 0) {
          layers.push(c);
          if (c[3] >= 0.99) break;
        }
      }
      let out = layers.length && layers[layers.length - 1][3] >= 0.99 ? layers.pop() : page;
      while (layers.length) out = over(layers.pop(), out);
      return out;
    };
    const opacity = (el) => {
      let o = 1;
      for (let e = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
      return o;
    };
    const layer = [...document.querySelectorAll(".restov, .ss-sheet-bg, .sheet-ov, .sheet-bg, .modal-bg, .clip-full")].pop() ?? document.body;
    const H = innerHeight, Wd = innerWidth;
    const out = [];
    const seen = new Set();
    const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const text = n.textContent.trim();
      if (!text || !/[\p{L}\p{N}]/u.test(text)) continue;
      const el = n.parentElement;
      if (!el || seen.has(el)) continue;
      seen.add(el);
      if (el.closest("details:not([open]) > :not(summary), [hidden], svg, option, script, style, .sr")) continue;
      // nieaktywne kontrolki nie podlegają wymaganiu kontrastu (WCAG 1.4.3)
      if (el.closest("button:disabled, [aria-disabled=true], fieldset:disabled")) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || r.bottom <= 0 || r.top >= H || r.right <= 0 || r.left >= Wd) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === "hidden") continue;
      const op = opacity(el);
      if (op < 0.05) continue;
      const fg = parse(cs.color);
      const bg = bgOf(el);
      if (!fg || !bg) continue;
      const txt = over([fg[0], fg[1], fg[2], fg[3] * op], bg);
      const [l1, l2] = [lum(txt), lum(bg)].sort((a, b) => b - a);
      const ratio = (l1 + 0.05) / (l2 + 0.05);
      const size = parseFloat(cs.fontSize);
      const bold = Number(cs.fontWeight) >= 600;
      const large = size >= 24 || (bold && size >= 18.66);
      const need = large ? 3 : 4.5;
      if (ratio < need) out.push(`kontrast ${ratio.toFixed(2)}:1 (min. ${need}) „${text.slice(0, 40)}” ${cs.color} na rgb(${bg.slice(0, 3).map(Math.round).join(",")})`);
    }
    return out;
  });
  for (const f of found) problem(p.name, `${where}: ${f}`);
  return found.length;
}

/** Cała strona: kontrast na każdej wysokości przewinięcia i zrzut całej strony. */
async function sweep(p, where, shot) {
  await p.page.evaluate(() => window.scrollTo(0, 0));
  const total = await p.page.evaluate(() => document.documentElement.scrollHeight);
  const step = Math.round(p.page.viewportSize().height * 0.8);
  for (let y = 0; y < total; y += step) {
    await p.page.evaluate((yy) => window.scrollTo(0, yy), y);
    await p.page.waitForTimeout(60);
    await contrast(p, `${where} (y=${y})`);
  }
  await p.page.evaluate(() => window.scrollTo(0, 0));
  if (shot) await p.page.screenshot({ path: `${SHOTS}21-${shot}.png`, fullPage: true });
}
const layerShot = async (p, where, shot) => {
  await contrast(p, where);
  if (shot) await p.page.screenshot({ path: `${SHOTS}21-${shot}.png` });
};
const esc = (p) => p.page.keyboard.press("Escape").then(() => p.page.waitForTimeout(150));
const closeLayer = async (p) => {
  const x = p.page.locator(".modal-head .icon-btn, .sheet-x, .ss-sheet .icon-btn, .sheet-head .round").last();
  if (await x.count()) await x.click().catch(() => esc(p));
  else await esc(p);
  await p.page.waitForTimeout(200);
};
const theme = (p) => p.page.evaluate(() => document.documentElement.dataset.theme);

// ---------- 1. wybór motywu w ustawieniach i zapamiętanie ----------
{
  const k = await person("motyw/aplikacja", VIEWS.iphone);
  await k.page.addInitScript(() => localStorage.setItem("moveyou-theme", "dark"));
  await loginApp(k, "kasia@klient.test");
  await k.page.click(".acc-btn");
  await k.page.waitForTimeout(250);
  if (!(await k.page.locator("#theme-light").count())) problem(k.name, "brak wyboru motywu w koncie");
  else {
    const before = await theme(k);
    await k.page.click("#theme-light");
    await k.page.waitForTimeout(150);
    const after = await theme(k);
    const bg = await k.page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    console.log("aplikacja: motyw przed/po:", before, after, "| tło:", bg);
    if (before !== "dark" || after !== "light" || bg !== "rgb(244, 243, 239)") problem(k.name, "przełączenie na jasny motyw nie działa");
    await k.page.screenshot({ path: `${SHOTS}21-wybor-motywu-aplikacja.png` });
  }
  await k.ctx.close();
  // ten sam telefon (pamięć przeglądarki) – po ponownym otwarciu i w panelu: jasny
  const t = await person("motyw/panel", VIEWS.komputer);
  await t.page.addInitScript(() => localStorage.getItem("moveyou-theme") === null && localStorage.setItem("moveyou-theme", "light"));
  await loginPanel(t, A);
  await t.page.click(".acc-card");
  await t.page.waitForTimeout(200);
  if (!(await t.page.locator(".acc-pop #theme-dark").count())) problem(t.name, "brak wyboru motywu w menu konta panelu");
  else {
    // przyciski motywu mieszczą się w wąskim menu paska bocznego
    const out = await t.page.evaluate(() => {
      const pop = document.querySelector(".acc-pop").getBoundingClientRect();
      return [...document.querySelectorAll(".acc-pop .theme-seg button")].filter((b) => b.getBoundingClientRect().right > pop.right + 1).map((b) => b.textContent);
    });
    if (out.length) problem(t.name, `przyciski motywu wystają poza menu konta: ${out.join(", ")}`);
    await t.page.click(".acc-pop #theme-dark");
    await t.page.waitForTimeout(100);
    const d = await theme(t);
    await t.page.reload();
    await t.page.waitForTimeout(800);
    const afterReload = await theme(t);
    await t.page.click(".acc-card");
    await t.page.click(".acc-pop #theme-light");
    await t.page.waitForTimeout(100);
    await t.page.reload();
    await t.page.waitForTimeout(800);
    const l = await theme(t);
    console.log("panel: ciemny:", d, "| po odświeżeniu:", afterReload, "| jasny po odświeżeniu:", l);
    if (d !== "dark" || afterReload !== "dark" || l !== "light") problem(t.name, "wybór motywu w panelu nie jest zapamiętany");
  }
  await t.ctx.close();
}

// ---------- 2. przegląd ekranów w jasnym motywie ----------
const clients = (await api(A, "GET", "/rest/v1/clients?select=id,data")).data;
const kasia = clients.find((c) => c.data.name.startsWith("Kasia")).id;
const tpl = (await api(A, "GET", "/rest/v1/programs?select=id,data")).data.find((x) => x.data.kind === "template").id;
const pad = (n) => String(n).padStart(2, "0");
const d = new Date();
const ses = "motyw-sesja";
await api(A, "POST", "/rest/v1/sessions", { id: ses, client_id: kasia, data: { id: ses, clientId: kasia, start: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T21:30`, durationMin: 60, kind: "1:1", status: "confirmed", note: "", createdBy: "trainer", updatedAt: Date.now() } }, "resolution=merge-duplicates");

for (const [view, opts] of Object.entries(VIEWS)) {
  const n = problems.length;
  // ekrany logowania (bez konta)
  const g = await person(`logowanie/${view}`, opts);
  await g.page.goto(`${W}/`);
  await g.page.waitForTimeout(600);
  if ((await theme(g)) !== THEME) problem(g.name, `motyw strony: ${await theme(g)} zamiast ${THEME}`);
  await sweep(g, "logowanie aplikacji", `${view}-logowanie-aplikacja`);
  await g.page.goto(`${W}/panel/`);
  await g.page.waitForTimeout(600);
  await sweep(g, "logowanie panelu", `${view}-logowanie-panel`);
  await g.ctx.close();

  // ---------- panel: trenerka ----------
  const t = await person(`panel/${view}`, opts);
  await loginPanel(t, A);
  for (const sec of ["pulpit", "kalendarz", "klienci", `klient-${kasia}`, "pakiety", "plany", `plan-${tpl}`, "cwiczenia", `sesja-klient-${kasia}`, `sesja-${ses}`]) {
    await t.page.goto(`${W}/panel/#${sec}`);
    await t.page.waitForTimeout(700);
    await sweep(t, `#${sec}`, `${view}-panel-${sec.replace(/-[0-9a-f-]{8,}$/i, "").replace(/[^a-z-]/gi, "")}`);
  }
  const modals = [
    ["pulpit", "Nowy podopieczny", () => t.page.locator("button:has-text('+ Podopieczny')").first().click()],
    ["kalendarz", "Nowa sesja", () => t.page.locator("button:has-text('Dodaj sesję')").first().click()],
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
      await layerShot(t, `okno „${label}”`, `${view}-okno-${label.replace(/\s+/g, "-").toLowerCase()}`);
    } catch (e) {
      problem(t.name, `nie otwiera się okno „${label}”: ${e.message.slice(0, 80)}`);
    }
    await closeLayer(t);
  }
  if (view === "komputer") await t.page.click(".acc-card");
  else await t.page.click(".bottombar button");
  await t.page.waitForTimeout(250);
  await layerShot(t, "menu konta", `${view}-panel-menu-konta`);
  await t.ctx.close();

  // ---------- panel: właściciel studia (ustawienia, klienci studia) ----------
  const o = await person(`panel-wlasciciel/${view}`, opts);
  await loginPanel(o, OWNER);
  for (const sec of ["pulpit", "klienci", "kalendarz", "ustawienia-organizacja", "ustawienia-zespol", "ustawienia-zgloszenia"]) {
    await o.page.goto(`${W}/panel/#${sec}`);
    await o.page.waitForTimeout(700);
    await sweep(o, `właściciel #${sec}`, `${view}-wlasciciel-${sec}`);
  }
  const studioClient = o.page.locator(".client-card, tbody tr").first();
  await o.page.goto(`${W}/panel/#klienci`);
  await o.page.waitForTimeout(500);
  if (await studioClient.count()) {
    await studioClient.click().catch(() => {});
    await o.page.waitForTimeout(700);
    await sweep(o, "właściciel: klient studia", `${view}-wlasciciel-klient`);
  }
  await o.ctx.close();

  // ---------- aplikacja podopiecznej ----------
  const k = await person(`aplikacja/${view}`, opts);
  await loginApp(k, "kasia@klient.test");
  const tabs = view === "komputer" ? ".topnav button" : "nav.tabs button";
  for (const tab of ["Trening", "Sesje", "Statystyki", "Historia"]) {
    await k.page.click(`${tabs}:has-text('${tab}')`);
    await k.page.waitForTimeout(500);
    if (tab === "Trening") await k.page.locator("summary:has-text('Jak czytać plan')").click().catch(() => {});
    await sweep(k, tab, `${view}-aplikacja-${tab.toLowerCase()}`);
  }
  await k.page.click(`${tabs}:has-text('Sesje')`);
  await k.page.waitForTimeout(300);
  const buy = k.page.locator("button:has-text('Wybierz pakiet')");
  if (await buy.count()) {
    await buy.click();
    await k.page.locator(".offer").first().click();
    await sweep(k, "Sesje: zakup pakietu", `${view}-aplikacja-zakup`);
  }
  // konto i arkusze z konta
  await k.page.click(".acc-btn");
  await k.page.waitForTimeout(250);
  await layerShot(k, "arkusz konta", `${view}-aplikacja-konto`);
  for (const [id, label] of [["#acc-notif", "powiadomienia"], ["#acc-password", "haslo"], ["#acc-invoice", "faktura"]]) {
    const b = k.page.locator(id);
    if (!(await b.count())) continue;
    await b.click();
    await k.page.waitForTimeout(350);
    await layerShot(k, `arkusz „${label}”`, `${view}-aplikacja-${label}`);
    await closeLayer(k);
    if (!(await k.page.locator(".acc-btn").isVisible().catch(() => false))) await esc(k);
    if (!(await k.page.locator(".sheet-bg, .sheet-ov").count())) {
      await k.page.click(".acc-btn");
      await k.page.waitForTimeout(250);
    }
  }
  await closeLayer(k);
  await esc(k);
  // trening: seria, zamiana, przerwa (pełna i w pasku), koniec
  await k.page.click(`${tabs}:has-text('Trening')`);
  await k.page.click("text=/Zaczynamy trening/i");
  await k.page.waitForTimeout(500);
  await sweep(k, "trening w toku", `${view}-aplikacja-trening`);
  await k.page.click("button:has-text('Zamień ćwiczenie')");
  await k.page.waitForTimeout(300);
  await layerShot(k, "zamiana ćwiczenia", `${view}-aplikacja-zamiana`);
  await closeLayer(k);
  await k.page.locator(".cta").click();
  await k.page.waitForTimeout(400);
  await layerShot(k, "przerwa", `${view}-aplikacja-przerwa`);
  await k.page.click("button:has-text('Podgląd następnego ćwiczenia')");
  await k.page.waitForTimeout(300);
  await contrast(k, "przerwa w pasku");
  await k.page.screenshot({ path: `${SHOTS}21-${view}-aplikacja-przerwa-pasek.png` });
  await k.page.locator(".restbar button:has-text('Pomiń')").click();
  await k.page.locator(".whead button:has-text('Zakończ')").click();
  await k.page.waitForTimeout(300);
  await contrast(k, "kończenie treningu");
  await k.page.screenshot({ path: `${SHOTS}21-${view}-aplikacja-konczenie.png` });
  await k.page.locator("button:has-text('Trenuję dalej')").click().catch(() => {});
  await k.ctx.close();
  console.log(`${view}: ${problems.length - n} uwag`);
}

await close();
console.log("PROBLEMY", problems.length, "\n" + problems.join("\n"));
process.exitCode = problems.length ? 1 : 0;
