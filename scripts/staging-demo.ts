// MOVEYOU · dane demo dla środowiska testowego (staging): konta z hasłem i realistyczne studio.
// Wypisuje SQL na standardowe wyjście. Daty liczone od dziś, więc każdy reset daje „żywy” kalendarz.
//
//   npx vite-node scripts/staging-demo.ts > demo.sql && psql "$STAGING_DB_URL" -f demo.sql
//
// Reset usuwa i odtwarza wyłącznie dane kont demo (stałe identyfikatory, adresy @demo.moveyou.pl).
// Konta innych osób testujących (logowanie kodem z e-maila) zostają nietknięte.
// NIGDY nie uruchamiaj tego na bazie produkcyjnej – skrypt sprawdza adres funkcji z private.settings.
import { seedTemplate, starterFor } from "../src/shared/domain/seed";
import { DAY, itemsForWeek, parseDate, todayISO } from "../src/shared/domain/plan";
import { addDays, toLocal } from "../src/shared/domain/calendar";
import type { Availability, Client, Package, Program, Session, WorkoutLog } from "../src/shared/domain/types";
import type { Intake } from "../src/shared/domain/intake";

export const DEMO_PASSWORD = "moveyou-demo";
const PROD_REF = "ivxydmpklovbxsbnfqjc";
const now = Date.now();

interface User {
  id: string;
  email: string;
  name: string;
  role: "admin" | "trainer" | "client";
}
const U = (n: number) => `de300000-0000-4000-a000-${String(n).padStart(12, "0")}`;
export const USERS: User[] = [
  { id: U(1), email: "studio@demo.moveyou.pl", name: "Studio MOVEYOU (właściciel)", role: "admin" },
  { id: U(2), email: "anna@demo.moveyou.pl", name: "Anna Kowalska", role: "trainer" },
  { id: U(3), email: "bartek@demo.moveyou.pl", name: "Bartek Zieliński", role: "trainer" },
  { id: U(11), email: "kasia@demo.moveyou.pl", name: "Kasia Nowak", role: "client" },
  { id: U(12), email: "ewa@demo.moveyou.pl", name: "Ewa Dąbrowska", role: "client" },
  { id: U(13), email: "jan@demo.moveyou.pl", name: "Jan Dąbrowski", role: "client" },
  { id: U(14), email: "piotr@demo.moveyou.pl", name: "Piotr Mazur", role: "client" },
];
const user = (email: string) => USERS.find((u) => u.email.startsWith(email))!;

// ---------- pomocnicze ----------
const q = (v: unknown) => (v === null || v === undefined ? "null" : `'${String(v).replace(/'/g, "''")}'`);
const j = (v: unknown) => `${q(JSON.stringify(v))}::jsonb`;
const out: string[] = [];
const sql = (s: string) => out.push(s);
const day0 = new Date(now);
day0.setHours(0, 0, 0, 0);
/** Dzień względem dziś, przesunięty z niedzieli na poniedziałek (studio w niedzielę nie pracuje). */
const dateAt = (offset: number) => {
  let ms = addDays(day0.getTime(), offset);
  if (new Date(ms).getDay() === 0) ms = addDays(ms, 1);
  return toLocal(ms).slice(0, 10);
};
const at = (offset: number, hhmm: string) => `${dateAt(offset)}T${hhmm}`;
const isoDay = (offset: number) => todayISO(now + offset * DAY);

type Row = { table: string; id: string; trainer: string; client?: string | null; data: object; userId?: string };
const rows: Row[] = [];
const add = (r: Row) => rows.push(r);

