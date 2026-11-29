// Wybór powiadomień push / e-mail: podopieczna (Kasia) w aplikacji, trenerka (Anna) w panelu. Zmiana zapisuje się
// od razu na koncie (notification_prefs) i obowiązuje przy wysyłce (testy SQL: 97_powiadomienia.sql).
import { person, loginPanel, loginApp, close, problems, problem, SHOTS, API } from "../lib.mjs";
const W = "http://localhost:4173";
const svc = async (path) => (await fetch(`${API}${path}`, { headers: { authorization: "Bearer service-role-test" } })).json();

const k = await person("Kasia", { phone: true });
await loginApp(k, "kasia@klient.test");
await k.page.click(".acc-btn");
await k.page.click("#acc-notif");
await k.page.waitForTimeout(800);
const rows = await k.page.locator(".np-table tbody tr td:first-child b").allInnerTexts();
const emailOnSessions = await k.page.isChecked("#np-email-sessions");
const emailOnTrainings = await k.page.isChecked("#np-email-trainings");
console.log("Kasia – rodzaje:", rows.join(" | "), "| e-mail terminy:", emailOnSessions, "| e-mail treningi:", emailOnTrainings);
if (rows.length < 5 || !emailOnSessions || emailOnTrainings) problem("Kasia", "lista powiadomień albo ustawienia domyślne nie takie, jak trzeba");
await k.page.click("#np-email-sessions");
await k.page.click("#np-push-trainings");
await k.page.waitForTimeout(1200);
await k.page.screenshot({ path: `${SHOTS}190-powiadomienia-aplikacja.png` });
const kp = (await svc("/rest/v1/notification_prefs?select=prefs")).map((x) => x.prefs);
console.log("zapisane wybory:", JSON.stringify(kp));
if (!kp.some((p) => p.email?.sessions === false && p.push?.trainings === false)) problem("Kasia", "wybór powiadomień nie zapisał się na koncie");

const a = await person("Anna");
await loginPanel(a, "anna@studio.test");
await a.page.click(".acc-card");
await a.page.click("button:has-text('Powiadomienia: push i e-mail')");
await a.page.waitForTimeout(800);
const tRows = await a.page.locator(".modal .np-table tbody tr td:first-child b").allInnerTexts();
console.log("Anna – rodzaje:", tRows.join(" | "));
if (!tRows.some((x) => /Prośby/.test(x)) || !tRows.some((x) => /Wywiady/.test(x))) problem("Anna", "panel nie pokazuje powiadomień trenera");
await a.page.click(".modal #np-email-trainings");
await a.page.waitForTimeout(1000);
await a.page.screenshot({ path: `${SHOTS}191-powiadomienia-panel.png` });
const all = (await svc("/rest/v1/notification_prefs?select=prefs")).map((x) => x.prefs);
if (!all.some((p) => p.email?.trainings === true)) problem("Anna", "wybór powiadomień trenera nie zapisał się");

await close();
console.log("PROBLEMY", problems.length, "\n" + problems.join("\n"));
process.exitCode = problems.length ? 1 : 0;
