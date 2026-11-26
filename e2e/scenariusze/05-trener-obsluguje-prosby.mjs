import { person, loginPanel, loginApp, close, problems, problem, SHOTS, api, noHScroll } from "../lib.mjs";
const v = (p, n) => p.page.screenshot({ path: `${SHOTS}${n}.png`, fullPage: true });
const tab = async (p, t) => (await p.page.click(`nav.tabs button:has-text('${t}')`), await p.page.waitForTimeout(600));
const a = await person("Anna");
await loginPanel(a, "anna@studio.test");
console.log("Anna nav:", (await a.page.locator(".side nav").innerText()).replace(/\n/g, " "));
await a.page.goto("http://localhost:4173/panel/#kalendarz");
await a.page.waitForTimeout(800);
await v(a, "50-anna-kalendarz");
const reqs = a.page.locator("section:has(h2:has-text('Prośby')) li, .requests li");
console.log("prośby:", (await a.page.locator("li.row-link.static").allInnerTexts()).map((x) => x.replace(/\n/g, " ")).join(" || "));
// potwierdź wszystkie prośby (pojedyncze i stały termin)
for (let i = 0; i < 5; i++) {
  const b = a.page.locator("li.row-link.static button:has-text('Potwierdź')").first();
  if (!(await b.count())) break;
  await b.click();
  await a.page.waitForTimeout(700);
}
await v(a, "51-anna-kalendarz-po");
const sess = await api("anna@studio.test", "GET", "/rest/v1/sessions?select=data");
console.log("sesje Anny:", sess.data.map((x) => `${x.data.start}/${x.data.status}/${x.data.seriesId ? "S" : "-"}`).sort().join(" "));
// zamówienia pakietów
await a.page.goto("http://localhost:4173/panel/#pakiety");
await a.page.waitForTimeout(800);
await v(a, "52-anna-pakiety");
const conf = a.page.locator("button:has-text('Potwierdź wpłatę')");
console.log("zamówienia do potwierdzenia:", await conf.count());
if (await conf.count()) await conf.first().click();
await a.page.waitForTimeout(800);
const pk = await api("anna@studio.test", "GET", "/rest/v1/packages?select=data");
console.log("pakiety Anny:", pk.data.map((x) => `${x.data.name}/${x.data.status}/${x.data.paid}/${x.data.validUntil}`).join(" | "));
// odwołanie przez trenera sesji Kasi o 9:00 (Piotr czeka na liście)
// pojedyncza sesja Kasi (godzina zależy od dnia uruchomienia testu)
const kasia09 = sess.data.find((x) => !x.data.seriesId && x.data.createdBy === "client");
const hhmm = kasia09?.data.start.slice(11, 16) ?? "09:00";
await a.page.goto("http://localhost:4173/panel/#kalendarz");
await a.page.waitForTimeout(800);
let ev = a.page.locator(".cal-ev", { hasText: hhmm }).filter({ hasText: "Kasia" }).first();
// termin może wypaść w przyszłym tygodniu (zależnie od dnia i godziny uruchomienia testu)
if (!(await ev.count())) {
  await a.page.click("button[aria-label='Następny tydzień']");
  await a.page.waitForTimeout(500);
  ev = a.page.locator(".cal-ev", { hasText: hhmm }).filter({ hasText: "Kasia" }).first();
}
if (await ev.count()) {
  await ev.click();
  await a.page.waitForTimeout(400);
  await v(a, "53-anna-sesja-modal");
  await a.page.click(".modal button:has-text('Odwołaj termin')");
  await a.page.click(".modal button:has-text('Tak, odwołaj')");
  await a.page.waitForTimeout(800);
} else problem("Anna", `nie widzę sesji Kasi ${hhmm} w kalendarzu`);
const after = await api("anna@studio.test", "GET", `/rest/v1/sessions?select=data&id=eq.${kasia09?.data.id}`);
console.log("sesja 09:00 po odwołaniu:", JSON.stringify(after.data?.[0]?.data ?? null).slice(0, 250));
await noHScroll(a, "kalendarz");

// Kasia widzi zmiany
const k = await person("Kasia", { phone: true });
await loginApp(k, "kasia@klient.test");
console.log("Kasia zmiany:", (await k.page.locator(".card.changes").innerText().catch(() => "BRAK")).replace(/\n/g, " / "));
await tab(k, "Sesje");
await v(k, "54-kasia-sesje-po");
console.log("Kasia sesje:", (await k.page.locator("main").innerText()).slice(0, 700).replace(/\n/g, " / "));
// Piotr: zwolniony termin
const p = await person("Piotr", { phone: true });
await loginApp(p, "piotr@klient.test");
console.log("Piotr zmiany:", (await p.page.locator(".card.changes").innerText().catch(() => "BRAK")).replace(/\n/g, " / "));
await close();
console.log("PROBLEMY", problems.length, "\n" + problems.join("\n"));
process.exitCode = problems.length ? 1 : 0;
