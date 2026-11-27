import type { SupabaseClient } from "@supabase/supabase-js";
import { activeProgram, logsFor, uid } from "./domain/plan";
import { canCancel, defaultAvailability, freeSlots } from "./domain/calendar";
import { isMember, sessionPeople } from "./domain/packages";
import type { Availability, Exercise, Id, InvoiceData, Package, Program, PayMethod, Session, SessionSeries, WaitEntry, WorkoutLog } from "./domain/types";
import { allowedMethod, emptyInvoice, invoiceError } from "./domain/payment";
import { toLocal, toMs } from "./domain/calendar";
import { createLocalRepo } from "./local";
import type { Intake } from "./domain/intake";
import { demoIntakes, saveDemoIntake } from "./intake";

export interface AthleteData {
  client: { id: Id; name: string };
  program: Program | undefined;
  exercises: Exercise[];
  logs: WorkoutLog[];
  /** Sesje klienta (wszystkie statusy). */
  sessions: Session[];
  /** Zajęte terminy trenera (bez szczegółów), do liczenia wolnych terminów. */
  busy: Pick<Session, "start" | "durationMin" | "status">[];
  availability: Availability;
  /** Pakiety klienta (saldo liczy się z jego sesji). */
  packages: Package[];
  /** Stałe terminy klienta (także w parze). */
  series: SessionSeries[];
  /** Zajęte godziny, na które klient czeka. */
  waitlist: WaitEntry[];
  /** Konto połączone z kilkoma profilami (np. u dwóch trenerów): lista do przełączania. */
  profiles?: Profile[];
  /** Wersja zgody RODO udzielonej na tym koncie (null = brak); w trybie demo pole nie występuje. */
  consentVersion?: string | null;
  /** Wywiad wypełniony przez klienta (null = jeszcze nie). */
  intake?: Intake | null;
}

/** Aktualna wersja treści zgody. Zmiana treści = nowa wersja, a aplikacja poprosi o zgodę ponownie. */
export const CONSENT_VERSION = "2026-11";

export interface Profile {
  id: Id;
  name: string;
  trainerName: string;
  current: boolean;
}

export type AthleteLoad = { kind: "ok"; data: AthleteData } | { kind: "unlinked"; email: string } | { kind: "no-clients" };

/** Dostęp do danych z perspektywy podopiecznego: tylko jego plan, ćwiczenia trenera i jego treningi. */
export interface AthleteBackend {
  mode: "demo" | "cloud";
  load(): Promise<AthleteLoad>;
  /** Zapis zakończonego treningu. Ponowienie tego samego id nie tworzy duplikatu. */
  insertLog(log: WorkoutLog): Promise<void>;
  /**
   * Poprawka zakończonego treningu. Komentarz trenera zostaje, a trening wraca do „do przejrzenia”,
   * żeby trener zobaczył zmianę.
   */
  updateLog(log: WorkoutLog): Promise<void>;
  /** Usunięcie treningu wpisanego przez pomyłkę. */
  deleteLog(id: Id): Promise<void>;
  /** Prośba o termin sesji (trener ją potwierdza). */
  requestSession(start: string, durationMin: number, note: string): Promise<void>;
  /**
   * Odwołanie sesji przez klienta: ponad cancelHours przed za darmo, później płatne (jak nieobecność).
   * Sesja w parze: domyślnie osoba odwołuje tylko siebie; both = odwołanie całej sesji (dla obojga).
   */
  cancelSession(id: Id, both?: boolean): Promise<void>;
  /** Prośba o stały termin (co tydzień ten dzień i godzina); trener potwierdza w panelu. */
  requestSeries(weekday: number, time: string, durationMin: number, note: string): Promise<void>;
  /** Zakończenie własnego stałego terminu (albo wycofanie prośby). */
  endSeries(id: Id): Promise<void>;
  /** Lista oczekujących: zapis na zajętą godzinę i wypisanie się. */
  joinWaitlist(start: string, durationMin: number): Promise<void>;
  leaveWaitlist(id: Id): Promise<void>;
  /** Zakup pakietu z cennika trenera: zamówienie czeka na potwierdzenie wpłaty przez trenera. */
  /** Zamówienie pakietu; faktura: dane nabywcy. */
  requestPackage(offerId: Id, method: PayMethod, invoice?: InvoiceData): Promise<void>;
  cancelPackageRequest(id: Id): Promise<void>;
  /** Przełączenie na inny profil tego samego konta (inny trener). */
  chooseProfile?(id: Id): Promise<void>;
  /** Wywiad z klientem (cel, doświadczenie, ankieta zdrowotna). */
  submitIntake(intake: Intake): Promise<void>;
  /** RODO: zgoda na przetwarzanie danych i usunięcie własnego konta. */
  giveConsent?(version: string): Promise<void>;
  deleteAccount?(): Promise<void>;
}

