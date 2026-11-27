import { dateOf, toLocal, toMs } from "./calendar";
import type { Id, Package, PackageOffer, PayMethod, Session } from "./types";

export const defaultOffers = (): PackageOffer[] => [
  // ceny startowe z zakresu ze strony MOVEYOU (160–190 zł za 60 min, w parze 230–290 zł); do zmiany w cenniku
  { id: "oferta-1", name: "Pojedyncza sesja", sessions: 1, kind: "1:1", price: 190, validDays: 30 },
  { id: "oferta-4", name: "Pakiet 4 sesji", sessions: 4, kind: "1:1", price: 720, validDays: 45 },
  { id: "oferta-10", name: "Pakiet 10 sesji", sessions: 10, kind: "1:1", price: 1600, validDays: 90 },
  { id: "oferta-para-10", name: "Pakiet 10 sesji w parze", sessions: 10, kind: "para", price: 2300, validDays: 90 },
];

/** Osoby korzystające z pakietu: kupujący i (pakiet w parze) druga osoba. */
export const packageMembers = (p: Pick<Package, "clientId" | "partnerIds">): Id[] => [p.clientId, ...(p.partnerIds ?? [])].filter(Boolean);
export const isMember = (p: Pick<Package, "clientId" | "partnerIds">, clientId: Id | null | undefined) => !!clientId && packageMembers(p).includes(clientId);
/** Osoby na sesji: klient i (sesja w parze) druga osoba. */
export const sessionPeople = (s: Pick<Session, "clientId" | "partnerIds">): Id[] => [s.clientId, ...(s.partnerIds ?? [])].filter((x): x is Id => !!x);

/** Druga osoba z aktywnego pakietu w parze klienta – sesja z tym klientem od razu jest sesją w parze. */
export function pairPartners(packages: Package[], clientId: Id | null | undefined, today: string): Id[] {
  if (!clientId) return [];
  const p = packages
    .filter((x) => x.kind === "para" && x.status === "active" && (!x.validUntil || x.validUntil >= today) && packageMembers(x).length > 1 && isMember(x, clientId))
    .sort((a, b) => a.purchasedAt.localeCompare(b.purchasedAt))[0];
  return p ? packageMembers(p).filter((id) => id !== clientId) : [];
}

/** Uzupełnia sesję klienta z pakietem w parze o drugą osobę (rodzaj „w parze”). Konsultacje i ustawione pary bez zmian. */
export function withPair(s: Session, packages: Package[], today: string): Session {
  if (!s.clientId || s.kind === "konsultacja" || s.partnerIds?.length) return s;
  const partners = pairPartners(packages, s.clientId, today);
  return partners.length ? { ...s, kind: "para", partnerIds: partners } : s;
}

/** Osoby faktycznie obecne na sesji (bez zaznaczonych jako nieobecne). */
export const presentPeople = (s: Pick<Session, "clientId" | "partnerIds" | "absentIds">): Id[] => sessionPeople(s).filter((id) => !(s.absentIds ?? []).includes(id));

export interface PackageBalance {
  pkg: Package;
  used: Session[];
  remaining: number;
  /** Potwierdzone przyszłe sesje klienta, które zejdą z tego pakietu, jeśli się odbędą. */
  planned: number;
  expired: boolean;
}

export interface Usage {
  balances: Map<Id, PackageBalance>;
  /** Odbyte sesje, które nie zeszły z żadnego pakietu: do rozliczenia. */
  unbilled: Session[];
}

/** Koniec sesji (ms). */
const endMs = (s: Session) => toMs(s.start) + s.durationMin * 60_000;

/**
 * Sesje, które zużywają pakiet: odbyte i (domyślnie) nieobecności; konsultacje nie.
 * Potwierdzona sesja, której czas już minął, liczy się jak odbyta (trener nie musi jej zamykać ręcznie;
 * gdy klient nie przyszedł albo odwołał, trener zmienia status i saldo się poprawia).
 */