// ---------- trenerzy: baza ćwiczeń, szablon planu, godziny pracy ----------
const availability = (offers: Availability["offers"]): Availability => ({
  id: "availability",
  days: { "1": ["07:00", "21:00"], "2": ["07:00", "21:00"], "3": ["07:00", "21:00"], "4": ["07:00", "21:00"], "5": ["07:00", "20:00"], "6": ["08:00", "14:00"] },
  slotMin: 60,
  bookingDays: 21,
  minNoticeHours: 12,
  cancelHours: 24,
  selfBooking: true,
  noShowCounts: true,
  offers,
  payment: { recipient: "MOVEYOU Studio (dane przykładowe)", iban: "PL61 1090 1014 0000 0712 1981 2874", blik: "500 600 700", title: "{klient} – {pakiet}", note: "Dane przykładowe ze środowiska testowego – nie wpłacaj." },
});
const OFFERS = [
  { id: "o1", name: "Pojedyncza sesja", sessions: 1, kind: "1:1" as const, price: 200, validDays: 30 },
  { id: "o4", name: "Pakiet 4 sesji", sessions: 4, kind: "1:1" as const, price: 720, validDays: 45 },
  { id: "o8", name: "Pakiet 8 sesji", sessions: 8, kind: "1:1" as const, price: 1360, validDays: 75 },
  { id: "p8", name: "Pakiet 8 sesji w parze", sessions: 8, kind: "para" as const, price: 1920, validDays: 75 },
];
const templates: Record<string, Program> = {};
for (const t of USERS.filter((u) => u.role !== "client")) {
  const tag = t.email.split("@")[0];
  const s = starterFor(`demo-${tag}`);
  for (const e of s.exercises) add({ table: "exercises", id: e.id, trainer: t.id, data: e });
  templates[t.id] = { ...s.template, shared: tag === "anna", libraryAuthor: tag === "anna" ? t.name : undefined, updatedAt: now - 40 * DAY };
  add({ table: "programs", id: s.template.id, trainer: t.id, data: templates[t.id] });
  add({ table: "trainer_settings", id: "availability", trainer: t.id, data: availability(OFFERS) });
}

// ---------- klienci ----------
interface Spec {
  id: string;
  trainer: User;
  client: Omit<Client, "id" | "status" | "createdAt" | "email" | "phone"> & { email?: string; phone?: string };
  account?: User;
  planDaysAgo?: number; // plan rozpoczęty tyle dni temu
  logs?: number; // ile treningów (co 3–4 dni)
  strength?: number; // mnożnik ciężarów
}
const BASE: Record<string, number> = {
  "podciaganie-neutralne-maszyna": 40, "sciaganie-drazka-szeroko": 45, "wyciskanie-hantli-skos-naprzemiennie": 18, "landmine-press": 15,
  "leg-press": 120, "odwrotne-rozpietki-maszyna": 25, "face-pull": 20, "uginanie-hantli-mlotkowe": 12, "prostowanie-lokci-wyciag-gorny": 22.5,
  "wyciskanie-sztangi-plaska": 60, "wyciskanie-hantli-plaska": 22, "wioslowanie-hantli-lawka": 24, "przyciaganie-jednoracz-wyciag": 30,
  rdl: 70, "wznosy-hantli-bokiem": 8, "wznosy-wyciag-dolny-bokiem": 5, "uginanie-hantli-skos": 10, "skull-crusher": 20,
};
const COMMENTS = ["Świetna technika na RDL. W przyszłym tygodniu +2,5 kg.", "Dobra robota! Pamiętaj o pełnym zakresie w wiosłowaniu.", "", "Widzę progres na leg pressie, tak trzymaj.", ""];
const NOTES = ["", "Lekko bolało kolano przy leg pressie.", "", "Mało snu, ale dałam radę!", ""];

function client(sp: Spec) {
  const c: Client = { email: sp.account?.email ?? "", phone: "", ...sp.client, id: sp.id, status: "active", createdAt: now - (sp.planDaysAgo ?? 10) * DAY - 3 * DAY };
  add({ table: "clients", id: c.id, trainer: sp.trainer.id, client: c.id, data: c, userId: sp.account?.id });
  if (sp.planDaysAgo === undefined) return;
  const tpl = templates[sp.trainer.id];
  const start = isoDay(-sp.planDaysAgo);
  const plan: Program = { ...JSON.parse(JSON.stringify(tpl)), id: `${sp.id}-plan`, kind: "client", clientId: c.id, startDate: start, sourceId: tpl.id, shared: false, libraryAuthor: undefined, updatedAt: now - sp.planDaysAgo * DAY };
  add({ table: "programs", id: plan.id, trainer: sp.trainer.id, client: c.id, data: plan });
  const tag = sp.trainer.email.split("@")[0];
  for (let k = 0; k < (sp.logs ?? 0); k++) {
    const dayFromStart = Math.round(k * 3.5) + 1;
    if (dayFromStart >= sp.planDaysAgo) break;
    const training = plan.trainings[k % 2];
    const week = Math.floor(dayFromStart / 7) + 1;
    const startedAt = parseDate(start) + dayFromStart * DAY + (17 + (k % 3)) * 3600e3;
    const sets = itemsForWeek(training, week).flatMap((it) => {
      const lo = parseInt(it.reps, 10) || 8;
      const ex = it.exerciseId.replace(`-demo-${tag}`, "");
      const kg = Math.round(((BASE[ex] ?? 20) * (sp.strength ?? 1) + (week - 1) * 2.5) * 2) / 2;
      return Array.from({ length: it.sets }, (_, n) => ({ itemId: it.id, exerciseId: it.exerciseId, n: n + 1, kg, reps: lo + 2 - n + Math.min(week - 1, 2), rir: 2 }));
    });
    const last = k === (sp.logs ?? 0) - 1;
    const log: WorkoutLog = {
      id: `${sp.id}-log-${k + 1}`,
      clientId: c.id,
      programId: plan.id,
      trainingId: training.id,
      week,
      startedAt,
      endedAt: startedAt + (52 + k * 3) * 60e3,
      sets,
      reviewed: !last,
      trainerComment: last ? "" : COMMENTS[k % COMMENTS.length],
      clientNote: NOTES[k % NOTES.length] || undefined,
      source: k % 2 === 0 && sp.account ? "app" : "trainer",
    };
    add({ table: "workout_logs", id: log.id, trainer: sp.trainer.id, client: c.id, data: log });
  }
}

