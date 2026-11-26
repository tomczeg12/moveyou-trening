// Kalendarz Google: trener podpina link z sesjami i swój kalendarz Google (udawany przez testowe API),
// widzi prywatne wydarzenia w kalendarzu panelu (komputer i telefon), klient nie może prosić o te godziny
// i ma własny link tylko ze swoimi sesjami. Błędny adres Google kończy się czytelnym komunikatem.
import { person, loginPanel, loginApp, close, problems, problem, api, SHOTS, API } from "../lib.mjs";
const W = "http://localhost:4173";
const A = "anna@studio.test";
const GOOGLE = "https://calendar.google.com/calendar/ical/anna.trenerka%40gmail.com/private-0f3c9a1b2d/basic.ics";
const ZLY = "https://calendar.google.com/calendar/ical/zly/private-xxx/basic.ics";

const pad = (n) => String(n).padStart(2, "0");
const dayAt = (n) => {
  const d = new Date(Date.now() + n * 864e5);
  while (d.getDay() === 0) d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const d2 = dayAt(2);
const clients = (await api(A, "GET", "/rest/v1/clients?select=id,data")).data;
const kasia = clients.find((c) => c.data.name.startsWith("Kasia")).id;
const other = clients.find((c) => !c.data.name.startsWith("Kasia"));
// sesje: Kasi (w linku Kasi) i innej osoby (tylko w linku trenera)
await api(A, "POST", "/rest/v1/sessions", { id: "g-kasia", client_id: kasia, data: { id: "g-kasia", clientId: kasia, start: `${dayAt(4)}T08:00`, durationMin: 60, kind: "1:1", status: "confirmed", note: "", createdBy: "trainer", updatedAt: Date.now() } }, "resolution=merge-duplicates");
await api(A, "POST", "/rest/v1/sessions", { id: "g-inny", client_id: other.id, data: { id: "g-inny", clientId: other.id, start: `${dayAt(4)}T09:00`, durationMin: 60, kind: "1:1", status: "confirmed", note: "", createdBy: "trainer", updatedAt: Date.now() } }, "resolution=merge-duplicates");
// klienci mogą prosić o terminy (do sprawdzenia blokady)
const set = (await api(A, "GET", "/rest/v1/trainer_settings?select=data")).data[0]?.data;
await api(A, "POST", "/rest/v1/trainer_settings", { id: "availability", data: { ...(set ?? { slotMin: 60, minNoticeHours: 12, bookingDays: 14, cancelHours: 24, days: {} }), selfBooking: true, days: { 1: ["07:00", "21:00"], 2: ["07:00", "21:00"], 3: ["07:00", "21:00"], 4: ["07:00", "21:00"], 5: ["07:00", "21:00"], 6: ["08:00", "14:00"] } } }, "resolution=merge-duplicates");

// ---------- trener: komputer ----------
const t = await person("Anna");
await loginPanel(t, A);
await t.page.goto(`${W}/panel/#kalendarz`);
await t.page.waitForTimeout(600);
await t.page.click(".page-head button:has-text('Google')");
await t.page.waitForSelector("#gsync-link", { timeout: 5000 });
// powtórne uruchomienie: kalendarz już podłączony
if (await t.page.locator(".modal button:has-text('Odłącz')").count()) {
  await t.page.click(".modal button:has-text('Odłącz')");
  await t.page.click("button:has-text('Odłącz kalendarz Google')");
  await t.page.waitForTimeout(600);
}
const link = await t.page.inputValue("#gsync-link");
console.log("link trenera:", link.replace(/t=\w{8}\w+/, "t=…"));
const feed = await (await fetch(link)).text();
if (!feed.startsWith("BEGIN:VCALENDAR") || !feed.includes("SUMMARY:Kasia") || !feed.includes(`SUMMARY:${other.data.name.split(" ")[0]}`)) problem("Anna", "link trenera nie zawiera sesji z imionami klientów");
const add = await t.page.getAttribute("a:has-text('Dodaj do Google Calendar')", "href");
// w Supabase link jest https → webcal://; lokalnie testowe API działa na http
const cid = decodeURIComponent(add?.split("cid=")[1] ?? "");
if (!add?.startsWith("https://calendar.google.com/calendar/render?cid=") || cid.replace(/^webcal:/, "http:") !== link.replace(/^https:/, "http:")) problem("Anna", `zły link „Dodaj do Google Calendar”: ${add}`);

// błędny adres → komunikat, potem dobry
await t.page.fill("#gsync-url", ZLY);
await t.page.click("button:has-text('Połącz z Google')");
await t.page.waitForTimeout(1500);
const bad = await t.page.locator(".modal [role=alert]").innerText().catch(() => "");
console.log("zły adres:", bad);
if (!/Google nie udostępnia/.test(bad)) problem("Anna", "brak czytelnego błędu przy złym adresie kalendarza");
await t.page.click("button:has-text('Odłącz')");
await t.page.click("button:has-text('Odłącz kalendarz Google')");
await t.page.waitForTimeout(600);
// obcy adres (nie Google/iCloud/Outlook) odrzuca baza: supabase/tests/98_kalendarz.sql
await t.page.fill("#gsync-url", GOOGLE);
await t.page.click("button:has-text('Połącz z Google')");
await t.page.waitForSelector(".gsync-ok", { timeout: 8000 }).catch(() => undefined);
const ok = await t.page.locator(".gsync-ok").innerText().catch(() => "");
const status = await t.page.locator(".gsync-status").innerText().catch(() => "");
console.log("połączenie:", ok, "|", status.replace(/\n/g, " / "));
if (!/Pobrano [5-9] wydarze/.test(ok)) problem("Anna", "nie pobrano wydarzeń z kalendarza Google");
if (status.includes("private-0f3c9a1b2d")) problem("Anna", "tajny adres Google widoczny w całości");
await t.page.screenshot({ path: `${SHOTS}130-google-okno.png` });
await t.page.click(".modal-head .icon-btn");
await t.page.waitForTimeout(500);

// wydarzenia w kalendarzu tygodnia (bieżący albo następny tydzień)
let ext = t.page.locator(".cal-ext", { hasText: "Basen" });
if (!(await ext.count())) {
  await t.page.click("button[aria-label='Następny tydzień']");
  await t.page.waitForTimeout(500);
  ext = t.page.locator(".cal-ext", { hasText: "Basen" });
}
const extInfo = await ext.first().evaluate((el) => ({ text: el.innerText, h: el.getBoundingClientRect().height })).catch(() => null);
console.log("kalendarz (komputer):", JSON.stringify(extInfo), "| całodniowe:", await t.page.locator(".cal-ext-day").allInnerTexts());
if (!extInfo || !/12:00/.test(extInfo.text) || extInfo.h < 55) problem("Anna", "w kalendarzu tygodnia nie widać wydarzenia z Google 12:00–13:30");
if (!(await t.page.locator(".cal-ext-day", { hasText: "Urlop" }).count()) && !(await t.page.locator("button[aria-label='Następny tydzień']").count())) problem("Anna", "brak urlopu (całodniowe) w kalendarzu");
await t.page.screenshot({ path: `${SHOTS}131-google-tydzien.png` });
// sesja w zajętym czasie: ostrzeżenie w oknie sesji
await t.page.goto(`${W}/panel/#kalendarz`);
await t.page.waitForTimeout(400);
await t.page.click("button:has-text('Dodaj sesję')");
await t.page.waitForTimeout(300);
await t.page.fill("#ses-date", d2).catch(() => undefined);
await t.page.fill("#ses-time", "12:30").catch(() => undefined);
await t.page.waitForTimeout(200);
const warn = await t.page.locator(".modal .notice.warn").innerText().catch(() => "");
console.log("ostrzeżenie w oknie sesji:", warn);
if (!/Basen/.test(warn)) problem("Anna", "okno sesji nie ostrzega o wydarzeniu z Google");

// ---------- trener: telefon ----------
const tp = await person("Anna-tel", { phone: true });
await loginPanel(tp, A);
await tp.page.goto(`${W}/panel/#kalendarz`);
await tp.page.waitForTimeout(700);
let ag = tp.page.locator(".agenda-ext", { hasText: "Basen" });
if (!(await ag.count())) {
  await tp.page.click("button[aria-label='Następny tydzień']");
  await tp.page.waitForTimeout(500);
  ag = tp.page.locator(".agenda-ext", { hasText: "Basen" });
}
const agText = (await ag.first().innerText().catch(() => "")).replace(/\n/g, " ");
console.log("lista dni (telefon):", agText);
if (!/12:00.*Basen.*do 13:30/.test(agText)) problem("Anna-tel", "na liście dni nie widać wydarzenia z Google");
await ag.first().screenshot({ path: `${SHOTS}132-google-lista.png` }).catch(() => undefined);

// ---------- klient ----------
const busy = (await api("kasia@klient.test", "POST", "/rest/v1/rpc/trainer_busy", {})).data;
if (!busy.some((b) => b.start === `${d2}T12:00` && b.duration_min === 90)) problem("Kasia", "godziny z Google nie są zajęte w aplikacji");
const visible = await api("kasia@klient.test", "GET", "/rest/v1/external_busy?select=title");
if ((visible.data ?? []).length) problem("Kasia", "klient widzi tytuły wydarzeń trenera");
const req = await api("kasia@klient.test", "POST", "/rest/v1/rpc/request_session", { p_id: "g-prosba", p_start: `${d2}T12:30`, p_duration: 60, p_note: "" });
console.log("prośba w czasie basenu:", req.status, req.data?.message);
if (req.status < 400 || !/zajęty/.test(req.data?.message ?? "")) problem("Kasia", "prośba o termin zajęty w Google przeszła");

const k = await person("Kasia", { phone: true });
await loginApp(k, "kasia@klient.test");
await k.page.click(".acc-btn");
await k.page.click("button.acc-row:has-text('w moim kalendarzu')");
await k.page.waitForSelector("#cal-link", { timeout: 5000 });
const klink = await k.page.inputValue("#cal-link");
const kfeed = await (await fetch(klink)).text();
const titles = [...kfeed.matchAll(/^SUMMARY:(.*)$/gm)].map((m) => m[1]);
console.log("link Kasi:", titles.length, "sesji |", [...new Set(titles)].join(", "));
if (!titles.length || !titles.every((x) => x.startsWith("Trening") || x.startsWith("Konsultacja"))) problem("Kasia", "link klienta zawiera cudze dane albo nie ma sesji");
if (kfeed.includes(other.data.name.split(" ")[0])) problem("Kasia", "link klienta zawiera imię innego klienta");
if (!kfeed.includes("UID:g-kasia-k@") || kfeed.includes("UID:g-inny")) problem("Kasia", "link klienta nie zawiera jego sesji albo zawiera cudzą");
await k.page.screenshot({ path: `${SHOTS}133-kalendarz-klient.png` });

// nieznany token: pusty kalendarz, bez błędu
const empty = await (await fetch(`${API}/functions/v1/kalendarz?t=${"0".repeat(64)}`)).text();
if (!empty.startsWith("BEGIN:VCALENDAR") || empty.includes("BEGIN:VEVENT")) problem("link", "nieznany link zwraca dane");

await close();
console.log("PROBLEMY", problems.length, "\n" + problems.join("\n"));
process.exitCode = problems.length ? 1 : 0;
