import { describe, expect, it } from "vitest";
import { toMs } from "./calendar";
import { addDaysISO as add, clientRemaining, confirmPurchase, consumes, currentPackage, daysBetweenISO, packageAlerts, packageUsage, pairPartners, presentPeople, withPair } from "./packages";
import type { Package, Session } from "./types";

const now = toMs("2026-11-24T10:00");
const pkg = (id: string, purchasedAt: string, sessions: number, extra: Partial<Package> = {}): Package => ({
  id, clientId: "c1", name: `Pakiet ${sessions}`, sessions, kind: "1:1", price: 160 * sessions, purchasedAt, validUntil: null,
  paid: true, paidAt: purchasedAt, note: "", status: "active", createdAt: 0, ...extra,
});
const ses = (id: string, start: string, status: Session["status"], extra: Partial<Session> = {}): Session => ({
  id, clientId: "c1", start, durationMin: 60, kind: "1:1", status, note: "", createdBy: "trainer", updatedAt: 0, ...extra,
});

describe("pakiety sesji", () => {
  it("odbyte sesje schodzą z najstarszego pakietu, potem z następnego", () => {
    const pk = [pkg("p1", "2026-10-01", 2), pkg("p2", "2026-11-01", 10)];
    const ss = [ses("s1", "2026-10-05T17:00", "done"), ses("s2", "2026-10-12T17:00", "done"), ses("s3", "2026-11-03T17:00", "done")];
    const u = packageUsage(pk, ss, now);
    expect(u.balances.get("p1")!.remaining).toBe(0);
    expect(u.balances.get("p2")!.remaining).toBe(9);
    expect(currentPackage(u, "c1")!.pkg.id).toBe("p2");
    expect(clientRemaining(u, "c1")).toBe(9);
  });
  it("sesja sprzed zakupu, odwołana, konsultacja i 'bez pakietu' nie schodzą; nieobecność schodzi", () => {
    const pk = [pkg("p1", "2026-11-01", 10)];
    const ss = [
      ses("a", "2026-10-20T17:00", "done"),
      ses("b", "2026-11-02T17:00", "cancelled"),
      ses("c", "2026-11-03T17:00", "done", { kind: "konsultacja" }),
      ses("d", "2026-11-04T17:00", "done", { packageId: "none" }),
      ses("e", "2026-11-05T17:00", "no-show"),
    ];
    const u = packageUsage(pk, ss, now);
    expect(u.balances.get("p1")!.used.map((s) => s.id)).toEqual(["e"]);
    expect(u.unbilled.map((s) => s.id)).toEqual(["a"]);
    expect(packageUsage(pk, ss, now, false).balances.get("p1")!.remaining).toBe(10);
    expect(consumes(ses("x", "2026-11-05T17:00", "no-show"), false)).toBe(false);
  });
  it("ważność i rodzaj pakietu", () => {
    const pk = [pkg("p1", "2026-10-01", 5, { validUntil: "2026-10-31" }), pkg("pp", "2026-10-01", 5, { kind: "para" })];
    const ss = [ses("s1", "2026-11-02T17:00", "done"), ses("s2", "2026-10-10T17:00", "done", { kind: "para" })];
    const u = packageUsage(pk, ss, now);
    expect(u.unbilled.map((s) => s.id)).toEqual(["s1"]);
    expect(u.balances.get("pp")!.remaining).toBe(4);
    expect(u.balances.get("p1")!.expired).toBe(true);
  });
  it("ręczne przypisanie do konkretnego pakietu", () => {
    const pk = [pkg("p1", "2026-10-01", 5), pkg("p2", "2026-10-15", 5)];
    const u = packageUsage(pk, [ses("s1", "2026-11-02T17:00", "done", { packageId: "p2" })], now);
    expect(u.balances.get("p1")!.remaining).toBe(5);
    expect(u.balances.get("p2")!.remaining).toBe(4);
  });
  it("zaplanowane sesje i alerty: mało sesji, nieopłacony, wygasa, do rozliczenia", () => {
    const pk = [pkg("p1", "2026-11-01", 4, { paid: false, paidAt: null, validUntil: "2026-12-01" })];
    const ss = [ses("s1", "2026-11-03T17:00", "done"), ses("s2", "2026-11-10T17:00", "done"), ses("s3", "2026-11-26T17:00", "confirmed")];
    const u = packageUsage(pk, ss, now);
    expect(u.balances.get("p1")!.planned).toBe(1);
    const kinds = packageAlerts(u, ["c1"], now).map((a) => a.kind);
    expect(kinds).toEqual(expect.arrayContaining(["low", "unpaid", "expiring"]));
    const u2 = packageUsage([], [ses("x", "2026-11-03T17:00", "done")], now);
    expect(packageAlerts(u2, ["c1"], now).map((a) => a.kind)).toEqual(["unbilled"]);
  });
});

