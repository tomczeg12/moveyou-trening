import { person, loginApp, close, problems, problem, SHOTS, api, noHScroll } from "../lib.mjs";
const v = (p, n) => p.page.screenshot({ path: `${SHOTS}${n}.png`, fullPage: true });
const msg = async (p) => (await p.page.locator(".notice, .msg, [role=status], .toast").allInnerTexts().catch(() => [])).join(" | ").slice(0, 300);
const tab = async (p, t) => (await p.page.click(`nav.tabs button:has-text('${t}')`), await p.page.waitForTimeout(500));

// Kasia: prośba o termin, stały termin, zakup pakietu
const k = await person("Kasia", { phone: true });
await loginApp(k, "kasia@klient.test");
await tab(k, "Sesje");
const chips = k.page.locator(".day-chips button");
console.log("dni do rezerwacji:", await chips.count());
await chips.nth(1).click();
const slots = k.page.locator(".slot-grid button:not(.taken)");
console.log("wolne godziny dnia 2:", (await slots.allInnerTexts()).join(" "));
const kSlot = await slots.nth(2).innerText();
await slots.nth(2).click();
await k.page.fill("#book-note", "Pierwszy trening, kolano lewe");
await k.page.click("text=Wyślij prośbę");
await k.page.waitForTimeout(1000);
console.log("Kasia po prośbie:", await msg(k));
await chips.nth(2).click();
await k.page.locator(".slot-grid button:not(.taken)").nth(0).click();
await k.page.check("#book-weekly");
await k.page.click("text=Poproś o stały termin");
await k.page.waitForTimeout(1000);
console.log("Kasia po stałym:", await msg(k));
await k.page.click("text=Wybierz pakiet");
await k.page.locator(".offer").nth(2).click();
const methods = await k.page.locator(".pay-methods button").allInnerTexts();
console.log("formy płatności (brak danych trenera):", methods.map((x) => x.replace(/\n/g, " ")).join(" | "));
await k.page.locator(".pay-methods button:not([disabled])").first().click();
await k.page.click("text=/Zamawiam za/");
await k.page.waitForTimeout(1000);
console.log("Kasia po zamówieniu:", await msg(k));
await noHScroll(k, "sesje");
await v(k, "40-kasia-sesje");

// Piotr: ta sama godzina co Kasia -> zajęta -> lista oczekujących
const p = await person("Piotr", { phone: true });
await loginApp(p, "piotr@klient.test");
await tab(p, "Sesje");
await p.page.locator(".day-chips button").nth(1).click();
const taken = p.page.locator(".slot-grid button.taken");
console.log("Piotr widzi zajęte:", (await taken.allInnerTexts()).map((x) => x.replace(/\n/g, " ")).join(", "), "(Kasia prosiła o", kSlot + ")");
if (await taken.count()) {
  await taken.first().click();
  await p.page.click("button:has-text('Zapisz się na listę')");
  await p.page.waitForTimeout(800);
  console.log("Piotr po liście:", await msg(p));
} else problem("Piotr", "godzina, o którą prosiła Kasia, nie jest zajęta");
await v(p, "41-piotr-sesje");

// Ewa (para z Janem) prosi o termin
const e = await person("Ewa", { phone: true });
await loginApp(e, "ewa@klient.test");
await tab(e, "Sesje");
await v(e, "42-ewa-sesje");
await e.page.locator(".day-chips button").nth(3).click();
await e.page.locator(".slot-grid button:not(.taken)").nth(1).click();
await e.page.click("text=Wyślij prośbę");
await e.page.waitForTimeout(800);
const j = await person("Jan", { phone: true });
await loginApp(j, "jan@klient.test");
await tab(j, "Sesje");
await v(j, "43-jan-sesje");
console.log("Jan sesje:", (await j.page.locator("main").innerText()).slice(0, 500).replace(/\n/g, " / "));

// Wspólny klient (u Anny i u Bartka)
const w = await person("Wspolny", { phone: true });
await loginApp(w, "wspolny@klient.test");
await v(w, "44-wspolny-home");
console.log("Wspólny:", (await w.page.locator("main").innerText()).slice(0, 200).replace(/\n/g, " / "));
await w.page.click(".acc-btn");
await w.page.waitForTimeout(300);
await w.page.screenshot({ path: `${SHOTS}45-wspolny-konto.png` });
const rows = w.page.locator("[role=radio].acc-row");
console.log("Wspólny profile:", (await rows.allInnerTexts()).map((x) => x.replace(/\n/g, " ")).join(" | "));
await rows.nth(1).click();
await w.page.waitForTimeout(1200);
await w.page.click(".acc-btn");
console.log("Wspólny po zmianie:", (await rows.allInnerTexts()).map((x) => x.replace(/\n/g, " ")).join(" | "));
// Kasia: karta „Najbliższa sesja” na ekranie Trening – krzyżyk ukrywa ją (sesja zostaje w zakładce Sesje)
await k.page.click("nav.tabs button:has-text('Trening')");
await k.page.waitForTimeout(500);
const nextCard = k.page.locator(".card.next-sess");
const nBefore = await nextCard.count();
await nextCard.locator(".card-x").click().catch(() => {});
await k.page.waitForTimeout(200);
const nAfter = await nextCard.count();
await k.page.reload();
await k.page.waitForTimeout(1200);
const nReload = await nextCard.count();
console.log("Kasia: karta najbliższej sesji przed/po ukryciu/po odświeżeniu:", nBefore, nAfter, nReload);
if (nBefore !== 1 || nAfter !== 0 || nReload !== 0) problem("Kasia", "ukrywanie karty „Najbliższa sesja” nie działa");
await close();
console.log("PROBLEMY", problems.length, "\n" + problems.join("\n"));
process.exitCode = problems.length ? 1 : 0;
