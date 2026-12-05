import { useEffect, useState } from "react";
import { setThemePref, themePref, THEME_OPTIONS, type ThemePref } from "./theme";

/** Wybór motywu (Ciemny / Jasny / Jak w systemie) – w koncie aplikacji i w menu konta panelu. Zapis w tym urządzeniu. */
export function ThemeSwitch({ className = "" }: { className?: string }) {
  const [pref, setPref] = useState<ThemePref>(themePref);
  useEffect(() => {
    const on = (e: Event) => setPref((e as CustomEvent<ThemePref>).detail);
    window.addEventListener("moveyou-theme", on);
    return () => window.removeEventListener("moveyou-theme", on);
  }, []);
  return (
    <div className={`theme-switch ${className}`}>
      <span id="theme-label">Motyw</span>
      <div className="theme-seg" role="radiogroup" aria-labelledby="theme-label">
        {THEME_OPTIONS.map((o) => (
          <button
            key={o.value}
            id={`theme-${o.value}`}
            type="button"
            role="radio"
            aria-checked={pref === o.value}
            onClick={() => {
              setThemePref(o.value);
              setPref(o.value);
            }}
          >
            {o.value === "system" ? "System" : o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
