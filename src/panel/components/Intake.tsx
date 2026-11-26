import { useCallback, useEffect, useState } from "react";
import type { Client } from "../../shared/domain/types";
import { experienceLabel, goalSummary, healthFlags, perWeekLabel, type Intake } from "../../shared/domain/intake";
import { loadIntakes, markIntakeReviewed } from "../../shared/intake";
import { useStore } from "../data/store";

/** Wywiady klientów trenera (odświeżane po zmianie). */
export function useIntakes() {
  const [map, setMap] = useState<Map<string, Intake>>(new Map());
  const reload = useCallback(() => {
    void loadIntakes()
      .then(setMap)
      .catch(() => undefined);
  }, []);
  useEffect(reload, [reload]);
  return { intakes: map, reload };
}

/** Wywiad w profilu klienta: odpowiedzi, flagi zdrowotne, przepisanie do profilu. */
export function IntakeCard({ client }: { client: Client }) {
  const s = useStore();
  const { intakes, reload } = useIntakes();
  const i = intakes.get(client.id);
  if (!i)
    return (
      <section className="card">
        <h2>Wywiad</h2>
        <p className="muted small" style={{ margin: 0 }}>
          {client.appLinked ? "Klient jeszcze nie wypełnił wywiadu. Prośba o niego czeka w aplikacji na ekranie głównym." : "Klient wypełni wywiad w aplikacji po pierwszym zalogowaniu."}
        </p>
      </section>
    );
  const flags = healthFlags(i);
  const goal = goalSummary(i);
  const copyToProfile = () =>
    s
      .saveClient({
        ...client,
        goal: client.goal.trim() ? client.goal : goal,
        injuries: [client.injuries.trim(), i.injuries.trim()].filter(Boolean).join("\n"),
      })
      .then(() => s.toast("Przepisano cel i kontuzje do profilu"));
  return (
    <section className={`card intake-view ${i.reviewed ? "" : "fresh"}`}>
      <div className="card-head">
        <h2>Wywiad</h2>
        <span className="muted small">{i.submittedAt ? `wypełniony ${new Date(i.submittedAt).toLocaleDateString("pl-PL")}` : ""}</span>
      </div>
      {flags.length > 0 ? (
        <div className="notice error">
          <span>
            <b>Ankieta zdrowotna: „tak” przy {flags.length === 1 ? "1 pytaniu" : `${flags.length} pytaniach`}.</b> Porozmawiaj z klientem przed pierwszym treningiem; w razie wątpliwości poproś o zgodę lekarza.
          </span>
        </div>
      ) : (
        <p className="muted small" style={{ margin: 0 }}>
          Ankieta zdrowotna: wszystkie odpowiedzi „nie”.
        </p>
      )}
      <dl className="dl">
        <dt>Cel</dt>
        <dd>{goal || "–"}</dd>
        <dt>Doświadczenie</dt>
        <dd>{experienceLabel(i.experience)}</dd>
        <dt>Treningi w tygodniu</dt>
        <dd>{perWeekLabel(i.perWeek)}</dd>
        <dt>Pora dnia</dt>
        <dd>{i.times.join(", ") || "–"}</dd>
        <dt>Kontuzje</dt>
        <dd className="pre">{i.injuries || "brak"}</dd>
        {flags.map((q) => (
          <FlagRow key={q} text={q} />
        ))}
        <dt>Leki i zdrowie</dt>
        <dd className="pre">{i.medications || "–"}</dd>
        <dt>Inne</dt>
        <dd className="pre">{i.other || "–"}</dd>
      </dl>
      <div className="actions">
        {(i.injuries.trim() || (!client.goal.trim() && goal)) && (
          <button className="btn ghost small" onClick={() => void copyToProfile()}>
            Przepisz cel i kontuzje do profilu
          </button>
        )}
        {!i.reviewed && (
          <button
            className="btn small"
            onClick={() =>
              void markIntakeReviewed(client.id, i)
                .then(reload)
                .then(() => s.toast("Oznaczono wywiad jako przeczytany"))
                .catch((e: Error) => s.toast(e.message, "error"))
            }
          >
            Przeczytane
          </button>
        )}
      </div>
    </section>
  );
}

function FlagRow({ text }: { text: string }) {
  return (
    <>
      <dt className="warn-text">Ankieta: tak</dt>
      <dd className="warn-text">{text}</dd>
    </>
  );
}
