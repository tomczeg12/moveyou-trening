// Jedna nawigacja dla samodzielnego trenera i studia (kryteria akceptacji przebudowy nawigacji i ról).
// Stan po 16: Anna – administratorka i trenerka, Bartek – trener. Sprawdza:
//  1. jedna osoba z rolami trenera i administratora (samodzielny trener) – bez filtrów i etykiet trenerów,
//  2. kilka osób z obiema rolami, 3. administrator bez roli trenera + kilku trenerów, 4. administrator + jeden trener,
//  5. trener bez uprawnień administratora, 6. dodanie i usunięcie trenera, 7. odebranie i przywrócenie dostępu,
//  8. próba dostępu do cudzych danych, 9. dane (klienci, sesje, pakiety, plany, treningi) bez zmian.
import { person, loginPanel, close, problems, problem, api, API, SHOTS, noHScroll } from "../lib.mjs";
const W = "http://localhost:4173";
const A = "anna@studio.test";
const B = "bartek@studio.test";
const C = "cezary@studio.test";
const svc = async (method, path, body) => {
  const r = await fetch(`${API}${path}`, { method, headers: { authorization: "Bearer service-role-test", "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  return t ? JSON.parse(t) : null;
};
const counts = async () => {
  const out = {};
  for (const t of ["clients", "sessions", "packages", "programs", "workout_logs"]) out[t] = (await svc("GET", `/rest/v1/${t}?select=id`)).length;
  return out;
};
const nav = async (p) => (await p.page.locator(".side nav > a").allInnerTexts()).join("\n").toLowerCase().split("\n").map((x) => x.trim()).filter((x) => x && !/^\d+$/.test(x));
const NAV = "pulpit,kalendarz,klienci,pakiety,plany,ustawienia";
const has = async (p, sel) => (await p.page.locator(sel).count()) > 0;
const open = async (p, hash, wait = 1200) => {
  await p.page.goto(`${W}/panel/#${hash}`);
  await p.page.reload();
  await p.page.waitForTimeout(wait);
};
const before = await counts();
console.log("dane przed:", JSON.stringify(before));

// ---------- 2 / 5. studio: Anna (administratorka i trenerka) + Bartek (trener) ----------
const a = await person("Anna");
await loginPanel(a, A);
if ((await nav(a)).join(",") !== NAV) problem("Anna", `nawigacja: ${(await nav(a)).join(", ")}`);
await open(a, "klienci");
const aTrainers = new Set((await a.page.locator("td.trainer-tag").allInnerTexts()).map((x) => x.trim()));
console.log("Anna – klienci, trenerzy:", [...aTrainers].join(" | "), "| filtr:", await has(a, "#client-trainer"));
if (aTrainers.size < 2 || !(await has(a, "#client-trainer"))) problem("Anna", "administrator nie widzi klientów wszystkich trenerów z filtrem");
await a.page.locator("#client-trainer .legend-btn", { hasText: "Bartek" }).click();
await a.page.waitForTimeout(300);
const onlyB = new Set((await a.page.locator("td.trainer-tag").allInnerTexts()).map((x) => x.trim()));
if (onlyB.size !== 1 || ![...onlyB][0].startsWith("Bartek")) problem("Anna", "filtr trenera nie zawęża listy klientów");
// sortowanie: klik w nagłówek „Klient” – malejąco po drugim kliknięciu, po trzecim domyślnie (A–Z)
await a.page.locator("#client-trainer-all").click();
const names = async () => (await a.page.locator("table tbody tr td:first-child b").allInnerTexts()).map((x) => x.trim());
const base = await names();
await a.page.click("#sort-name");
const asc = await names();
await a.page.click("#sort-name");
const desc = await names();
await a.page.click("#sort-name");
const reset = await names();
const sortedPl = (xs) => [...xs].sort((x, y) => x.localeCompare(y, "pl"));
console.log("Anna – sortowanie po nazwisku:", desc.slice(0, 3).join(", "), "…");
if (asc.join() !== sortedPl(base).join() || desc.join() !== sortedPl(base).reverse().join() || reset.join() !== base.join()) problem("Anna", "sortowanie po kliknięciu nagłówka nie działa (rosnąco/malejąco/reset)");
await a.page.click("#sort-compliance");
const compl = await a.page.locator("table tbody tr td:nth-child(6)").allInnerTexts();
console.log("Anna – wykonanie (rosnąco):", compl.join(" | "));
const otherPkg = (await a.page.locator("table tbody tr", { hasText: "Bartek" }).locator("td:nth-child(7)").allInnerTexts()).filter((x) => /zostało/.test(x));
if (!otherPkg.length) problem("Anna", "administrator nie widzi salda pakietów klientów innego trenera");
// administrator widzi imiona klientów innych trenerów (pakiety, kalendarz), a nie „Klient”
await open(a, "pakiety");
const pkgNames = (await a.page.locator("main table tbody tr td:first-child").allInnerTexts()).map((x) => x.trim());
console.log("Anna – pakiety, klienci:", pkgNames.join(" | "));
if (!pkgNames.length || pkgNames.some((x) => /^Klient(\n|$| \+)|\+ Klient$/.test(x))) problem("Anna", `pakiety bez imion klientów: ${pkgNames.join(" | ")}`);
// administrator sprzedaje pakiet klientowi innego trenera (pakiet trafia do tego trenera)
await a.page.click("button:has-text('Sprzedaj pakiet')");
await a.page.waitForTimeout(400);
const bOptVal = await a.page.locator("#pkg-client option", { hasText: /Bart/ }).first().getAttribute("value");
await a.page.selectOption("#pkg-client", bOptVal);
await a.page.fill("#pkg-name", "Pakiet od administratora");
await a.page.click(".modal button.btn:has-text('Zapisz'), .modal button.btn:has-text('Sprzedaj')");
await a.page.waitForTimeout(1500);
const soldRow = (await svc("GET", "/rest/v1/packages?select=id,trainer_id,client_id,data")).find((x) => x.data.name === "Pakiet od administratora");
const bUid = (await svc("GET", "/rest/v1/clients?select=id,trainer_id")).find((x) => x.id === bOptVal)?.trainer_id;
console.log("pakiet od administratora u trenera klienta:", !!soldRow && soldRow.trainer_id === bUid);
if (!soldRow || soldRow.trainer_id !== bUid) problem("Anna", "administrator nie może sprzedać pakietu klientowi innego trenera");
if (soldRow) await svc("DELETE", `/rest/v1/packages?id=eq.${soldRow.id}`);
await open(a, "kalendarz");
const chips = await a.page.locator(".trainer-filter .legend-btn").count();
console.log("Anna – kalendarz, filtr trenerów:", chips);
if (chips < 2) problem("Anna", "kalendarz bez filtra trenerów");
await a.page.screenshot({ path: `${SHOTS}170-kalendarz-studio.png`, fullPage: true });
const tabsA = (await a.page.goto(`${W}/panel/#ustawienia`), await a.page.waitForTimeout(800), await a.page.locator(".side .nav-sub a").allInnerTexts()).map((x) => x.replace(/\d+/, "").trim().toLowerCase());
console.log("Anna – ustawienia (menu boczne):", tabsA.join(", "));
if (tabsA.join(",") !== "organizacja,zespół,biblioteka ćwiczeń,zgłoszenia") problem("Anna", `podstrony ustawień w menu: ${tabsA.join(", ")}`);
if (await has(a, ".settings-tabs")) problem("Anna", "na komputerze nad ustawieniami nadal jest osobny pasek zakładek");
await a.page.screenshot({ path: `${SHOTS}173-ustawienia-menu.png` });

const b = await person("Bartek");
await loginPanel(b, B);
if ((await nav(b)).join(",") !== NAV) problem("Bartek", `nawigacja trenera: ${(await nav(b)).join(", ")}`);
await open(b, "klienci");
if ((await has(b, "#client-trainer")) || (await has(b, "td.trainer-tag"))) problem("Bartek", "trener widzi filtr albo kolumnę trenerów");
await open(b, "kalendarz");
if (await has(b, ".trainer-filter")) problem("Bartek", "trener widzi filtr trenerów w kalendarzu");
await b.page.goto(`${W}/panel/#ustawienia`);
await b.page.waitForTimeout(800);
const tabsB = (await b.page.locator(".side .nav-sub a").allInnerTexts()).map((x) => x.trim().toLowerCase());
const libB = await b.page.locator("main h1", { hasText: "Biblioteka ćwiczeń" }).count();
if (tabsB.length || !libB) problem("Bartek", `trener widzi podstrony administratora (${tabsB.join(", ")}) albo nie widzi biblioteki ćwiczeń`);
// 8. cudze dane
const aId = (await svc("GET", "/rest/v1/clients?select=trainer_id")).find(() => true);
const bClients = (await api(B, "GET", "/rest/v1/clients?select=trainer_id")).data;
const bSessions = (await api(B, "GET", "/rest/v1/sessions?select=trainer_id")).data;
const st = await api(B, "POST", "/rest/v1/rpc/studio_clients", {});
const sp = await api(B, "POST", "/rest/v1/rpc/studio_people", {});
console.log("Bartek: klienci trenerów", new Set(bClients.map((x) => x.trainer_id)).size, "| sesje trenerów", new Set(bSessions.map((x) => x.trainer_id)).size, "| studio_clients", st.status, "| studio_people", sp.status);
if (new Set(bClients.map((x) => x.trainer_id)).size > 1 || new Set(bSessions.map((x) => x.trainer_id)).size > 1 || st.status < 400 || sp.status < 400) problem("Bartek", "trener ma dostęp do danych innych trenerów");
void aId;
await open(b, `klient-${(await api(A, "GET", "/rest/v1/clients?select=id")).data[0].id}`);
if (!/Nie ma takiego klienta|nie znaleziono|Brak/i.test(await b.page.locator("main").innerText())) problem("Bartek", "trener otwiera profil klienta innego trenera");

// ---------- 2. kilka osób z obiema rolami: Bartek też administratorem ----------
await svc("PATCH", `/rest/v1/trainers?email=eq.${B}`, { is_admin: true });
await open(b, "klienci", 1800);
const bAdmin = await has(b, "#client-trainer");
console.log("Bartek-administrator: filtr trenerów:", bAdmin);
if (!bAdmin) problem("Bartek", "drugi administrator-trener nie widzi klientów studia z filtrem");
await svc("PATCH", `/rest/v1/trainers?email=eq.${B}`, { is_admin: false });

// ---------- 6 / 3. nowy trener (Cezary) i administrator bez roli trenera ----------
await open(a, "ustawienia-zespol", 1000);
await a.page.fill("#trainer-email", C);
await a.page.fill("#trainer-name", "Cezary Trener");
await a.page.click("button:has-text('Dodaj')");
await a.page.waitForTimeout(1200);
// nowy trener loguje się pierwszy raz (dopiero wtedy ma konto i jest „dostępnym trenerem”)
const cz = await person("Cezary");
await loginPanel(cz, C);
await open(a, "ustawienia-zespol", 1000);
await a.page.click(`[id="role-trainer-${A}"]`); // Anna: tylko administratorka
await a.page.waitForTimeout(1500);
await open(a, "klienci", 1800);
console.log("Anna bez roli trenera – nawigacja:", (await nav(a)).join(", "), "| filtr:", await has(a, "#client-trainer"), "| kolumna:", await has(a, "td.trainer-tag"));
if ((await nav(a)).join(",") !== NAV) problem("Anna", "administrator bez roli trenera ma inną nawigację");
if (!(await has(a, "#client-trainer")) || !(await has(a, "td.trainer-tag"))) problem("Anna", "administrator bez roli trenera przy kilku trenerach: brak filtra albo kolumny trenera");
const trainerOpts = await a.page.locator("#client-trainer .legend-btn").allInnerTexts();
if (trainerOpts.some((x) => /Anna/.test(x))) problem("Anna", "administrator bez roli trenera na liście trenerów");
// + Podopieczny: przypisanie trenerowi
await a.page.click("button:has-text('+ Podopieczny')");
await a.page.waitForTimeout(400);
const cOpt = await a.page.locator("#add-trainer option", { hasText: "Cezary" }).getAttribute("value");
await a.page.selectOption("#add-trainer", cOpt);
await a.page.fill("#add-name", "Klient Cezarego");
await a.page.click(".modal button.btn:has-text('Dodaj')");
await a.page.waitForTimeout(1500);
const czClients = (await api(C, "GET", "/rest/v1/clients?select=data")).data.map((x) => x.data.name);
console.log("Cezary – klienci:", czClients.join(", "));
if (!czClients.includes("Klient Cezarego")) problem("Anna", "klient dodany przez administratora nie trafił do wybranego trenera");
// administrator archiwizuje i usuwa klienta innego trenera (RODO)
const czId = (await api(C, "GET", "/rest/v1/clients?select=id,data")).data.find((x) => x.data.name === "Klient Cezarego")?.id;
await open(a, `klient-${czId}`, 1500);
await a.page.click("button:has-text('Przenieś do archiwum')");
await a.page.click("button:has-text('Tak, archiwizuj')");
await a.page.waitForTimeout(1500);
const archivedNow = (await svc("GET", `/rest/v1/clients?select=data&id=eq.${czId}`))[0]?.data?.status;
await a.page.click("button:has-text('Usuń na stałe')");
await a.page.click("button:has-text('Usuń klienta i wszystkie jego dane')");
await a.page.waitForTimeout(2000);
const goneNow = (await svc("GET", `/rest/v1/clients?select=id&id=eq.${czId}`)).length === 0;
console.log("administrator – klient Cezarego:", archivedNow, "→ usunięty:", goneNow, "| widok:", a.page.url().split("#")[1]);
if (archivedNow !== "archived" || !goneNow) problem("Anna", "administrator nie może zarchiwizować i usunąć klienta innego trenera");
await open(a, "pulpit", 1200);
if (!(await has(a, ".studio-summary"))) problem("Anna", "pulpit administratora bez wyników studia");

// ---------- 4. administrator + jeden trener: usunięcie Cezarego ----------
await open(a, "ustawienia-zespol", 1000);
const czRow = a.page.locator(".trainer-list li", { hasText: C });
await czRow.locator("button:has-text('Odbierz dostęp')").click();
await czRow.locator("button:has-text('Na pewno?')").click();
await a.page.waitForTimeout(1500);
await open(a, "klienci", 1800);
console.log("administrator + 1 trener: filtr", await has(a, "#client-trainer"), "| kolumna", await has(a, "td.trainer-tag"));
if ((await has(a, "#client-trainer")) || !(await has(a, "td.trainer-tag"))) problem("Anna", "administrator + jeden trener: filtr zbędny, etykieta trenera potrzebna");
await open(a, "ustawienia-zespol", 1000);
await a.page.click(`[id="role-trainer-${A}"]`); // Anna znowu trenerka
await a.page.waitForTimeout(1500);

// ---------- 7 / 1. odebranie dostępu Bartkowi → Anna samodzielną trenerką; potem przywrócenie ----------
const bBefore = (await svc("GET", `/rest/v1/clients?select=id,trainer_id`)).length;
const bRow = a.page.locator(".trainer-list li", { hasText: B });
await bRow.locator("button:has-text('Odbierz dostęp')").click();
await bRow.locator("button:has-text('Na pewno?')").click();
await a.page.waitForTimeout(1500);
await open(a, "klienci", 1800);
const soloClients = await has(a, "#client-trainer");
const soloCol = await has(a, "td.trainer-tag");
await open(a, "kalendarz", 1500);
const soloChips = await has(a, ".trainer-filter");
await open(a, "ustawienia", 1000);
const soloTabs = (await a.page.locator(".side .nav-sub a").allInnerTexts()).map((x) => x.replace(/\d+/, "").trim().toLowerCase());
console.log("samodzielna trenerka: filtr", soloClients, "| kolumna", soloCol, "| kalendarz-filtr", soloChips, "| ustawienia:", soloTabs.join(", "));
if (soloClients || soloCol || soloChips) problem("Anna", "samodzielny trener widzi filtry albo etykiety trenerów");
if (soloTabs[0] !== "cennik i zasady") problem("Anna", "samodzielny trener: ustawienia mówią o organizacji zamiast o cenniku i zasadach");
const solo = await person("Anna-tel", { phone: true });
await loginPanel(solo, A);
for (const sec of ["pulpit", "kalendarz", "klienci", "pakiety", "plany", "ustawienia", "ustawienia-cwiczenia"]) {
  await solo.page.goto(`${W}/panel/#${sec}`);
  await solo.page.waitForTimeout(700);
  await noHScroll(solo, sec);
}
await solo.page.screenshot({ path: `${SHOTS}171-samodzielny-trener.png` });
const bp = await person("Bartek-bez-dostępu");
await loginPanel(bp, B).catch(() => undefined);
await bp.page.waitForTimeout(800);
const noAccess = /nie ma dostępu/i.test(await bp.page.locator("body").innerText());
console.log("Bartek po odebraniu dostępu:", noAccess ? "brak dostępu" : "MA DOSTĘP");
if (!noAccess) problem("Bartek", "po odebraniu dostępu nadal wchodzi do panelu");
// przywrócenie
await open(a, "ustawienia-zespol", 1000);
await a.page.fill("#trainer-email", B);
await a.page.fill("#trainer-name", "Bartek Trener");
await a.page.click("button:has-text('Dodaj')");
await a.page.waitForTimeout(1200);
const bBack = (await api(B, "GET", "/rest/v1/clients?select=id")).data.length;
console.log("Bartek po przywróceniu: klienci", bBack);
if (!bBack) problem("Bartek", "po przywróceniu dostępu trener nie widzi swoich klientów");
void bBefore;

// ---------- edycja osoby z zespołu: dane kontaktowe, nowy adres logowania, wylogowanie wszędzie ----------
const B2 = "bartek.nowy@studio.test";
const bClientsBefore = (await api(B, "GET", "/rest/v1/clients?select=id")).data.length;
await open(a, "ustawienia-zespol", 1000);
await a.page.locator(".trainer-list li", { hasText: B }).locator("button:has-text('Edytuj')").click();
await a.page.fill("#member-name", "Bartłomiej Trener");
await a.page.fill("#member-phone", "600 700 800");
await a.page.fill("#member-email", B2);
await a.page.screenshot({ path: `${SHOTS}172-edycja-osoby.png` });
await a.page.click(".modal button.btn:has-text('Zapisz')");
await a.page.waitForTimeout(1200);
const rowText = (await a.page.locator(".trainer-list li", { hasText: B2 }).innerText().catch(() => "")).replace(/\n/g, " / ");
console.log("po edycji:", rowText);
if (!/Bartłomiej Trener/.test(rowText) || !/600 700 800/.test(rowText)) problem("Anna", "edycja osoby nie zapisała danych");
const b2Clients = (await api(B2, "GET", "/rest/v1/clients?select=id")).data.length;
console.log("Bartek nowym adresem: klienci", b2Clients, "(wcześniej", bClientsBefore + ")");
if (b2Clients !== bClientsBefore) problem("Bartek", "po zmianie adresu logowania trener nie ma swoich klientów");
await svc("POST", "/rest/v1/push_subscriptions", { endpoint: "https://push.test/bartek", user_id: (await api(B2, "GET", "/auth/v1/user")).data?.id, p256dh: "x", auth: "y" });
await a.page.locator(".trainer-list li", { hasText: B2 }).locator("button:has-text('Edytuj')").click();
await a.page.click("button:has-text('Wyloguj ze wszystkich urządzeń')");
await a.page.click("button:has-text('Tak, wyloguj wszędzie')");
await a.page.waitForTimeout(1000);
const subs = await svc("GET", "/rest/v1/push_subscriptions?select=endpoint&endpoint=eq.https://push.test/bartek");
console.log("wylogowanie wszędzie: powiadomienia na urządzeniach Bartka:", subs.length);
if (subs.length) problem("Anna", "wylogowanie wszędzie nie odłączyło urządzeń");
// przywrócenie adresu
await open(a, "ustawienia-zespol", 1000);
await a.page.locator(".trainer-list li", { hasText: B2 }).locator("button:has-text('Edytuj')").click();
await a.page.fill("#member-email", B);
await a.page.click(".modal button.btn:has-text('Zapisz')");
await a.page.waitForTimeout(1000);

// ---------- 9. dane bez zmian (klient Cezarego dodany i usunięty przez administratora) ----------
const after = await counts();
console.log("dane po:", JSON.stringify(after));
for (const t of Object.keys(before)) {
  const exp = before[t];
  if (after[t] !== exp) problem("dane", `${t}: było ${before[t]}, jest ${after[t]} (oczekiwano ${exp})`);
}
await close();
console.log("PROBLEMY", problems.length, "\n" + problems.join("\n"));
process.exitCode = problems.length ? 1 : 0;
