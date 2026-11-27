// Trening na żywo: podopieczna (Ola) zaczyna trening w aplikacji, trenerka (Anna) otwiera tryb sesji w panelu
// i kontynuuje. Obie strony widzą swoje serie; trenerka kończy – powstaje jeden trening, a aplikacja wie, że koniec.
// Potem odwrotnie: trenerka zaczyna, Ola dostaje „Dołącz do treningu”.
import { person, loginPanel, loginApp, close, problems, problem, api, SHOTS, API } from "../lib.mjs";
const W = "http://localhost:4173";
const A = "anna@studio.test";
const OLA = "ola@klient.test";
const ola = (await api(A, "GET", "/rest/v1/clients?select=id,data")).data.find((c) => c.data.name.startsWith("Ola"));
const state = (p) => p.page.evaluate(() => JSON.parse(localStorage.getItem("moveyou-app-v2") ?? "{}"));
const live = async () => (await api(OLA, "POST", "/rest/v1/rpc/live_get", { p_client: ola.id })).data;
const waitFor = async (fn, ms = 12000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 400));
  }
  return false;
};
const skipRest = async (p) => {
  const b = p.page.locator("button:has-text('Pomiń przerwę'), button:has-text('Zaczynam')");
  if (await b.count()) await b.first().click().catch(() => undefined);
};
// czysty start (powtórne uruchomienie scenariusza): bez treningu na żywo z poprzedniej próby
await fetch(`${API}/rest/v1/live_workouts?client_id=eq.${ola.id}`, { method: "DELETE", headers: { authorization: "Bearer service-role-test" } });
const logsBefore = (await api(A, "GET", "/rest/v1/workout_logs?select=id")).data.length;

// ---------- 1. Ola zaczyna w aplikacji ----------
const o = await person("Ola", { phone: true });
await loginApp(o, OLA);
await o.page.click("nav.tabs button:has-text('Trening')").catch(() => undefined);
const notNow = o.page.locator("button:has-text('Nie teraz')");
if (await notNow.count()) await notNow.first().click();
await o.page.click("text=/Zaczynamy trening/i");
await o.page.waitForTimeout(400);
for (let i = 0; i < 2; i++) {
  await o.page.fill("#in-kg", String(30 + i * 2.5));
  await o.page.fill("#in-reps", "10");
  await o.page.locator(".cta").click();
  await o.page.waitForTimeout(300);
  await skipRest(o);
}
const okLive = await waitFor(async () => ((await live())?.sets ?? []).length >= 2);
console.log("aplikacja → baza:", okLive ? "2 serie na żywo" : JSON.stringify(await live()));
if (!okLive) problem("Ola", "serie z aplikacji nie trafiają do treningu na żywo");

// ---------- 2. Anna dołącza w panelu (telefon) ----------
const t = await person("Anna", { phone: true });
await loginPanel(t, A);
await t.page.goto(`${W}/panel/#sesja-klient-${ola.id}`);
const banner = await waitFor(async () => (await t.page.locator(".ss-live").count()) > 0, 8000);
const chips = await t.page.locator(".ss-chip.done").count();
console.log("panel:", banner ? "baner na żywo" : "BRAK banera", "| zapisane serie w panelu:", chips);
if (!banner) problem("Anna", "panel nie pokazuje, że podopieczna trenuje w aplikacji");
if (chips < 2) problem("Anna", "panel nie pokazuje serii zapisanych w aplikacji");
await t.page.screenshot({ path: `${SHOTS}140-panel-na-zywo.png` });

// Anna zapisuje 3. serię → Ola widzi ją w aplikacji
await t.page.locator("button.ss-save").first().click();
const inApp = await waitFor(async () => ((await state(o)).active?.sets ?? []).length >= 3, 12000);
const pill = await o.page.locator(".live-pill").count();
console.log("aplikacja:", inApp ? "seria trenerki dotarła" : "BRAK serii trenerki", "| znacznik na żywo:", pill);
if (!inApp) problem("Ola", "seria zapisana przez trenera nie pojawia się w aplikacji");
if (!pill) problem("Ola", "aplikacja nie pokazuje, że trener prowadzi na żywo");
await o.page.screenshot({ path: `${SHOTS}141-aplikacja-na-zywo.png` });

