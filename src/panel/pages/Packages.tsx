import { useState } from "react";
import { useStore } from "../data/store";
import { defaultAvailability, fmtSessionDate } from "../../shared/domain/calendar";
import { clientRemaining, fmtZl, type PackageBalance } from "../../shared/domain/packages";
import { todayISO, uid } from "../../shared/domain/plan";
import type { Package, PackageKind, PackageOffer, PaymentInfo, PayOption } from "../../shared/domain/types";
import { PAY_OPTIONS, defaultPayment, fmtIban, payOptions, paymentReminder } from "../../shared/domain/payment";
import { useStudioRules } from "../../shared/studioSettings";
import { useOrg } from "../org";
import { StudioSummary } from "../components/StudioSummary";
import { whatsappUrl } from "../invite";
import { href } from "../router";
import { packageWho, nameOf, usePeople } from "../names";
import { BalanceBar, EditButton, kindName, PackageForm, PendingOrders, usePackages } from "../components/Packages";
import { Empty, Field, Stat } from "../components/ui";

type Filter = "active" | "ending" | "unpaid" | "all";

/** „2027-01-09” → „9 sty 2027”. */
const fmtDay = (iso: string) => new Date(`${iso.slice(0, 10)}T12:00`).toLocaleDateString("pl-PL", { day: "numeric", month: "short", year: "numeric" });

/** Pakiety: trener sprzedaje i rozlicza pakiety; administrator bez roli trenera widzi cennik i sprzedaż studia. */
export function Packages() {
  const org = useOrg();
  if (!org.trainer)
    return (
      <div className="page">
        <header className="page-head">
          <div>
            <span className="eyebrow">Administrator</span>
            <h1>Pakiety</h1>
          </div>
          <div className="actions">
            <a className="btn ghost" href={href({ page: "ustawienia", tab: "organizacja" })}>
              Cennik i płatności
            </a>
          </div>
        </header>
        <p className="muted small" style={{ margin: 0 }}>
          Pakiety sprzedają i rozliczają trenerzy. Poniżej sprzedaż i saldo sesji studia w miesiącu; cennik i formy płatności zmienisz w Ustawieniach.
        </p>
        <StudioSummary />
      </div>
    );
  return <TrainerPackages />;
}

