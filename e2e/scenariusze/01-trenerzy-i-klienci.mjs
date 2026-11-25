import { person, loginPanel, shot, close, problems, problem, api, noHScroll } from "../lib.mjs";
const T = { anna: "anna@studio.test", bartek: "bartek@studio.test", admin: "wlasciciel@studio.test" };

async function setupTrainer(email, label, people, offerLabel) {
  const t = await person(label);
  await loginPanel(t, email);
  await t.page.click("text=Wczytaj bazę startową");
  await t.page.waitForTimeout(1500);
  // kilka osób naraz
  await t.page.click("text=+ Podopieczny");
  await t.page.click("[role=tab]:has-text('Kilka naraz')");
  await t.page.fill("textarea", people.join("\n"));
  const plan = t.page.locator(".modal select").first();
  const opts = await plan.locator("option").allInnerTexts();
  console.log(label, "plany:", opts.join(" | "));
  if (opts.length > 1) await plan.selectOption({ index: 1 });
  if (offerLabel) {
    const pk = t.page.locator(".modal select").last();
    const o = (await pk.locator("option").allInnerTexts()).find((x) => x.includes(offerLabel));
    await pk.selectOption({ label: o });
  }
  await shot(t, `10-${label}-bulk`);
  await t.page.locator(".modal button.btn:not(.ghost)").last().click();
  await t.page.waitForTimeout(1500);
  await shot(t, `11-${label}-bulk-done`);
  const done = await t.page.locator(".modal").innerText().catch(() => "");
  console.log(label, "po dodaniu:", done.slice(0, 400).replace(/\n/g, " / "));
  await t.page.keyboard.press("Escape");
  await t.page.locator(".modal button:has-text('Gotowe'), .modal button:has-text('Zamknij')").first().click().catch(() => {});
  return t;
}

const anna = await setupTrainer(T.anna, "Anna", [
  "Kasia Nowak, kasia@klient.test, 600 100 200",
  "Piotr Zieliński; piotr@klient.test; +48 601 200 300",
  "Ola Wiśniewska\tola@klient.test\t602300400",
  "Marek Lewandowski marek@klient.test",
  "Wspólny Klient, wspolny@klient.test",
  "zly mail, zly@@x",
], "Pakiet 4");
const bartek = await setupTrainer(T.bartek, "Bartek", ["Ewa Para, ewa@klient.test", "Jan Para, jan@klient.test", "Wspólny Klient, wspolny@klient.test"], "w parze");

// izolacja: Bartek nie widzi klientów Anny, Anna Bartka
const ca = await api(T.anna, "GET", "/rest/v1/clients?select=id,data");
const cb = await api(T.bartek, "GET", "/rest/v1/clients?select=id,data");
console.log("Anna klienci:", ca.data.map((x) => x.data.name).join(", "));
console.log("Bartek klienci:", cb.data.map((x) => x.data.name).join(", "));
if (cb.data.some((x) => ca.data.find((y) => y.id === x.id))) problem("RLS", "trenerzy widzą wspólne wiersze");
const pa = await api(T.anna, "GET", "/rest/v1/packages?select=id,data");
const pb = await api(T.bartek, "GET", "/rest/v1/packages?select=id,data");
console.log("Anna pakiety:", pa.data.map((x) => `${x.data.name}/${x.data.clientId?.slice(0, 4)}/${x.data.partnerIds?.length ?? 0}`).join(", "));
console.log("Bartek pakiety:", pb.data.map((x) => `${x.data.name}/${x.data.partnerIds?.length ?? 0}`).join(", "));
const prg = await api(T.anna, "GET", "/rest/v1/programs?select=id,client_id,data");
console.log("Anna plany:", prg.data.map((x) => `${x.data.name}/${x.data.kind}/${x.client_id ? "k" : "-"}`).join(", "));
// zapis cudzego klienta
const steal = await api(T.bartek, "POST", "/rest/v1/sessions", { id: "x-steal", client_id: ca.data[0].id, data: { id: "x-steal", clientId: ca.data[0].id, start: "2026-12-01T10:00", durationMin: 60, status: "confirmed" } });
console.log("Bartek zapis sesji klientowi Anny:", steal.status, steal.data?.message);
if (steal.status < 400) problem("RLS", "Bartek dopisał sesję klientowi Anny");

for (const [t, n] of [[anna, "Anna"], [bartek, "Bartek"]]) {
  for (const sec of ["klienci", "pakiety", "plany", "kalendarz", "cwiczenia"]) {
    await t.page.goto(`http://localhost:4173/panel/#${sec}`);
    await t.page.waitForTimeout(700);
    await noHScroll(t, sec);
    await shot(t, `12-${n}-${sec}`);
  }
}
await close();
console.log("PROBLEMY", problems.length, "\n" + problems.join("\n"));
process.exitCode = problems.length ? 1 : 0;
