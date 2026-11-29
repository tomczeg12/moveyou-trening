export type Id = string;

export interface Exercise {
  id: Id;
  name: string;
  aliases: string[];
  muscles: string[];
  pattern: string;
  equipment: string;
  /** Ćwiczenie jednostronne: zapis i przerwa "na rękę / nogę". */
  unilateral: boolean;
  videoUrl: string;
  /** Krótki film ruchu (pętla bez dźwięku) w Supabase Storage, bucket „filmy” (migracja 42). */
  clipUrl?: string;
  cues: string;
  /** Ćwiczenie z bazy studia: widzą je wszyscy trenerzy, zmienia tylko właściciel. */
  studio?: boolean;
}

/**
 * Wariant pozycji w planie:
 * 0 – na każdym treningu,
 * 1 – tygodnie nieparzyste (A1, B1…),
 * 2 – tygodnie parzyste (A2, B2…).
 */
export type Variant = 0 | 1 | 2;

export interface PlanItem {
  id: Id;
  exerciseId: Id;
  /** Litera grupy, np. "A". Etykieta to grupa + numer wariantu (A1, A2). */
  group: string;
  variant: Variant;
  sets: number;
  /** Zakres powtórzeń, np. "8-12". */
  reps: string;
  /** Powtórzenia w zapasie (RIR), np. "1-2". */
  rir: string;
  restSec: number;
  note: string;
  /** Ciężar ustalony przez trenera (kg). Aplikacja klienta zaczyna od niego kolejny trening. */
  targetKg?: number | null;
}

/** Rodzaj treningu: z trenerem (sesja w studiu) albo samodzielnie (klient sam, w aplikacji). */
export type TrainingMode = "trainer" | "self";

export interface Training {
  id: Id;
  name: string;
  note: string;
  items: PlanItem[];
  /** Rodzaj treningu; brak = nieokreślony (starsze plany: odczytywany z nazwy, np. „Trening 2 · z trenerem”). */
  mode?: TrainingMode;
}

export interface Program {
  id: Id;
  name: string;
  description: string;
  weeks: number;
  trainings: Training[];
  kind: "template" | "client";
  clientId: Id | null;
  /** Data startu planu klienta (YYYY-MM-DD). */
  startDate: string | null;
  sourceId: Id | null;
  /** Szablon udostępniony we wspólnej bibliotece MOVEYOU (inni trenerzy mogą go podejrzeć i skopiować). */
  shared?: boolean;
  /** Skąd pochodzi kopia z biblioteki: autor oryginału. */
  libraryAuthor?: string;
  updatedAt: number;
}

export type ClientStatus = "active" | "paused" | "archived";

export interface Client {
  id: Id;
  name: string;
  email: string;
  phone: string;
  goal: string;
  injuries: string;
  notes: string;
  status: ClientStatus;
  createdAt: number;
  /** Tylko do odczytu: klient zalogował się w aplikacji (konto połączone). Nie jest zapisywane. */
  appLinked?: boolean;
  /** Klient usunął konto w aplikacji i prosi o usunięcie danych (RODO). */
  deletionRequestedAt?: number;
}

export interface LoggedSet {
  itemId: Id;
  exerciseId: Id;
  n: number;
  kg: number;
  reps: number;
  rir: number | null;
  /** Trening na żywo: kiedy zapisano/poprawiono serię (ms) – przy tej samej serii wygrywa nowsza zmiana. */
  at?: number;
  /** Trening na żywo: seria cofnięta (wpis zostaje, żeby starsza kopia z drugiej strony jej nie przywróciła). */
  removed?: boolean;
}

export interface WorkoutLog {
  id: Id;
  clientId: Id;
  programId: Id;
  trainingId: Id;
  week: number;
  startedAt: number;
  endedAt: number | null;
  sets: LoggedSet[];
  reviewed: boolean;
  trainerComment: string;
  /** Notatka podopiecznego dla trenera, dodana przy zakończeniu treningu. */
  clientNote?: string;
  /** Kto zapisał trening: podopieczny w aplikacji czy trener w panelu. */
  source?: "app" | "trainer";
  /** Ostatnia poprawka treningu przez podopiecznego (po zakończeniu). */
  editedAt?: number;
  /** Dane przykładowe z trybu demo. */
  demo?: boolean;
}