function TrainerPackages() {
  const s = useStore();
  const named = usePeople();
  const av = s.settings.find((x) => x.id === "availability") ?? defaultAvailability();
  const studio = useStudioRules();
  const org = useOrg();
  const { usage, offers } = usePackages();
  const [filter, setFilter] = useState<Filter>("active");
  const [selling, setSelling] = useState(false);
  const [editing, setEditing] = useState<Package | null>(null);
  const name = (id: string) => nameOf(named, id);
  const all = [...usage.balances.values()].sort((a, b) => b.pkg.purchasedAt.localeCompare(a.pkg.purchasedAt));
  const active = all.filter((b) => b.pkg.status === "active" && !b.expired && b.remaining > 0);
  // kończy się, gdy klientowi zostały łącznie 2 sesje lub mniej (nie licząc kolejnego kupionego pakietu jako końca)
  const ending = active.filter((b) => b.remaining <= 2 && clientRemaining(usage, b.pkg.clientId) <= 2);
  const unpaid = all.filter((b) => !b.pkg.paid && b.pkg.status !== "pending");
  const month = todayISO().slice(0, 7);
  const soldThisMonth = all.filter((b) => b.pkg.status !== "pending" && b.pkg.purchasedAt.startsWith(month)).reduce((n, b) => n + b.pkg.price, 0);
  const list: PackageBalance[] = filter === "active" ? active : filter === "ending" ? ending : filter === "unpaid" ? unpaid : all.filter((b) => b.pkg.status !== "pending");

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">Saldo liczone z kalendarza</span>
          <h1>Pakiety</h1>
        </div>
        <div className="actions">
          <button className="btn" onClick={() => setSelling(true)} disabled={!s.clients.length && !(org.admin && org.clients.length)}>
            Sprzedaj pakiet
          </button>
        </div>
      </header>

      <div className="stats">
        <Stat label="Aktywne pakiety" value={active.length} />
        <Stat label="Kończą się" value={ending.length} note="2 sesje lub mniej" tone={ending.length ? "warn" : undefined} />
        <Stat label="Nieopłacone" value={fmtZl(unpaid.reduce((n, b) => n + b.pkg.price, 0))} note={`${unpaid.length} pakietów`} tone={unpaid.length ? "warn" : undefined} />
        <Stat label="Sprzedaż w tym miesiącu" value={fmtZl(soldThisMonth)} />
      </div>

      <PendingOrders />

      <div className="toolbar">
        <div className="tabs" role="tablist">
          {(
            [
              ["active", "Aktywne", active.length],
              ["ending", "Kończą się", ending.length],
              ["unpaid", "Nieopłacone", unpaid.length],
              ["all", "Wszystkie", all.length],
            ] as const
          ).map(([v, l, n]) => (
            <button key={v} role="tab" aria-selected={filter === v} onClick={() => setFilter(v)}>
              {l} <span className="num muted">{n}</span>
            </button>
          ))}
        </div>
      </div>

      {list.length ? (
        <div className="table-wrap">
          <table className="table stack-phone pkg-table">
            <thead>
              <tr>
                <th>Klient</th>
                <th>Pakiet</th>
                <th>Saldo</th>
                <th>Ważny do</th>
                <th>Płatność</th>
                <th className="c-edit">
                  <span className="sr-only">Edycja</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {list.map((b) => (
                <tr key={b.pkg.id}>
                  <td className="c-who">
                    <a href={href({ page: "klient", id: b.pkg.clientId })}>
                      <b>{name(b.pkg.clientId)}</b>
                    </a>
                    {(b.pkg.partnerIds ?? []).map((pid) => (
                      <div key={pid} className="small">
                        +{" "}
                        <a href={href({ page: "klient", id: pid })}>{name(pid)}</a>
                      </div>
                    ))}
                  </td>
                  <td className="c-pkg">
                    {b.pkg.name}
                    <div className="muted small">
                      {kindName(b.pkg.kind)} · od {fmtDay(b.pkg.purchasedAt)}
                      {b.pkg.status === "closed" ? " · zamknięty" : b.expired ? " · wygasł" : ""}
                    </div>
                  </td>
                  <td className="c-bal">
                    <BalanceBar b={b} />
                  </td>
                  <td className="num c-valid" data-label="Ważny do">
                    {b.pkg.validUntil ? fmtDay(b.pkg.validUntil) : "bez terminu"}
                  </td>
                  <td className="c-pay">
                    {b.pkg.paid ? (
                      <span className="muted small num">
                        {fmtZl(b.pkg.price)} · opłacony {b.pkg.paidAt ? fmtDay(b.pkg.paidAt) : ""}
                      </span>
                    ) : (
                      <span className="pay-actions">
                        <button className="btn small" onClick={() => s.savePackage({ ...b.pkg, paid: true, paidAt: todayISO() }).then(() => s.toast(`Opłacono: ${b.pkg.name}, ${name(b.pkg.clientId)}`))}>
                          Oznacz opłatę {fmtZl(b.pkg.price)}
                        </button>
                        <RemindButton pkg={b.pkg} />
                      </span>
                    )}
                  </td>
                  <td className="c-edit">
                    <EditButton label={`Edytuj pakiet ${b.pkg.name}, ${packageWho(named, b.pkg)}`} onClick={() => setEditing(b.pkg)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty title="Brak pakietów w tym widoku">Pakiet sprzedasz tutaj albo w widoku klienta.</Empty>
      )}

      {usage.unbilled.length > 0 && (
        <section className="card">
          <h2>Do rozliczenia</h2>
          <p className="muted small">Odbyte sesje, które nie zeszły z żadnego pakietu (brak pakietu, pakiet wykorzystany albo wygasły).</p>
          <ul className="rows">
            {usage.unbilled.map((x) => (
              <li key={x.id}>
                <a className="row-link" href={href({ page: "klient", id: x.clientId ?? "" })}>
                  <b>{name(x.clientId ?? "")}</b>
                  <span className="row-meta num">{fmtSessionDate(x.start)}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}

      {studio.centralPricing || org.admin ? (
        <section className="card">
          <div className="card-head">
            <h2>Cennik i płatności</h2>
            {org.admin && (
              <a className="btn ghost small" href={href({ page: "ustawienia", tab: "organizacja" })}>
                Zmień w Ustawieniach
              </a>
            )}
          </div>
          <p className="muted small" style={{ margin: 0 }}>
            {org.admin
              ? org.solo
                ? "Cennik, formy płatności i dane do przelewu ustawiasz w Ustawieniach – klienci widzą je przy zakupie pakietu w aplikacji."
                : "Cennik studia, formy płatności i dane do przelewu ustawiasz w Ustawieniach → Organizacja; obowiązują u wszystkich trenerów (poza tymi z własnym cennikiem)."
              : "Cennik i formy płatności ustala właściciel studia – obowiązują u wszystkich trenerów. Pakiety sprzedajesz z cennika studia."}
          </p>
          <ul className="rows">
            {offers.map((o) => (
              <li key={o.id} className="row-link static">
                <span>
                  <b>{o.name}</b> <span className="muted small">· {o.sessions} sesji{o.validDays ? ` · ważny ${o.validDays} dni` : ""}</span>
                </span>
                <span className="row-meta num">{fmtZl(o.price)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <>
          <PaymentSettings payment={av.payment} payMethods={av.payMethods} onSave={(p) => s.saveAvailability({ ...av, ...p })} />
          <PriceList offers={offers} noShowCounts={av.noShowCounts ?? true} onSave={(p) => s.saveAvailability({ ...av, ...p })} />
        </>
      )}

      {selling && <PackageForm usedCount={0} onClose={() => setSelling(false)} />}
      {editing && (
        <PackageForm
          client={s.clients.find((c) => c.id === editing.clientId)}
          pkg={editing}
          usedCount={usage.balances.get(editing.id)?.used.length ?? 0}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}

/** Cennik pakietów: edycja pozycji i zasada liczenia nieobecności (trener albo ustawienia studia). */
export function PriceList({ offers, noShowCounts, onSave, note, unsaved = false }: { offers: PackageOffer[]; noShowCounts: boolean; onSave: (p: { offers: PackageOffer[]; noShowCounts: boolean }) => Promise<void>; note?: string; unsaved?: boolean }) {
  const s = useStore();
  const [rows, setRows] = useState<PackageOffer[]>(offers);
  const [noShow, setNoShow] = useState(noShowCounts);
  const dirty = unsaved || JSON.stringify(rows) !== JSON.stringify(offers) || noShow !== noShowCounts;
  const set = (i: number, patch: Partial<PackageOffer>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  return (
    <section className="card">
      <div className="card-head">
        <h2>Cennik</h2>
        {dirty && <span className="unsaved-hint">niezapisane zmiany</span>}
        <button
          className="btn small"
          disabled={!dirty}
          onClick={() => void onSave({ offers: rows.filter((r) => r.name.trim() && r.sessions > 0), noShowCounts: noShow }).then(() => s.toast("Zapisano cennik")).catch((e: Error) => s.toast(e.message, "error"))}
        >
          {dirty ? "Zapisz cennik" : "Zapisano"}
        </button>
      </div>
      <p className="muted small">{note ?? "Ceny startowe pochodzą z zakresu na stronie MOVEYOU (160–190 zł za 60 min, w parze 230–290 zł). Zmień je na swoje."}</p>
      <div className="table-wrap">
        <table className="table compact price-table stack-phone">
          <thead>
            <tr>
              <th>Nazwa</th>
              <th>Sesje</th>
              <th>Rodzaj</th>
              <th>Cena (zł)</th>
              <th>Ważność (dni)</th>
              <th>Za sesję</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((o, i) => (
              <tr key={o.id}>
                <td className="c-name">
                  <input id={`of-name-${i}`} value={o.name} aria-label="Nazwa" onChange={(e) => set(i, { name: e.target.value })} />
                </td>
                <td data-label="Sesje">
                  <input id={`of-n-${i}`} type="number" min={1} value={o.sessions} aria-label="Liczba sesji" onChange={(e) => set(i, { sessions: Math.max(1, Number(e.target.value) || 1) })} />
                </td>
                <td data-label="Rodzaj">
                  <select id={`of-kind-${i}`} value={o.kind} aria-label="Rodzaj" onChange={(e) => set(i, { kind: e.target.value as PackageKind })}>
                    {(["1:1", "para", "any"] as PackageKind[]).map((k) => (
                      <option key={k} value={k}>
                        {kindName(k)}
                      </option>
                    ))}
                  </select>
                </td>
                <td data-label="Cena (zł)">
                  <input id={`of-price-${i}`} type="number" min={0} step={1} value={o.price} aria-label="Cena" onChange={(e) => set(i, { price: Math.max(0, Number(e.target.value) || 0) })} />
                </td>
                <td data-label="Ważność (dni)">
                  <input
                    id={`of-days-${i}`}
                    type="number"
                    min={0}
                    value={o.validDays ?? ""}
                    placeholder="bez terminu"
                    aria-label="Ważność w dniach"
                    onChange={(e) => set(i, { validDays: e.target.value ? Math.max(1, Number(e.target.value)) : null })}
                  />
                </td>
                <td className="num muted c-per" data-label="Za sesję">
                  {fmtZl(Math.round(o.price / Math.max(1, o.sessions)))}
                </td>
                <td className="c-del">
                  <button className="icon-btn danger" aria-label="Usuń pozycję" onClick={() => setRows((r) => r.filter((_, j) => j !== i))}>
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="actions">
        <button className="btn ghost small" onClick={() => setRows((r) => [...r, { id: uid(), name: "Nowy pakiet", sessions: 8, kind: "1:1", price: 0, validDays: 60 }])}>
          + Pozycja
        </button>
        <label className="check">
          <input id="noshow" type="checkbox" checked={noShow} onChange={(e) => setNoShow(e.target.checked)} />
          Nieobecność zużywa sesję z pakietu
        </label>
      </div>
    </section>
  );
}

/** Przypomnienie o płatności: WhatsApp (albo SMS) z kwotą, numerem konta, BLIK-iem i tytułem przelewu. */
function RemindButton({ pkg }: { pkg: Package }) {
  const s = useStore();
  const av = s.settings.find((x) => x.id === "availability") ?? defaultAvailability();
  const client = s.clients.find((c) => c.id === pkg.clientId);
  if (!client) return null;
  const text = paymentReminder(av.payment, pkg, client.name);
  return (
    <a className="btn ghost small" href={client.phone ? whatsappUrl(client.phone, text) : `mailto:${encodeURIComponent(client.email)}?subject=${encodeURIComponent(`Płatność: ${pkg.name}`)}&body=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" title={text}>
      Przypomnij
    </a>
  );
}

/** Dane do płatności: klient widzi je w aplikacji przy nieopłaconym pakiecie (tymczasowo, do czasu płatności online). */
export function PaymentSettings({ payment, payMethods, onSave, unsaved = false }: { payment: PaymentInfo | undefined; payMethods: PayOption[] | undefined; onSave: (p: { payment: PaymentInfo; payMethods: PayOption[] }) => Promise<void>; unsaved?: boolean }) {
  const s = useStore();
  const base = payment ?? defaultPayment();
  const baseMethods = payOptions({ payMethods });
  const [p, setP] = useState<PaymentInfo>(base);
  const [methods, setMethods] = useState<PayOption[]>(baseMethods);
  const dirty = unsaved || JSON.stringify(p) !== JSON.stringify(base) || methods.join() !== baseMethods.join();
  const set = <K extends keyof PaymentInfo>(k: K, v: string) => setP((x) => ({ ...x, [k]: v }));
  const toggle = (v: PayOption, on: boolean) => setMethods((m) => PAY_OPTIONS.map((o) => o.v).filter((x) => (x === v ? on : m.includes(x))));
  const needsAccount = (methods.includes("transfer") || methods.includes("invoice")) && !p.iban.trim() && !p.blik.trim();
  return (
    <section className="card">
      <div className="card-head">
        <h2>Płatności</h2>
        {dirty && <span className="unsaved-hint">niezapisane zmiany</span>}
        <button
          className="btn small"
          disabled={!dirty || methods.length === 0}
          onClick={() => void onSave({ payment: p, payMethods: methods }).then(() => s.toast("Zapisano ustawienia płatności")).catch((e: Error) => s.toast(e.message, "error"))}
        >
          {dirty ? "Zapisz" : "Zapisano"}
        </button>
      </div>
      <div className="field" role="group" aria-labelledby="pay-methods-label">
        <span className="field-label" id="pay-methods-label">
          Formy płatności dla klientów
        </span>
        <div className="pay-options">
          {PAY_OPTIONS.map((o) => (
            <label key={o.v} className={`check pay-option ${o.soon ? "soon" : ""}`}>
              <input id={`pay-opt-${o.v}`} type="checkbox" disabled={o.soon} checked={!o.soon && methods.includes(o.v)} onChange={(e) => toggle(o.v, e.target.checked)} />
              <span>
                <b>{o.label}</b>
                <small className="muted">{o.sub}</small>
              </span>
            </label>
          ))}
        </div>
        <span className="field-hint">
          {methods.length === 0 ? "Zaznacz przynajmniej jedną formę płatności." : "Klient wybiera jedną z nich przy zakupie pakietu w aplikacji."}
          {needsAccount && " Uzupełnij poniżej numer konta albo BLIK – klient zobaczy je przy płatności."}
        </span>
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        Dane do przelewu: klient zobaczy je w aplikacji przy nieopłaconym pakiecie (BLIK / przelew i faktura), z gotowym tytułem i przyciskami „Kopiuj”. Przycisk „Przypomnij” przy pakiecie wysyła je przez WhatsApp.
      </p>
      <div className="grid2">
        <Field label="Odbiorca przelewu">
          <input id="pay-recipient" value={p.recipient} placeholder="np. MOVEYOU Studio Treningowe" onChange={(e) => set("recipient", e.target.value)} />
        </Field>
        <Field label="Numer konta (IBAN)" hint={p.iban.trim() ? fmtIban(p.iban) : undefined}>
          <input id="pay-iban" inputMode="numeric" value={p.iban} placeholder="PL00 0000 0000 0000 0000 0000 0000" onChange={(e) => set("iban", e.target.value)} />
        </Field>
        <Field label="BLIK na telefon" hint="numer, na który klient może zrobić przelew BLIK">
          <input id="pay-blik" inputMode="tel" value={p.blik} onChange={(e) => set("blik", e.target.value)} />
        </Field>
        <Field label="Tytuł przelewu" hint="{pakiet}, {klient} i {kwota} uzupełnią się same">
          <input id="pay-title" value={p.title} onChange={(e) => set("title", e.target.value)} />
        </Field>
      </div>
      <Field label="Dodatkowa informacja (opcjonalnie)">
        <input id="pay-note" value={p.note} placeholder="np. płatność do 3 dni od zakupu, gotówka na recepcji" onChange={(e) => set("note", e.target.value)} />
      </Field>
    </section>
  );
}

