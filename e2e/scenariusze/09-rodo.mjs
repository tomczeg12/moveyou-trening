// RODO: zgoda przy pierwszym wejściu, widoczna u trenera; usunięcie konta przez klienta i danych przez trenera.
import { person, loginPanel, loginApp, acceptConsent, close, problems, problem, SHOTS, api } from "../lib.mjs";
const W = "http://localhost:4173";

// nowy klient Anny bez zgody
const anna = "anna@studio.test";
const cid = "e2e-rodo-klient";
await api(anna, "POST", "/rest/v1/clients", { id: cid, client_id: cid, data: { id: cid, name: "Rafał Rodo", email: "rafal@klient.test", phone: "", goal: "", injuries: "kolano", notes: "", status: "active", createdAt: Date.now() } });

const r = await person("Rafał", { phone: true });
await loginApp(r, "rafal@klient.test", { consent: false });
const shown = await r.page.locator("#consent-health").count();
await r.page.screenshot({ path: `${SHOTS}90-zgoda.png`, fullPage: true });
if (!shown) problem("Rafał", "brak ekranu zgody przy pierwszym wejściu");
const btn = r.page.locator("button:has-text('Akceptuję')");
if (!(await btn.isDisabled())) problem("Rafał", "można przejść bez zaznaczenia zgód");
await acceptConsent(r);
if (await r.page.locator("#consent-health").count()) problem("Rafał", "ekran zgody nie zniknął po akceptacji");
await r.page.reload();
await r.page.waitForTimeout(1500);
if (await r.page.locator("#consent-health").count()) problem("Rafał", "zgoda nie została zapamiętana");

const c = await api(anna, "POST", "/rest/v1/rpc/client_consents", {});
console.log("zgody u Anny:", JSON.stringify(c.data));
if (!c.data.some((x) => x.client_id === cid)) problem("Anna", "trener nie widzi zgody klienta");
const b = await api("bartek@studio.test", "POST", "/rest/v1/rpc/client_consents", {});
if (b.data.some((x) => x.client_id === cid)) problem("RLS", "inny trener widzi zgodę klienta Anny");

// klient usuwa konto
await r.page.click(".acc-btn");
await r.page.click("button.acc-del");
await r.page.locator(".acc-out button.danger").click();
await r.page.waitForTimeout(2000);
const login = await r.page.locator("#login-email").count();
console.log("po usunięciu konta ekran logowania:", !!login);
if (!login) problem("Rafał", "po usunięciu konta nie wraca ekran logowania");

// trener widzi prośbę i usuwa dane na stałe
const a = await person("Anna");
await loginPanel(a, anna);
const pulpit = await a.page.locator("main").innerText();
if (!/usunął konto/i.test(pulpit)) problem("Anna", "brak prośby o usunięcie danych na pulpicie");
await a.page.goto(`${W}/panel/#klient-${cid}`);
await a.page.waitForTimeout(800);
await a.page.click("button:has-text('Przenieś do archiwum')");
await a.page.click("button:has-text('Tak, archiwizuj')");
await a.page.waitForTimeout(800);
await a.page.goto(`${W}/panel/#klient-${cid}`);
await a.page.waitForTimeout(800);
await a.page.click("button:has-text('Usuń na stałe')");
await a.page.click("button:has-text('Usuń klienta i wszystkie jego dane')");
await a.page.waitForTimeout(1200);
const left = await api(anna, "GET", `/rest/v1/clients?select=id&id=eq.${cid}`);
console.log("klient po usunięciu:", left.data.length);
if (left.data.length) problem("Anna", "klient nie został usunięty");

// zgoda pary: Kasia (klient z pakietem) – usunięcie klienta z pary czyści partnerIds
await close();
console.log("PROBLEMY", problems.length, "\n" + problems.join("\n"));
process.exitCode = problems.length ? 1 : 0;
