import { person, loginPanel, loginApp, close, problems, problem, SHOTS, api, noHScroll } from "../lib.mjs";
const v = (p, n) => p.page.screenshot({ path: `${SHOTS}${n}.png`, fullPage: true });
const W = "http://localhost:4173";

// 1. Ola robi trening 1 (3 serie), kończy z notatką
const o = await person("Ola", { phone: true });
await loginApp(o, "ola@klient.test");
await o.page.locator(".card.welcome button").first().click().catch(() => {});
await o.page.click("text=/Zaczynamy trening/i");
await o.page.waitForTimeout(500);
for (let i = 0; i < 3; i++) {
  await o.page.fill("#in-kg", String(40 + i * 2.5));
  await o.page.fill("#in-reps", "8");
  await o.page.locator(".cta").click();
  await o.page.waitForTimeout(300);
  if (i === 0) {
    // przerwa zwinięta do paska: odliczanie widoczne, pod spodem ekran treningu z polami następnej serii
    await o.page.click("button:has-text('Podgląd następnego ćwiczenia')");
    await o.page.waitForTimeout(300);
    const bar = await o.page.locator(".restbar").isVisible();
    const fields = await o.page.locator("#in-kg").isVisible();
    const dock = await o.page.locator(".wdock .cta").isVisible();
    console.log("Ola: przerwa w pasku:", bar, "| pola widoczne:", fields, "| Zapisz serię widoczny:", dock);
    if (!bar || !fields || !dock) problem("Ola", "zwinięta przerwa nie pokazuje paska z odliczaniem albo zasłania ekran treningu");
    await v(o, "60a-ola-przerwa-w-pasku");
  }
  const skip = o.page.locator(".rest button:has-text('Pomiń'), [class*=rest] button:has-text('Pomiń')");
  if (await skip.count()) await skip.first().click();
}
await v(o, "60-ola-trening");
await o.page.click(".workout-head button:has-text('Zakończ'), button:has-text('Zakończ') >> nth=0");
await o.page.fill("#client-note", "Bark trochę bolał");
await o.page.click("button:has-text('Zakończ i wyślij')");
await o.page.waitForTimeout(1500);
await v(o, "61-ola-koniec");
const logs = await api("anna@studio.test", "GET", "/rest/v1/workout_logs?select=data");
console.log("treningi u Anny:", logs.data.map((x) => `${x.data.sets?.length} serii, notatka: ${x.data.clientNote ?? x.data.note}`).join(" | "));
if (!logs.data.length) problem("Ola", "trening nie dotarł do trenera");

// 2. Anna przegląda i komentuje; udostępnia szablon w bibliotece
const a = await person("Anna");
await loginPanel(a, "anna@studio.test");
await v(a, "62-anna-pulpit-trening");
const olaId = (await api("anna@studio.test", "GET", "/rest/v1/clients?select=id,data")).data.find((c) => c.data.name.startsWith("Ola")).id;
await a.page.goto(`${W}/panel/#klient-${olaId}`);
await a.page.waitForTimeout(800);
await v(a, "63-anna-ola");
const ta = a.page.locator("textarea[placeholder^='Komentarz dla klienta']").first();
if (await ta.count()) {
  await ta.fill("Super! Następnym razem 45 kg.");
  await a.page.click("button:has-text('Oznacz jako przejrzany')");
  await a.page.waitForTimeout(700);
} else problem("Anna", "brak pola komentarza do treningu Oli");
const tpl = (await api("anna@studio.test", "GET", "/rest/v1/programs?select=id,data")).data.find((p) => p.data.kind === "template");
await a.page.goto(`${W}/panel/#plan-${tpl.id}`);
await a.page.waitForTimeout(700);
await a.page.check("#plan-shared");
await a.page.waitForTimeout(400);
const save = a.page.locator("button:has-text('Zapisz')").first();
if (await save.isEnabled().catch(() => false)) await save.click();
await a.page.waitForTimeout(1000);
const shared = (await api("anna@studio.test", "GET", `/rest/v1/programs?select=data&id=eq.${tpl.id}`)).data[0].data.shared;
console.log("szablon Anny udostępniony:", shared);

// 3. Ola widzi komentarz
await o.page.reload();
await o.page.waitForTimeout(1200);
await o.page.click("nav.tabs button:has-text('Historia')");
await o.page.waitForTimeout(500);
console.log("Ola historia:", (await o.page.locator("main").innerText()).slice(0, 300).replace(/\n/g, " / "));
// karta „Od trenera” na ekranie Trening: krzyżyk ukrywa ją na stałe (komentarz zostaje w Historii)
await o.page.click("nav.tabs button:has-text('Trening')");
await o.page.waitForTimeout(400);
const coachCard = o.page.locator(".card.coach:has-text('Super!')");
const before = await coachCard.count();
await coachCard.locator(".card-x").click().catch(() => {});
await o.page.waitForTimeout(200);
const afterClick = await coachCard.count();
await o.page.reload();
await o.page.waitForTimeout(1200);
const afterReload = await coachCard.count();
await o.page.click("nav.tabs button:has-text('Historia')");
await o.page.waitForTimeout(400);
const inHistory = (await o.page.locator("main").innerText()).includes("Super!");
console.log("Ola: karta komentarza przed/po ukryciu/po odświeżeniu:", before, afterClick, afterReload, "| w Historii:", inHistory);
if (before !== 1 || afterClick !== 0 || afterReload !== 0 || !inHistory) problem("Ola", "ukrywanie karty „Od trenera” nie działa albo komentarz zniknął z Historii");

