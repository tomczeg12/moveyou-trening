import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { EXPERIENCE, GOALS, HEALTH_QUESTIONS, PER_WEEK, TIMES, emptyIntake, healthFlags, intakeMissing, type Intake } from "../shared/domain/intake";
import { useApp } from "./AthleteApp";

/** Karta na ekranie głównym: prośba o wywiad, dopóki klient go nie wypełni. */
export function IntakeCard() {
  const app = useApp();
  const [open, setOpen] = useState(false);
  // undefined = baza bez tabeli wywiadów: nie prosimy. Okno stoi poza kartą, więc po wysłaniu (karta znika)
  // zostaje otwarte z podziękowaniem.
  return (
    <>
      {app.data.intake === null && (
        <section className="h-side">
          <div className="card intake-card">
            <div className="eyebrow">Przed pierwszym treningiem</div>
            <h3>Wywiad dla trenera</h3>
            <p>Cel, doświadczenie, kiedy możesz trenować i krótka ankieta zdrowotna. Zajmie około 2 minut, a trener lepiej dopasuje plan.</p>
            <button className="btn primary" onClick={() => setOpen(true)}>
              Wypełnij wywiad
            </button>
          </div>
        </section>
      )}
      {open && <IntakeSheet onClose={() => setOpen(false)} />}
    </>
  );
}

/** Formularz wywiadu (nowy albo poprawka wysłanego). */
export function IntakeSheet({ onClose }: { onClose: () => void }) {
  const app = useApp();
  const [f, setF] = useState<Intake>(() => ({ ...emptyIntake(), ...(app.data.intake ?? {}), confirmed: false }));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [sent, setSent] = useState(false);
  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [onClose]);
  const set = <K extends keyof Intake>(k: K, v: Intake[K]) => setF((x) => ({ ...x, [k]: v }));
  const toggle = (k: "goals" | "times", v: string) => setF((x) => ({ ...x, [k]: x[k].includes(v) ? x[k].filter((y) => y !== v) : [...x[k], v] }));
  const missing = intakeMissing(f);
  const flags = healthFlags(f);

  const send = () => {
    if (missing.length) return setErr(`Uzupełnij: ${missing.join(", ")}.`);
    setBusy(true);
    setErr("");
    app
      .submitIntake({ ...f, goalNote: f.goalNote.trim(), injuries: f.injuries.trim(), medications: f.medications.trim(), other: f.other.trim() })
      .then(() => setSent(true))
      .catch((e: Error) => setErr(e.message))
      .finally(() => setBusy(false));
  };

  // portal: nagłówek ma backdrop-filter, który zamyka w sobie elementy position:fixed
  return createPortal(
    <div className="sheet-ov" role="dialog" aria-modal="true" aria-label="Wywiad dla trenera" onClick={onClose}>
      <div className="sheet-card intake" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h3>{sent ? "Dziękujemy!" : "Wywiad"}</h3>
          <button className="sheet-x" aria-label="Zamknij" onClick={onClose}>
            ×
          </button>
        </div>

        {sent ? (
          <>
            <p className="muted">Trener zobaczy Twoje odpowiedzi w panelu i weźmie je pod uwagę przy układaniu planu.</p>
            {flags.length > 0 && <p className="intake-warn">Zaznaczono „tak” w ankiecie zdrowotnej: przed pierwszym treningiem skonsultuj się z lekarzem i porozmawiaj o tym z trenerem.</p>}
            <button className="btn primary block" onClick={onClose}>
              Zamknij
            </button>
          </>
        ) : (
          <>
            <fieldset className="intake-q">
              <legend>Twój cel</legend>
              <div className="chips">
                {GOALS.map((g) => (
                  <button key={g} type="button" aria-pressed={f.goals.includes(g)} onClick={() => toggle("goals", g)}>
                    {g}
                  </button>
                ))}
              </div>
              <input id="intake-goal-note" className="input" placeholder="Własnymi słowami, np. „przebiec półmaraton w maju”" value={f.goalNote} onChange={(e) => set("goalNote", e.target.value)} />
            </fieldset>

            <fieldset className="intake-q">
              <legend>Doświadczenie na siłowni</legend>
              <div className="chips">
                {EXPERIENCE.map((x) => (
                  <button key={x.v} type="button" aria-pressed={f.experience === x.v} onClick={() => set("experience", x.v)}>
                    {x.label}
                  </button>
                ))}
              </div>
            </fieldset>

            <fieldset className="intake-q">
              <legend>Ile razy w tygodniu możesz trenować?</legend>
              <div className="chips">
                {PER_WEEK.map((x) => (
                  <button key={x.v} type="button" aria-pressed={f.perWeek === x.v} onClick={() => set("perWeek", x.v)}>
                    {x.label}
                  </button>
                ))}
              </div>
            </fieldset>

            <fieldset className="intake-q">
              <legend>
                Kiedy najczęściej masz czas? <span className="muted small">(opcjonalnie)</span>
              </legend>
              <div className="chips">
                {TIMES.map((t) => (
                  <button key={t} type="button" aria-pressed={f.times.includes(t)} onClick={() => toggle("times", t)}>
                    {t}
                  </button>
                ))}
              </div>
            </fieldset>

            <fieldset className="intake-q">
              <legend>
                Kontuzje, bóle, operacje <span className="muted small">(opcjonalnie)</span>
              </legend>
              <textarea id="intake-injuries" className="input" rows={2} placeholder="np. lewe kolano po rekonstrukcji ACL w 2022 r., bóle odcinka lędźwiowego" value={f.injuries} onChange={(e) => set("injuries", e.target.value)} />
            </fieldset>

            <fieldset className="intake-q">
              <legend>Ankieta zdrowotna</legend>
              <ul className="health-list">
                {HEALTH_QUESTIONS.map((q) => (
                  <li key={q.id}>
                    <span>{q.text}</span>
                    <span className="yn" role="group" aria-label={q.text}>
                      <button type="button" aria-pressed={f.health[q.id] === true} onClick={() => set("health", { ...f.health, [q.id]: true })}>
                        Tak
                      </button>
                      <button type="button" aria-pressed={f.health[q.id] === false} onClick={() => set("health", { ...f.health, [q.id]: false })}>
                        Nie
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
              {flags.length > 0 && <p className="intake-warn">Przy odpowiedzi „tak” przed pierwszym treningiem skonsultuj się z lekarzem i porozmawiaj o tym z trenerem.</p>}
            </fieldset>

            <fieldset className="intake-q">
              <legend>
                Leki i inne informacje dla trenera <span className="muted small">(opcjonalnie)</span>
              </legend>
              <textarea id="intake-meds" className="input" rows={2} placeholder="Przyjmowane leki, choroby przewlekłe, alergie" value={f.medications} onChange={(e) => set("medications", e.target.value)} />
              <textarea id="intake-other" className="input" rows={2} placeholder="Co jeszcze warto wiedzieć? Np. praca siedząca, sporty, które uprawiasz" value={f.other} onChange={(e) => set("other", e.target.value)} />
            </fieldset>

            <label className="check-line">
              <input id="intake-confirm" type="checkbox" checked={f.confirmed} onChange={(e) => set("confirmed", e.target.checked)} />
              <span>Odpowiedzi są zgodne z prawdą. O zmianach stanu zdrowia powiem trenerowi.</span>
            </label>
            {err && <p className="error-text small">{err}</p>}
            <button className="btn primary block" disabled={busy} onClick={send}>
              {busy ? "Wysyłam…" : app.data.intake ? "Wyślij poprawiony wywiad" : "Wyślij trenerowi"}
            </button>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