let sesN = 0;
function session(trainer: User, clientId: string, offset: number, hhmm: string, status: Session["status"], extra: Partial<Session> = {}) {
  const id = `demo-ses-${++sesN}`;
  const s: Session = { id, clientId, start: at(offset, hhmm), durationMin: 60, kind: "1:1", status, note: "", createdBy: "trainer", updatedAt: now, ...extra };
  add({ table: "sessions", id, trainer: trainer.id, client: clientId, data: s });
}
function pkg(trainer: User, p: Partial<Package> & Pick<Package, "id" | "clientId" | "name" | "sessions" | "price">, boughtDaysAgo: number, validDays: number) {
  const data: Package = { kind: "1:1", purchasedAt: isoDay(-boughtDaysAgo), validUntil: isoDay(validDays - boughtDaysAgo), paid: true, paidAt: isoDay(-boughtDaysAgo), note: "", status: "active", createdAt: now - boughtDaysAgo * DAY, ...p };
  add({ table: "packages", id: data.id, trainer: trainer.id, client: data.clientId, data });
}

const anna = user("anna"), bartek = user("bartek");
// Anna: Kasia (aplikacja, plan w 4. tygodniu), Tomek (kończy się pakiet), para Ewa + Jan, Marta (nowa, konsultacja)
client({ id: "demo-kasia", trainer: anna, account: user("kasia"), client: { name: "Kasia Nowak", goal: "Sylwetka i siła, 2× w tygodniu", injuries: "Po skręceniu prawej kostki (2024), bez dolegliwości", notes: "Woli poranne terminy. Lubi znać plan tydzień wcześniej." }, planDaysAgo: 24, logs: 7, strength: 0.7 });
client({ id: "demo-tomek", trainer: anna, client: { name: "Tomek Szymański", goal: "Siła: przysiad i wyciskanie", injuries: "", notes: "Trenuje też sam na siłowni w pracy.", phone: "600 100 200" }, planDaysAgo: 45, logs: 12, strength: 1.15 });
client({ id: "demo-ewa", trainer: anna, account: user("ewa"), client: { name: "Ewa Dąbrowska", goal: "Kondycja i zdrowe plecy", injuries: "Dyskopatia L5-S1 – bez skłonów z obciążeniem", notes: "Trenuje w parze z mężem." }, planDaysAgo: 17, logs: 4, strength: 0.6 });
client({ id: "demo-jan", trainer: anna, account: user("jan"), client: { name: "Jan Dąbrowski", goal: "Redukcja 6 kg, kondycja", injuries: "", notes: "Trenuje w parze z żoną." }, planDaysAgo: 17, logs: 4, strength: 1.0 });
client({ id: "demo-marta", trainer: anna, client: { name: "Marta Lewandowska", goal: "Powrót do treningów po ciąży", injuries: "Rozejście mięśni prostych brzucha (1,5 cm)", notes: "Nowa klientka – najpierw konsultacja." } });
// Bartek: Piotr (aplikacja), Ola
client({ id: "demo-piotr", trainer: bartek, account: user("piotr"), client: { name: "Piotr Mazur", goal: "Masa mięśniowa", injuries: "", notes: "" }, planDaysAgo: 31, logs: 9, strength: 1.1 });
client({ id: "demo-ola", trainer: bartek, client: { name: "Ola Kamińska", goal: "Zdrowy kręgosłup, mobilność", injuries: "Sztywność odcinka piersiowego", notes: "" }, planDaysAgo: 10, logs: 3, strength: 0.55 });