export type SessionKind = "1:1" | "para" | "konsultacja";
/** requested – prośba klienta, confirmed – potwierdzona, done – odbyta, cancelled – odwołana, no-show – nieobecność. */
export type SessionStatus = "requested" | "confirmed" | "done" | "cancelled" | "no-show";

export interface Session {
  id: Id;
  /** Trener, do którego kalendarza należy sesja (z wiersza w bazie; nie zapisuje się w danych). Administrator ma
   *  w magazynie także sesje innych trenerów – ich „własne” widoki muszą je pomijać. */
  ownerId?: string;
  clientId: Id | null;
  /** Początek w czasie lokalnym studia, "YYYY-MM-DDTHH:mm". */
  start: string;
  durationMin: number;
  kind: SessionKind;
  status: SessionStatus;
  note: string;
  createdBy: "trainer" | "client";
  /** Trening zapisany w trybie sesji. */
  logId?: Id | null;
  /** Rozliczenie: brak/null = automatycznie z pakietu, "none" = bez pakietu, id = konkretny pakiet. */
  packageId?: Id | "none" | null;
  /** Sesja w parze: druga osoba (sesja jedna, w kalendarzu i aplikacji widzą ją obie). */
  partnerIds?: Id[];
  /** Sesja w parze: osoby, których nie było (sesja zeszła z pakietu raz, u nich widać nieobecność). */
  absentIds?: Id[];
  /** Sesja ze stałego terminu (id serii). */
  seriesId?: Id;
  /** Kto odwołał i kiedy (powiadomienie dla drugiej strony). */
  cancelledBy?: "client" | "trainer";
  cancelledAt?: number;
  /** Sesja w parze odwołana przez jedną z osób dla obojga: kto odwołał. */
  cancelledById?: Id;
  /** Trener odrzucił prośbę klienta o ten termin (a nie odwołał potwierdzoną sesję). */
  rejected?: boolean;
  /** Kiedy trener potwierdził prośbę klienta (powiadomienie w aplikacji). */
  confirmedAt?: number;
  /** Odwołanie później niż cancelHours przed: sesja schodzi z pakietu (jak nieobecność). */
  lateCancel?: boolean;
  /** Sesja w parze: osoby, które odwołały się później niż cancelHours przed. */
  lateCancelIds?: Id[];
  updatedAt: number;
}

/** Forma płatności: przelew, BLIK, na miejscu (potwierdza trener) albo Przelewy24 (automatycznie, docelowo). */
export type PayMethod = "transfer" | "blik" | "onsite" | "invoice" | "p24";

/** Formy płatności, które trener udostępnia klientom (ustawienia trenera). */
export type PayOption = "cash" | "transfer" | "invoice" | "p24";

/** Dane do faktury podane przez klienta przy zakupie pakietu. */
export interface InvoiceData {
  /** Nazwa firmy albo imię i nazwisko. */
  name: string;
  /** NIP (firma); puste = faktura dla osoby prywatnej. */
  nip: string;
  street: string;
  postal: string;
  city: string;
  /** Adres e-mail do wysłania faktury. */
  email: string;
}

export interface PackagePurchase {
  method: PayMethod;
  /** Faktura: dane nabywcy. */
  invoice?: InvoiceData;
  requestedAt: number;
  by: "client" | "trainer";
  offerId?: Id;
  confirmedAt?: number;
}

export interface PaymentInfo {
  /** Odbiorca przelewu (imię i nazwisko albo nazwa firmy). */
  recipient: string;
  /** Numer konta (IBAN). */
  iban: string;
  /** Numer telefonu do przelewu BLIK na telefon. */
  blik: string;
  /** Tytuł przelewu: {pakiet}, {klient}, {kwota} zostaną podmienione. */
  title: string;
  /** Dodatkowa informacja, np. „płatność do 3 dni od zakupu”. */
  note: string;
}

