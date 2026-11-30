import { person, loginPanel, loginApp, shot, close, problems, problem, noHScroll } from "../lib.mjs";
const k = await person("Kasia", { phone: true });
await loginApp(k, "kasia@klient.test");
await shot(k, "20-kasia-home");
// podgląd innego tygodnia planu: klik w pasek tygodni pokazuje ćwiczenia tego tygodnia
const firstNames = async () => (await k.page.locator(".exlist .exname").allInnerTexts()).join(" | ");
const now1 = await firstNames();
await k.page.click("#wk-2");
await k.page.waitForTimeout(300);
const eyebrow = await k.page.locator(".h-train .card .eyebrow").first().innerText();
const w2 = await firstNames();
console.log("tydzień 2 – podgląd:", eyebrow, "|", w2.slice(0, 80));
if (!/Tydzie[ńn] 2/i.test(eyebrow) || w2 === now1) problem("Kasia", "klik w tydzień nie pokazuje ćwiczeń tego tygodnia");
await shot(k, "20b-kasia-tydzien-2");
await k.page.click("#wk-back");
await k.page.waitForTimeout(200);
if ((await firstNames()) !== now1) problem("Kasia", "powrót do bieżącego tygodnia nie działa");
for (const tab of ["Sesje", "Statystyki", "Historia"]) {
  await k.page.click(`nav.tabs button:has-text('${tab}')`);
  await k.page.waitForTimeout(500);
  await noHScroll(k, tab);
  await shot(k, `21-kasia-${tab}`);
}
await k.page.click(".acc-btn");
await k.page.waitForTimeout(300);
await shot(k, "22-kasia-konto");
const tp = await person("Anna-tel", { phone: true });
await loginPanel(tp, "anna@studio.test");
await shot(tp, "23-anna-phone");
await tp.page.click(".bottombar button");
await tp.page.waitForTimeout(300);
await shot(tp, "24-anna-phone-wiecej");
await close();
console.log("PROBLEMY", problems.length, "\n" + problems.join("\n"));
process.exitCode = problems.length ? 1 : 0;