// 4. Bartek kopiuje szablon Anny z biblioteki
const b = await person("Bartek");
await loginPanel(b, "bartek@studio.test");
await b.page.goto(`${W}/panel/#plany`);
await b.page.waitForTimeout(700);
await b.page.click("[role=tab]:has-text('Biblioteka')");
await b.page.waitForTimeout(800);
await v(b, "64-bartek-biblioteka");
const copyBtn = b.page.locator("button:has-text('Kopiuj do moich')").first();
const exBefore = (await api("bartek@studio.test", "GET", "/rest/v1/exercises?select=id")).data.length;
if (await copyBtn.count()) {
  await copyBtn.click();
  await b.page.waitForTimeout(1200);
} else problem("Bartek", "brak planu Anny w bibliotece");
const bp = (await api("bartek@studio.test", "GET", "/rest/v1/programs?select=data")).data.filter((p) => p.data.kind === "template");
const bex = (await api("bartek@studio.test", "GET", "/rest/v1/exercises?select=id")).data.map((x) => x.id);
const missing = bp.flatMap((p) => p.data.trainings.flatMap((t) => t.items.map((i) => i.exerciseId))).filter((id) => !bex.includes(id));
console.log("Bartek szablony:", bp.map((p) => `${p.data.name} (${p.data.libraryAuthor ?? "własny"})`).join(" | "), "· ćwiczeń przed/po:", exBefore, bex.length, "· brakujące ćwiczenia w planach:", missing.length);
if (missing.length) problem("Bartek", `plan wskazuje ćwiczenia spoza bazy: ${missing.slice(0, 3)}`);

// 5. Kasia odwołuje sobotnią sesję późno? (stały termin jutro?) - odwołanie wcześniej niż 24h
const k = await person("Kasia", { phone: true });
await loginApp(k, "kasia@klient.test");
await k.page.click("nav.tabs button:has-text('Sesje')");
await k.page.waitForTimeout(500);
const cancel = k.page.locator("button:has-text('Odwołaj')").first();
await cancel.click();
await k.page.waitForTimeout(300);
await v(k, "65-kasia-odwolaj");
console.log("Kasia odwołanie:", (await k.page.locator(".confirm, .sess-list li").first().innerText()).replace(/\n/g, " / ").slice(0, 300));
const yes = k.page.locator("button:has-text('Tak, odwołaj'), button:has-text('Odwołaj sesję')").first();
if (await yes.count()) await yes.click();
await k.page.waitForTimeout(800);
const ks = (await api("kasia@klient.test", "GET", "/rest/v1/sessions?select=data")).data.filter((x) => x.data.status === "cancelled" && x.data.cancelledBy === "client");
console.log("odwołane przez Kasię:", ks.map((x) => `${x.data.start} late=${x.data.lateCancel}`).join(", "));

// 6. feedback od Kasi
await k.page.click(".acc-btn");
await k.page.click("button.acc-row:has-text('Zgłoś problem')");
await k.page.locator(".sheet-card textarea").fill("Nie widzę godzin w niedzielę");
await k.page.locator(".sheet-card button.primary").last().click();
await k.page.waitForTimeout(800);

// 7. administrator
const ad = await person("Admin");
await loginPanel(ad, "wlasciciel@studio.test");
console.log("Admin nav:", (await ad.page.locator(".side nav").innerText()).replace(/\n/g, " "));
for (const sec of ["studio", "trenerzy", "zgloszenia"]) {
  await ad.page.goto(`${W}/panel/#${sec}`);
  await ad.page.waitForTimeout(1000);
  await v(ad, `66-admin-${sec}`);
  console.log(`admin ${sec}:`, (await ad.page.locator("main").innerText()).slice(0, 400).replace(/\n/g, " / "));
}
// Anna nie ma dostępu do widoku studia
const st = await api("anna@studio.test", "POST", "/rest/v1/rpc/studio_overview", { p_from: "2026-11-01", p_to: "2026-12-01" });
console.log("Anna studio_overview:", st.status);
if (st.status < 400) problem("RLS", "trener widzi widok studia");
// klient nie wejdzie do panelu
const kp = await person("Kasia-panel");
await loginPanel(kp, "kasia@klient.test");
console.log("Kasia w panelu:", (await kp.page.locator("body").innerText()).slice(0, 160).replace(/\n/g, " / "));
await close();
console.log("PROBLEMY", problems.length, "\n" + problems.join("\n"));
process.exitCode = problems.length ? 1 : 0;
