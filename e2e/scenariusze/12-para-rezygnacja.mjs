// Sesja w parze: jedna osoba (Jan) rezygnuje w aplikacji. Sprawdza, czy wszędzie widać, kto nie przyjdzie:
// baza, kalendarz trenera (komputer i telefon), pulpit, okno sesji, aplikacja Jana i aplikacja Ewy.
import { person, loginPanel, loginApp, close, problems, problem, api, SHOTS } from "../lib.mjs";
const W = "http://localhost:4173";
const B = "bartek@studio.test";
const clients = (await api(B, "GET", "/rest/v1/clients?select=id,data")).data;
const ewa = clients.find((c) => c.data.name.startsWith("Ewa")).id;
const jan = clients.find((c) => c.data.name.startsWith("Jan")).id;

// sesja w parze za 3 dni (więcej niż 24 h: odwołanie bezpłatne), w dzień roboczy, w bieżącym albo następnym tygodniu
const pad = (n) => String(n).padStart(2, "0");
const d = new Date(Date.now() + 3 * 864e5);
while (d.getDay() === 0) d.setDate(d.getDate() + 1);
const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const sid = "para-rezygnacja";
await api(B, "POST", "/rest/v1/sessions", { id: sid, client_id: ewa, data: { id: sid, clientId: ewa, partnerIds: [jan], start: `${day}T10:00`, durationMin: 60, kind: "para", status: "confirmed", note: "", createdBy: "trainer", updatedAt: Date.now() } }, "resolution=merge-duplicates");

// Jan rezygnuje w aplikacji
const j = await person("Jan", { phone: true });
await loginApp(j, "jan@klient.test");
await j.page.click("nav.tabs button:has-text('Sesje')");
await j.page.waitForTimeout(500);
const row = j.page.locator(".sess-list li", { hasText: "10:00" }).first();
await row.locator("button:has-text('Odwołaj')").click();
await j.page.waitForTimeout(300);
console.log("Jan – potwierdzenie:", (await row.innerText()).replace(/\n/g, " / "));
const opts = await row.locator(".row-actions button").allInnerTexts();
console.log("Jan – opcje:", opts.join(" | "));
if (!opts.some((x) => /Tylko ja/i.test(x)) || !opts.some((x) => /dla obojga/i.test(x))) problem("Jan", "brak wyboru: tylko ja / dla obojga");
await row.locator("button:has-text('Tylko ja nie przyjdę')").click();
await j.page.waitForTimeout(1200);
const s = (await api(B, "GET", `/rest/v1/sessions?select=data&id=eq.${sid}`)).data[0].data;
console.log("baza:", s.status, "nieobecni:", JSON.stringify(s.absentIds), "płatne:", JSON.stringify(s.lateCancelIds ?? []));
if (s.status !== "confirmed" || JSON.stringify(s.absentIds) !== JSON.stringify([jan])) problem("baza", "rezygnacja jednej osoby nie zapisała się jako nieobecność tej osoby");
const janRow = (await j.page.locator(".sess-list li", { hasText: "10:00" }).first().innerText()).replace(/\n/g, " / ");
console.log("Jan widzi:", janRow);
if (!/odwołan|nie przyjdziesz/i.test(janRow)) problem("Jan", "w aplikacji nie widać, że zrezygnował");

// Ewa: wie, że Jan nie przyjdzie
const e = await person("Ewa", { phone: true });
await loginApp(e, "ewa@klient.test");
await e.page.click("nav.tabs button:has-text('Sesje')");
await e.page.waitForTimeout(500);
const ewaRow = (await e.page.locator(".sess-list li", { hasText: "10:00" }).first().innerText()).replace(/\n/g, " / ");
console.log("Ewa widzi:", ewaRow);
if (!/Druga osoba z pary nie przyjdzie/.test(ewaRow)) problem("Ewa", "druga osoba z pary nie widzi, że partner nie przyjdzie");
await e.page.screenshot({ path: `${SHOTS}120-para-ewa.png` });

// trener: komputer – kalendarz tygodnia, pulpit, okno sesji
const t = await person("Bartek");
await loginPanel(t, B);
const dash = (await t.page.locator("section.card", { hasText: "Odwołania klientów" }).innerText().catch(() => "")).replace(/\n/g, " / ");
console.log("pulpit:", dash);
if (!/Jan/.test(dash) || !/bezpłatnie/i.test(dash)) problem("Bartek", "pulpit nie mówi, kto z pary zrezygnował i czy bezpłatnie");
await t.page.goto(`${W}/panel/#kalendarz`);
await t.page.waitForTimeout(700);
let ev = t.page.locator(".cal-ev", { hasText: "10:00" }).filter({ hasText: "Ewa" }).first();
if (!(await ev.count())) {
  await t.page.click("button[aria-label='Następny tydzień']");
  await t.page.waitForTimeout(500);
  ev = t.page.locator(".cal-ev", { hasText: "10:00" }).filter({ hasText: "Ewa" }).first();
}
const evInfo = await ev.evaluate((el) => ({ text: el.innerText, cls: el.className, struck: [...el.querySelectorAll("s, .gone")].map((x) => x.textContent), clipped: el.scrollHeight > el.clientHeight + 2 || el.scrollWidth > el.clientWidth + 2 }));
console.log("kalendarz (komputer):", JSON.stringify(evInfo));
if (!evInfo.struck.some((x) => /Jan/.test(x))) problem("Bartek", "w kalendarzu tygodnia nie widać, że Jan nie przyjdzie");
await ev.screenshot({ path: `${SHOTS}121-para-kafelek.png` });
await ev.click();
await t.page.waitForTimeout(400);
const janBox = await t.page.locator(`#ses-present-${jan}`).isChecked().catch(() => null);
console.log("okno sesji – Jan obecny:", janBox);
if (janBox !== false) problem("Bartek", "w oknie sesji Jan nadal zaznaczony jako obecny");

