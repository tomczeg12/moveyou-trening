import { useState } from "react";
import { canCancel, dateOf, fmtSessionDate, freeSlots, kindLabel, statusLabel, timeOf, toMs, upcoming } from "../shared/domain/calendar";
import { useApp } from "./AthleteApp";
import { clientRemaining, currentPackage, packageUsage, sessionPeople } from "../shared/domain/packages";
import { isoWeekday, seriesLabel } from "../shared/domain/series";
import type { Session } from "../shared/domain/types";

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

      <div className="card">
        <div className="eyebrow">Najbliższe</div>
        {next.length ? (
          <ul className="sess-list">
            {(all ? next : next.slice(0, 4)).map((s) => (
              <li key={s.id}>
                <div>
                  <b className="num">{fmtSessionDate(s.start)}</b>
                  <span className={`sess-st st-${s.status}`}>{(s.absentIds ?? []).includes(app.data.client.id) ? "nieobecność" : s.status === "confirmed" ? kindLabel(s.kind) : statusLabel(s.status)}</span>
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
                  {curDay.slots.map((sl) => (
                    <button key={sl} aria-pressed={sl === slot} onClick={() => setSlot(sl)} className="num">
                      {timeOf(sl)}
                    </button>
                  ))}
                </div>
              )}
              {slot && dateOf(slot) === curDay?.date && (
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
      {total > Math.max(0, b.remaining) && <p className="muted small">W kolejnym pakiecie czeka jeszcze {total - Math.max(0, b.remaining)} sesji.</p>}
      {total <= 2 && <p className="sent wait">{total <= 0 ? "Pakiet wykorzystany. Porozmawiaj z trenerem o kolejnym." : "Pakiet się kończy. Porozmawiaj z trenerem o kolejnym."}</p>}
    </div>
  );
}

/**
 * Odwołanie terminu: ponad cancelHours przed bezpłatnie, później płatne (z potwierdzeniem).
 * Sesja w parze: „Nie przyjdę” odwołuje tylko Ciebie.
 */
function CancelButton({ s }: { s: Session }) {
  const app = useApp();
  const av = app.data.availability;
  const me = app.data.client.id;
  const [confirm, setConfirm] = useState(false);
  const [err, setErr] = useState("");
  const pair = sessionPeople(s).length > 1 && s.status !== "requested";
  if ((s.absentIds ?? []).includes(me)) return <span className="muted small">nie przyjdziesz</span>;
  if (s.status === "cancelled") return <span className="muted small">{s.cancelledBy === "trainer" ? "odwołana przez trenera" : "odwołana"}</span>;
  if (!["confirmed", "requested"].includes(s.status) || toMs(s.start) <= Date.now()) return null;
  const free = s.status === "requested" || canCancel(s, Date.now(), av.cancelHours);
  const label = s.status === "requested" ? "Wycofaj" : pair ? "Nie przyjdę" : "Odwołaj";
  const run = () =>
    void app
      .cancelSession(s.id)
      .catch((e: Error) => setErr(e.message))
      .finally(() => setConfirm(false));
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
      <span className={`small ${free ? "muted" : "late"}`}>
        {free ? "Bezpłatnie – trener dostanie informację." : `Mniej niż ${av.cancelHours} h przed: sesja zejdzie z pakietu.`}
      </span>
      <span className="row-actions">
        <button className="btn ghost small" onClick={run}>
          Tak, {pair ? "nie przyjdę" : "odwołaj"}
        </button>
        <button className="btn ghost small" onClick={() => setConfirm(false)}>
          Nie
        </button>
      </span>
    </span>
  );
}