export function consumes(s: Session, noShowCounts = true, now?: number): boolean {
  if (!s.clientId || s.packageId === "none" || s.kind === "konsultacja") return false;
  if (s.status === "confirmed") return now !== undefined && endMs(s) <= now;
  // odwołanie później niż cancelHours przed liczy się jak nieobecność
  return s.status === "done" || (noShowCounts && (s.status === "no-show" || (s.status === "cancelled" && !!s.lateCancel)));
}

const fits = (p: Package, s: Session) => (p.kind === "any" || p.kind === s.kind) && dateOf(s.start) >= p.purchasedAt && (!p.validUntil || dateOf(s.start) <= p.validUntil);

/**
 * Saldo pakietów: sesje wskazane ręcznie schodzą z wybranego pakietu, pozostałe automatycznie
 * z najstarszego pasującego pakietu z wolnymi sesjami (ważnego w dniu sesji, tego samego rodzaju).
 */
export function packageUsage(packages: Package[], sessions: Session[], now = Date.now(), noShowCounts = true): Usage {
  const balances = new Map<Id, PackageBalance>();
  const today = toLocal(now).slice(0, 10);
  for (const p of packages)
    balances.set(p.id, { pkg: p, used: [], remaining: p.sessions - Math.max(0, p.usedBefore ?? 0), planned: 0, expired: !!p.validUntil && p.validUntil < today });
  const unbilled: Session[] = [];
  const consumed = sessions.filter((s) => consumes(s, noShowCounts, now)).sort((a, b) => a.start.localeCompare(b.start));

  const take = (b: PackageBalance, s: Session) => {
    b.used.push(s);
    b.remaining -= 1;
  };
  // najpierw ręcznie przypisane
  for (const s of consumed.filter((x) => x.packageId && x.packageId !== "none")) {
    const b = balances.get(s.packageId as Id);
    if (b && isMember(b.pkg, s.clientId)) take(b, s);
    else unbilled.push(s);
  }
  // potem automatycznie, od najstarszego pakietu
  const byAge = [...packages].sort((a, b) => a.purchasedAt.localeCompare(b.purchasedAt) || a.createdAt - b.createdAt);
  for (const s of consumed.filter((x) => !x.packageId)) {
    const p = byAge.find((q) => isMember(q, s.clientId) && q.status === "active" && fits(q, s) && balances.get(q.id)!.remaining > 0);
    if (p) take(balances.get(p.id)!, s);
    else unbilled.push(s);
  }
  // zaplanowane sesje: kolejno do pakietów z wolnym saldem
  const left = new Map([...balances].map(([id, b]) => [id, b.remaining]));
  for (const s of sessions
    .filter((x) => x.clientId && x.status === "confirmed" && x.kind !== "konsultacja" && x.packageId !== "none" && endMs(x) > now)
    .sort((a, b) => a.start.localeCompare(b.start))) {
    const p = s.packageId ? packages.find((q) => q.id === s.packageId) : byAge.find((q) => isMember(q, s.clientId) && q.status === "active" && fits(q, s) && (left.get(q.id) ?? 0) > 0);
    if (p && (left.get(p.id) ?? 0) > 0) {
      left.set(p.id, left.get(p.id)! - 1);
      balances.get(p.id)!.planned += 1;
    }
  }
  return { balances, unbilled: unbilled.sort((a, b) => a.start.localeCompare(b.start)) };
}

/** Bieżący pakiet klienta: najstarszy aktywny, ważny i z wolnymi sesjami; w przeciwnym razie ostatnio kupiony. */
export function currentPackage(usage: Usage, clientId: Id): PackageBalance | undefined {
  const mine = [...usage.balances.values()].filter((b) => isMember(b.pkg, clientId)).sort((a, b) => a.pkg.purchasedAt.localeCompare(b.pkg.purchasedAt));
  return mine.find((b) => b.pkg.status === "active" && !b.expired && b.remaining > 0) ?? mine.filter((b) => b.pkg.status !== "pending").at(-1);
}

/** Wolne sesje klienta we wszystkich aktywnych, ważnych pakietach. */
export function clientRemaining(usage: Usage, clientId: Id): number {
  return [...usage.balances.values()].filter((b) => isMember(b.pkg, clientId) && b.pkg.status === "active" && !b.expired).reduce((n, b) => n + Math.max(0, b.remaining), 0);
}

