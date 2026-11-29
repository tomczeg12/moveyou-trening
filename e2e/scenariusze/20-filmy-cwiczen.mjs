// Filmy ćwiczeń: trenerka wgrywa 5-sekundową pętlę ruchu w bibliotece ćwiczeń, podopieczna widzi ją przy ćwiczeniu
// podczas treningu (pętla bez dźwięku, z pamięci telefonu); za długi film jest odrzucany.
import { fileURLToPath } from "node:url";
import { person, loginPanel, loginApp, close, problems, problem, api, SHOTS } from "../lib.mjs";
const W = "http://localhost:4173";
const A = "anna@studio.test";
const CLIP = fileURLToPath(new URL("../pliki/ruch-5s.webm", import.meta.url));

// ćwiczenie z pierwszej pozycji planu Kasi
const kasia = (await api(A, "GET", "/rest/v1/clients?select=id,data")).data.find((c) => c.data.name.startsWith("Kasia"));
const prog = (await api(A, "GET", `/rest/v1/programs?select=data&client_id=eq.${kasia.id}`)).data[0].data;
const exId = prog.trainings[0].items[0].exerciseId;
const exName = (await api(A, "GET", `/rest/v1/exercises?select=data&id=eq.${encodeURIComponent(exId)}`)).data[0]?.data.name;
console.log("ćwiczenie:", exName);

const a = await person("Anna");
await loginPanel(a, A);
await a.page.goto(`${W}/panel/#ustawienia-cwiczenia`);
await a.page.waitForTimeout(1200);
await a.page.fill("input[type=search], #ex-search, input[placeholder*='Szukaj']", exName.slice(0, 12)).catch(() => undefined);
await a.page.waitForTimeout(400);
await a.page.locator("tr.clickable", { hasText: exName }).first().click();
await a.page.waitForTimeout(500);
if (!(await a.page.locator("#exf-clip").count())) problem("Anna", "formularz ćwiczenia bez wgrywania filmu");
await a.page.setInputFiles("#exf-clip", CLIP);
await a.page.waitForTimeout(2500);
const preview = await a.page.locator(".modal .clip video").count();
await a.page.screenshot({ path: `${SHOTS}200-film-w-panelu.png` });
await a.page.click(".modal button.btn:has-text('Zapisz')");
await a.page.waitForTimeout(1200);
const saved = (await api(A, "GET", `/rest/v1/exercises?select=data&id=eq.${encodeURIComponent(exId)}`)).data[0]?.data.clipUrl;
console.log("podgląd w panelu:", preview, "| zapisany adres:", saved);
if (!preview || !/\/storage\/v1\/object\/public\/filmy\//.test(saved ?? "")) problem("Anna", "film nie został wgrany albo zapisany w ćwiczeniu");
const pill = await a.page.locator("tr.clickable", { hasText: exName }).first().locator(".pill", { hasText: "ruch" }).count();
if (!pill) problem("Anna", "biblioteka nie oznacza ćwiczenia z filmem");

const k = await person("Kasia", { phone: true });
await loginApp(k, "kasia@klient.test");
for (const t of ["Nie teraz", "OK, widzę"]) {
  const l = k.page.locator(`button:has-text('${t}')`);
  if (await l.count()) await l.first().click().catch(() => {});
}
const active = k.page.locator(".extitle");
if (!(await active.count())) {
  await k.page.click("text=/Zaczynamy trening|Kontynuuj trening|Wróć do treningu/i").catch(() => undefined);
  await k.page.waitForTimeout(800);
}
await k.page.waitForTimeout(1500);
const v = k.page.locator(".clip-workout video");
const info = (await v.count()) ? await v.evaluate((el) => ({ loop: el.loop, muted: el.muted, blob: el.src.startsWith("blob:"), ready: el.readyState })) : null;
console.log("film w aplikacji:", JSON.stringify(info));
if (!info || !info.loop || !info.muted || info.ready < 2) problem("Kasia", "film ruchu nie odtwarza się przy ćwiczeniu (pętla bez dźwięku)");
await k.page.screenshot({ path: `${SHOTS}201-film-w-aplikacji.png` });
if (info) {
  await k.page.click(".clip-workout");
  await k.page.waitForTimeout(300);
  if (!(await k.page.locator(".clip-full video").count())) problem("Kasia", "stuknięcie nie powiększa filmu");
  await k.page.click(".clip-full");
}

await close();
console.log("PROBLEMY", problems.length, "\n" + problems.join("\n"));
process.exitCode = problems.length ? 1 : 0;
