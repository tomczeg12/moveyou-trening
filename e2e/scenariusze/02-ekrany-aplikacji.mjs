import { person, loginPanel, loginApp, shot, close, problems, noHScroll } from "../lib.mjs";
const k = await person("Kasia", { phone: true });
await loginApp(k, "kasia@klient.test");
await shot(k, "20-kasia-home");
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
