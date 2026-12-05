import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

function useWidth(): [React.RefObject<HTMLDivElement>, number] {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(340);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth || 340));
    ro.observe(el);
    setW(el.clientWidth || 340);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

function niceMax(v: number) {
  if (v <= 0) return 10;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

const dm = (ts: number) => new Date(ts).toLocaleDateString("pl-PL", { day: "numeric", month: "numeric" });

/** Objętość kolejnych treningów (słupki), kolor według treningu. */
export function VolumeBars({ bars }: { bars: { at: number; value: number; color: string; title: string }[] }) {
  const [ref, W] = useWidth();
  const H = 190, pl = 44, pr = 8, pt = 10, pb = 26;
  const max = niceMax(Math.max(...bars.map((b) => b.value), 1));
  const iw = W - pl - pr, ih = H - pt - pb, bw = iw / Math.max(1, bars.length);
  const every = Math.ceil(bars.length / Math.max(1, Math.floor(iw / 62)));
  const grid: ReactNode[] = [];
  for (let i = 0; i <= 4; i++) {
    const y = pt + ih - (ih * i) / 4;
    grid.push(
      <g key={i}>
        <line x1={pl} x2={W - pr} y1={y} y2={y} stroke="var(--line)" strokeDasharray={i ? "2 4" : undefined} />
        <text x={pl - 6} y={y + 4} textAnchor="end">
          {((max * i) / 4 / 1000).toLocaleString("pl-PL", { maximumFractionDigits: 1 })} t
        </text>
      </g>,
    );
  }
  return (
    <div className="chart" ref={ref}>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Objętość treningów">
        {grid}
        {bars.map((b, i) => {
          const h = (b.value / max) * ih, x = pl + i * bw + bw * 0.18, w = Math.max(3, bw * 0.64);
          return (
            <g key={i}>
              <rect x={x} y={pt + ih - h} width={w} height={Math.max(0, h)} fill={b.color}>
                <title>{b.title}</title>
              </rect>
              {(i % every === 0 || i === bars.length - 1) && (
                <text x={x + w / 2} y={H - 8} textAnchor="middle">
                  {dm(b.at)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** Szacowany 1RM (linia) i najcięższa seria (kropki) na kolejnych treningach. */
export function ProgressLine({ pts }: { pts: { at: number; rm: number; kg: number }[] }) {
  const [ref, W] = useWidth();
  const H = 200, pl = 40, pr = 40, pt = 18, pb = 26;
  if (!pts.length) return <div ref={ref} />;
  const vals = pts.flatMap((p) => [p.kg, p.rm]);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const pad = Math.max(2.5, (hi - lo) * 0.15);
  lo = Math.max(0, Math.floor((lo - pad) / 5) * 5);
  hi = Math.ceil((hi + pad) / 5) * 5;
  const iw = W - pl - pr, ih = H - pt - pb;
  const X = (i: number) => pl + (pts.length === 1 ? iw / 2 : (iw * i) / (pts.length - 1));
  const Y = (v: number) => pt + ih - ((v - lo) / (hi - lo || 1)) * ih;
  const line = pts.map((p, i) => `${X(i)},${Y(p.rm)}`).join(" ");
  const li = pts.length - 1;
  return (
    <div className="chart" ref={ref}>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Progres ćwiczenia">
        {[0, 1, 2, 3].map((i) => {
          const v = lo + ((hi - lo) * i) / 3;
          return (
            <g key={i}>
              <line x1={pl} x2={W - pr} y1={Y(v)} y2={Y(v)} stroke="var(--line)" strokeDasharray={i ? "2 4" : undefined} />
              <text x={pl - 6} y={Y(v) + 4} textAnchor="end">
                {Math.round(v)}
              </text>
            </g>
          );
        })}
        {pts.length > 1 && (
          <>
            <polygon points={`${X(0)},${pt + ih} ${line} ${X(li)},${pt + ih}`} fill="var(--accent-fg)" fillOpacity=".12" />
            <polyline points={line} fill="none" stroke="var(--accent-fg)" strokeWidth="2.5" strokeLinejoin="round" />
          </>
        )}
        {pts.map((p, i) => (
          <circle key={i} cx={X(i)} cy={Y(p.kg)} r="4" fill="var(--fg)">
            <title>{`${dm(p.at)}: ${p.kg} kg`}</title>
          </circle>
        ))}
        <circle cx={X(li)} cy={Y(pts[li].rm)} r="6" fill="var(--accent-fg)" stroke="var(--bg)" strokeWidth="2" />
        <text x={Math.min(X(li) + 8, W - 4)} y={Y(pts[li].rm) - 10} textAnchor="end" style={{ fill: "var(--accent-fg)", fontWeight: 700, fontSize: 13 }}>
          {Math.round(pts[li].rm)} kg
        </text>
        <text x={X(0)} y={H - 8} textAnchor={pts.length === 1 ? "middle" : "start"}>
          {dm(pts[0].at)}
        </text>
        {pts.length > 1 && (
          <text x={X(li)} y={H - 8} textAnchor="end">
            {dm(pts[li].at)}
          </text>
        )}
      </svg>
    </div>
  );
}