export interface PackageAlert {
  kind: "low" | "empty" | "expiring" | "unpaid" | "unbilled" | "pending";
  clientId: Id;
  text: string;
}

export function packageAlerts(usage: Usage, activeClients: Id[], now = Date.now()): PackageAlert[] {
  const out: PackageAlert[] = [];
  const day = 864e5;
  for (const cid of activeClients) {
    const bal = [...usage.balances.values()].filter((b) => isMember(b.pkg, cid) && b.pkg.status === "active");
    if (!bal.length) continue;
    const valid = bal.filter((b) => !b.expired);
    const left = valid.reduce((n, b) => n + Math.max(0, b.remaining), 0);
    const planned = valid.reduce((n, b) => n + b.planned, 0);
    if (left === 0) out.push({ kind: "empty", clientId: cid, text: "Pakiet wykorzystany, czas na przedłużenie" });
    else if (left <= 2) out.push({ kind: "low", clientId: cid, text: `Zostały ${left} ${left === 1 ? "sesja" : "sesje"} w pakiecie${planned >= left ? ", wszystkie już zaplanowane" : ""}` });
    for (const b of valid) {
      if (b.pkg.validUntil && b.remaining > 0) {
        const days = Math.ceil((toMs(`${b.pkg.validUntil}T23:59`) - now) / day);
        if (days <= 14) out.push({ kind: "expiring", clientId: cid, text: `${b.pkg.name} wygasa za ${days} dni, zostało ${b.remaining}` });
      }
    }
    for (const b of bal) if (!b.pkg.paid && b.pkg.clientId === cid) out.push({ kind: "unpaid", clientId: cid, text: `Nieopłacony: ${b.pkg.name} (${fmtZl(b.pkg.price)})` });
  }
  for (const b of usage.balances.values())
    if (b.pkg.status === "pending" && activeClients.includes(b.pkg.clientId))
      out.push({ kind: "pending", clientId: b.pkg.clientId, text: `Zamówił w aplikacji: ${b.pkg.name} (${fmtZl(b.pkg.price)}, ${payMethodLabel(b.pkg.purchase?.method)}) – potwierdź po wpłacie` });
  const unbilled = new Map<Id, number>();
  for (const s of usage.unbilled) if (s.clientId) unbilled.set(s.clientId, (unbilled.get(s.clientId) ?? 0) + 1);
  for (const [cid, n] of unbilled) out.push({ kind: "unbilled", clientId: cid, text: `${n} ${n === 1 ? "odbyta sesja" : "odbyte sesje"} bez pakietu do rozliczenia` });
  return out;
}

export const fmtZl = (n: number) => `${n.toLocaleString("pl-PL", { maximumFractionDigits: 2 })} zł`;

/** Liczba dni między datami (YYYY-MM-DD), np. zakup → ważny do. */
export function daysBetweenISO(from: string, to: string): number {
  const d = (x: string) => {
    const [y, m, dd] = x.split("-").map(Number);
    return Date.UTC(y, m - 1, dd);
  };
  return Math.round((d(to) - d(from)) / 864e5);
}

export function addDaysISO(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const dt = new Date(y, m - 1, d + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

export const payMethodLabel = (m?: PayMethod) =>
  m === "blik" ? "BLIK" : m === "transfer" ? "BLIK / przelew" : m === "onsite" ? "gotówka" : m === "invoice" ? "faktura" : m === "p24" ? "Przelewy24" : "płatność";

/** Potwierdzenie zamówienia przez trenera: opłacony, aktywny, ważność liczona od dziś. */
export function confirmPurchase(p: Package, today: string, now = Date.now()): Package {
  return {
    ...p,
    status: "active",
    paid: true,
    paidAt: today,
    purchasedAt: today,
    validUntil: p.validDays ? addDaysISO(today, p.validDays) : null,
    purchase: p.purchase ? { ...p.purchase, confirmedAt: now } : undefined,
  };
}

/** „1 sesja”, „3 sesje”, „5 sesji”, „22 sesje”. */
export function sesje(n: number): string {
  const word = n === 1 ? "sesja" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? "sesje" : "sesji";
  return `${n} ${word}`;
}
