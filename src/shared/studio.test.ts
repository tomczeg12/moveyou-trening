import { describe, expect, it } from "vitest";
import { studioStats, type StudioData } from "./studio";

const ses = (id: string, trainerId: string, status: string, extra: object = {}) => ({ id, trainerId, clientName: "K", clientId: "c", start: "2026-11-10T10:00", durationMin: 60, kind: "1:1", status, note: "", createdBy: "trainer", updatedAt: 1, ...extra });
const pkg = (id: string, trainerId: string, price: number, paid: boolean) => ({ id, trainerId, clientName: "K", clientId: "c", name: "P", sessions: 4, kind: "1:1", price, purchasedAt: "2026-11-02", validUntil: null, paid, paidAt: null, note: "", status: "active", createdAt: 1 });

describe("podsumowanie studia", () => {
  it("liczy sesje, odwołania i sprzedaż na trenera", () => {
    const d = {
      trainers: [{ id: "a", name: "Ania", email: "" }, { id: "b", name: "Bartek", email: "" }],
      sessions: [ses("1", "a", "done"), ses("2", "a", "done"), ses("3", "a", "cancelled", { lateCancel: true }), ses("4", "a", "cancelled"), ses("5", "b", "no-show"), ses("6", "b", "done", { clientId: null })],
      packages: [pkg("p1", "a", 720, true), pkg("p2", "a", 1400, false), pkg("p3", "b", 190, true)],
    } as unknown as StudioData;
    const st = studioStats(d);
    expect(st.get("a")).toMatchObject({ done: 2, cancelledLate: 1, cancelledFree: 1, sold: 2, revenue: 2120, paid: 720, unpaid: 1400 });
    expect(st.get("b")).toMatchObject({ done: 0, noShow: 1, sold: 1, revenue: 190 });
  });
});
