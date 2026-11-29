import { useMemo, useState } from "react";
import { useStore } from "../data/store";
import { defaultAvailability, fmtSessionDate } from "../../shared/domain/calendar";
import { invoiceText } from "../../shared/domain/payment";
import { addDaysISO, clientRemaining, confirmPurchase, daysBetweenISO, currentPackage, isMember, packageMembers, payMethodLabel, defaultOffers, fmtZl, packageUsage, sesje, type PackageBalance, type Usage } from "../../shared/domain/packages";
import { todayISO, uid } from "../../shared/domain/plan";
import type { Client, Package, PackageKind } from "../../shared/domain/types";
import { ConfirmButton, Field, Modal } from "./ui";
import { namesOf, nameOf, usePeople } from "../names";
import { DateInput } from "../../shared/DateInput";
import { useOrg } from "../org";

export const kindName = (k: PackageKind) => (k === "any" ? "dowolne sesje" : k === "1:1" ? "1:1" : k === "para" ? "w parze" : "konsultacje");

/** Saldo pakietów liczone z kalendarza (wspólne dla całego panelu). */
export function usePackages(): { usage: Usage; offers: ReturnType<typeof defaultOffers>; noShowCounts: boolean } {
  const s = useStore();
  const av = s.settings.find((x) => x.id === "availability") ?? defaultAvailability();
  const noShowCounts = av.noShowCounts ?? true;
  // co 5 minut na nowo: sesja, która właśnie się skończyła, schodzi z pakietu bez odświeżania strony
  const tick = Math.floor(Date.now() / 300_000);
  const usage = useMemo(() => packageUsage(s.packages, s.sessions, tick * 300_000 + 299_999, noShowCounts), [s.packages, s.sessions, noShowCounts, tick]);
  return { usage, offers: av.offers?.length ? av.offers : defaultOffers(), noShowCounts };
}

/** Ołówek do edycji wiersza listy. */
export function EditButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="icon-btn edit-btn" aria-label={label} title="Edytuj" onClick={onClick}>
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M4 20h4L19 9l-4-4L4 16v4z" />
        <path d="M13.5 6.5l4 4" />
      </svg>
    </button>
  );
}

export function BalanceBar({ b }: { b: PackageBalance }) {
  const used = b.pkg.sessions - b.remaining;
  const pct = Math.min(100, (used / Math.max(1, b.pkg.sessions)) * 100);
  const low = b.remaining <= 2;
  return (
    <span className={`balance ${low ? "low" : ""}`} title={`${used} z ${b.pkg.sessions} wykorzystane`}>
      <span className="balance-bar">
        <i style={{ width: `${pct}%` }} />
      </span>
      <b className="num">
        {b.remaining < 0 ? `przekroczony o ${-b.remaining}` : `zostało ${b.remaining}`}
      </b>
      <span className="muted small num">
        z {b.pkg.sessions}
        {b.planned ? ` · ${b.planned} zaplanowane` : ""}
      </span>
    </span>
  );
}