// pakiety (saldo liczy się z sesji odbytych)
pkg(anna, { id: "demo-pk-kasia", clientId: "demo-kasia", name: "Pakiet 8 sesji", sessions: 8, price: 1360 }, 24, 75);
pkg(anna, { id: "demo-pk-tomek", clientId: "demo-tomek", name: "Pakiet 4 sesji", sessions: 4, price: 720 }, 20, 45);
pkg(anna, { id: "demo-pk-para", clientId: "demo-ewa", partnerIds: ["demo-jan"], kind: "para", name: "Pakiet 8 sesji w parze", sessions: 8, price: 1920 }, 25, 75);
pkg(bartek, { id: "demo-pk-piotr", clientId: "demo-piotr", name: "Pakiet 8 sesji", sessions: 8, price: 1360 }, 31, 75);
pkg(bartek, { id: "demo-pk-ola", clientId: "demo-ola", name: "Pakiet 4 sesji", sessions: 4, price: 720, paid: false, paidAt: null, note: "Płatność przy następnej wizycie" }, 10, 45);

// sesje: odbyte w przeszłości, ten i następny tydzień, prośby, odwołania, para z jedną osobą nieobecną
for (const w of [-21, -14, -7]) {
  session(anna, "demo-kasia", w, "07:00", "done");
  session(anna, "demo-tomek", w + 2, "18:00", "done");
  session(anna, "demo-ewa", w + 1, "19:00", "done", { kind: "para", partnerIds: ["demo-jan"] });
  session(bartek, "demo-piotr", w, "17:00", "done");
}
session(bartek, "demo-ola", -6, "10:00", "done");
// odbyte w tym tygodniu (kalendarz bieżącego tygodnia nie jest pusty przed „dziś”)
for (const d of [-3, -2, -1]) {
  const wd = new Date(addDays(day0.getTime(), d)).getDay();
  if (wd === 0) continue;
  if (wd % 2) session(anna, "demo-kasia", d, "07:00", "done");
  else session(anna, "demo-ewa", d, "19:00", "done", { kind: "para", partnerIds: ["demo-jan"] });
  session(bartek, wd % 2 ? "demo-piotr" : "demo-ola", d, wd % 2 ? "17:00" : "10:00", "done");
}
session(anna, "demo-tomek", -4, "18:00", "no-show", { note: "Nie przyszedł, bez odwołania" });
session(anna, "demo-kasia", 0, "07:00", "confirmed", { note: "Trening 2 z planu" });
session(anna, "demo-tomek", 0, "18:00", "confirmed");
session(anna, "demo-ewa", 1, "19:00", "confirmed", { kind: "para", partnerIds: ["demo-jan"], absentIds: ["demo-jan"], note: "Jan zgłosił wyjazd" });
session(anna, "demo-marta", 2, "11:00", "confirmed", { kind: "konsultacja", durationMin: 45, note: "Pierwsza konsultacja + wywiad" });
session(anna, "demo-kasia", 3, "07:00", "requested", { createdBy: "client", note: "Pasuje mi rano przed pracą" });
session(anna, "demo-tomek", 4, "18:00", "cancelled", { cancelledBy: "client", cancelledAt: now - 3600e3 });
session(anna, "demo-kasia", 7, "07:00", "confirmed");
session(anna, "demo-ewa", 8, "19:00", "confirmed", { kind: "para", partnerIds: ["demo-jan"] });
session(anna, "demo-tomek", 9, "18:00", "confirmed");
session(bartek, "demo-piotr", 0, "17:00", "confirmed");
session(bartek, "demo-ola", 1, "10:00", "confirmed");
session(bartek, "demo-piotr", 3, "17:00", "requested", { createdBy: "client", note: "Mogę też 18:00" });
session(bartek, "demo-ola", 8, "10:00", "confirmed");
session(bartek, "demo-piotr", 7, "17:00", "confirmed");

