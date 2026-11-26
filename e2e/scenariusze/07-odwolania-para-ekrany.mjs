import { person, loginPanel, loginApp, close, problems, problem, SHOTS, api, noHScroll } from "../lib.mjs";
const v = (p, n) => p.page.screenshot({ path: `${SHOTS}${n}.png`, fullPage: true });
const W = "http://localhost:4173";
const pad = (n) => String(n).padStart(2, "0");
// sesja za ok. 3 godziny: zawsze mniej niż 24 h przed, o każdej porze uruchomienia testu
const d = new Date(Date.now() + 3 * 3600e3);
const soon = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;

// 1. późne odwołanie przez Marka
const clientsA = (await api("anna@studio.test", "GET", "/rest/v1/clients?select=id,data")).data;
const marek = clientsA.find((c) => c.data.name.startsWith("Marek"));
const sid = "e2e-marek-jutro";
const ins = await api("anna@studio.test", "POST", "/rest/v1/sessions", { id: sid, client_id: marek.id, data: { id: sid, clientId: marek.id, start: soon, durationMin: 60, kind: "1:1", status: "confirmed", note: "", createdBy: "trainer", updatedAt: Date.now() } });
console.log("sesja Marka jutro:", ins.status);
const m = await person("Marek", { phone: true });
await loginApp(m, "marek@klient.test");
await m.page.click("nav.tabs button:has-text('Sesje')");
await m.page.waitForTimeout(500);
const before = (await m.page.locator(".pkg, .card:has-text('zostało')").first().innerText().catch(() => "")).replace(/\n/g, " ");
await m.page.locator(".sess-list button:has-text('Odwołaj')").first().click();
await m.page.waitForTimeout(300);
console.log("ostrzeżenie:", (await m.page.locator(".late, .small.late").first().innerText().catch(() => "BRAK")));
await v(m, "70-marek-pozno");
await m.page.locator(".sess-list button:has-text('Odwołaj')").last().click();
await m.page.waitForTimeout(1000);
const ms = (await api("anna@studio.test", "GET", `/rest/v1/sessions?select=data&id=eq.${sid}`)).data[0].data;
console.log("po odwołaniu:", ms.status, "late:", ms.lateCancel, "by:", ms.cancelledBy);
if (!ms.lateCancel) problem("Marek", "późne odwołanie nie jest płatne");
const after = (await m.page.locator(".pkg, .card:has-text('zostało')").first().innerText().catch(() => "")).replace(/\n/g, " ");
console.log("pakiet Marka przed/po:", before.slice(0, 60), "=>", after.slice(0, 60));
const ap = await person("Anna");
await loginPanel(ap, "anna@studio.test");
console.log("pulpit Anny (odwołania):", (await ap.page.locator("main").innerText()).match(/ODWOŁ[^\n]*\n[^\n]*\n[^\n]*/)?.[0]?.replace(/\n/g, " / ") ?? "brak sekcji");

// 2. Bartek: sesja w parze Ewa + Jan, tryb sesji, Jan nieobecny
const b = await person("Bartek");
await loginPanel(b, "bartek@studio.test");
await b.page.goto(`${W}/panel/#kalendarz`);
await b.page.waitForTimeout(700);
await b.page.click("button:has-text('Dodaj sesję')");
await b.page.waitForTimeout(300);
const cl = b.page.locator(".modal select").first();
const ewaOpt = (await cl.locator("option").allInnerTexts()).find((x) => x.includes("Ewa"));
await cl.selectOption({ label: ewaOpt });
await b.page.waitForTimeout(300);
await v(b, "71-bartek-nowa-para");
console.log("formularz sesji:", (await b.page.locator(".modal").innerText()).replace(/\n/g, " / ").slice(0, 400));
await b.page.click(".modal button.btn:has-text('Dodaj')");
await b.page.waitForTimeout(800);
const bs = (await api("bartek@studio.test", "GET", "/rest/v1/sessions?select=id,data")).data.find((x) => x.data.createdBy === "trainer");
console.log("sesja Bartka:", bs?.data.kind, bs?.data.partnerIds?.length, bs?.data.start);
await b.page.goto(`${W}/panel/#sesja-${bs.id}`);
await b.page.waitForTimeout(800);
await v(b, "72-bartek-tryb-sesji");
// para: obie osoby na jednym ekranie, każda ze swoimi seriami
const blocks = b.page.locator(".ss-person");
const names = await b.page.locator(".ss-person-head > b").allInnerTexts();
console.log("osoby w sesji:", names.join(" | "));
if ((await blocks.count()) !== 2) problem("Bartek", `w sesji w parze widać ${await blocks.count()} osoby zamiast 2`);
await b.page.locator(".ss-person").first().locator("[id^='sm-kg-']").fill("30");
for (let i = 0; i < 3; i++) await blocks.first().locator("button.ss-save").click().catch((e) => problem("Bartek", "nie mogę zapisać serii " + e.message.slice(0, 80)));
const chips = await blocks.first().locator(".ss-chip.done").allInnerTexts();
console.log("serie Ewy:", chips.map((x) => x.replace(/\n/g, " ")).join(" | "));
if (chips.length !== 3 || !chips.every((c) => c.includes("30"))) problem("Bartek", "serie Ewy nie zapisały się z ciężarem 30 kg");
await b.page.screenshot({ path: `${SHOTS}72b-tryb-sesji-para.png`, fullPage: true });
await b.page.locator(".ss-top button:has-text('Zakończ')").click();
await b.page.waitForTimeout(400);
await v(b, "73-bartek-koniec");
await b.page.locator("button:has-text('Zapisz trening')").click();
await b.page.waitForTimeout(1200);
const bs2 = (await api("bartek@studio.test", "GET", `/rest/v1/sessions?select=data&id=eq.${bs.id}`)).data[0].data;
const blogs = (await api("bartek@studio.test", "GET", "/rest/v1/workout_logs?select=data")).data;
console.log("po sesji:", bs2.status, "nieobecni:", JSON.stringify(bs2.absentIds ?? []), "treningi:", blogs.map((l) => `${l.data.clientId.slice(0, 4)}:${l.data.sets.length}`).join(","));
const j = await person("Jan", { phone: true });
await loginApp(j, "jan@klient.test");
await j.page.click("nav.tabs button:has-text('Sesje')");
await j.page.waitForTimeout(500);
console.log("Jan pakiet:", (await j.page.locator("main").innerText()).slice(0, 160).replace(/\n/g, " / "));

// 3. przegląd ekranów: panel na telefonie, aplikacja na komputerze
const tp = await person("Anna-tel", { phone: true });
await loginPanel(tp, "anna@studio.test");
for (const sec of ["pulpit", "kalendarz", "klienci", "pakiety", "plany", "cwiczenia", `klient-${marek.id}`]) {
  await tp.page.goto(`${W}/panel/#${sec}`);
  await tp.page.waitForTimeout(700);
  await noHScroll(tp, sec);
  await v(tp, `74-tel-${sec.slice(0, 12)}`);
}
const kd = await person("Kasia-pc");
await loginApp(kd, "kasia@klient.test");
for (const t of ["Trening", "Sesje", "Statystyki", "Historia"]) {
  await kd.page.click(`.topnav button:has-text('${t}')`);
  await kd.page.waitForTimeout(500);
  await noHScroll(kd, t);
  await v(kd, `75-pc-${t}`);
}
await close();
console.log("PROBLEMY", problems.length, "\n" + problems.join("\n"));
process.exitCode = problems.length ? 1 : 0;
