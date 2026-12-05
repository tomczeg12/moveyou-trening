import { useEffect, useRef, useState } from "react";
import { useApp } from "./AthleteApp";
import { audioInit, beep, fmtT, notify, vibrate } from "./util";
import { cancelRestEnd, hapticRestEnd, hapticTick, scheduleRestEnd } from "./native";
import { cancelRestPush, scheduleRestPush } from "../shared/push";

const C = 565.5; // obwód okręgu r=90

export function RestOverlay() {
  const { local, update, view } = useApp();
  const rest = local.rest!;
  const [now, setNow] = useState(Date.now());
  const fired = useRef<Record<string, boolean>>({});
  const [title, body] = rest.next.split("|");

  useEffect(() => {
    fired.current = {};
  }, [rest.endAt]);

  // powiadomienie o końcu przerwy, nawet gdy aplikacja jest w tle: aplikacja natywna – lokalne, przeglądarka
  // i iPhone z ekranu początkowego – push z serwera (strona w tle jest uśpiona i sama go nie pokaże)
  useEffect(() => {
    const text = `${title}${body ? ` · ${body}` : ""}`;
    void scheduleRestEnd(rest.endAt, "Czas na serię", text);
    void scheduleRestPush(rest.endAt, text);
  }, [rest.endAt, title, body]);
  useEffect(
    () => () => {
      void cancelRestEnd();
      void cancelRestPush();
    },
    [],
  );

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, []);

  const msLeft = rest.endAt - now;
  const left = Math.ceil(msLeft / 1000);
  const go = msLeft <= 0;

  useEffect(() => {
    // pierwszy sygnał 10 s przed końcem (czas podejść do sprzętu), potem 3-2-1
    if (!go && (left === 10 || (left <= 3 && left > 0)) && !fired.current[left]) {
      fired.current[left] = true;
      if (local.sound) {
        beep(660, 0.12);
        if (left === 10) setTimeout(() => beep(660, 0.12), 180);
      }
      void hapticTick();
    }
    if (go && !fired.current.end) {
      fired.current.end = true;
      if (local.sound) {
        beep(990, 0.5);
        setTimeout(() => beep(990, 0.5), 600);
      }
      vibrate([250, 120, 250]);
      void hapticRestEnd();
      if (document.visibilityState === "hidden") void notify("Czas na serię", `${title}${body ? ` · ${body}` : ""}`);
      // aplikacja na ekranie: sygnał już był, push z serwera niepotrzebny
      else void cancelRestPush();
    }
  }, [go, left, local.sound, title, body]);

  // gdy przeglądarka wstrzyma odliczanie w tle, sprawdzamy koniec przerwy od razu po powrocie
  useEffect(() => {
    const on = () => setNow(Date.now());
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);

  const close = () => update((s) => ({ ...s, rest: null }));
  // zmiana długości przerwy obowiązuje też przy kolejnych seriach tego ćwiczenia (jak dawny −/+ na ekranie serii)
  const add = (sec: number) =>
    update((s) => {
      if (!s.rest) return s;
      const total = Math.max(1, s.rest.total + sec);
      const id = s.rest.itemId;
      return {
        ...s,
        rest: { ...s.rest, endAt: Math.max(Date.now(), s.rest.endAt) + sec * 1000, total },
        restOverride: id ? { ...s.restOverride, [id]: Math.min(600, Math.max(15, total)) } : s.restOverride,
      };
    });

  const setMini = (mini: boolean) => update((s) => (s.rest ? { ...s, rest: { ...s.rest, mini } } : s));

  // zwinięta przerwa: pasek z odliczaniem nad „Zapisz serię”, pod spodem ekran treningu (co dalej, jaki ciężar)
  if (rest.mini)
    return (
      <div className={`restbar ${go ? "go" : ""} ${view === "workout" ? "over-dock" : ""}`} role="timer" aria-live="off">
        <i className="restbar-fill" style={{ width: `${go ? 100 : Math.max(0, Math.min(100, (1 - msLeft / (rest.total * 1000)) * 100))}%` }} aria-hidden="true" />
        <button className="restbar-main" onClick={() => setMini(false)} aria-label="Pokaż przerwę na całym ekranie">
          <span className="restbar-lbl">{go ? "Czas na serię" : "Przerwa"}</span>
          <b className="num">{go ? `+${fmtT(-msLeft / 1000)}` : fmtT(left)}</b>
        </button>
        {!go && (
          <button className="restbar-btn" onClick={() => add(15)} aria-label="Dłuższa przerwa o 15 sekund">
            +15 s
          </button>
        )}
        <button className="restbar-btn strong" onClick={close}>
          {go ? "OK" : "Pomiń"}
        </button>
      </div>
    );

  return (
    <div className={`restov ${go ? "go" : ""}`} aria-live="polite">
      <button
        className="snd"
        onClick={() => {
          update((s) => ({ ...s, sound: !s.sound }));
          audioInit();
          if (!local.sound) beep(880, 0.08);
        }}
      >
        Dźwięk: {local.sound ? "wł." : "wył."}
      </button>
      <div className="lbl">{go ? "Czas na serię" : "Przerwa"}</div>
      <div className="ring">
        <svg viewBox="0 0 200 200" aria-hidden="true">
          <circle cx="100" cy="100" r="90" fill="none" stroke="var(--surface-2)" strokeWidth="12" />
          <circle
            id="rest-arc"
            cx="100"
            cy="100"
            r="90"
            fill="none"
            stroke="var(--accent-fg)"
            strokeWidth="12"
            strokeLinecap="round"
            strokeDasharray={C}
            strokeDashoffset={go ? 0 : C * (1 - msLeft / (rest.total * 1000))}
          />
        </svg>
        <div className="digits num">{go ? `+${fmtT(-msLeft / 1000)}` : fmtT(left)}</div>
      </div>
      <div className="next">
        <b>Następnie: {title}</b>
        {body}
      </div>
      <div className="row">
        <button className="btn ghost small" onClick={() => add(-15)}>
          −15 s
        </button>
        <button className="btn ghost small" onClick={() => add(15)}>
          +15 s
        </button>
      </div>
      {rest.itemId && <div className="rest-mem">Zmiana zostaje dla kolejnych serii tego ćwiczenia</div>}
      <button className="btn ghost restov-peek" onClick={() => setMini(true)}>
        Podgląd następnego ćwiczenia
      </button>
      <button className="btn primary" onClick={close}>
        {go ? "Zaczynam" : "Pomiń przerwę"}
      </button>
    </div>
  );
}
