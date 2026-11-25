import { useState } from "react";
import { canCancel, dateOf, fmtSessionDate, freeSlots, kindLabel, statusLabel, timeOf, toMs, upcoming } from "../shared/domain/calendar";
import { useApp } from "./AthleteApp";
import { clientRemaining, currentPackage, packageUsage } from "../shared/domain/packages";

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
  const curDay = days.find((d) => d.date === day) ?? days[0];

  async function request() {
    if (!slot) return;
    setBusyBtn(true);
    try {
      await app.requestSession(slot, av.slotMin, note);
      setMsg({ text: `Wysłano prośbę o termin ${fmtSessionDate(slot)}. Trener ją potwierdzi.` });
      setSlot(null);
      setNote("");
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

      <div className="card">
        <div className="eyebrow">Najbliższe</div>
        {next.length ? (
          <ul className="sess-list">
            {next.map((s) => (
              <li key={s.id}>
                <div>
                  <b className="num">{fmtSessionDate(s.start)}</b>
                  <span className={`sess-st st-${s.status}`}>{(s.absentIds ?? []).includes(app.data.client.id) ? "nieobecność" : s.status === "confirmed" ? kindLabel(s.kind) : statusLabel(s.status)}</span>
                </div>
                {s.clientId !== app.data.client.id ? (
                  // sesja w parze zapisana na drugą osobę: odwołuje ona albo trener
                  <span className="muted small">sesja w parze</span>
                ) : canCancel(s, now, av.cancelHours) ? (
                  <button
                    className="btn ghost small"
                    onClick={async () => {
                      try {
                        await app.cancelSession(s.id);
                        setMsg({ text: s.status === "requested" ? "Wycofano prośbę." : "Odwołano sesję. Trener dostanie informację w panelu." });
                      } catch (e) {
                        setMsg({ text: (e as Error).message, err: true });
                      }
                    }}
                  >
                    {s.status === "requested" ? "Wycofaj" : "Odwołaj"}
                  </button>
                ) : (
                  <span className="muted small">odwołanie najpóźniej {av.cancelHours} h przed</span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Nie masz zaplanowanych sesji.</p>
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
                  <textarea id="book-note" rows={2} placeholder="Wiadomość dla trenera (opcjonalnie)" value={note} onChange={(e) => setNote(e.target.value)} />
                  <button className="btn primary block" disabled={busyBtn} onClick={request}>
                    {busyBtn ? "Wysyłam…" : "Wyślij prośbę"}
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
                <span className="muted small">{(s.absentIds ?? []).includes(app.data.client.id) ? "nieobecność" : statusLabel(s.status)}</span>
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