/** Wspólna reguła poprawki: podopieczny nie zmienia komentarza trenera, a poprawiony trening trener widzi jako nowy. */
export function applyClientEdit(edited: WorkoutLog, current: WorkoutLog | undefined): WorkoutLog {
  return {
    ...edited,
    clientId: current?.clientId ?? edited.clientId,
    programId: current?.programId ?? edited.programId,
    trainerComment: current?.trainerComment ?? edited.trainerComment,
    reviewed: false,
    editedAt: edited.editedAt ?? Date.now(),
  };
}

const DEMO_CLIENT_KEY = "moveyou-app-demo-client";

/**
 * Tryb demo: te same dane co panel trenera w tej przeglądarce (wspólny localStorage na jednej domenie).
 * Plan zmieniony w panelu widać w aplikacji, a trening zapisany w aplikacji trafia do panelu.
 */
export function createDemoAthlete(): AthleteBackend & { clients(): Promise<{ id: Id; name: string }[]>; pick(id: Id): void } {
  const repo = createLocalRepo();
  const picked = () => {
    try {
      return localStorage.getItem(DEMO_CLIENT_KEY);
    } catch {
      return null;
    }
  };
  return {
    mode: "demo",
    async clients() {
      const s = await repo.loadAll();
      return s.clients.filter((c) => c.status === "active" && activeProgram(s.programs, c.id)).map((c) => ({ id: c.id, name: c.name }));
    },
    pick(id) {
      try {
        localStorage.setItem(DEMO_CLIENT_KEY, id);
      } catch {
        /* bez pamięci przeglądarki wybór obowiązuje do odświeżenia */
      }
    },
    async load() {
      const s = await repo.loadAll();
      const withPlan = s.clients.filter((c) => c.status === "active" && activeProgram(s.programs, c.id));
      const client = withPlan.find((c) => c.id === picked()) ?? withPlan[0];
      if (!client) return { kind: "no-clients" };
      return {
        kind: "ok",
        data: {
          client: { id: client.id, name: client.name },
          program: activeProgram(s.programs, client.id),
          exercises: s.exercises,
          logs: logsFor(s.logs, client.id),
          sessions: s.sessions.filter((x) => sessionPeople(x).includes(client.id)),
          busy: s.sessions.map(({ start, durationMin, status }) => ({ start, durationMin, status })),
          availability: s.settings.find((x) => x.id === "availability") ?? defaultAvailability(),
          packages: s.packages.filter((x) => isMember(x, client.id)),
          series: s.series.filter((x) => x.clientId === client.id || (x.partnerIds ?? []).includes(client.id)),
          intake: demoIntakes()[client.id] ?? null,
          waitlist: s.waitlist.filter((w) => w.clientId === client.id),
        },
      };
    },
    async insertLog(log) {
      await repo.save("logs", log);
    },
    async updateLog(log) {
      const s = await repo.loadAll();
      await repo.save("logs", applyClientEdit(log, s.logs.find((l) => l.id === log.id)));
    },
    async deleteLog(id) {
      await repo.remove("logs", id);
    },
    async requestSession(start, durationMin, note) {
      const s = await repo.loadAll();
      const av = s.settings.find((x) => x.id === "availability") ?? defaultAvailability();
      const client = s.clients.find((c) => c.id === picked()) ?? s.clients.find((c) => c.status === "active" && activeProgram(s.programs, c.id));
      if (!client) throw new Error("Brak klienta");
      if (!av.selfBooking) throw new Error("Trener nie przyjmuje próśb o termin w aplikacji.");
      const free = freeSlots(av, s.sessions, Date.now(), durationMin).some((d) => d.slots.includes(start));
      if (!free) throw new Error("Ten termin jest już zajęty. Wybierz inny.");
      const session: Session = { id: uid(), clientId: client.id, start, durationMin, kind: "1:1", status: "requested", note: note.trim(), createdBy: "client", updatedAt: Date.now() };
      await repo.save("sessions", session);
    },
    async cancelSession(id, both = false) {
      const s = await repo.loadAll();
      const av = s.settings.find((x) => x.id === "availability") ?? defaultAvailability();
      const x = s.sessions.find((q) => q.id === id);
      const me = picked() ?? s.clients.find((c) => c.status === "active" && activeProgram(s.programs, c.id))?.id;
      if (!x || !me || !sessionPeople(x).includes(me)) throw new Error("Nie ma takiej sesji.");
      if (["cancelled", "done", "no-show"].includes(x.status)) throw new Error("Tej sesji nie można już odwołać");
      if (toMs(x.start) <= Date.now()) throw new Error("Sesja już się zaczęła. Napisz do trenera.");
      const late = x.status !== "requested" && !canCancel(x, Date.now(), av.cancelHours);
      const now = Date.now();
      const people = sessionPeople(x);
      if (people.length > 1 && x.status !== "requested" && both) {
        await repo.save("sessions", { ...x, status: "cancelled", cancelledBy: "client", cancelledById: me, cancelledAt: now, lateCancel: late, updatedAt: now });
        return;
      }
      if (people.length > 1 && x.status !== "requested") {
        const absent = [...new Set([...(x.absentIds ?? []), me])];
        const lateIds = late ? [...new Set([...(x.lateCancelIds ?? []), me])] : x.lateCancelIds;
        const all = people.every((p) => absent.includes(p));
        await repo.save("sessions", { ...x, absentIds: absent, lateCancelIds: lateIds, ...(all ? { status: "cancelled" as const, cancelledBy: "client" as const, cancelledAt: now, lateCancel: !!lateIds?.length } : {}), updatedAt: now });
        return;
      }
      await repo.save("sessions", { ...x, status: "cancelled", cancelledBy: "client", cancelledAt: now, lateCancel: late, updatedAt: now });
    },
    async requestSeries(weekday, time, durationMin, note) {
      const s = await repo.loadAll();
      const av = s.settings.find((x) => x.id === "availability") ?? defaultAvailability();
      const me = picked() ?? s.clients.find((c) => c.status === "active" && activeProgram(s.programs, c.id))?.id;
      if (!me) throw new Error("Brak klienta");
      if (!av.selfBooking) throw new Error("Trener nie przyjmuje próśb o termin w aplikacji.");
      const today = toLocal(Date.now()).slice(0, 10);
      const sr: SessionSeries = { id: uid(), clientId: me, weekday, time, durationMin, kind: "1:1", status: "requested", startDate: today, endDate: null, note: note.trim(), createdBy: "client", createdAt: Date.now(), updatedAt: Date.now() };
      await repo.save("series", sr);
    },
    async joinWaitlist(start, durationMin) {
      const s = await repo.loadAll();
      const me = picked() ?? s.clients.find((c) => c.status === "active" && activeProgram(s.programs, c.id))?.id;
      if (!me) throw new Error("Brak klienta");
      await repo.save("waitlist", { id: uid(), clientId: me, start, durationMin, createdAt: Date.now() } satisfies WaitEntry);
    },
    async leaveWaitlist(id) {
      await repo.remove("waitlist", id);
    },
    async requestPackage(offerId, method, invoice) {
      const s = await repo.loadAll();
      const av = s.settings.find((x) => x.id === "availability") ?? defaultAvailability();
      const me = picked() ?? s.clients.find((c) => c.status === "active" && activeProgram(s.programs, c.id))?.id;
      const o = (av.offers ?? []).find((x) => x.id === offerId);
      if (!me) throw new Error("Brak klienta");
      if (!o) throw new Error("Tego pakietu nie ma już w cenniku");
      if (!allowedMethod(av, method)) throw new Error("Ta forma płatności nie jest dostępna");
      if (method === "invoice") {
        const bad = invoiceError(invoice ?? emptyInvoice());
        if (bad) throw new Error(bad);
      }
      const now = Date.now();
      await repo.save("packages", {
        id: uid(), clientId: me, name: o.name, sessions: o.sessions, kind: o.kind, price: o.price, validDays: o.validDays,
        purchasedAt: toLocal(now).slice(0, 10), validUntil: null, paid: false, paidAt: null, note: "", status: "pending", createdAt: now,
        purchase: { method, requestedAt: now, by: "client", offerId, ...(method === "invoice" && invoice ? { invoice } : {}) },
      } satisfies Package);
    },
    async cancelPackageRequest(id) {
      const s = await repo.loadAll();
      if (s.packages.find((p) => p.id === id)?.status !== "pending") throw new Error("Nie można anulować – zamówienie zostało już potwierdzone");
      await repo.remove("packages", id);
    },
    async submitIntake(data) {
      // ten sam klient co w load(): wybrany albo pierwszy z planem
      const s = await repo.loadAll();
      const withPlan = s.clients.filter((c) => c.status === "active" && activeProgram(s.programs, c.id));
      const client = withPlan.find((c) => c.id === picked()) ?? withPlan[0];
      if (client) saveDemoIntake(client.id, { ...data, submittedAt: Date.now(), reviewed: false });
    },
    async endSeries(id) {
      const s = await repo.loadAll();
      const av = s.settings.find((x) => x.id === "availability") ?? defaultAvailability();
      const sr = s.series.find((x) => x.id === id);
      if (!sr) throw new Error("Nie znaleziono stałego terminu");
      const now = Date.now();
      await repo.save("series", { ...sr, status: "ended", endDate: toLocal(now).slice(0, 10), endedBy: "client", updatedAt: now });
      for (const x of s.sessions.filter((q) => q.seriesId === id && (q.status === "confirmed" || q.status === "requested") && canCancel(q, now, av.cancelHours)))
        await repo.save("sessions", { ...x, status: "cancelled", cancelledBy: "client", cancelledAt: now, lateCancel: false, updatedAt: now });
    },
  };
}

