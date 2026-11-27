import { useEffect, useMemo, useState } from "react";
import { fmtZl } from "../../shared/domain/packages";
import { loadStudio, studioStats, type StudioData } from "../../shared/studio";
import { Stat } from "./ui";
import { useOrg } from "../org";

const monthStart = (y: number, m: number) => `${y}-${String(m + 1).padStart(2, "0")}-01`;

/** Wyniki studia w miesiącu (administrator): sesje, odwołania i sprzedaż pakietów każdego trenera. */
export function StudioSummary() {
  const org = useOrg();
  const today = new Date();
  const [ym, setYm] = useState({ y: today.getFullYear(), m: today.getMonth() });
  const [month, setMonth] = useState<StudioData | null>(null);
  const [err, setErr] = useState("");
  const from = monthStart(ym.y, ym.m);
  const to = ym.m === 11 ? monthStart(ym.y + 1, 0) : monthStart(ym.y, ym.m + 1);
  useEffect(() => {
    setMonth(null);
    loadStudio(from, to)
      .then(setMonth)
      .catch((e: Error) => setErr(e.message));
  }, [from, to]);
  const stats = useMemo(() => (month ? studioStats(month) : null), [month]);
  const trainers = month?.trainers ?? [];
  const total = stats ? [...stats.values()].reduce((a, x) => ({ done: a.done + x.done, revenue: a.revenue + x.revenue, unpaid: a.unpaid + x.unpaid, sold: a.sold + x.sold }), { done: 0, revenue: 0, unpaid: 0, sold: 0 }) : null;
  const monthName = new Date(ym.y, ym.m, 1).toLocaleDateString("pl-PL", { month: "long", year: "numeric" });

  return (
    <section className="card studio-summary">
      <div className="card-head">
        <h2>Studio · {monthName}</h2>
        <span className="actions">
          <button className="btn ghost small" aria-label="Poprzedni miesiąc" onClick={() => setYm((x) => (x.m === 0 ? { y: x.y - 1, m: 11 } : { y: x.y, m: x.m - 1 }))}>
            ‹
          </button>
          <button className="btn ghost small" aria-label="Następny miesiąc" onClick={() => setYm((x) => (x.m === 11 ? { y: x.y + 1, m: 0 } : { y: x.y, m: x.m + 1 }))}>
            ›
          </button>
        </span>
      </div>
      {err && <div className="notice error">{err}</div>}
      {total && (
        <div className="stats">
          <Stat label="Odbyte sesje" value={total.done} />
          <Stat label="Sprzedane pakiety" value={total.sold} />
          <Stat label="Sprzedaż" value={fmtZl(total.revenue)} tone="accent" />
          <Stat label="Nieopłacone" value={fmtZl(total.unpaid)} tone={total.unpaid ? "warn" : undefined} />
        </div>
      )}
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
                      <span className="dot" style={{ background: org.color(t.id) }} /> <b>{t.name}</b>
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
  );
}