describe("ważność pakietu", () => {
  it("dni między datami i z powrotem (także przez zmianę czasu)", () => {
    expect(daysBetweenISO("2026-11-25", "2026-12-25")).toBe(30);
    expect(daysBetweenISO("2026-03-01", "2026-04-15")).toBe(45);
    for (const [d, n] of [["2026-03-20", 45], ["2026-10-20", 30], ["2026-12-31", 90]] as const) expect(daysBetweenISO(d, add(d, n))).toBe(n);
  });
});

describe("sesje wykorzystane przed wpisaniem pakietu", () => {
  it("zmniejszają saldo razem z sesjami z kalendarza", () => {
    const pkg = { id: "p", clientId: "c", name: "Pakiet 8", sessions: 8, kind: "1:1" as const, price: 0, purchasedAt: "2026-11-01", validUntil: null, paid: true, paidAt: null, note: "", status: "active" as const, createdAt: 1, usedBefore: 3 };
    const done = { id: "s1", clientId: "c", start: "2026-11-10T10:00", durationMin: 60, kind: "1:1" as const, status: "done" as const, note: "", createdBy: "trainer" as const, updatedAt: 1 };
    const u = packageUsage([pkg], [done], toMs("2026-11-20T10:00"));
    expect(u.balances.get("p")!.remaining).toBe(4);
    expect(clientRemaining(u, "c")).toBe(4);
  });
});

describe("pakiet w parze", () => {
  const pkg = { id: "para", clientId: "tomek", partnerIds: ["anna"], name: "Pakiet 8 sesji w parze", sessions: 8, kind: "para" as const, price: 2080, purchasedAt: "2026-11-01", validUntil: null, paid: false, paidAt: null, note: "", status: "active" as const, createdAt: 1 };
  const ses = (id: string, clientId: string, start: string, extra: object = {}) => ({ id, clientId, start, durationMin: 60, kind: "para" as const, status: "done" as const, note: "", createdBy: "trainer" as const, updatedAt: 1, ...extra });
  it("wspólne saldo: wspólna sesja schodzi raz, obie osoby widzą ten sam stan", () => {
    const u = packageUsage([pkg], [ses("s1", "tomek", "2026-11-10T10:00", { partnerIds: ["anna"] }), ses("s2", "anna", "2026-11-12T10:00")], toMs("2026-11-20T10:00"));
    expect(u.balances.get("para")!.remaining).toBe(6);
    expect(clientRemaining(u, "tomek")).toBe(6);
    expect(clientRemaining(u, "anna")).toBe(6);
    expect(currentPackage(u, "anna")!.pkg.id).toBe("para");
    expect(u.unbilled).toEqual([]);
  });
  it("osoba spoza pary nie korzysta z pakietu", () => {
    const u = packageUsage([pkg], [ses("s3", "kasia", "2026-11-10T10:00")], toMs("2026-11-20T10:00"));
    expect(u.balances.get("para")!.remaining).toBe(8);
    expect(u.unbilled.map((x) => x.id)).toEqual(["s3"]);
  });
  it("alert o płatności tylko dla kupującego, o saldzie dla obojga", () => {
    const u = packageUsage([{ ...pkg, sessions: 2 }], [], toMs("2026-11-20T10:00"));
    const a = packageAlerts(u, ["tomek", "anna"], toMs("2026-11-20T10:00"));
    expect(a.filter((x) => x.kind === "unpaid").map((x) => x.clientId)).toEqual(["tomek"]);
    expect(a.filter((x) => x.kind === "low").map((x) => x.clientId)).toEqual(["tomek", "anna"]);
  });
});

