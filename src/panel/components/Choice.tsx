import { useId, useMemo, useRef, useState } from "react";
import { canonical, filterChoices } from "../../shared/domain/catalog";

/**
 * Pole wyboru z listy z wyszukiwaniem. Wpisany tekst tylko filtruje listę; wartość zmienia się
 * dopiero po wybraniu pozycji albo świadomym „+ Dodaj …”. Dzięki temu nie powstają literówki.
 * multiple: kilka wartości jako znaczniki (np. partie mięśniowe), inaczej jedna (np. sprzęt).
 */
export function ChoiceField({
  id,
  options,
  value,
  onChange,
  multiple = false,
  placeholder = "Szukaj na liście",
  noun = "pozycję",
  label,
}: {
  id: string;
  options: string[];
  value: string[];
  onChange: (v: string[]) => void;
  multiple?: boolean;
  placeholder?: string;
  /** Do etykiety „+ Dodaj nową …” */
  noun?: string;
  /** Nazwa pola dla czytników ekranu */
  label?: string;
}) {
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  /** Czy użytkownik sam przesunął zaznaczenie strzałkami (wtedy Enter może dodać nową pozycję). */
  const activeMoved = useRef(false);

  const { matches, exact, similar } = useMemo(() => filterChoices(options, query, multiple ? value : []), [options, query, multiple, value]);
  const typed = canonical(query);
  const canAdd = typed.length > 1 && !exact && !value.some((v) => v.toLowerCase() === typed.toLowerCase());
  const items: { label: string; add?: boolean }[] = [...matches.map((m) => ({ label: m })), ...(canAdd ? [{ label: typed, add: true }] : [])];

  const pick = (v: string, add = false) => {
    const val = add ? (/[A-Z]{2,}/.test(v) ? v : v.toLowerCase()) : v;
    if (multiple) onChange([...value.filter((x) => x !== val), val]);
    else onChange([val]);
    setQuery("");
    setActive(0);
    // lista zamyka się po wyborze, żeby nie zasłaniała kolejnych pól; pisanie albo kliknięcie otwiera ją znowu
    setOpen(false);
    if (multiple) input.current?.focus();
    else input.current?.blur();
  };
  const remove = (v: string) => onChange(value.filter((x) => x !== v));

  const shown = multiple ? query : open ? query : (value[0] ?? "");

  return (
    // Uwaga: nie umieszczaj w <label> (użyj <Field group>), bo etykieta przekazuje kliknięcie do pierwszego przycisku (× przy znaczniku)
    <div className={`choice ${open ? "open" : ""}`}>
      <div className="choice-box" onMouseDown={(e) => e.target === e.currentTarget && (e.preventDefault(), input.current?.focus())}>
        {multiple &&
          value.map((v) => (
            <span key={v} className="chip-tag">
              {v}
              <button type="button" aria-label={`Usuń ${v}`} onMouseDown={(e) => e.preventDefault()} onClick={() => remove(v)}>
                ×
              </button>
            </span>
          ))}
        <input
          ref={input}
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-label={label}
          autoComplete="off"
          value={shown}
          placeholder={multiple && value.length ? "" : placeholder}
          onFocus={() => {
            setOpen(true);
            setQuery("");
            setActive(0);
          }}
          onClick={() => setOpen(true)}
          onBlur={() => {
            setOpen(false);
            setQuery("");
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            activeMoved.current = false;
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
              activeMoved.current = true;
              setActive((a) => Math.min(items.length - 1, a + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              activeMoved.current = true;
              setActive((a) => Math.max(0, a - 1));
            } else if (e.key === "Enter") {
              // Enter wybiera z listy zamiast wysyłać formularz; nową pozycję dodaje się świadomie (strzałka albo kliknięcie)
              const it = items[active];
              if (open && it && (!it.add || activeMoved.current)) {
                e.preventDefault();
                pick(it.label, it.add);
              } else if (open && query) e.preventDefault();
            } else if (e.key === "Escape" && open) {
              e.preventDefault();
              e.stopPropagation();
              input.current?.blur();
            } else if (e.key === "Backspace" && multiple && !query && value.length) remove(value[value.length - 1]);
          }}
        />
        {!multiple && value[0] && !open && (
          <button type="button" className="choice-clear" aria-label="Wyczyść" onMouseDown={(e) => e.preventDefault()} onClick={() => onChange([])}>
            ×
          </button>
        )}
      </div>
      {open && (
        <ul className="choice-list" id={listId} role="listbox">
          {similar && <li className="hint">Nie ma takiej pozycji. Czy chodziło o:</li>}
          {items.map((it, i) => (
            <li
              key={(it.add ? "+" : "") + it.label}
              role="option"
              aria-selected={i === active}
              className={`${i === active ? "active" : ""} ${it.add ? "add" : ""} ${!multiple && value[0] === it.label ? "chosen" : ""}`}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => pick(it.label, it.add)}
            >
              {it.add ? `+ Dodaj ${noun} „${it.label}”` : it.label}
            </li>
          ))}
          {!items.length && <li className="empty">{query.trim().length > 1 ? "Już wybrane" : "Wpisz co najmniej 2 litery, żeby dodać nową"}</li>}
        </ul>
      )}
    </div>
  );
}