/**
 * Filtr „druga osoba z pary”: data.partnerIds zawiera id klienta. Kolumna jest jsonb, więc wartość musi być
 * JSON-em (["id"]). Uwaga: .contains(kolumna, [id]) w supabase-js zapisuje tablicę jako {id} (tablica Postgresa)
 * i baza odrzuca zapytanie błędem „invalid input syntax for type json”.
 */
export const partnerFilter = (clientId: string) => JSON.stringify([clientId]);

/**
 * Tryb chmury. Po zalogowaniu funkcja claim_client łączy konto z profilem klienta,
 * który trener założył z tym samym adresem e-mail. Reguły RLS ograniczają odczyt do własnych danych.
 */
export function createCloudAthlete(sb: SupabaseClient, email: string): AthleteBackend {
  return {
    mode: "cloud",
    async load() {
      const claim = await sb.rpc("claim_client");
      if (claim.error) throw new Error(`Nie udało się połączyć konta: ${claim.error.message}`);
      if (!((claim.data ?? []) as unknown[]).length) return { kind: "unlinked", email };
      // aktywny profil wybiera baza (ten sam, do którego trafiają rezerwacje i zamówienia)
      const prof = await sb.rpc("my_profiles");
      if (prof.error) throw new Error(`Nie udało się połączyć konta: ${prof.error.message}`);
      const profiles = ((prof.data ?? []) as { id: string; name: string; trainer_name: string; current: boolean }[]).map((r) => ({ id: r.id, name: r.name, trainerName: r.trainer_name, current: r.current }));
      const me = profiles.find((x) => x.current) ?? profiles[0];
      if (!me) return { kind: "unlinked", email };
      // sesje i pakiety: własne oraz wspólne w parze (druga osoba jest w data.partnerIds)
      const [programs, exercises, logs, sessions, pairSessions, busy, avail, packages, pairPackages, series, pairSeries, waitlist, consent, intake] = await Promise.all([
        sb.from("programs").select("id, data").eq("client_id", me.id),
        sb.from("exercises").select("id, data").limit(5000),
        sb.from("workout_logs").select("id, data").eq("client_id", me.id).limit(5000),
        sb.from("sessions").select("id, data").eq("client_id", me.id).limit(1000),
        sb.from("sessions").select("id, data").filter("data->partnerIds", "cs", partnerFilter(me.id)).limit(1000),
        sb.rpc("trainer_busy"),
        sb.rpc("trainer_availability"),
        sb.from("packages").select("id, data").eq("client_id", me.id),
        sb.from("packages").select("id, data").filter("data->partnerIds", "cs", partnerFilter(me.id)),
        sb.from("session_series").select("id, data").eq("client_id", me.id),
        sb.from("session_series").select("id, data").filter("data->partnerIds", "cs", partnerFilter(me.id)),
        sb.from("waitlist").select("id, data").eq("client_id", me.id),
        sb.from("consents").select("version").maybeSingle(),
        sb.from("intakes").select("data").eq("client_id", me.id).maybeSingle(),
      ]);
      for (const r of [programs, exercises, logs, sessions, pairSessions, busy, avail, packages, pairPackages, series, pairSeries, waitlist]) if (r.error) throw new Error(`Nie udało się wczytać planu: ${r.error.message}`);
      const map = <T,>(rows: unknown) => ((rows ?? []) as { id: string; data: T }[]).map((r) => ({ ...r.data, id: r.id }) as T);
      const progs = map<Program>(programs.data);
      return {
        kind: "ok",
        data: {
          client: { id: me.id, name: me.name },
          profiles: profiles.length > 1 ? profiles : undefined,
          program: activeProgram(progs, me.id),
          exercises: map<Exercise>(exercises.data),
          logs: logsFor(map<WorkoutLog>(logs.data), me.id),
          sessions: map<Session>([...(sessions.data ?? []), ...(pairSessions.data ?? [])]),
          busy: ((busy.data ?? []) as { start: string; duration_min: number }[]).map((b) => ({ start: b.start, durationMin: b.duration_min, status: "confirmed" as const })),
          availability: (avail.data as Availability | null) ?? defaultAvailability(),
          packages: map<Package>([...(packages.data ?? []), ...(pairPackages.data ?? [])]),
          series: map<SessionSeries>([...(series.data ?? []), ...(pairSeries.data ?? [])]),
          waitlist: map<WaitEntry>(waitlist.data),
          // brak tabeli zgód (migracja 0017 jeszcze nie weszła) nie blokuje aplikacji
          consentVersion: consent.error ? CONSENT_VERSION : ((consent.data as { version?: string } | null)?.version ?? null),
          // brak tabeli wywiadów (migracja 0018) = jak wypełniony, żeby nie prosić o niego na próżno
          intake: intake.error ? undefined : ((intake.data as { data?: Intake } | null)?.data ?? null),
        },
      };
    },
    async insertLog(log) {
      const { error } = await sb.from("workout_logs").insert({ id: log.id, client_id: log.clientId, data: log });
      // 23505 = taki trening już jest (poprzednia próba doszła, ale odpowiedź się zgubiła)
      if (error && error.code !== "23505") throw new Error(error.message);
    },
    async updateLog(log) {
      // funkcja w bazie zachowuje komentarz trenera i oznacza trening do ponownego przejrzenia
      const { error } = await sb.rpc("update_my_log", { p_id: log.id, p_data: log });
      if (error) throw new Error(error.message);
    },
    async deleteLog(id) {
      const { error } = await sb.rpc("delete_my_log", { p_id: id });
      if (error) throw new Error(error.message);
    },
    async requestSession(start, durationMin, note) {
      const { error } = await sb.rpc("request_session", { p_id: uid(), p_start: start, p_duration: durationMin, p_note: note.trim() });
      if (error) throw new Error(error.message);
    },
    async cancelSession(id, both = false) {
      const { error } = await sb.rpc("cancel_my_session", { p_id: id, p_both: both });
      if (error) throw new Error(error.message);
    },
    async requestSeries(weekday, time, durationMin, note) {
      const { error } = await sb.rpc("request_series", { p_id: uid(), p_weekday: weekday, p_time: time, p_duration: durationMin, p_note: note.trim() });
      if (error) throw new Error(error.message);
    },
    async endSeries(id) {
      const { error } = await sb.rpc("end_my_series", { p_id: id });
      if (error) throw new Error(error.message);
    },
    async joinWaitlist(start, durationMin) {
      const { error } = await sb.rpc("join_waitlist", { p_id: uid(), p_start: start, p_duration: durationMin });
      if (error) throw new Error(error.message);
    },
    async leaveWaitlist(id) {
      const { error } = await sb.from("waitlist").delete().eq("id", id);
      if (error) throw new Error(error.message);
    },
    async requestPackage(offerId, method, invoice) {
      const { error } = await sb.rpc("request_package", { p_id: uid(), p_offer_id: offerId, p_method: method, p_invoice: method === "invoice" ? (invoice ?? null) : null });
      if (error) throw new Error(error.message);
    },
    async cancelPackageRequest(id) {
      const { error } = await sb.rpc("cancel_package_request", { p_id: id });
      if (error) throw new Error(error.message);
    },
    async chooseProfile(id) {
      const { error } = await sb.rpc("choose_profile", { p_client: id });
      if (error) throw new Error(error.message);
    },
    async submitIntake(data) {
      const { error } = await sb.rpc("submit_intake", { p_data: data });
      if (error) throw new Error(error.message);
    },
    async giveConsent(version) {
      const { error } = await sb.rpc("give_consent", { p_version: version });
      if (error) throw new Error(error.message);
    },
    async deleteAccount() {
      const { error } = await sb.rpc("delete_my_account");
      if (error) throw new Error(error.message);
      await sb.auth.signOut({ scope: "local" });
    },
  };
}