describe("sesja z parą od razu", () => {
  const pair = { id: "para", clientId: "tomek", partnerIds: ["anna"], name: "Para", sessions: 8, kind: "para" as const, price: 0, purchasedAt: "2026-11-01", validUntil: "2027-01-31", paid: true, paidAt: null, note: "", status: "active" as const, createdAt: 1 };
  const ses = { id: "s", clientId: "anna", start: "2026-11-27T10:00", durationMin: 60, kind: "1:1" as const, status: "requested" as const, note: "", createdBy: "client" as const, updatedAt: 1 };
  it("prośba osoby z pary staje się sesją w parze z drugą osobą", () => {
    expect(withPair(ses, [pair], "2026-11-25")).toMatchObject({ kind: "para", partnerIds: ["tomek"] });
  });
  it("konsultacja, osoba bez pary i wygasły pakiet bez zmian", () => {
    expect(withPair({ ...ses, kind: "konsultacja" }, [pair], "2026-11-25").kind).toBe("konsultacja");
    expect(withPair({ ...ses, clientId: "kasia" }, [pair], "2026-11-25").partnerIds).toBeUndefined();
    expect(pairPartners([pair], "anna", "2027-02-01")).toEqual([]);
  });
  it("nieobecna osoba nie jest na liście obecnych", () => {
    expect(presentPeople({ clientId: "tomek", partnerIds: ["anna"], absentIds: ["anna"] })).toEqual(["tomek"]);
  });
});

describe("zakup pakietu w aplikacji", () => {
  const pending = { id: "z", clientId: "tomek", name: "Pakiet 4 sesji", sessions: 4, kind: "1:1" as const, price: 760, purchasedAt: "2026-11-20", validUntil: null, validDays: 45, paid: false, paidAt: null, note: "", status: "pending" as const, createdAt: 1, purchase: { method: "blik" as const, requestedAt: 1, by: "client" as const } };
  const done = { id: "s", clientId: "tomek", start: "2026-11-24T10:00", durationMin: 60, kind: "1:1" as const, status: "done" as const, note: "", createdBy: "trainer" as const, updatedAt: 1 };
  it("niepotwierdzony pakiet nie zużywa się na sesje i nie liczy do salda", () => {
    const u = packageUsage([pending], [done], toMs("2026-11-25T10:00"));
    expect(u.balances.get("z")!.remaining).toBe(4);
    expect(u.unbilled.map((x) => x.id)).toEqual(["s"]);
    expect(clientRemaining(u, "tomek")).toBe(0);
    expect(currentPackage(u, "tomek")).toBeUndefined();
    expect(packageAlerts(u, ["tomek"], toMs("2026-11-25T10:00")).map((a) => a.kind)).toEqual(["pending", "unbilled"]);
  });
  it("potwierdzenie: opłacony, aktywny, ważność od dnia potwierdzenia", () => {
    expect(confirmPurchase(pending, "2026-11-26", 5)).toMatchObject({ status: "active", paid: true, paidAt: "2026-11-26", purchasedAt: "2026-11-26", validUntil: "2027-01-10", purchase: { confirmedAt: 5 } });
  });
});

describe("sesja, której czas minął", () => {
  it("potwierdzona i zakończona schodzi z pakietu; trwająca i przyszła są zaplanowane", () => {
    const pk = [pkg("p1", "2026-11-01", 8, { usedBefore: 1 })];
    const at = toMs("2026-11-27T11:30");
    const ss = [ses("dzis", "2026-11-27T10:00", "confirmed"), ses("trwa", "2026-11-27T11:00", "confirmed"), ses("jutro", "2026-11-28T10:00", "confirmed")];
    const b = packageUsage(pk, ss, at).balances.get("p1")!;
    expect(b.remaining).toBe(6);
    expect(b.used.map((x) => x.id)).toEqual(["dzis"]);
    expect(b.planned).toBe(2);
    expect(consumes(ses("x", "2026-11-27T10:00", "confirmed"))).toBe(false);
  });
});
