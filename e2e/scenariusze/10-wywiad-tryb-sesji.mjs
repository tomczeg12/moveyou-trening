// Wywiad: klient wypełnia go w aplikacji, trener widzi odpowiedzi i flagi zdrowotne. Tryb sesji: zapis serii na telefonie trenera.
import { person, loginPanel, loginApp, close, problems, problem, SHOTS, api, noHScroll } from "../lib.mjs";
const W = "http://localhost:4173";
const A = "anna@studio.test";
const ola = (await api(A, "GET", "/rest/v1/clients?select=id,data")).data.find((c) => c.data.name.startsWith("Ola"));

const o = await person("Ola", { phone: true });
await loginApp(o, "ola@klient.test");
const card = o.page.locator(".intake-card");
if (!(await card.count())) problem("Ola", "brak prośby o wywiad na ekranie głównym");
await card.locator("button").click();
await o.page.waitForTimeout(300);
await o.page.click(".intake-q button:has-text('Sylwetka i redukcja')");
await o.page.fill("#intake-goal-note", "zrzucić 5 kg do lata");
await o.page.click(".intake-q button:has-text('Do roku')");
await o.page.click(".intake-q button:has-text('3×')");
await o.page.click(".intake-q button:has-text('Wieczorem')");
await o.page.fill("#intake-injuries", "bark prawy – przeciążenie");
// wysłanie bez ankiety: komunikat, czego brakuje
await o.page.click("button:has-text('Wyślij trenerowi')");
const miss = await o.page.locator(".sheet-card .error-text").innerText().catch(() => "");
console.log("brakuje:", miss);
if (!/ankieta zdrowotna/.test(miss)) problem("Ola", "brak komunikatu o niewypełnionej ankiecie");
const rows = o.page.locator(".health-list li");
for (let i = 0; i < (await rows.count()); i++) await rows.nth(i).locator(i === 3 ? "button:has-text('Tak')" : "button:has-text('Nie')").click();
await o.page.check("#intake-confirm");
await o.page.screenshot({ path: `${SHOTS}100-wywiad.png`, fullPage: true });
await noHScroll(o, "wywiad");
await o.page.click("button:has-text('Wyślij trenerowi')");
await o.page.waitForTimeout(1200);
console.log("po wysłaniu:", (await o.page.locator(".sheet-card").innerText()).slice(0, 160).replace(/\n/g, " / "));
await o.page.click(".sheet-card button:has-text('Zamknij')");
await o.page.waitForTimeout(400);
if (await o.page.locator(".intake-card").count()) problem("Ola", "prośba o wywiad nie zniknęła po wysłaniu");

const a = await person("Anna");
await loginPanel(a, A);
const pulpit = await a.page.locator("main").innerText();
if (!/nowy wywiad/i.test(pulpit)) problem("Anna", "brak nowego wywiadu na pulpicie");
await a.page.goto(`${W}/panel/#klient-${ola.id}`);
await a.page.waitForTimeout(1000);
const view = await a.page.locator(".intake-view").innerText().catch(() => "");
console.log("wywiad u trenera:", view.slice(0, 300).replace(/\n/g, " / "));
if (!/zrzucić 5 kg/.test(view) || !/stawami/.test(view)) problem("Anna", "wywiad bez odpowiedzi klienta albo flagi zdrowotnej");
await a.page.locator(".intake-view").screenshot({ path: `${SHOTS}101-wywiad-trener.png` });
await a.page.click(".intake-view button:has-text('Przepisz cel')");
await a.page.click(".intake-view button:has-text('Przeczytane')");
await a.page.waitForTimeout(800);
const c = (await api(A, "GET", `/rest/v1/clients?select=data&id=eq.${ola.id}`)).data[0].data;
console.log("profil po przepisaniu:", c.goal, "|", c.injuries);
if (!/bark prawy/.test(c.injuries)) problem("Anna", "kontuzje nie zostały przepisane do profilu");

// tryb sesji na telefonie: nagłówki kolumn i jednostki
const tp = await person("Anna-tel", { phone: true });
await loginPanel(tp, A);
await tp.page.goto(`${W}/panel/#sesja-klient-${ola.id}`);
await tp.page.waitForTimeout(1000);
const head = await tp.page.locator(".sm-head").innerText().catch(() => "");
console.log("nagłówki serii:", head.replace(/\n/g, " | "));
if (!/kg/i.test(head) || !/powt/i.test(head)) problem("Anna", "brak opisu kolumn w trybie sesji");
await tp.page.fill("[id^='sm-kg-']", "42,5");
await noHScroll(tp, "tryb sesji");
await tp.page.screenshot({ path: `${SHOTS}102-tryb-sesji.png` });
await close();
console.log("PROBLEMY", problems.length, "\n" + problems.join("\n"));
process.exitCode = problems.length ? 1 : 0;