/** Wpis na liście oczekujących: klient czeka, aż zwolni się zajęta godzina. */
export interface WaitEntry {
  id: Id;
  clientId: Id;
  start: string;
  durationMin: number;
  createdAt: number;
}

/** Stały termin: co tydzień ten sam dzień i godzina. Sesje powstają z niego automatycznie, od razu potwierdzone. */
export interface SessionSeries {
  id: Id;
  clientId: Id;
  /** Para: druga osoba (sesje w parze). */
  partnerIds?: Id[];
  /** Dzień tygodnia 1 (pon) … 7 (niedz). */
  weekday: number;
  /** "HH:mm" */
  time: string;
  durationMin: number;
  kind: SessionKind;
  /** requested = prośba klienta, active = obowiązuje, ended = zakończony, rejected = odrzucona prośba. */
  status: "requested" | "active" | "ended" | "rejected";
  /** Od kiedy (YYYY-MM-DD) i do kiedy włącznie (null = bez końca). */
  startDate: string;
  endDate: string | null;
  note: string;
  createdBy: "trainer" | "client";
  endedBy?: "trainer" | "client";
  createdAt: number;
  updatedAt: number;
}

/** Godziny pracy i zasady rezerwacji trenera (jeden dokument „availability”). */
export interface Availability {
  id: "availability";
  /** Dzień tygodnia 1 (pon) … 7 (niedz) → okno pracy [od, do] w formacie "HH:mm"; brak = wolne. */
  days: Partial<Record<"1" | "2" | "3" | "4" | "5" | "6" | "7", [string, string]>>;
  slotMin: number;
  bookingDays: number;
  minNoticeHours: number;
  cancelHours: number;
  selfBooking: boolean;
  /** Cennik pakietów do szybkiej sprzedaży. */
  offers?: PackageOffer[];
  /** Formy płatności dostępne dla klientów przy zakupie pakietu; brak = gotówka i BLIK / przelew. */
  payMethods?: PayOption[];
  /** Czy nieobecność (lub odwołanie po terminie) zużywa sesję z pakietu. Domyślnie tak. */
  noShowCounts?: boolean;
  /** Ulubione szablony (własne i z biblioteki), wyświetlane na górze listy planów. */
  favoritePlans?: Id[];
  /** Dane do płatności za pakiety (przelew, BLIK) – klient widzi je przy nieopłaconym pakiecie. */
  payment?: PaymentInfo;
}

export type PackageKind = SessionKind | "any";

/** Pozycja cennika. */
export interface PackageOffer {
  id: Id;
  name: string;
  sessions: number;
  kind: PackageKind;
  price: number;
  validDays: number | null;
}

/** Pakiet sesji kupiony przez klienta. Saldo liczy się z odbytych sesji w kalendarzu. */
export interface Package {
  id: Id;
  clientId: Id;
  name: string;
  sessions: number;
  kind: PackageKind;
  /** Cena w zł. */
  price: number;
  /** Data zakupu (YYYY-MM-DD); sesje wcześniejsze z niego nie schodzą. */
  purchasedAt: string;
  /** Ważny do (YYYY-MM-DD włącznie); null = bez terminu. */
  validUntil: string | null;
  paid: boolean;
  paidAt: string | null;
  note: string;
  /** pending = zamówiony przez klienta w aplikacji, czeka na potwierdzenie wpłaty przez trenera. */
  status: "active" | "closed" | "pending";
  /** Ważność w dniach z cennika – przy zamówieniu ważność liczy się od dnia potwierdzenia. */
  validDays?: number | null;
  /** Zakup w aplikacji: forma płatności i daty. */
  purchase?: PackagePurchase;
  /** Pakiet w parze: druga osoba korzysta z tego samego salda bez osobnego zakupu (clientId = kto kupił). */
  partnerIds?: Id[];
  /** Sesje zużyte przed wpisaniem pakietu do aplikacji (poza kalendarzem). Zmniejszają saldo. */
  usedBefore?: number;
  createdAt: number;
}
