// Logowanie hasłem: pierwsze logowanie kodem z e-maila z ustawieniem hasła, potem e-mail + hasło bez kodu.
// Podopieczna (Kasia) w aplikacji, trenerka (Anna) w panelu – hasło z menu konta. Złe hasło: czytelny komunikat.
import { person, launch, close, problems, problem, SHOTS } from "../lib.mjs";
const W = "http://localhost:4173";
const K = "kasia@klient.test";
const A = "anna@studio.test";

// 1. Kasia: kod z e-maila + nowe hasło przy logowaniu
const k = await person("Kasia", { phone: true });
await k.page.goto(`${W}/`);
await k.page.waitForTimeout(500);
const pod = k.page.locator("button:has-text('Podopieczny')");
if (await pod.count()) await pod.first().click().catch(() => {});
await k.page.fill("#login-email", K);
await k.page.click("button:has-text('Wyślij kod na e-mail')");
await k.page.fill("#login-code", "123456");
await k.page.fill("#login-new-password", "silne-haslo-1");
await k.page.locator("form button:has-text('Zaloguj')").first().click();
await k.page.waitForTimeout(1800);
const inApp = (await k.page.locator(".acc-btn").count()) > 0;
console.log("Kasia po kodzie i ustawieniu hasła – w aplikacji:", inApp);
if (!inApp) problem("Kasia", "logowanie kodem z ustawieniem hasła nie wpuściło do aplikacji");

// 2. Kasia na innym telefonie: e-mail + hasło, bez kodu
const k2 = await person("Kasia-2", { phone: true });
await k2.page.goto(`${W}/`);
await k2.page.waitForTimeout(500);
if (await k2.page.locator("button:has-text('Podopieczny')").count()) await k2.page.locator("button:has-text('Podopieczny')").first().click().catch(() => {});
await k2.page.fill("#login-email", K);
await k2.page.fill("#login-password", "silne-haslo-1");
const label = await k2.page.locator("form button.btn").first().innerText();
await k2.page.locator("form button.btn").first().click();
await k2.page.waitForTimeout(1800);
const k2in = (await k2.page.locator(".acc-btn").count()) > 0;
console.log("Kasia hasłem – przycisk:", label, "| w aplikacji:", k2in);
if (!/zaloguj/i.test(label) || !k2in) problem("Kasia", "logowanie e-mailem i hasłem nie działa");
await k2.page.screenshot({ path: `${SHOTS}180-po-logowaniu-haslem.png` });

// 3. złe hasło: komunikat po polsku z podpowiedzią (osobna przeglądarka – odpowiedź 400 jest tu oczekiwana)
const raw = await (await launch()).newContext({ locale: "pl-PL" });
const bad = await raw.newPage();
await bad.goto(`${W}/`);
await bad.waitForTimeout(500);
if (await bad.locator("button:has-text('Podopieczny')").count()) await bad.locator("button:has-text('Podopieczny')").first().click().catch(() => {});
await bad.fill("#login-email", K);
await bad.fill("#login-password", "zle-haslo-xx");
await bad.locator("form button.btn").first().click();
await bad.waitForTimeout(1200);
const msg = await bad.locator(".err").innerText().catch(() => "");
console.log("złe hasło:", msg);
if (!/Nieprawidłowy e-mail albo hasło/.test(msg)) problem("Kasia", "złe hasło bez czytelnego komunikatu");
await bad.screenshot({ path: `${SHOTS}181-zle-haslo.png` });

// 4. Anna: hasło ustawione w menu konta panelu, potem logowanie hasłem
const a = await person("Anna");
await a.page.goto(`${W}/panel/`);
await a.page.fill("#login-email", A);
await a.page.click("button:has-text('Wyślij kod na e-mail')");
await a.page.fill("#login-code", "123456");
await a.page.click("form button:has-text('Zaloguj')");
await a.page.waitForTimeout(1500);
await a.page.click(".acc-card");
await a.page.click("button:has-text('Hasło do logowania')");
await a.page.fill("#pw-new", "trenerka-2026");
await a.page.fill("#pw-repeat", "trenerka-2026");
await a.page.screenshot({ path: `${SHOTS}182-haslo-panel.png` });
await a.page.click(".modal button:has-text('Zapisz hasło')");
await a.page.waitForTimeout(1000);
const a2 = await person("Anna-2");
await a2.page.goto(`${W}/panel/`);
await a2.page.fill("#login-email", A);
await a2.page.fill("#login-password", "trenerka-2026");
await a2.page.click("form button:has-text('Zaloguj')");
await a2.page.waitForTimeout(1800);
const panelIn = (await a2.page.locator(".side nav, nav.tabs").count()) > 0;
console.log("Anna hasłem w panelu:", panelIn);
if (!panelIn) problem("Anna", "hasło ustawione w panelu nie działa przy logowaniu");

await raw.close();
await close();
console.log("PROBLEMY", problems.length, "\n" + problems.join("\n"));
process.exitCode = problems.length ? 1 : 0;
