// Ustawienia studia i kalendarz studia (po 15: Anna jest trenerką i administratorką, Bartek trenerem).
// Właściciel ustala zasady i cennik studia → obowiązują u trenera; wyjątek „własny cennik”; właściciel dodaje
// sesję w kalendarzu trenera, a trener dostaje powiadomienie. Na telefonie bez przewijania w bok.
import { person, loginPanel, close, problems, problem, api, SHOTS, noHScroll } from "../lib.mjs";
const W = "http://localhost:4173";
const A = "anna@studio.test";
const B = "bartek@studio.test";
const bSettings = async () => (await api(B, "GET", "/rest/v1/trainer_settings?select=data")).data[0]?.data ?? {};

const a = await person("Anna");
await loginPanel(a, A);
await a.page.goto(`${W}/panel/#ustawienia-organizacja`);
await a.page.waitForTimeout(1200);
await a.page.screenshot({ path: `${SHOTS}160-ustawienia-studia.png`, fullPage: true });
// zasady: odwołanie 12 h
await a.page.fill("#st-cancel", "12");
await a.page.locator("section.card", { hasText: "Zasady rezerwacji" }).locator("button:has-text('Zapisz')").click();
await a.page.waitForTimeout(1000);
// cennik: pierwsza pozycja 999 zł
await a.page.fill("#of-price-0", "999");
await a.page.locator("section.card", { hasText: "Cennik" }).locator("button:has-text('Zapisz cennik')").click();
await a.page.waitForTimeout(1200);
let bs = await bSettings();
console.log("Bartek po ustawieniach studia:", bs.cancelHours, "h ·", bs.offers?.[0]?.name, bs.offers?.[0]?.price, "zł");
if (bs.cancelHours !== 12 || bs.offers?.[0]?.price !== 999) problem("Bartek", "ustawienia studia nie obowiązują u trenera");

// Bartek: cennik studia tylko do odczytu, zasady w kalendarzu zablokowane
const b = await person("Bartek");
await loginPanel(b, B);
await b.page.goto(`${W}/panel/#pakiety`);
await b.page.waitForTimeout(1200);
const central = await b.page.locator("section.card", { hasText: "ustala właściciel studia" }).count();
const editable = await b.page.locator("#of-price-0").count();
console.log("Bartek pakiety: cennik studia", central ? "tak" : "NIE", "| edytor cennika:", editable ? "TAK" : "nie");
if (!central || editable) problem("Bartek", "trener może zmieniać cennik studia albo nie widzi, że ustala go studio");
await b.page.goto(`${W}/panel/#kalendarz`);
await b.page.waitForTimeout(600);
await b.page.click("button:has-text('Godziny pracy')");
await b.page.waitForTimeout(300);
if (!(await b.page.locator("#av-cancel").isDisabled())) problem("Bartek", "trener może zmienić zasady odwołań studia");
await b.page.keyboard.press("Escape");

// wyjątek: Bartek z własnym cennikiem
await a.page.locator("section.card", { hasText: "Własny cennik trenera" }).locator("label.check", { hasText: "Bartek" }).locator("input").click();
await a.page.waitForTimeout(1200);
await b.page.goto(`${W}/panel/#pulpit`);
await b.page.goto(`${W}/panel/#pakiety`);
await b.page.reload();
await b.page.waitForTimeout(1500);
const ownEditor = await b.page.locator("#of-price-0").count();
console.log("Bartek z własnym cennikiem: edytor", ownEditor ? "tak" : "NIE");
if (!ownEditor) problem("Bartek", "trener z własnym cennikiem nie może go edytować");

