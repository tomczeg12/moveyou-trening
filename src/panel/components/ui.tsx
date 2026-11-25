import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { Exercise, Id } from "../../shared/domain/types";

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [onClose]);
  return (
    <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? "wide" : ""}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Zamknij">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * Pole formularza z etykietą. group: dla złożonych pól z przyciskami w środku (np. wybór z listy) –
 * zamiast <label>, które przekazywałoby kliknięcie do pierwszego przycisku, grupa z aria-labelledby.
 */
export function Field({ label, children, hint, group }: { label: string; children: ReactNode; hint?: string; group?: boolean }) {
  const id = useId();
  if (group)
    return (
      <div className="field" role="group" aria-labelledby={id}>
        <span className="field-label" id={id}>
          {label}
        </span>
        {children}
        {hint && <span className="field-hint">{hint}</span>}
      </div>
    );
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      {children}
    </div>
  );
}

export function Stat({ label, value, unit, note, tone }: { label: string; value: ReactNode; unit?: string; note?: ReactNode; tone?: "accent" | "warn" }) {
  return (
    <div className={`stat ${tone ?? ""}`}>
      <span className="eyebrow">{label}</span>
      <span className="stat-v num">
        {value}
        {unit && <small>{unit}</small>}
      </span>
      {note && <span className="stat-note">{note}</span>}
    </div>
  );
}

/**
 * Pole wyboru ćwiczenia z podpowiedziami. Wpisanie nazwy spoza bazy i wyjście z pola
 * tworzy nowe ćwiczenie (onCreate), żeby trener nie musiał przerywać układania planu.
 */
export function ExerciseField({ exercises, value, onChange, onCreate, id }: { exercises: Exercise[]; value: Id; onChange: (id: Id) => void; onCreate: (name: string) => Id; id?: string }) {
  const listId = useId();
  const current = exercises.find((e) => e.id === value)?.name ?? "";
  const [text, setText] = useState(current);
  useEffect(() => setText(current), [current]);
  const match = (t: string) => {
    const q = t.trim().toLowerCase();
    return exercises.find((e) => e.name.toLowerCase() === q || e.aliases.some((a) => a.toLowerCase() === q));
  };
  const commit = () => {
    const t = text.trim();
    if (!t) return setText(current);
    const m = match(t);
    if (m) {
      if (m.id !== value) onChange(m.id);
      setText(m.name);
    } else onChange(onCreate(t));
  };
  return (
    <>
      <input
        id={id}
        className={`ex-input ${text && !match(text) ? "new" : ""}`}
        list={listId}
        value={text}
        title={text}
        placeholder="Wpisz lub wybierz ćwiczenie"
        onChange={(e) => {
          setText(e.target.value);
          const m = match(e.target.value);
          if (m && m.id !== value) onChange(m.id);
        }}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && (e.currentTarget as HTMLInputElement).blur()}
      />
      <datalist id={listId}>
        {exercises.map((e) => (
          <option key={e.id} value={e.name}>
            {e.muscles.join(", ")}
          </option>
        ))}
      </datalist>
    </>
  );
}

/** Wykres liniowy szacowanego 1RM, szerokość dopasowana do kontenera. */
export function LineChart({ points, unit = "kg" }: { points: { at: number; value: number; label?: string }[]; unit?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(600);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth || 600));
    ro.observe(el);
    setW(el.clientWidth || 600);
    return () => ro.disconnect();
  }, []);
  const H = 200, pl = 44, pr = 56, pt = 18, pb = 28;
  if (!points.length) return <div ref={ref} />;
  const vals = points.map((p) => p.value);
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const pad = Math.max(2.5, (hi - lo) * 0.2);
  lo = Math.max(0, Math.floor((lo - pad) / 5) * 5);
  hi = Math.ceil((hi + pad) / 5) * 5;
  const iw = w - pl - pr, ih = H - pt - pb;
  const X = (i: number) => pl + (points.length === 1 ? iw / 2 : (iw * i) / (points.length - 1));
  const Y = (v: number) => pt + ih - ((v - lo) / (hi - lo || 1)) * ih;
  const line = points.map((p, i) => `${X(i)},${Y(p.value)}`).join(" ");
  const last = points.at(-1)!;
  const ticks = [0, 1, 2, 3].map((i) => lo + ((hi - lo) * i) / 3);
  const d = (ts: number) => new Date(ts).toLocaleDateString("pl-PL", { day: "numeric", month: "numeric" });
  return (
    <div ref={ref} className="chart">
      <svg width={w} height={H} viewBox={`0 0 ${w} ${H}`} role="img" aria-label="Wykres progresu">
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={pl} x2={w - pr} y1={Y(t)} y2={Y(t)} stroke="var(--line)" strokeDasharray={i ? "2 4" : undefined} />
            <text x={pl - 8} y={Y(t) + 4} textAnchor="end">
              {Math.round(t)}
            </text>
          </g>
        ))}
        {points.length > 1 && <polygon points={`${X(0)},${pt + ih} ${line} ${X(points.length - 1)},${pt + ih}`} fill="var(--accent)" fillOpacity="0.1" />}
        {points.length > 1 && <polyline points={line} fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinejoin="round" />}
        {points.map((p, i) => (
          <circle key={i} cx={X(i)} cy={Y(p.value)} r={i === points.length - 1 ? 5.5 : 3.5} fill={i === points.length - 1 ? "var(--accent)" : "var(--fg)"}>
            <title>{`${d(p.at)}: ${Math.round(p.value)} ${unit}${p.label ? ` (${p.label})` : ""}`}</title>
          </circle>
        ))}
        <text x={X(points.length - 1) + 10} y={Y(last.value) + 4} className="chart-end">
          {Math.round(last.value)} {unit}
        </text>
        <text x={X(0)} y={H - 8} textAnchor={points.length === 1 ? "middle" : "start"}>
          {d(points[0].at)}
        </text>
        {points.length > 1 && (
          <text x={X(points.length - 1)} y={H - 8} textAnchor="end">
            {d(last.at)}
          </text>
        )}
      </svg>
    </div>
  );
}

/** Przycisk z potwierdzeniem w miejscu (bez confirm(), który w podglądzie nie działa). */
export function ConfirmButton({ label, confirmLabel, onConfirm, className }: { label: string; confirmLabel: string; onConfirm: () => void; className?: string }) {
  const [ask, setAsk] = useState(false);
  if (!ask)
    return (
      <button className={className ?? "btn ghost danger"} onClick={() => setAsk(true)}>
        {label}
      </button>
    );
  return (
    <span className="confirm-inline">
      <button className="btn danger" onClick={onConfirm}>
        {confirmLabel}
      </button>
      <button className="btn ghost" onClick={() => setAsk(false)}>
        Anuluj
      </button>
    </span>
  );
}
