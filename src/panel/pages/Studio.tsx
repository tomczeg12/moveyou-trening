import { useEffect, useMemo, useState } from "react";
import { addDays, fmtSessionDate, kindLabel, statusLabel, timeOf, toLocal, weekStart } from "../../shared/domain/calendar";
import { fmtZl } from "../../shared/domain/packages";
import { loadStudio, studioStats, type StudioData } from "../../shared/studio";
import { Empty, Stat } from "../components/ui";

const COLORS = ["#C8F27C", "#D8BC8E", "#8EC5FF", "#FF9E8E", "#C9A7FF", "#7FE0C2"];

const monthStart = (y: number, m: number) => `${y}-${String(m + 1).padStart(2, "0")}-01`;

/** Widok właściciela studia (administrator): wyniki trenerów w miesiącu i wspólny kalendarz tygodnia. */
export function Studio() {
  const today = new Date();
  const [ym, setYm] = useState({ y: today.getFullYear(), m: today.getMonth() });
  const [week, setWeek] = useState(() => weekStart(Date.now()));
  const [month, setMonth] = useState<StudioData | null>(null);
  const [cal, setCal] = useState<StudioData | null>(null);
  const [err, setErr] = useState("");

  const from = monthStart(ym.y, ym.m);
  const to = ym.m === 11 ? monthStart(ym.y + 1, 0) : monthStart(ym.y, ym.m + 1);
  useEffect(() => {
    setMonth(null);
    loadStudio(from, to)
      .then(setMonth)
      .catch((e: Error) => setErr(e.message));
  }, [from, to]);
  const wFrom = toLocal(week).slice(0, 10);
  const wTo = toLocal(addDays(week, 7)).slice(0, 10);
  useEffect(() => {
    setCal(null);
    loadStudio(wFrom, wTo)
      .then(setCal)
      .catch((e: Error) => setErr(e.message));
  }, [wFrom, wTo]);

  const stats = useMemo(() => (month ? studioStats(month) : null), [month]);
  const trainers = month?.trainers ?? cal?.trainers ?? [];
  const color = (id: string) => COLORS[Math.max(0, trainers.findIndex((t) => t.id === id)) % COLORS.length];
  const tName = (id: string) => trainers.find((t) => t.id === id)?.name ?? "Trener";
  const total = stats ? [...stats.values()].reduce((a, x) => ({ done: a.done + x.done, revenue: a.revenue + x.revenue, unpaid: a.unpaid + x.unpaid, sold: a.sold + x.sold }), { done: 0, revenue: 0, unpaid: 0, sold: 0 }) : null;
  const monthName = new Date(ym.y, ym.m, 1).toLocaleDateString("pl-PL", { month: "long", year: "numeric" });

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">Właściciel studia</span>
          <h1>Studio</h1>
        </div>
        <div className="actions">
          <button className="btn ghost small" aria-label="Poprzedni miesiąc" onClick={() => setYm((x) => (x.m === 0 ? { y: x.y - 1, m: 11 } : { y: x.y, m: x.m - 1 }))}>
            ‹
          </button>
          <span className="month-label">{monthName}</span>
          <button className="btn ghost small" aria-label="Następny miesiąc" onClick={() => setYm((x) => (x.m === 11 ? { y: x.y + 1, m: 0 } : { y: x.y, m: x.m + 1 }))}>
            ›
          </button>
        </div>
      </header>
      {err && <div className="notice error">{err}</div>}

      {total && (
        <div className="stats">
          <Stat label="Odbyte sesje" value={total.done} />
          <Stat label="Sprzedane pakiety" value={total.sold} />
          <Stat label="Sprzedaż" value={fmtZl(total.revenue)} tone="accent" />
          <Stat label="Nieopłacone" value={fmtZl(total.unpaid)} tone={total.unpaid ? "warn" : undefined} />
        </div>
      )}

      <section className="card">
        <h2>Trenerzy · {monthName}</h2>
        {!stats ? (
          <p className="muted">Ładuję…</p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Trener</th>
                  <th>Odbyte</th>
                  <th>Nieobecności</th>
                  <th>Odwołane</th>
                  <th>Zaplanowane</th>
                  <th>Pakiety</th>
                  <th>Sprzedaż</th>
                  <th>Nieopłacone</th>
                </tr>
              </thead>
              <tbody>
                {trainers.map((t) => {
                  const x = stats.get(t.id)!;
                  return (
                    <tr key={t.id}>
                      <td>
                        <span className="dot" style={{ background: color(t.id) }} /> <b>{t.name}</b>
                      </td>
                      <td className="num">{x.done}</td>
                      <td className="num">{x.noShow}</td>
                      <td className="num">
                        {x.cancelledFree + x.cancelledLate}
                        {x.cancelledLate > 0 && <span className="muted small"> · {x.cancelledLate} płatne</span>}
                      </td>
                      <td className="num">{x.planned}</td>
                      <td className="num">{x.sold}</td>
                      <td className="num">{fmtZl(x.revenue)}</td>
                      <td className={`num ${x.unpaid ? "warn-text" : ""}`}>{fmtZl(x.unpaid)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted small" style={{ margin: 0 }}>
          Sprzedaż = pakiety kupione w tym miesiącu. Odwołania „płatne” = później niż ustalony czas przed sesją (schodzą z pakietu).
        </p>
      </section>

      <section className="card">
        <div className="card-head">
          <h2>Kalendarz studia</h2>
          <span className="actions">
            <button className="btn ghost small" aria-label="Poprzedni tydzień" onClick={() => setWeek(addDays(week, -7))}>
              ‹
            </button>
            <span className="muted small">
              {new Date(week).toLocaleDateString("pl-PL", { day: "numeric", month: "short" })} – {new Date(addDays(week, 6)).toLocaleDateString("pl-PL", { day: "numeric", month: "short" })}
            </span>
            <button className="btn ghost small" aria-label="Następny tydzień" onClick={() => setWeek(addDays(week, 7))}>
              ›
            </button>
          </span>
        </div>
        <div className="legend">
          {trainers.map((t) => (
            <span key={t.id}>
              <span className="dot" style={{ background: color(t.id) }} /> {t.name}
            </span>
          ))}
        </div>
        {!cal ? (
          <p className="muted">Ładuję…</p>
        ) : cal.sessions.length ? (
          <div className="studio-days">
            {Array.from({ length: 7 }, (_, i) => toLocal(addDays(week, i)).slice(0, 10)).map((date) => {
              const list = cal.sessions.filter((x) => x.start.startsWith(date)).sort((a, b) => a.start.localeCompare(b.start));
              if (!list.length) return null;
              return (
                <div key={date} className="studio-day">
                  <h3>{fmtSessionDate(`${date}T00:00`).split(",")[0]}</h3>
                  <ul className="rows">
                    {list.map((x) => (
                      <li key={x.id} className={`row-link static st-${x.status}`}>
                        <span>
                          <b className="num">{timeOf(x.start)}</b> <span className="dot" style={{ background: color(x.trainerId) }} title={tName(x.trainerId)} /> {x.clientName ?? "Blokada"}
                          {(x.partnerIds?.length ?? 0) > 0 ? ((x.absentIds?.length ?? 0) > 0 && x.status !== "cancelled" ? " + 1 (nie przyjdzie)" : " + 1") : ""} <span className="muted small">· {tName(x.trainerId)}</span>
                        </span>
                        <span className="row-meta small">{x.status === "confirmed" ? kindLabel(x.kind) : statusLabel(x.status)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        ) : (
          <Empty title="Brak sesji w tym tygodniu" />
        )}
      </section>
    </div>
  );
}
