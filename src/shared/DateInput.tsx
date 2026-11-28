import { useEffect, useRef, useState } from "react";
import { fmtPlDate, parsePlDate } from "./domain/calendar";

/**
 * Pole daty zawsze w polskim zapisie „DD.MM.RRRR”. Zwykłe <input type="date"> pokazuje datę według języka systemu
 * (po angielsku miesiąc przed dniem), więc datę wpisuje się tekstem („28.11.2026”, „28.11”, „28/11/26”), a przycisk
 * obok otwiera kalendarz przeglądarki do wyboru dnia. Wartość (value/onChange) to ISO „RRRR-MM-DD”; pusta = "".
 * Błędny wpis albo data spoza min/max po wyjściu z pola wraca do poprzedniej wartości.
 */
export function DateInput({
  value,
  onChange,
  id,
  required,
  disabled,
  min,
  max,
  allowEmpty,
  className,
  label,
}: {
  value: string;
  onChange: (iso: string) => void;
  id?: string;
  required?: boolean;
  disabled?: boolean;
  min?: string;
  max?: string;
  /** Pusty wpis czyści datę (np. „ważny do” bez terminu). */
  allowEmpty?: boolean;
  className?: string;
  label?: string;
}) {
  const [draft, setDraft] = useState(fmtPlDate(value));
  const [focused, setFocused] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!focused) setDraft(fmtPlDate(value));
  }, [value, focused]);

  const accept = (iso: string | null) => iso !== null && (!min || iso >= min) && (!max || iso <= max);
  const commit = (text: string) => {
    if (!text.trim() && allowEmpty) {
      setDraft("");
      if (value) onChange("");
      return;
    }
    const iso = parsePlDate(text);
    if (!accept(iso)) return setDraft(fmtPlDate(value));
    setDraft(fmtPlDate(iso));
    if (iso !== value) onChange(iso!);
  };
  const openPicker = () => {
    const el = picker.current;
    if (!el) return;
    try {
      el.showPicker();
    } catch {
      el.focus();
      el.click();
    }
  };

  return (
    <span className="date-field">
      <input
        id={id}
        className={`date-input num ${className ?? ""}`}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="DD.MM.RRRR"
        maxLength={10}
        aria-label={label}
        required={required}
        disabled={disabled}
        value={draft}
        onFocus={() => setFocused(true)}
        onChange={(e) => {
          const v = e.target.value;
          setDraft(v);
          // pełna data zapisuje się od razu, bez wychodzenia z pola
          if (/^\d{1,2}[./-]\d{1,2}[./-]\d{4}$/.test(v.trim()) || /^\d{4}-\d{2}-\d{2}$/.test(v.trim())) {
            const iso = parsePlDate(v);
            if (accept(iso) && iso !== value) onChange(iso!);
          }
        }}
        onBlur={() => {
          setFocused(false);
          commit(draft);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit(draft);
        }}
      />
      <button type="button" className="date-pick" aria-label="Wybierz z kalendarza" title="Wybierz z kalendarza" disabled={disabled} onClick={openPicker}>
        <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <rect x="3.5" y="5" width="17" height="15.5" rx="1.5" />
          <path d="M3.5 10h17M8 3v4M16 3v4" />
        </svg>
      </button>
      <input
        ref={picker}
        className="date-native"
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        value={value}
        min={min}
        max={max}
        onChange={(e) => {
          const iso = e.target.value;
          if (iso && accept(iso)) {
            setDraft(fmtPlDate(iso));
            if (iso !== value) onChange(iso);
          }
        }}
      />
    </span>
  );
}
