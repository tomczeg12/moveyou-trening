import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { norm } from "../../shared/importPlan";
import { filterChoices } from "../../shared/domain/catalog";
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
/**
 * Wybór ćwiczenia z bazy z wyszukiwaniem (nazwa i inne nazwy, bez polskich znaków, podpowiedź przy literówce).
 * Wpisany tekst tylko filtruje; nowe ćwiczenie powstaje wyłącznie po „+ Dodaj ćwiczenie”.
 * Lista otwiera się w warstwie nad stroną (position: fixed), więc przewijana tabela jej nie ucina.
 */
export function ExerciseField({ exercises, value, onChange, onCreate, id }: { exercises: Exercise[]; value: Id; onChange: (id: Id) => void; onCreate: (name: string) => Id; id?: string }) {
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const current = exercises.find((e) => e.id === value);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const moved = useRef(false);
  const [pos, setPos] = useState<{ left: number; top: number; width: number; up: boolean } | null>(null);

  const items = useMemo(() => {
    const q = norm(query);
    const sorted = [...exercises].sort((x, y) => x.name.localeCompare(y.name, "pl"));
    let list: Exercise[];
    let similar = false;
    if (!q) list = sorted;
    else {
      const hay = (e: Exercise) => [e.name, ...e.aliases].map(norm);
      const starts = sorted.filter((e) => hay(e).some((h) => h.startsWith(q)));
      const contains = sorted.filter((e) => !starts.includes(e) && hay(e).some((h) => h.includes(q)));
      // każde wpisane słowo pasuje do początku któregoś słowa nazwy („sztanga wyciskanie”)
      const words = q.split(" ").filter((w) => w.length > 1);
      const byWords =
        words.length > 1
          ? sorted.filter((e) => !starts.includes(e) && !contains.includes(e) && [e.name, ...e.aliases].some((n) => words.every((w) => norm(n).split(" ").some((x) => x.startsWith(w.slice(0, Math.max(3, w.length - 2)))))))
          : [];
      list = [...starts, ...contains, ...byWords];
      if (!list.length) {
        const near = filterChoices(sorted.map((e) => e.name), query);
        list = near.matches.map((n) => sorted.find((e) => e.name === n)!).filter(Boolean);
        similar = near.similar;
      }
    }
    const exact = q && exercises.some((e) => norm(e.name) === q || e.aliases.some((a) => norm(a) === q));
    const add = query.trim().length > 2 && !exact ? query.trim().replace(/\s+/g, " ") : "";
    return { list: list.slice(0, 80), similar, add };
  }, [exercises, query]);
  const count = items.list.length + (items.add ? 1 : 0);

  const place = () => {
    const r = input.current?.getBoundingClientRect();
    if (!r) return;
    const width = Math.max(r.width, 320);
    const left = Math.min(r.left, window.innerWidth - width - 8);
    const up = window.innerHeight - r.bottom < 280 && r.top > window.innerHeight - r.bottom;
    setPos({ left: Math.max(8, left), top: up ? r.top - 4 : r.bottom + 4, width, up });
  };
  useLayoutEffect(() => {
    if (!open) return;
    place();
    const on = () => place();
    window.addEventListener("resize", on);
    window.addEventListener("scroll", on, true);
    return () => {
      window.removeEventListener("resize", on);
      window.removeEventListener("scroll", on, true);
    };
  }, [open]);

  const pick = (i: number) => {
    if (i < items.list.length) onChange(items.list[i].id);
    else if (items.add) onChange(onCreate(items.add));
    setOpen(false);
    setQuery("");
    input.current?.blur();
  };

  return (
    <>
      <input
        ref={input}
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-label="Ćwiczenie"
        autoComplete="off"
        className="ex-input"
        value={open ? query : (current?.name ?? "")}
        title={current?.name}
        placeholder={open && current ? current.name : "Wybierz ćwiczenie"}
        onFocus={() => {
          setOpen(true);
          setQuery("");
          setActive(Math.max(0, items.list.findIndex((e) => e.id === value)));
          moved.current = false;
        }}
        onBlur={() => {
          setOpen(false);
          setQuery("");
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          moved.current = false;
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            moved.current = true;
            setActive((a) => Math.min(count - 1, a + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            moved.current = true;
            setActive((a) => Math.max(0, a - 1));
          } else if (e.key === "Enter") {
            e.preventDefault();
            // Enter wybiera istniejące ćwiczenie; nowe tylko po świadomym zaznaczeniu „+ Dodaj”
            if (active < items.list.length || moved.current) pick(active);
          } else if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            input.current?.blur();
          }
        }}
      />
      {open && pos && (
        <ul
          className={`choice-list floating ${pos.up ? "up" : ""}`}
          id={listId}
          role="listbox"
          style={{ position: "fixed", left: pos.left, right: "auto", width: pos.width, ...(pos.up ? { top: "auto", bottom: window.innerHeight - pos.top } : { top: pos.top, bottom: "auto" }) }}
        >
          {items.similar && <li className="hint">Nie ma takiego ćwiczenia. Czy chodziło o:</li>}
          {items.list.map((e, i) => (
            <li
              key={e.id}
              role="option"
              aria-selected={i === active}
              className={`${i === active ? "active" : ""} ${e.id === value ? "chosen" : ""}`}
              onMouseDown={(ev) => ev.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(i)}
            >
              <span className="ex-opt">{e.name}</span>
              {e.muscles.length > 0 && <small className="ex-sub">{e.muscles.join(", ")}</small>}
            </li>
          ))}
          {items.add && (
            <li
              role="option"
              aria-selected={active === items.list.length}
              className={`add ${active === items.list.length ? "active" : ""}`}
              onMouseDown={(ev) => ev.preventDefault()}
              onMouseEnter={() => setActive(items.list.length)}
              onClick={() => pick(items.list.length)}
            >
              + Dodaj ćwiczenie „{items.add}”
            </li>
          )}
          {!count && <li className="empty">Wpisz co najmniej 3 litery, żeby dodać nowe ćwiczenie</li>}
        </ul>
      )}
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
        {points.length > 1 && <polygon points={`${X(0)},${pt + ih} ${line} ${X(points.length - 1)},${pt + ih}`} fill="var(--accent-fg)" fillOpacity="0.1" />}
        {points.length > 1 && <polyline points={line} fill="none" stroke="var(--accent-fg)" strokeWidth="2.5" strokeLinejoin="round" />}
        {points.map((p, i) => (
          <circle key={i} cx={X(i)} cy={Y(p.value)} r={i === points.length - 1 ? 5.5 : 3.5} fill={i === points.length - 1 ? "var(--accent-fg)" : "var(--fg)"}>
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
      <button type="button" className={className ?? "btn ghost danger"} onClick={() => setAsk(true)}>
        {label}
      </button>
    );
  return (
    <span className="confirm-inline">
      <button type="button" className="btn danger" onClick={onConfirm}>
        {confirmLabel}
      </button>
      <button type="button" className="btn ghost" onClick={() => setAsk(false)}>
        Anuluj
      </button>
    </span>
  );
}
