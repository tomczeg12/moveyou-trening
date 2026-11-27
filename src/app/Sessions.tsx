import { useState } from "react";
import { canCancel, dateOf, fmtSessionDate, freeSlots, kindLabel, statusLabel, timeOf, toMs, upcoming } from "../shared/domain/calendar";
import { useApp } from "./AthleteApp";
import { clientRemaining, currentPackage, fmtZl, packageUsage, payMethodLabel, sessionPeople, sesje } from "../shared/domain/packages";
import { emptyInvoice, fmtIban, invoiceError, invoiceText, payOptions, paymentTitle } from "../shared/domain/payment";
import { isoWeekday, seriesLabel } from "../shared/domain/series";
import type { InvoiceData, PayMethod, Session } from "../shared/domain/types";

/** Dane do faktury z poprzedniego zamówienia (tylko w tym urządzeniu): nie trzeba wpisywać drugi raz. */
const INVOICE_KEY = "moveyou-invoice";
function savedInvoice(email: string | null): InvoiceData {
  try {
    const x = JSON.parse(localStorage.getItem(INVOICE_KEY) ?? "null") as InvoiceData | null;
    if (x && typeof x.name === "string") return { ...emptyInvoice(), ...x };
  } catch {
    /* brak zapisanych danych */
  }
  return { ...emptyInvoice(), email: email ?? "" };
}
function rememberInvoice(i: InvoiceData) {
  try {
    localStorage.setItem(INVOICE_KEY, JSON.stringify(i));
  } catch {
    /* tryb prywatny */
  }
}