// kalendarz studia: Anna dodaje sesję w kalendarzu Bartka
await a.page.goto(`${W}/panel/#kalendarz`);
await a.page.waitForTimeout(1200);
await a.page.click("button:has-text('Dodaj sesję')");
await a.page.waitForTimeout(300);
// administrator-trener: nowa sesja w kalendarzu innego trenera (wybór trenera w oknie sesji)
const bid = await a.page.locator("#ses-trainer option", { hasText: "Bartek" }).getAttribute("value");
await a.page.selectOption("#ses-trainer", bid);
await a.page.waitForTimeout(300);
if ((await a.page.locator("#sts-trainer").inputValue()) !== bid) problem("Anna", "wybór trenera w oknie sesji nie przełącza na kalendarz trenera");
const firstClient = await a.page.locator("#sts-client option").nth(1).getAttribute("value");
await a.page.selectOption("#sts-client", firstClient);
const d = new Date(Date.now() + 2 * 864e5);
while (d.getDay() === 0) d.setDate(d.getDate() + 1);
const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
await a.page.fill("#sts-date", day);
await a.page.fill("#sts-time", "10:30");
await a.page.click(".modal button.btn:has-text('Zapisz')");
await a.page.waitForTimeout(1500);
const bSes = (await api(B, "GET", "/rest/v1/sessions?select=data")).data.filter((x) => x.data.start === `${day}T10:30`);
const note = (await api(B, "GET", "/rest/v1/notifications?select=title")).data.map((x) => x.title);
console.log("sesja u Bartka:", bSes.length, "| powiadomienia Bartka:", note.filter((t) => /właściciel/i.test(t)).join(", "));
if (bSes.length !== 1) problem("Anna", "sesja dodana przez właściciela nie trafiła do kalendarza trenera");
if (!note.some((t) => t === "Nowa sesja od właściciela studia")) problem("Bartek", "trener nie dostał powiadomienia o sesji od właściciela");
await a.page.screenshot({ path: `${SHOTS}161-kalendarz-studia.png`, fullPage: true });

// baza ćwiczeń studia: Anna tworzy bazę i łączy duplikaty trenerów
const before = (await api(B, "GET", "/rest/v1/exercises?select=id,studio")).data;
await a.page.goto(`${W}/panel/#ustawienia-cwiczenia`);
await a.page.waitForTimeout(1000);
await a.page.click("button:has-text('Utwórz bazę studia')");
await a.page.waitForTimeout(3500);
const after = (await api(B, "GET", "/rest/v1/exercises?select=id,studio")).data;
const bPlans = (await api(B, "GET", "/rest/v1/programs?select=data")).data;
const ids = new Set(after.map((e) => e.id));
const broken = bPlans.flatMap((p) => p.data.trainings.flatMap((t) => t.items.map((i) => i.exerciseId))).filter((x) => !ids.has(x));
console.log("Bartek ćwiczenia przed/po:", before.length, "własnych →", after.filter((e) => !e.studio).length, "własnych +", after.filter((e) => e.studio).length, "studia | plany bez ćwiczenia:", broken.length);
if (!after.some((e) => e.studio) || after.filter((e) => !e.studio).length >= before.filter((e) => !e.studio).length) problem("Anna", "baza studia nie powstała albo duplikaty nie zostały połączone");
if (broken.length) problem("Bartek", `plany wskazują na usunięte ćwiczenia (${broken.length})`);
await b.page.goto(`${W}/panel/#ustawienia-cwiczenia`);
await b.page.reload();
await b.page.waitForTimeout(1500);
const pills = await b.page.locator("td .pill", { hasText: "studio" }).count();
await b.page.locator("tr.clickable", { has: b.page.locator(".pill", { hasText: "studio" }) }).first().click();
await b.page.waitForTimeout(300);
const readOnly = (await b.page.locator(".modal #exf-name").count()) === 0 && (await b.page.locator(".modal", { hasText: "bazy studia" }).count()) > 0;
console.log("Bartek: ćwiczenia studia oznaczone:", pills, "| podgląd tylko do odczytu:", readOnly);
if (!pills || !readOnly) problem("Bartek", "ćwiczenia studia nie są oznaczone albo trener może je edytować");
await b.page.keyboard.press("Escape");
await b.page.screenshot({ path: `${SHOTS}162-cwiczenia-trenera.png` });

// telefon: strony studia bez przewijania w bok
const ph = await person("Anna-tel", { phone: true });
await loginPanel(ph, A);
for (const sec of ["ustawienia-organizacja", "kalendarz", "klienci", "ustawienia-cwiczenia", "ustawienia-zespol", "ustawienia-zgloszenia"]) {
  await ph.page.goto(`${W}/panel/#${sec}`);
  await ph.page.waitForTimeout(800);
  await noHScroll(ph, sec);
}
await close();
console.log("PROBLEMY", problems.length, "\n" + problems.join("\n"));
process.exitCode = problems.length ? 1 : 0;
