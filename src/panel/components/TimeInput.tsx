import { useEffect, useState } from "react";
import { hhmm, minutesOf, parseTime } from "../../shared/domain/calendar";

/**
 * Pole godziny zawsze w formacie 24 h („GG:MM”). Zwykłe <input type="time"> pokazuje AM/PM, gdy system ma język
 * angielski, więc godzinę wpisuje się tekstem: „7”, „730”, „7:30”, „19.15” – pole samo ją uporządkuje.
 * Strzałki ↑/↓ zmieniają godzinę o `step` minut. Błędny wpis po wyjściu z pola wraca do poprzedniej wartości.
 */
export function TimeInput({
  value,
  onChange,
  step = 30,
  id,
  required,
  disabled,
  label,
}: {
  value: string;
  onChange: (v: string) => void;
  step?: number;
  id?: string;
  required?: boolean;
  disabled?: boolean;
  label?: string;
}) {
  const [draft, setDraft] = useState(value);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setDraft(value);
  }, [value, focused]);

  const commit = (text: string) => {
    const t = parseTime(text);
    if (!t) return setDraft(value);
    setDraft(t);
    if (t !== value) onChange(t);
  };
  const shift = (dir: 1 | -1) => {
    const base = parseTime(draft) ?? value ?? "08:00";
    const m = minutesOf(base);
    const next = dir > 0 ? Math.floor(m / step) * step + step : Math.ceil(m / step) * step - step;
    commit(hhmm(((next % 1440) + 1440) % 1440));
  };

  return (
    <input
      id={id}
      className="time-input num"
      type="text"
      inputMode="numeric"
      autoComplete="off"
      placeholder="GG:MM"
      maxLength={5}
      aria-label={label}
      required={required}
      disabled={disabled}
      value={draft}
      onFocus={() => setFocused(true)}
      onChange={(e) => {
        const v = e.target.value;
        setDraft(v);
        // pełna godzina („7:30”, „0730”) zapisuje się od razu, bez wychodzenia z pola
        if (/^\d{1,2}[:.,]\d{2}$/.test(v.trim()) || /^\d{4}$/.test(v.trim())) {
          const t = parseTime(v);
          if (t && t !== value) onChange(t);
        }
      }}
      onBlur={() => {
        setFocused(false);
        commit(draft);
      }}
      onKeyDown={(e) => {
        if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          e.preventDefault();
          shift(e.key === "ArrowUp" ? 1 : -1);
        } else if (e.key === "Enter") commit(draft);
      }}
    />
  );
}