/** Karta pakietów w widoku klienta. */
export function ClientPackages({ client }: { client: Client }) {
  const s = useStore();
  const named = usePeople();
  const { usage } = usePackages();
  const [form, setForm] = useState<Package | "new" | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const mine = [...usage.balances.values()].filter((b) => isMember(b.pkg, client.id)).sort((a, b) => b.pkg.purchasedAt.localeCompare(a.pkg.purchasedAt));
  const cur = currentPackage(usage, client.id);
  const unbilled = usage.unbilled.filter((x) => x.clientId === client.id);

  return (
    <section className="card">
      <div className="card-head">
        <h2>Pakiety</h2>
        <button className="btn small" onClick={() => setForm("new")}>
          Sprzedaj pakiet
        </button>
      </div>
      <PendingOrders clientId={client.id} />
      {cur ? (
        <div className="pkg-current">
          <div>
            <b>{cur.pkg.name}</b>
            <span className="muted small">
              {" "}
              · {kindName(cur.pkg.kind)} · {cur.pkg.validUntil ? `ważny do ${cur.pkg.validUntil}` : "bez terminu"}
              {cur.expired ? " · wygasł" : ""}
            </span>
          </div>
          <BalanceBar b={cur} />
          {clientRemaining(usage, client.id) > Math.max(0, cur.remaining) && (
            <span className="muted small">W kolejnych pakietach: {sesje(clientRemaining(usage, client.id) - Math.max(0, cur.remaining))}.</span>
          )}
          {!cur.pkg.paid && (
            <span className="pkg-unpaid">
              <span className="pill warn">nieopłacony {fmtZl(cur.pkg.price)}</span>
              <button className="link" onClick={() => s.savePackage({ ...cur.pkg, paid: true, paidAt: todayISO() }).then(() => s.toast("Oznaczono jako opłacony"))}>
                Oznacz jako opłacony
              </button>
            </span>
          )}
        </div>
      ) : (
        <p className="muted small">Klient nie ma pakietu.</p>
      )}
      {unbilled.length > 0 && (
        <p className="pkg-unbilled small">
          Do rozliczenia: {unbilled.length} {unbilled.length === 1 ? "odbyta sesja" : "odbyte sesje"} bez pakietu ({unbilled.map((x) => fmtSessionDate(x.start)).join(", ")}).
        </p>
      )}
      {mine.length > 0 && (
        <ul className="rows pkg-list">
          {mine.map((b) => (
            <li key={b.pkg.id}>
              <div className="pkg-line">
                <button className="row-link pkg-row" onClick={() => setOpen(open === b.pkg.id ? null : b.pkg.id)} aria-expanded={open === b.pkg.id}>
                  <span>
                    <b>{b.pkg.name}</b>
                    <span className="muted small">
                      {" "}
                      · od {b.pkg.purchasedAt}
                      {b.pkg.status === "closed" ? " · zamknięty" : ""}
                      {packageMembers(b.pkg).length > 1 ? ` · wspólny z ${namesOf(named, packageMembers(b.pkg).filter((id) => id !== client.id))}` : ""}
                    </span>
                  </span>
                  <span className="row-meta num">
                    {b.pkg.sessions - b.remaining}/{b.pkg.sessions} · {fmtZl(b.pkg.price)} {b.pkg.paid ? "" : "· nieopłacony"}
                  </span>
                </button>
                <EditButton label={`Edytuj pakiet ${b.pkg.name}`} onClick={() => setForm(b.pkg)} />
              </div>
              {open === b.pkg.id && (
                <div className="pkg-detail">
                  {b.used.length ? (
                    <p className="small">Wykorzystane: {b.used.map((x) => `${fmtSessionDate(x.start)}${x.status === "no-show" ? " (nieobecność)" : ""}`).join(" · ")}</p>
                  ) : (
                    <p className="muted small">Jeszcze bez wykorzystanych sesji.</p>
                  )}
                  {b.pkg.note && <p className="muted small">{b.pkg.note}</p>}
                  <button className="btn ghost small" onClick={() => setForm(b.pkg)}>
                    Edytuj
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {form && <PackageForm client={client} pkg={form === "new" ? undefined : form} usedCount={form === "new" ? 0 : (usage.balances.get(form.id)?.used.length ?? 0)} onClose={() => setForm(null)} />}
    </section>
  );
}

/** Sprzedaż nowego pakietu (z cennika) albo edycja istniejącego. */
export function PackageForm({ client, pkg, usedCount, onClose }: { client?: Client; pkg?: Package; usedCount: number; onClose: () => void }) {
  const s = useStore();
  const { offers } = usePackages();
  const org = useOrg();
  // administrator: klienci całego studia (pakiet zapisze się u trenera klienta – migracja 40); trener: swoi
  const own = s.clients.filter((c) => c.status !== "archived").map((c) => ({ id: c.id, name: c.name, trainerId: org.me ?? "" }));
  const ownIds = new Set(own.map((c) => c.id));
  const clients = [...own, ...(org.admin ? org.clients.filter((c) => !ownIds.has(c.id)) : [])].sort((a, b) => a.name.localeCompare(b.name, "pl"));
  const trainerOf = (id: string) => clients.find((c) => c.id === id)?.trainerId;
  const fromOffer = (o = offers[0]): Package => ({
    id: uid(),
    clientId: client?.id ?? clients[0]?.id ?? "",
    name: o?.name ?? "Pakiet",
    sessions: o?.sessions ?? 10,
    kind: o?.kind ?? "1:1",
    price: o?.price ?? 0,
    purchasedAt: todayISO(),
    validUntil: o?.validDays ? addDaysISO(todayISO(), o.validDays) : null,
    paid: false,
    paidAt: null,
    note: "",
    status: "active",
    createdAt: Date.now(),
  });
  const [p, setP] = useState<Package>(pkg ?? fromOffer());
  const [offerId, setOfferId] = useState(pkg ? "" : (offers[0]?.id ?? ""));
  const set = <K extends keyof Package>(k: K, v: Package[K]) => setP((x) => ({ ...x, [k]: v }));
  const isNew = !pkg;
  // saldo: sesje w pakiecie − wykorzystane wcześniej (wpisane ręcznie) − odbyte z kalendarza
  const before = Math.max(0, p.usedBefore ?? 0);
  const left = p.sessions - before - usedCount;
  const setLeft = (n: number) => set("usedBefore", Math.max(0, Math.min(p.sessions, p.sessions - usedCount - Math.max(0, n))));
  // ważność w dniach liczona od daty zakupu; „Ważny do” wynika z niej (i odwrotnie, gdy ktoś wpisze datę)
  const validDays = p.validUntil ? daysBetweenISO(p.purchasedAt, p.validUntil) : null;
  const setValidDays = (days: number | null) => setP((x) => ({ ...x, validUntil: days && days > 0 ? addDaysISO(x.purchasedAt, days) : null }));
  const setPurchased = (date: string) =>
    setP((x) => ({ ...x, purchasedAt: date, validUntil: x.validUntil ? addDaysISO(date, daysBetweenISO(x.purchasedAt, x.validUntil)) : null }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!p.clientId || p.sessions < 1) return;
    await s.savePackage({ ...p, name: p.name.trim() || "Pakiet", paidAt: p.paid ? (p.paidAt ?? todayISO()) : null });
    s.toast(isNew ? `Sprzedano: ${p.name}` : "Zapisano pakiet");
    onClose();
  }

  return (
    <Modal title={isNew ? "Sprzedaj pakiet" : "Pakiet"} onClose={onClose}>
      <form className="form" onSubmit={save}>
        {!client && (
          <Field label="Klient">
            <select id="pkg-client" value={p.clientId} onChange={(e) => setP((x) => ({ ...x, clientId: e.target.value, partnerIds: x.partnerIds?.filter((id) => id !== e.target.value) }))}>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {org.showLabels ? ` · ${org.trainerName(c.trainerId)}` : ""}
                </option>
              ))}
            </select>
          </Field>
        )}
        {isNew && (
          <Field label="Z cennika">
            <select
              id="pkg-offer"
              value={offerId}
              onChange={(e) => {
                setOfferId(e.target.value);
                const o = offers.find((x) => x.id === e.target.value);
                if (o) setP((x) => ({ ...fromOffer(o), id: x.id, clientId: x.clientId, purchasedAt: x.purchasedAt, validUntil: o.validDays ? addDaysISO(x.purchasedAt, o.validDays) : null }));
              }}
            >
              {offers.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name} · {fmtZl(o.price)}
                </option>
              ))}
              <option value="">Własny pakiet</option>
            </select>
          </Field>
        )}
        <Field label="Nazwa">
          <input id="pkg-name" value={p.name} onChange={(e) => set("name", e.target.value)} />
        </Field>
        <div className="grid2">
          <Field label="Liczba sesji w pakiecie">
            <input id="pkg-sessions" type="number" min={1} max={200} value={p.sessions} onChange={(e) => set("sessions", Math.max(1, Number(e.target.value) || 1))} />
          </Field>
          <Field label="Rodzaj sesji">
            <select id="pkg-kind" value={p.kind} onChange={(e) => set("kind", e.target.value as PackageKind)}>
              {(["1:1", "para", "any"] as PackageKind[]).map((k) => (
                <option key={k} value={k}>
                  {kindName(k)}
                </option>
              ))}
            </select>
          </Field>
        </div>
        {p.kind === "para" && (
          <Field label="Druga osoba w parze" hint="korzysta z tego samego salda bez osobnego zakupu; obie osoby widzą pakiet w aplikacji">
            <select id="pkg-partner" value={p.partnerIds?.[0] ?? ""} onChange={(e) => set("partnerIds", e.target.value ? [e.target.value] : undefined)}>
              <option value="">— jeszcze nie wybrano</option>
              {clients
                // para: tylko klienci tego samego trenera (wspólne saldo jest w jego kalendarzu)
                .filter((c) => c.id !== p.clientId && (!trainerOf(p.clientId) || c.trainerId === trainerOf(p.clientId)))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </Field>
        )}
        <div className="grid2">
          <Field label="Zostało sesji" hint={`odbyte w kalendarzu: ${usedCount}`}>
            <input
              id="pkg-left"
              type="number"
              min={0}
              max={p.sessions}
              inputMode="numeric"
              value={left}
              onChange={(e) => setLeft(e.target.value === "" ? p.sessions - usedCount : Number(e.target.value))}
            />
          </Field>
          <Field label="Wykorzystane przed wpisaniem" hint="sesje zrobione, zanim pakiet trafił do aplikacji">
            <input
              id="pkg-before"
              type="number"
              min={0}
              max={p.sessions}
              inputMode="numeric"
              value={before}
              onChange={(e) => set("usedBefore", Math.max(0, Math.min(p.sessions, Number(e.target.value) || 0)))}
            />
          </Field>
        </div>
        <div className="grid2">
          <Field label="Cena (zł)">
            <input id="pkg-price" type="number" min={0} step={1} value={p.price} onChange={(e) => set("price", Math.max(0, Number(e.target.value) || 0))} />
          </Field>
          <Field label="Data zakupu" hint="sesje od tego dnia schodzą z pakietu">
            <DateInput id="pkg-from" value={p.purchasedAt} onChange={setPurchased} />
          </Field>
        </div>
        <div className="grid2">
          <Field label="Ważność (dni)" hint="puste = bez terminu">
            <input
              id="pkg-days"
              type="number"
              min={1}
              max={730}
              inputMode="numeric"
              placeholder="bez terminu"
              value={validDays ?? ""}
              onChange={(e) => setValidDays(e.target.value ? Math.max(1, Math.min(730, Number(e.target.value) || 0)) : null)}
            />
          </Field>
          <Field label="Ważny do" hint="liczone z daty zakupu i ważności">
            <DateInput id="pkg-until" allowEmpty min={p.purchasedAt} value={p.validUntil ?? ""} onChange={(v) => set("validUntil", v && v > p.purchasedAt ? v : null)} />
          </Field>
        </div>
        <label className="check">
          <input id="pkg-paid" type="checkbox" checked={p.paid} onChange={(e) => set("paid", e.target.checked)} />
          Opłacony
        </label>
        <Field label="Notatka">
          <input id="pkg-note" value={p.note} placeholder="np. przelew, BLIK, faktura nr…" onChange={(e) => set("note", e.target.value)} />
        </Field>
        {!isNew && (
          <label className="check">
            <input id="pkg-closed" type="checkbox" checked={p.status === "closed"} onChange={(e) => set("status", e.target.checked ? "closed" : "active")} />
            Zamknięty (sesje z niego już nie schodzą)
          </label>
        )}
        <div className="form-actions">
          {!isNew &&
            (usedCount ? (
              <span className="muted small grow">Pakiet ma wykorzystane sesje, można go zamknąć, ale nie usunąć.</span>
            ) : (
              <span className="grow">
                <ConfirmButton label="Usuń" confirmLabel="Tak, usuń" onConfirm={() => s.removePackage(p.id).then(() => (s.toast("Usunięto pakiet"), onClose()))} />
              </span>
            ))}
          <button type="button" className="btn ghost" onClick={onClose}>
            Anuluj
          </button>
          <button className="btn">{isNew ? "Sprzedaj" : "Zapisz"}</button>
        </div>
      </form>
    </Modal>
  );
}

/** Zamówienia pakietów z aplikacji podopiecznego: trener potwierdza po zaksięgowaniu wpłaty (przelew, BLIK, na miejscu). */
export function PendingOrders({ clientId }: { clientId?: string }) {
  const s = useStore();
  const named = usePeople();
  const list = s.packages
    .filter((p) => p.status === "pending" && (!clientId || p.clientId === clientId))
    .sort((a, b) => (a.purchase?.requestedAt ?? a.createdAt) - (b.purchase?.requestedAt ?? b.createdAt));
  if (!list.length) return null;
  const name = (id: string) => nameOf(named, id);
  return (
    <section className="card pending-orders">
      <h2>Zamówienia z aplikacji</h2>
      <p className="muted small" style={{ margin: 0 }}>
        Podopieczny wybrał pakiet i formę płatności w aplikacji. Potwierdź po zaksięgowaniu wpłaty – pakiet zacznie działać, a ważność liczy się od dziś.
      </p>
      <ul className="rows">
        {list.map((p) => (
          <li key={p.id} className="row-link static">
            <span>
              {!clientId && <b>{name(p.clientId)} · </b>}
              {p.name} <span className="muted small">· {fmtZl(p.price)} · {payMethodLabel(p.purchase?.method)} · zamówiony {new Date(p.purchase?.requestedAt ?? p.createdAt).toLocaleDateString("pl-PL", { day: "numeric", month: "short" })}</span>
              {p.purchase?.invoice && (
                <span className="invoice-data">
                  <b>Faktura:</b> {invoiceText(p.purchase.invoice)}{" "}
                  <button
                    type="button"
                    className="link small"
                    onClick={() =>
                      void navigator.clipboard
                        ?.writeText(invoiceText(p.purchase!.invoice!).replace(/ · /g, "\n"))
                        .then(() => s.toast("Skopiowano dane do faktury"))
                        .catch(() => undefined)
                    }
                  >
                    Kopiuj
                  </button>
                </span>
              )}
            </span>
            <span className="actions">
              <button className="btn small" onClick={() => void s.savePackage(confirmPurchase(p, todayISO())).then(() => s.toast(`Potwierdzono: ${p.name} – ${name(p.clientId)}`))}>
                Potwierdź wpłatę
              </button>
              <ConfirmButton className="btn ghost danger small" label="Odrzuć" confirmLabel="Odrzuć zamówienie" onConfirm={() => void s.removePackage(p.id).then(() => s.toast("Odrzucono zamówienie"))} />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