/** Sesje z trenerem: najbliższe terminy, odwołanie i prośba o nowy termin. */
export function Sessions() {
  const app = useApp();
  const { sessions, busy, availability: av } = app.data;
  const now = Date.now();
  const next = upcoming(sessions, now);
  const past = sessions.filter((s) => toMs(s.start) < now && s.status !== "requested").sort((a, b) => b.start.localeCompare(a.start)).slice(0, 5);
  const days = av.selfBooking ? freeSlots(av, busy, now) : [];
  const [day, setDay] = useState<string | null>(null);
  const [slot, setSlot] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const [busyBtn, setBusyBtn] = useState(false);
  const [weekly, setWeekly] = useState(false);
  const [ask, setAsk] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const curDay = days.find((d) => d.date === day) ?? days[0];
  const me = app.data.client.id;
  const mySeries = app.data.series.filter((x) => x.status === "active" || x.status === "requested");
  const waitlist = app.data.waitlist.filter((w) => toMs(w.start) > now).sort((a, b) => a.start.localeCompare(b.start));
  const freeNow = (start: string) => days.some((d) => d.slots.includes(start));

  async function request() {
    if (!slot) return;
    setBusyBtn(true);
    try {
      if (weekly) {
        const wd = isoWeekday(dateOf(slot));
        await app.requestSeries(wd, timeOf(slot), av.slotMin, note);
        setMsg({ text: `Wysłano prośbę o stały termin ${seriesLabel({ weekday: wd, time: timeOf(slot) })}. Po potwierdzeniu sesje pojawią się same.` });
      } else {
        await app.requestSession(slot, av.slotMin, note);
        setMsg({ text: `Wysłano prośbę o termin ${fmtSessionDate(slot)}. Trener ją potwierdzi.` });
      }
      setSlot(null);
      setNote("");
      setWeekly(false);
    } catch (e) {
      setMsg({ text: (e as Error).message, err: true });
    } finally {
      setBusyBtn(false);
    }
  }

  return (
    <section className="stack">
      <h2>Sesje z trenerem</h2>
      {msg && <p className={`sent ${msg.err ? "wait" : ""}`}>{msg.text}</p>}

      <PackageCard />
      <UnpaidBox onMsg={setMsg} />
      <BuyPackage onMsg={setMsg} />

      {mySeries.length > 0 && (
        <div className="card">
          <div className="eyebrow">Stały termin</div>
          <ul className="sess-list">
            {mySeries.map((r) => (
              <li key={r.id}>
                <div>
                  <b>{seriesLabel(r)}</b>
                  <span className="muted small">
                    {r.status === "requested" ? "prośba czeka na trenera" : `${r.durationMin} min · ${r.kind === "para" ? "w parze" : "sesje od razu potwierdzone"}`}
                  </span>
                </div>
                {r.clientId === me &&
                  (ask === r.id ? (
                    <span className="row-actions">
                      <button
                        className="btn ghost small"
                        onClick={() =>
                          void app
                            .endSeries(r.id)
                            .then(() => setMsg({ text: r.status === "requested" ? "Wycofano prośbę o stały termin." : "Zakończono stały termin. Trener zobaczy to w panelu." }))
                            .catch((e: Error) => setMsg({ text: e.message, err: true }))
                            .finally(() => setAsk(null))
                        }
                      >
                        Tak, {r.status === "requested" ? "wycofaj" : "zakończ"}
                      </button>
                      <button className="btn ghost small" onClick={() => setAsk(null)}>
                        Nie
                      </button>
                    </span>
                  ) : (
                    <button className="btn ghost small" onClick={() => setAsk(r.id)}>
                      {r.status === "requested" ? "Wycofaj" : "Zakończ"}
                    </button>
                  ))}
              </li>
            ))}
          </ul>
          <p className="muted small">Terminy ze stałego terminu są od razu potwierdzone. Odwołaj tylko te dni, w których Cię nie będzie: do {av.cancelHours} h przed bezpłatnie.</p>
        </div>
      )}

      {waitlist.length > 0 && (
        <div className="card">
          <div className="eyebrow">Lista oczekujących</div>
          <ul className="sess-list">
            {waitlist.map((w) => (
              <li key={w.id}>
                <div>
                  <b className="num">{fmtSessionDate(w.start)}</b>
                  <span className={`small ${freeNow(w.start) ? "free-now" : "muted"}`}>{freeNow(w.start) ? "zwolniło się!" : "czekasz na zwolnienie"}</span>
                </div>
                <span className="row-actions">
                  {freeNow(w.start) && (
                    <button
                      className="btn small primary"
                      onClick={() =>
                        void app
                          .requestSession(w.start, w.durationMin, "z listy oczekujących")
                          .then(() => app.leaveWaitlist(w.id))
                          .then(() => setMsg({ text: `Wysłano prośbę o termin ${fmtSessionDate(w.start)}. Trener ją potwierdzi.` }))
                          .catch((e: Error) => setMsg({ text: e.message, err: true }))
                      }
                    >
                      Zarezerwuj
                    </button>
                  )}
                  <button className="btn ghost small" onClick={() => void app.leaveWaitlist(w.id).catch((e: Error) => setMsg({ text: e.message, err: true }))}>
                    Wypisz
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="card">
        <div className="eyebrow">Najbliższe</div>
        {next.length ? (
          <ul className="sess-list">
            {(all ? next : next.slice(0, 4)).map((s) => (
              <li key={s.id}>
                <div>
                  <b className="num">{fmtSessionDate(s.start)}</b>
                  <span className={`sess-st st-${s.status}`}>{s.status === "confirmed" ? kindLabel(s.kind) : statusLabel(s.status)}</span>
                  {/* sesja w parze: druga osoba zrezygnowała (sesja odbywa się bez niej) */}
                  {s.status === "confirmed" && (s.absentIds ?? []).some((id) => id !== app.data.client.id) && !(s.absentIds ?? []).includes(app.data.client.id) && (
                    <span className="sess-note">Druga osoba z pary nie przyjdzie – trening jest tylko z Tobą.</span>
                  )}
                </div>
                <CancelButton s={s} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Nie masz zaplanowanych sesji.</p>
        )}
        {next.length > 4 && (
          <button className="linkbtn" onClick={() => setAll((x) => !x)}>
            {all ? "Pokaż mniej" : `Pokaż wszystkie (${next.length})`}
          </button>
        )}
      </div>

      {av.selfBooking ? (
        <div className="card">
          <div className="eyebrow">Poproś o termin</div>
          {days.length ? (
            <>
              <div className="day-chips">
                {days.map((d) => (
                  <button
                    key={d.date}
                    aria-pressed={d.date === curDay?.date}
                    onClick={() => {
                      setDay(d.date);
                      setSlot(null);
                    }}
                  >
                    <span>{new Date(toMs(`${d.date}T12:00`)).toLocaleDateString("pl-PL", { weekday: "short" })}</span>
                    <b className="num">{Number(d.date.slice(8))}</b>
                  </button>
                ))}
              </div>
              {curDay && (
                <div className="slot-grid">
                  {[...curDay.slots, ...curDay.taken].sort().map((sl) => {
                    const taken = curDay.taken.includes(sl);
                    return (
                      <button
                        key={sl}
                        aria-pressed={sl === slot}
                        onClick={() => setSlot(sl)}
                        className={`num ${taken ? "taken" : ""} ${waitlist.some((w) => w.start === sl) ? "waiting" : ""}`}
                        title={taken ? "Zajęte – możesz zapisać się na listę oczekujących" : undefined}
                      >
                        {timeOf(sl)}
                        {taken && <small>{waitlist.some((w) => w.start === sl) ? "czekasz" : "zajęte"}</small>}
                      </button>
                    );
                  })}
                </div>
              )}
              {slot && dateOf(slot) === curDay?.date && curDay.taken.includes(slot) && (
                <div className="confirm pop">
                  <strong>{fmtSessionDate(slot)} · zajęte</strong>
                  {waitlist.some((w) => w.start === slot) ? (
                    <span className="muted small">Jesteś na liście oczekujących. Gdy termin się zwolni, zobaczysz to na ekranie głównym i w „Lista oczekujących”.</span>
                  ) : (
                    <>
                      <span className="muted small">Zapisz się na listę oczekujących – jeśli ktoś odwoła, zobaczysz to w aplikacji i zarezerwujesz jednym przyciskiem.</span>
                      <button
                        className="btn primary block"
                        disabled={busyBtn}
                        onClick={() => {
                          setBusyBtn(true);
                          app
                            .joinWaitlist(slot, av.slotMin)
                            .then(() => (setMsg({ text: `Zapisano na listę oczekujących: ${fmtSessionDate(slot)}.` }), setSlot(null)))
                            .catch((e: Error) => setMsg({ text: e.message, err: true }))
                            .finally(() => setBusyBtn(false));
                        }}
                      >
                        Zapisz się na listę
                      </button>
                    </>
                  )}
                </div>
              )}
              {slot && dateOf(slot) === curDay?.date && !curDay.taken.includes(slot) && (
                <div className="confirm pop">
                  <strong>{fmtSessionDate(slot)}</strong>
                  <span className="muted small">{av.slotMin} min · trener potwierdzi termin</span>
                  <label className="check-line">
                    <input id="book-weekly" type="checkbox" checked={weekly} onChange={(e) => setWeekly(e.target.checked)} />
                    <span>
                      Stały termin: <b>{seriesLabel({ weekday: isoWeekday(dateOf(slot)), time: timeOf(slot) })}</b>
                      <small className="muted">co tydzień o tej porze, od razu potwierdzone po akceptacji trenera</small>
                    </span>
                  </label>
                  <textarea id="book-note" rows={2} placeholder="Wiadomość dla trenera (opcjonalnie)" value={note} onChange={(e) => setNote(e.target.value)} />
                  <button className="btn primary block" disabled={busyBtn} onClick={request}>
                    {busyBtn ? "Wysyłam…" : weekly ? "Poproś o stały termin" : "Wyślij prośbę"}
                  </button>
                </div>
              )}
            </>
          ) : (
            <p className="muted">Brak wolnych terminów w najbliższych {av.bookingDays} dniach. Napisz do trenera.</p>
          )}
        </div>
      ) : (
        <p className="muted small">Terminy ustala trener. Napisz do niego, jeśli chcesz zmienić sesję.</p>
      )}

      {past.length > 0 && (
        <div className="card">
          <div className="eyebrow">Ostatnie</div>
          <ul className="sess-list past">
            {past.map((s) => (
              <li key={s.id}>
                <span className="num">{fmtSessionDate(s.start)}</span>
                <span className="muted small">{(s.absentIds ?? []).includes(app.data.client.id) ? "nieobecność" : s.status === "cancelled" && s.cancelledBy === "trainer" ? "odwołana przez trenera" : statusLabel(s.status)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** Saldo pakietu klienta. */
function PackageCard() {
  const app = useApp();
  const { packages, sessions, availability } = app.data;
  if (!packages.length) return null;
  const usage = packageUsage(packages, sessions, Date.now(), availability.noShowCounts ?? true);
  const b = currentPackage(usage, app.data.client.id);
  if (!b) return null;
  const used = b.pkg.sessions - b.remaining;
  const total = clientRemaining(usage, app.data.client.id);
  return (
    <div className="card pkg-card">
      <div className="eyebrow">{(b.pkg.partnerIds?.length ?? 0) > 0 ? "Wasz pakiet w parze" : "Twój pakiet"}</div>
      <div className="pkg-big">
        <b className="num">{Math.max(0, b.remaining)}</b>
        <span>
          z {b.pkg.sessions} sesji zostało
          <small>
            {b.pkg.name}
            {b.pkg.validUntil ? ` · ważny do ${new Date(toMs(`${b.pkg.validUntil}T12:00`)).toLocaleDateString("pl-PL", { day: "numeric", month: "long" })}` : ""}
            {b.expired ? " · wygasł" : ""}
          </small>
        </span>
      </div>
      <div className="pkg-dots" aria-label={`Wykorzystane ${used} z ${b.pkg.sessions}`}>
        {Array.from({ length: b.pkg.sessions }, (_, i) => (
          <i key={i} className={i < used ? "used" : i < used + b.planned ? "planned" : ""} />
        ))}
      </div>
      {(b.pkg.partnerIds?.length ?? 0) > 0 && <p className="muted small">Pakiet wspólny dla dwóch osób: wspólna sesja schodzi z niego raz, saldo widzicie oboje.</p>}
      {b.planned > 0 && <p className="muted small">{b.planned} z pozostałych już zaplanowane w kalendarzu.</p>}
      {total > Math.max(0, b.remaining) && <p className="muted small">W kolejnym pakiecie: jeszcze {sesje(total - Math.max(0, b.remaining))}.</p>}
      {total <= 2 && <p className="sent wait">{total <= 0 ? "Pakiet wykorzystany. Kup kolejny poniżej albo porozmawiaj z trenerem." : "Pakiet się kończy. Kolejny kupisz poniżej."}</p>}
    </div>
  );
}

/**
 * Do zapłaty: zamówienia z aplikacji (czekają na potwierdzenie trenera) i nieopłacone pakiety.
 * Dane do przelewu / BLIK z przyciskami „Kopiuj”; zamówienie można anulować do potwierdzenia.
 */
function UnpaidBox({ onMsg }: { onMsg: (m: { text: string; err?: boolean }) => void }) {
  const app = useApp();
  const pay = app.data.availability.payment;
  const me = app.data.client;
  const [ask, setAsk] = useState<string | null>(null);
  const list = app.data.packages.filter((p) => p.clientId === me.id && (p.status === "pending" || (!p.paid && p.status === "active")));
  if (!list.length) return null;
  return (
    <div className="card pay-box">
      <div className="eyebrow">Do zapłaty</div>
      {list.map((p) => {
        const m = p.purchase?.method;
        const showIban = (m === "transfer" || m === "invoice" || !m) && !!pay?.iban.trim();
        const showBlik = (m === "blik" || m === "transfer" || !m) && !!pay?.blik.trim();
        return (
          <div key={p.id} className="pay-item">
            <div className="pay-head">
              <b>{fmtZl(p.price)}</b>
              <span className="muted small">
                {p.name} · {p.status === "pending" ? `zamówiony ${new Date(p.purchase?.requestedAt ?? p.createdAt).toLocaleDateString("pl-PL", { day: "numeric", month: "short" })} · ${payMethodLabel(m)} · czeka na potwierdzenie wpłaty przez trenera` : "nieopłacony"}
              </span>
            </div>
            {p.purchase?.invoice && (
              <p className="muted small">
                Faktura na: <b>{invoiceText(p.purchase.invoice)}</b>
              </p>
            )}
            {m === "onsite" ? (
              <p className="muted small">Zapłać gotówką trenerowi na najbliższej sesji. Pakiet zacznie działać po potwierdzeniu.</p>
            ) : showIban || showBlik ? (
              <dl className="pay-data">
                {showIban && pay!.recipient.trim() && <Row label="Odbiorca" value={pay!.recipient.trim()} />}
                {showIban && <Row label="Numer konta" value={fmtIban(pay!.iban)} copy={pay!.iban.replace(/\s+/g, "")} />}
                {showBlik && <Row label="BLIK na telefon" value={pay!.blik.trim()} copy={pay!.blik.replace(/\s+/g, "")} />}
                <Row label="Tytuł" value={paymentTitle(pay, p, me.name)} copy={paymentTitle(pay, p, me.name)} />
                <Row label="Kwota" value={fmtZl(p.price)} copy={String(p.price)} />
              </dl>
            ) : (
              <p className="muted small">Zapytaj trenera o dane do płatności.</p>
            )}
            {pay?.note.trim() && <p className="muted small">{pay.note.trim()}</p>}
            {p.status === "pending" &&
              (ask === p.id ? (
                <span className="row-actions" style={{ justifyContent: "flex-start" }}>
                  <button
                    className="btn ghost small"
                    onClick={() =>
                      void app
                        .cancelPackageRequest(p.id)
                        .then(() => onMsg({ text: "Anulowano zamówienie." }))
                        .catch((e: Error) => onMsg({ text: e.message, err: true }))
                        .finally(() => setAsk(null))
                    }
                  >
                    Tak, anuluj
                  </button>
                  <button className="btn ghost small" onClick={() => setAsk(null)}>
                    Nie
                  </button>
                </span>
              ) : (
                <button className="linkbtn" style={{ alignSelf: "flex-start" }} onClick={() => setAsk(p.id)}>
                  Anuluj zamówienie
                </button>
              ))}
          </div>
        );
      })}
      <p className="muted small">Po zaksięgowaniu wpłaty trener potwierdzi pakiet – sesje zaczną z niego schodzić od razu.</p>
    </div>
  );
}

/** Zakup pakietu z cennika trenera: wybór pakietu i formy płatności. Przelewy24 – wkrótce (automatyczne potwierdzenie). */
function BuyPackage({ onMsg }: { onMsg: (m: { text: string; err?: boolean }) => void }) {
  const app = useApp();
  const offers = app.data.availability.offers ?? [];
  const pay = app.data.availability.payment;
  const [open, setOpen] = useState(false);
  const [offer, setOffer] = useState<string | null>(null);
  const [method, setMethod] = useState<PayMethod | null>(null);
  const [busy, setBusy] = useState(false);
  const [inv, setInv] = useState<InvoiceData>(() => savedInvoice(app.email));
  const [invErr, setInvErr] = useState("");
  if (!offers.length) return null;
  const on = payOptions(app.data.availability);
  const account = !!(pay?.iban.trim() || pay?.blik.trim());
  const methods: { v: PayMethod; label: string; sub: string; ok: boolean; show: boolean }[] = [
    { v: "onsite", label: "Gotówka", sub: "na miejscu, u trenera", ok: true, show: on.includes("cash") },
    { v: "transfer", label: "BLIK / przelew", sub: account ? "na telefon albo na konto" : "trener poda dane", ok: true, show: on.includes("transfer") },
    { v: "invoice", label: "Faktura", sub: "podaj dane do faktury", ok: true, show: on.includes("invoice") },
    { v: "p24", label: "Przelewy24", sub: "wkrótce – płatność online", ok: false, show: true },
  ];
  const setI = (k: keyof InvoiceData, v: string) => (setInv((x) => ({ ...x, [k]: v })), setInvErr(""));
  const o = offers.find((x) => x.id === offer);
  const kind = (k: string) => (k === "para" ? "w parze" : k === "any" ? "dowolne sesje" : "1:1");
  return (
    <div className="card buy">
      <div className="eyebrow">Kup pakiet</div>
      {!open ? (
        <button className="btn primary block" onClick={() => setOpen(true)}>
          Wybierz pakiet
        </button>
      ) : (
        <>
          <div className="offer-list" role="radiogroup" aria-label="Pakiet">
            {offers.map((x) => (
              <button key={x.id} role="radio" aria-checked={offer === x.id} className="offer" onClick={() => setOffer(x.id)}>
                <span>
                  <b>{x.name}</b>
                  <small className="muted">
                    {sesje(x.sessions)} · {kind(x.kind)}
                    {x.validDays ? ` · ważny ${x.validDays} dni` : ""}
                  </small>
                </span>
                <span className="offer-price">
                  <b className="num">{fmtZl(x.price)}</b>
                  {x.sessions > 1 && <small className="muted num">{fmtZl(Math.round(x.price / x.sessions))} / sesja</small>}
                </span>
              </button>
            ))}
          </div>
          {o && (
            <>
              <div className="eyebrow">Płatność</div>
              <div className="pay-methods" role="radiogroup" aria-label="Forma płatności">
                {methods
                  .filter((m) => m.show)
                  .map((m) => (
                    <button key={m.v} role="radio" aria-checked={method === m.v} disabled={!m.ok} onClick={() => setMethod(m.v)}>
                      <b>{m.label}</b>
                      <small>{m.sub}</small>
                    </button>
                  ))}
              </div>
              {method === "invoice" && (
                <div className="invoice-form">
                  <label className="inv-field">
                    Nazwa firmy albo imię i nazwisko
                    <input id="inv-name" className="input" value={inv.name} autoComplete="organization" onChange={(e) => setI("name", e.target.value)} />
                  </label>
                  <label className="inv-field">
                    NIP <small className="muted">(puste = faktura dla osoby prywatnej)</small>
                    <input id="inv-nip" className="input" inputMode="numeric" value={inv.nip} onChange={(e) => setI("nip", e.target.value)} />
                  </label>
                  <label className="inv-field">
                    Ulica i numer
                    <input id="inv-street" className="input" value={inv.street} autoComplete="street-address" onChange={(e) => setI("street", e.target.value)} />
                  </label>
                  <div className="invoice-row">
                    <label className="inv-field">
                      Kod pocztowy
                      <input id="inv-postal" className="input" inputMode="numeric" placeholder="00-000" value={inv.postal} autoComplete="postal-code" onChange={(e) => setI("postal", e.target.value)} />
                    </label>
                    <label className="inv-field">
                      Miasto
                      <input id="inv-city" className="input" value={inv.city} autoComplete="address-level2" onChange={(e) => setI("city", e.target.value)} />
                    </label>
                  </div>
                  <label className="inv-field">
                    E-mail do faktury
                    <input id="inv-email" className="input" type="email" value={inv.email} autoComplete="email" onChange={(e) => setI("email", e.target.value)} />
                  </label>
                  {invErr && <p className="err small">{invErr}</p>}
                </div>
              )}
              <p className="muted small">
                {method === "invoice"
                  ? "Trener wystawi fakturę na te dane. Pakiet zacznie działać, gdy potwierdzi wpłatę."
                  : "Pakiet zacznie działać, gdy trener potwierdzi wpłatę. Przy płatności Przelewy24 (wkrótce) potwierdzenie będzie automatyczne."}
              </p>
              <button
                className="btn primary block"
                disabled={!method || busy}
                onClick={() => {
                  if (!method) return;
                  if (method === "invoice") {
                    const bad = invoiceError(inv);
                    if (bad) return setInvErr(bad);
                    rememberInvoice(inv);
                  }
                  setBusy(true);
                  app
                    .requestPackage(o.id, method, method === "invoice" ? inv : undefined)
                    .then(() => {
                      onMsg({ text: `Zamówiono ${o.name} (${fmtZl(o.price)}). ${method === "onsite" ? "Zapłać gotówką trenerowi na najbliższej sesji." : "Dane do płatności są poniżej w „Do zapłaty”."}` });
                      setOpen(false);
                      setOffer(null);
                      setMethod(null);
                      window.scrollTo({ top: 0, behavior: "smooth" });
                    })
                    .catch((e: Error) => onMsg({ text: e.message, err: true }))
                    .finally(() => setBusy(false));
                }}
              >
                {busy ? "Zamawiam…" : `Zamawiam za ${fmtZl(o.price)}`}
              </button>
            </>
          )}
          <button className="linkbtn" onClick={() => setOpen(false)}>
            Anuluj
          </button>
        </>
      )}
    </div>
  );
}

function Row({ label, value, copy }: { label: string; value: string; copy?: string }) {
  const [done, setDone] = useState(false);
  return (
    <>
      <dt>{label}</dt>
      <dd>
        <span className="num">{value}</span>
        {copy && (
          <button
            className="copy-btn"
            onClick={() =>
              void navigator.clipboard
                ?.writeText(copy)
                .then(() => (setDone(true), setTimeout(() => setDone(false), 1500)))
                .catch(() => undefined)
            }
          >
            {done ? "Skopiowano" : "Kopiuj"}
          </button>
        )}
      </dd>
    </>
  );
}

/**
 * Odwołanie terminu: ponad cancelHours przed bezpłatnie, później płatne (z potwierdzeniem).
 * Sesja w parze: do wyboru „Tylko ja nie przyjdę” (sesja zostaje dla drugiej osoby) albo „Odwołaj dla obojga”.
 */
function CancelButton({ s }: { s: Session }) {
  const app = useApp();
  const av = app.data.availability;
  const me = app.data.client.id;
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const pair = sessionPeople(s).length > 1 && s.status !== "requested";
  if ((s.absentIds ?? []).includes(me)) return <span className="muted small">nie przyjdziesz</span>;
  if (s.status === "cancelled")
    return <span className="muted small">{s.cancelledBy === "trainer" ? "odwołana przez trenera" : s.cancelledById && s.cancelledById !== me ? "odwołana przez drugą osobę z pary" : "odwołana"}</span>;
  if (!["confirmed", "requested"].includes(s.status) || toMs(s.start) <= Date.now()) return null;
  const free = s.status === "requested" || canCancel(s, Date.now(), av.cancelHours);
  const others = sessionPeople(s).filter((p) => p !== me && !(s.absentIds ?? []).includes(p));
  const info = pair
    ? free
      ? "Bezpłatnie. Wybierz, czy nie przyjdziesz tylko Ty (sesja odbędzie się z drugą osobą), czy odwołujesz sesję dla obojga."
      : `Mniej niż ${av.cancelHours} h przed: odwołanie liczy się jak nieobecność i sesja zejdzie z pakietu.`
    : free
      ? "Bezpłatnie – trener dostanie informację."
      : `Mniej niż ${av.cancelHours} h przed: sesja zejdzie z pakietu.`;
  const label = s.status === "requested" ? "Wycofaj" : "Odwołaj";
  const run = (both = false) => {
    setBusy(true);
    void app
      .cancelSession(s.id, both)
      .catch((e: Error) => setErr(e.message))
      .finally(() => (setConfirm(false), setBusy(false)));
  };
  if (!confirm)
    return (
      <span className="cancel-box">
        <button className="btn ghost small" onClick={() => (free && s.status === "requested" ? run() : setConfirm(true))}>
          {label}
        </button>
        {err && <span className="err small">{err}</span>}
      </span>
    );
  return (
    <span className="cancel-box">
      <span className={`small ${free ? "muted" : "late"}`}>{info}</span>
      <span className="row-actions wrap">
        {pair ? (
          <>
            <button className="btn ghost small" disabled={busy} onClick={() => run(false)}>
              Tylko ja nie przyjdę
            </button>
            {others.length > 0 && (
              <button className="btn ghost small" disabled={busy} onClick={() => run(true)}>
                Odwołaj dla obojga
              </button>
            )}
          </>
        ) : (
          <button className="btn ghost small" disabled={busy} onClick={() => run(false)}>
            Tak, odwołaj
          </button>
        )}
        <button className="btn ghost small" disabled={busy} onClick={() => setConfirm(false)}>
          Nie
        </button>
      </span>
    </span>
  );
}