// ---------- SQL ----------
sql("-- MOVEYOU · dane demo dla środowiska testowego (wygenerowane: scripts/staging-demo.ts)");
sql("\\set ON_ERROR_STOP 1");
sql("begin;");
sql(`do $$ begin
  if exists (select 1 from private.settings where key = 'functions_url' and value like '%${PROD_REF}%') then
    raise exception 'To jest baza PRODUKCYJNA (functions_url wskazuje na ${PROD_REF}). Dane demo tylko na stagingu.';
  end if;
end $$;`);
const ids = `array[${USERS.map((u) => q(u.id) + "::uuid").join(", ")}]`;
// czyszczenie danych kont demo: każda tabela z kolumną trainer_id albo user_id
sql(`do $$ declare t record; begin
  for t in select table_name, column_name from information_schema.columns
            where table_schema = 'public' and column_name in ('trainer_id', 'user_id') and table_name not in ('clients')
              and table_name in (select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE') loop
    execute format('delete from public.%I where %I = any($1)', t.table_name, t.column_name) using ${ids};
  end loop;
  delete from public.clients where trainer_id = any(${ids});
end $$;`);
// konta z hasłem (w Supabase pełny schemat auth; lokalnie w testach tylko id i e-mail)
sql(`do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = 'encrypted_password') then`);
for (const u of USERS) {
  sql(`    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
        confirmation_token, recovery_token, email_change_token_new, email_change, email_change_token_current, phone_change, phone_change_token, reauthentication_token)
      values ('00000000-0000-0000-0000-000000000000', ${q(u.id)}, 'authenticated', 'authenticated', ${q(u.email)}, extensions.crypt(${q(DEMO_PASSWORD)}, extensions.gen_salt('bf')), now(),
        '{"provider":"email","providers":["email"]}', ${j({ name: u.name, demo: true })}, now(), now(), '', '', '', '', '', '', '', '')
      on conflict (id) do update set encrypted_password = excluded.encrypted_password, email = excluded.email, email_confirmed_at = now(), banned_until = null;
    insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
      values (${q(u.id)}, ${q(u.id)}, ${q(u.id)}, 'email', ${j({ sub: u.id, email: u.email, email_verified: true })}, now(), now(), now())
      on conflict do nothing;`);
}
sql(`  else
    insert into auth.users (id, email) values ${USERS.map((u) => `(${q(u.id)}, ${q(u.email)})`).join(", ")} on conflict (id) do nothing;
  end if;
end $$;`);
// właściciel studia: administrator bez roli trenera (nie prowadzi klientów, widzi całe studio)
sql(`insert into public.trainers (email, name, is_admin, is_trainer) values ${USERS.filter((u) => u.role !== "client").map((u) => `(${q(u.email)}, ${q(u.name)}, ${u.role === "admin"}, ${u.role === "trainer"})`).join(", ")}
  on conflict (email) do update set name = excluded.name, is_admin = excluded.is_admin, is_trainer = excluded.is_trainer;`);
const ORDER = ["exercises", "trainer_settings", "clients", "programs", "workout_logs", "packages", "sessions"];
for (const table of ORDER) {
  for (const r of rows.filter((x) => x.table === table)) {
    if (table === "trainer_settings") sql(`insert into public.trainer_settings (trainer_id, id, data) values (${q(r.trainer)}, 'availability', ${j(r.data)});`);
    else if (table === "clients") sql(`insert into public.clients (id, trainer_id, client_id, user_id, data) values (${q(r.id)}, ${q(r.trainer)}, ${q(r.id)}, ${q(r.userId ?? null)}, ${j(r.data)});`);
    else sql(`insert into public.${table} (id, trainer_id, client_id, data) values (${q(r.id)}, ${q(r.trainer)}, ${q(r.client ?? null)}, ${j(r.data)});`);
  }
}
// zgody RODO kont klientów (aplikacja nie pyta przy prezentacji) i wywiad Kasi
for (const u of USERS.filter((x) => x.role === "client")) sql(`insert into public.consents (user_id, version) values (${q(u.id)}, '2026-11') on conflict (user_id) do update set version = excluded.version, given_at = now();`);
const intake: Intake = {
  goals: ["Sylwetka i redukcja", "Siła"],
  goalNote: "Chcę wzmocnić całe ciało i poprawić sylwetkę przed latem.",
  experience: "lt1",
  perWeek: "2",
  times: ["Rano (do 10)"],
  injuries: "Skręcenie prawej kostki w 2024, wyleczone",
  health: { heart: false, chest: false, dizzy: false, joints: false, pressure: false, pregnancy: false, otherRisk: false },
  medications: "",
  other: "Biegam 2× w tygodniu po 5 km.",
  confirmed: true,
  submittedAt: now - 22 * DAY,
};
sql(`insert into public.intakes (client_id, trainer_id, data) values ('demo-kasia', ${q(anna.id)}, ${j({ ...intake, reviewed: true })});`);
// powiadomienia z dodawania danych demo nie mają sensu
sql(`delete from public.notifications where user_id = any(${ids});`);
sql("commit;");
sql(`select 'Dane demo gotowe: ' || (select count(*) from public.clients where trainer_id = any(${ids})) || ' klientów, ' || (select count(*) from public.sessions where trainer_id = any(${ids})) || ' sesji' as wynik;`);

console.log(out.join("\n"));
void seedTemplate;