// trener: telefon – lista dni
const tp = await person("Bartek-tel", { phone: true });
await loginPanel(tp, B);
await tp.page.goto(`${W}/panel/#kalendarz`);
await tp.page.waitForTimeout(700);
let ag = tp.page.locator(".agenda-ev", { hasText: "10:00" }).filter({ hasText: "Ewa" }).first();
if (!(await ag.count())) {
  await tp.page.click("button[aria-label='Następny tydzień']");
  await tp.page.waitForTimeout(500);
  ag = tp.page.locator(".agenda-ev", { hasText: "10:00" }).filter({ hasText: "Ewa" }).first();
}
const agInfo = await ag.evaluate((el) => ({ text: el.innerText, struck: [...el.querySelectorAll("s, .gone")].map((x) => x.textContent) }));
console.log("kalendarz (telefon):", JSON.stringify(agInfo));
if (!agInfo.struck.some((x) => /Jan/.test(x))) problem("Bartek-tel", "na liście dni nie widać, że Jan nie przyjdzie");
await ag.screenshot({ path: `${SHOTS}122-para-lista.png` });

// tryb sesji: tylko Ewa
await tp.page.goto(`${W}/panel/#sesja-${sid}`);
await tp.page.waitForTimeout(700);
const people = await tp.page.locator(".ss-person-head > b").allInnerTexts();
const head = await tp.page.locator(".ss-who b").innerText();
console.log("tryb sesji:", head, "| bloki:", people.join(", ") || "(jedna osoba)");
if (/Jan/.test(head)) problem("Bartek-tel", "tryb sesji pokazuje Jana, który zrezygnował");

// druga sesja w parze: Jan odwołuje dla obojga → sesja odwołana, Ewa widzi kto odwołał
const sid2 = "para-oboje";
const d2 = new Date(Date.now() + 4 * 864e5);
while (d2.getDay() === 0) d2.setDate(d2.getDate() + 1);
const day2 = `${d2.getFullYear()}-${pad(d2.getMonth() + 1)}-${pad(d2.getDate())}`;
await api(B, "POST", "/rest/v1/sessions", { id: sid2, client_id: ewa, data: { id: sid2, clientId: ewa, partnerIds: [jan], start: `${day2}T11:00`, durationMin: 60, kind: "para", status: "confirmed", note: "", createdBy: "trainer", updatedAt: Date.now() } }, "resolution=merge-duplicates");
await j.page.reload();
await j.page.waitForTimeout(800);
await j.page.click("nav.tabs button:has-text('Sesje')");
await j.page.waitForTimeout(500);
// lista pokazuje 4 najbliższe sesje – zależnie od dnia tygodnia ta może być dalej
const more = j.page.locator("button:has-text('Pokaż wszystkie')");
if (await more.count()) await more.first().click();
const row2 = j.page.locator(".sess-list li", { hasText: "11:00" }).first();
await row2.locator("button:has-text('Odwołaj')").click();
await row2.locator("button:has-text('Odwołaj dla obojga')").click();
await j.page.waitForTimeout(1200);
const s2 = (await api(B, "GET", `/rest/v1/sessions?select=data&id=eq.${sid2}`)).data[0].data;
console.log("dla obojga:", s2.status, "odwołał:", s2.cancelledById);
if (s2.status !== "cancelled" || s2.cancelledById !== jan) problem("Jan", "odwołanie dla obojga nie odwołało sesji");
await e.page.reload();
await e.page.waitForTimeout(800);
await e.page.click("nav.tabs button:has-text('Sesje')");
await e.page.waitForTimeout(500);
if (await e.page.locator("button:has-text('Pokaż wszystkie')").count()) await e.page.locator("button:has-text('Pokaż wszystkie')").first().click();
const ewaRow2 = (await e.page.locator(".sess-list li", { hasText: "11:00" }).first().innerText().catch(() => "")).replace(/\n/g, " / ");
console.log("Ewa widzi:", ewaRow2);
if (ewaRow2 && !/drugą osobę/.test(ewaRow2)) problem("Ewa", "nie widać, że sesję odwołała druga osoba z pary");

await close();
console.log("PROBLEMY", problems.length, "\n" + problems.join("\n"));
process.exitCode = problems.length ? 1 : 0;
