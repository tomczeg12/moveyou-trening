// Role w studiu: właściciel zostaje samym administratorem (bez roli trenera), widzi klientów i treningi wszystkich
// trenerów (tylko odczyt) w tej samej nawigacji co trener; trener nadal widzi tylko swoich.
// Właściciel przekazuje uprawnienia Annie i usuwa się z zespołu.
import { person, loginPanel, close, problems, problem, api, SHOTS } from "../lib.mjs";
const W = "http://localhost:4173";
const OWNER = "wlasciciel@studio.test";
const A = "anna@studio.test";
const nav = async (p) => (await p.page.locator(".side nav > a").allInnerTexts()).join(" | ").replace(/\n/g, " | ");

// 1. właściciel odznacza u siebie rolę trenera
const o = await person("Właściciel");
await loginPanel(o, OWNER);
await o.page.goto(`${W}/panel/#ustawienia-zespol`);
await o.page.waitForTimeout(800);
const before = await nav(o);
await o.page.click(`[id="role-trainer-${OWNER}"]`);
await o.page.waitForTimeout(1500);
await o.page.reload();
await o.page.waitForTimeout(1500);
const after = await nav(o);
console.log("menu przed:", before, "\nmenu po:", after);
const items = after.toLowerCase().split(" | ").map((x) => x.trim()).filter((x) => x && !/^\d+$/.test(x));
if (items.join(",") !== "pulpit,kalendarz,klienci,pakiety,plany,ustawienia") problem("Właściciel", `menu inne niż jedna wspólna nawigacja: ${items.join(", ")}`);
const me = await api(OWNER, "POST", "/rest/v1/rpc/is_trainer", {});
if (me.data !== false) problem("Właściciel", "baza nadal traktuje go jak trenera");

// 2. klienci studia: wszyscy trenerzy, szczegóły z treningami
await o.page.goto(`${W}/panel/#klienci`);
await o.page.waitForTimeout(1500);
const trainersCol = new Set((await o.page.locator("td.trainer-tag").allInnerTexts()).map((x) => x.trim()));
console.log("trenerzy na liście klientów:", [...trainersCol].join(" | "));
if (trainersCol.size < 2) problem("Właściciel", "nie widać klientów wszystkich trenerów");
await o.page.screenshot({ path: `${SHOTS}150-klienci-studia.png`, fullPage: true });
await o.page.locator("tr.clickable", { hasText: "Ola" }).first().click();
await o.page.waitForTimeout(1200);
const detail = await o.page.locator("main").innerText();
console.log("szczegóły:", detail.slice(0, 300).replace(/\n/g, " / "));
if (!/Trener: Anna/i.test(detail) || !/Treningi \([1-9]/i.test(detail)) problem("Właściciel", "szczegóły klienta bez trenera albo treningów");
if (/Ćwiczenie\s/.test(await o.page.locator(".studio-sets").first().innerText().catch(() => ""))) problem("Właściciel", "nazwy ćwiczeń w treningu nieznane");
await o.page.screenshot({ path: `${SHOTS}151-klient-studia.png`, fullPage: true });

// 3. trener nie widzi klientów innych trenerów
const st = await api(A, "POST", "/rest/v1/rpc/studio_clients", {});
console.log("Anna studio_clients:", st.status);
if (st.status < 400) problem("Anna", "trener widzi klientów całego studia");
const mineA = (await api(A, "GET", "/rest/v1/clients?select=trainer_id")).data;
if (new Set(mineA.map((x) => x.trainer_id)).size !== 1) problem("Anna", "trener widzi cudzych klientów");

// 4. przekazanie uprawnień: Anna administratorem, właściciel usuwa się z zespołu
await o.page.goto(`${W}/panel/#ustawienia-zespol`);
await o.page.waitForTimeout(800);
if (!(await o.page.locator(`[id="role-admin-${OWNER}"]`).isDisabled())) problem("Właściciel", "jedyny administrator może odebrać sobie uprawnienia");
await o.page.click(`[id="role-admin-${A}"]`);
await o.page.waitForTimeout(1200);
const row = o.page.locator(".trainer-list li", { hasText: OWNER });
await row.locator("button:has-text('Usuń mnie z zespołu')").click();
await row.locator("button:has-text('Na pewno?')").click();
await o.page.waitForTimeout(2000);
const gone = await o.page.locator("body").innerText();
console.log("właściciel po usunięciu się:", gone.slice(0, 120).replace(/\n/g, " / "));
const list = (await api(A, "POST", "/rest/v1/rpc/list_trainers", {})).data;
console.log("zespół:", list.map((t) => `${t.email}${t.is_admin ? " (admin)" : ""}${t.is_trainer ? " (trener)" : ""}`).join(", "));
if (list.some((t) => t.email === OWNER) || !list.some((t) => t.email === A && t.is_admin && t.is_trainer)) problem("Właściciel", "przekazanie uprawnień nie zadziałało");
const an = await person("Anna");
await loginPanel(an, A);
const annaNav = await nav(an);
console.log("menu Anny:", annaNav);
if (!/Pulpit/i.test(annaNav) || !/Ustawienia/i.test(annaNav) || /studia/i.test(annaNav)) problem("Anna", "trener z rolą administratora: jedna nawigacja (bez osobnych stron studia)");
await close();
console.log("PROBLEMY", problems.length, "\n" + problems.join("\n"));
process.exitCode = problems.length ? 1 : 0;