// Ola zapisuje kolejną serię → Anna widzi 4 (ćwiczenie skończone przez serię trenerki: przechodzi do następnego)
await skipRest(o);
const next = o.page.locator("button:has-text('Następne ćwiczenie')");
if (await next.count()) await next.click();
await o.page.fill("#in-kg", "35");
await o.page.fill("#in-reps", "9");
await o.page.locator(".cta").click();
const four = await waitFor(async () => (await t.page.locator(".ss-chip.done").count()) + (await t.page.locator(".ss-steps .done").count()) * 0 >= 3 && ((await live())?.sets ?? []).filter((s) => !s.removed).length >= 4, 12000);
console.log("4 serie u obu:", four);
if (!four) problem("Anna", "seria z aplikacji po dołączeniu trenera nie dotarła");

// ---------- 3. Anna kończy: jeden trening, aplikacja wie o końcu ----------
const logId = (await live())?.logId;
await t.page.click(".ss-top button:has-text('Zakończ')");
await t.page.waitForTimeout(300);
await t.page.click("button:has-text('Zapisz trening')");
await t.page.waitForTimeout(1500);
const logs = (await api(A, "GET", "/rest/v1/workout_logs?select=id,data")).data;
const mine = logs.filter((l) => l.id === logId);
console.log("treningi:", logs.length - logsBefore, "nowy(e) | wspólne id:", mine.length, "| serie:", mine[0]?.data.sets.length, "| źródło:", mine[0]?.data.source);
if (logs.length - logsBefore !== 1 || mine.length !== 1) problem("Anna", "zamiast jednego wspólnego treningu powstało " + (logs.length - logsBefore));
if ((mine[0]?.data.sets.length ?? 0) < 4) problem("Anna", "zapisany trening nie ma serii z obu stron");
const ended = await waitFor(async () => !(await state(o)).active, 12000);
const note = await o.page.locator(".live-offer.done").innerText().catch(() => "");
console.log("aplikacja po końcu:", ended ? "trening zamknięty" : "TRENING NADAL OTWARTY", "|", note.replace(/\n/g, " "));
if (!ended) problem("Ola", "aplikacja nie wie, że trener zakończył trening");
await o.page.screenshot({ path: `${SHOTS}142-aplikacja-koniec.png` });
// aplikacja nie wysyła drugiego wpisu
await o.page.waitForTimeout(1500);
const after = (await api(A, "GET", "/rest/v1/workout_logs?select=id")).data.length;
if (after !== logs.length) problem("Ola", "aplikacja wysłała drugi wpis tego samego treningu");

// ---------- 4. trener zaczyna, Ola dołącza ----------
await t.page.goto(`${W}/panel/#sesja-klient-${ola.id}`);
await t.page.waitForTimeout(800);
await t.page.locator("button.ss-save").first().click();
const offer = await waitFor(async () => (await o.page.locator(".live-offer:not(.done)").count()) > 0, 25000);
console.log("propozycja w aplikacji:", offer ? (await o.page.locator(".live-offer:not(.done)").innerText()).replace(/\n/g, " ") : "BRAK");
if (!offer) problem("Ola", "aplikacja nie proponuje dołączenia do treningu zaczętego przez trenera");
else {
  await o.page.screenshot({ path: `${SHOTS}143-dolacz.png` });
  await o.page.click("button:has-text('Dołącz do treningu')");
  await o.page.waitForTimeout(600);
  const joined = (await state(o)).active;
  console.log("po dołączeniu:", joined?.sets.length, "seria(e), na żywo:", await o.page.locator(".live-pill").count());
  if (!joined || joined.sets.length < 1) problem("Ola", "po dołączeniu brak serii trenera");
}
await close();
console.log("PROBLEMY", problems.length, "\n" + problems.join("\n"));
process.exitCode = problems.length ? 1 : 0;
