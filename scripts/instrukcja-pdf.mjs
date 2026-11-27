// Jednostronicowa instrukcja MOVEYOU dla studia (PDF A4) → static/instrukcja-moveyou.pdf
// Uruchom: npm run instrukcja   (wymaga Playwright z przeglądarką Chromium)
import { writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import qrcode from "qrcode-generator";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const font = (pkg, file) => pathToFileURL(join(root, "node_modules", "@fontsource", pkg, "files", file)).href;

const APP = "https://trening.moveyou.pl";
const APK = "https://github.com/tomczeg12/moveyou-trening/releases/download/android/moveyou.apk";

function qrSvg(text, label) {
  const q = qrcode(0, "M");
  q.addData(text, "Byte");
  q.make();
  const n = q.getModuleCount();
  let d = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
  return `<figure class="qr"><svg viewBox="-2 -2 ${n + 4} ${n + 4}" shape-rendering="crispEdges"><rect x="-2" y="-2" width="${n + 4}" height="${n + 4}" fill="#fff"/><path d="${d}" fill="#0a0a0b"/></svg><figcaption>${label}</figcaption></figure>`;
}

const face = (fam, w, style, pkg, base) =>
  ["latin", "latin-ext"].map((sub) => `@font-face{font-family:${fam};font-weight:${w};font-style:${style};src:url(${font(pkg, `${base}-${sub}-${w}-${style}.woff2`)})}`).join("\n");

const html = `<!doctype html><html lang="pl"><head><meta charset="utf-8"><style>
${face("B", 800, "italic", "barlow-condensed", "barlow-condensed")}
${face("B", 700, "normal", "barlow-condensed", "barlow-condensed")}
${face("M", 400, "normal", "montserrat", "montserrat")}
${face("M", 600, "normal", "montserrat", "montserrat")}
${face("M", 700, "normal", "montserrat", "montserrat")}
@page{size:A4;margin:0}
*{box-sizing:border-box}
body{margin:0;font:400 9.1pt/1.4 M,Arial,sans-serif;color:#1a1a1c;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.page{width:210mm;height:297mm;padding:11mm 12mm 9mm;display:flex;flex-direction:column;gap:5mm}
header{display:flex;justify-content:space-between;align-items:flex-end;gap:8mm;border-bottom:2.5pt solid #0a0a0b;padding-bottom:3.5mm}
.logo{font:800 italic 30pt/0.9 B;text-transform:uppercase;letter-spacing:.01em}
.logo b{color:#7aa82a}
h1{font:800 italic 15pt/1 B;text-transform:uppercase;margin:2mm 0 0}
.sub{color:#555;font-size:8.2pt;margin-top:1.2mm}
.qrs{display:flex;gap:4mm}
.qr{margin:0;display:flex;flex-direction:column;align-items:center;gap:1mm;width:22mm}
.qr svg{width:22mm;height:22mm}
.qr figcaption{font-size:6.6pt;text-align:center;color:#333;line-height:1.2}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:6mm 7mm;flex:1;align-content:start}
section{display:flex;flex-direction:column;gap:1.5mm}
h2{font:700 11.5pt/1 B;text-transform:uppercase;letter-spacing:.04em;margin:0 0 .6mm;padding:1.2mm 2mm;background:#0a0a0b;color:#fff}
h2 em{color:#c8f27c;font-style:normal}
ol,ul{margin:0;padding-left:4.6mm;display:flex;flex-direction:column;gap:1.1mm}
li b{font-weight:700}
.where{color:#666}
.box{border:1pt solid #d9d9d4;padding:2mm 2.6mm;background:#f6f6f2}
footer{display:flex;justify-content:space-between;color:#666;font-size:7.2pt;border-top:1pt solid #d9d9d4;padding-top:2mm}
</style></head><body><div class="page">
<header>
  <div>
    <div class="logo">Move<b>you</b></div>
    <h1>Instrukcja dla studia</h1>
    <div class="sub">Plan treningowy, sesje, pakiety i postępy podopiecznych – w jednej aplikacji. Aplikacja: <b>${APP.replace("https://", "")}</b> · panel trenera: <b>${APP.replace("https://", "")}/panel</b></div>
  </div>
  <div class="qrs">${qrSvg(APP, "Aplikacja<br>(iPhone, komputer)")}${qrSvg(APK, "Android<br>(plik APK)")}</div>
</header>
<div class="cols">
  <section>
    <h2>Trener · <em>start w 10 minut</em></h2>
    <ol>
      <li><b>Zaloguj się</b> w panelu: „Trener” → Google albo e-mail z listy trenerów (dodaje ich administrator).</li>
      <li><b>Wczytaj bazę startową</b> – 38 ćwiczeń, szablon planu, godziny pracy i cennik.</li>
      <li><b>Godziny pracy i zasady</b> <span class="where">(Kalendarz → Godziny pracy)</span>: rezerwacje przez klientów, odwołanie bezpłatne do 24 h.</li>
      <li><b>Cennik i dane do płatności</b> <span class="where">(Pakiety)</span>: konto, BLIK, tytuł przelewu.</li>
      <li><b>„+ Podopieczny”</b>: imię, e-mail, telefon, od razu plan z szablonu i pakiet. Kilka osób naraz – wklej listę z Excela.</li>
      <li><b>Wyślij zaproszenie</b> przez WhatsApp, SMS, e-mail albo pokaż kod QR na sali.</li>
      <li>Plan z Excela trenera: <span class="where">Plany → Importuj z Excela</span> (szablon do pobrania w tym samym oknie).</li>
    </ol>
  </section>
  <section>
    <h2>Trener · <em>na co dzień</em></h2>
    <ul>
      <li><b>Pulpit</b>: treningi do przejrzenia z komentarzem, rekordy, „Czas dołożyć ciężaru” – nowy ciężar jednym kliknięciem.</li>
      <li><b>Kalendarz</b>: sesje 1:1 i w parze, prośby klientów, <b>stałe terminy</b> (co tydzień, od razu potwierdzone), lista oczekujących.</li>
      <li><b>Prowadź trening</b>: na telefonie, serie z podpowiedzią ciężaru, przerwa; w parze przełączasz osoby.</li>
      <li><b>Pakiety</b>: saldo liczy się z kalendarza; pakiet w parze ma wspólne saldo. „Przypomnij” wysyła dane do przelewu.</li>
      <li><b>Plany</b>: kreator jak w Excelu (A1/A2 rotują co tydzień), biblioteka MOVEYOU – udostępniaj i kopiuj plany innych trenerów.</li>
      <li><b>Kalendarz Google</b> <span class="where">(Kalendarz → Kalendarz Google)</span>: „Dodaj do Google Calendar” – sesje MOVEYOU w Twoim kalendarzu (Google odświeża je co kilka godzin). Wklej „Adres prywatny w formacie iCal” swojego kalendarza <span class="where">(Google Calendar na komputerze → Ustawienia → Twój kalendarz → Integracja kalendarza)</span> – prywatne wydarzenia (basen, lekarz, urlop) co 15 min trafiają do panelu jako zajęte, a klienci nie zarezerwują tych godzin (nie widzą tytułów).</li>
    </ul>
  </section>
  <section>
    <h2>Podopieczny</h2>
    <ul>
      <li><b>Instalacja</b> – iPhone: Safari → Udostępnij → „Do ekranu początkowego”. Android: plik APK (kod QR u góry).</li>
      <li><b>Logowanie</b>: „Podopieczny” → Google albo e-mail podany trenerowi. Plan pojawia się sam.</li>
      <li><b>Trening</b>: „Zaczynamy”, po każdej serii ciężar i powtórzenia, przerwa odlicza się sama (w aplikacji na Androida powiadomienie także przy zablokowanym ekranie). Bez zasięgu zapisuje się w telefonie.</li>
      <li><b>Sesje</b>: rezerwacja wolnego terminu, stały termin, odwołanie (bezpłatnie do 24 h przed, później schodzi z pakietu), lista oczekujących na zajęte godziny.</li>
      <li><b>Pakiet</b>: saldo sesji; przy nieopłaconym – dane do przelewu z przyciskami „Kopiuj”.</li>
      <li><b>Postępy</b>: statystyki, rekordy, historia z poprawianiem wpisów.</li>
      <li><b>Konto</b> (kółko z inicjałami): powiadomienia, wywiad dla trenera, <b>„Treningi w moim kalendarzu”</b> – sesje w Google Calendar albo kalendarzu iPhone’a.</li>
    </ul>
  </section>
  <section>
    <h2>Właściciel studia · <em>administrator</em></h2>
    <ul>
      <li><b>Ta sama nawigacja co trener</b>: w Kalendarzu i Klientach widać wszystkich trenerów (filtr i kolor trenera); każdy trener widzi tylko swoich klientów.</li>
      <li><b>Ustawienia</b>: Organizacja (cennik, płatności, zasady, godziny otwarcia), Zespół (role trener / administrator, odebranie dostępu), Zgłoszenia, Biblioteka ćwiczeń.</li>
      <li><b>Pulpit</b>: wyniki studia w miesiącu – sesje, odwołania i sprzedaż każdego trenera.</li>
    </ul>
    <div class="box"><b>Coś nie działa albo masz pomysł?</b> W aplikacji i w panelu: menu konta → „Zgłoś problem / pomysł”. Ekran, wersja i urządzenie dołączają się same.</div>
    <div class="box"><b>Bezpieczeństwo:</b> dane na serwerach w UE (Frankfurt), logowanie bez haseł (Google albo link z e-maila), dostęp pilnowany regułami bazy danych.</div>
  </section>
</div>
<footer><span>MOVEYOU · trening.moveyou.pl</span><span>Wersja ${new Date().toLocaleDateString("pl-PL", { day: "numeric", month: "long", year: "numeric" })}</span></footer>
</div></body></html>`;

const out = join(root, "static", "instrukcja-moveyou.pdf");
mkdirSync(dirname(out), { recursive: true });
const tmp = join(root, "node_modules", ".cache", "instrukcja.html");
mkdirSync(dirname(tmp), { recursive: true });
writeFileSync(tmp, html);
const { chromium } = require("playwright");
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(pathToFileURL(tmp).href);
await page.evaluate(() => document.fonts.ready);
const overflow = await page.evaluate(() => document.querySelector(".page").scrollHeight - document.querySelector(".page").clientHeight);
if (overflow > 2) console.warn(`Uwaga: treść wychodzi poza stronę o ${overflow}px`);
await page.pdf({ path: out, format: "A4", printBackground: true, preferCSSPageSize: true });
await page.setViewportSize({ width: 794, height: 1123 });
await page.screenshot({ path: join(root, "node_modules", ".cache", "instrukcja.png"), fullPage: true });
await browser.close();
console.log(`Zapisano ${out}`);
