import { FeedbackButton } from "./Feedback";
import { InstallGuide } from "./Install";
import { useState } from "react";
import { itemLabel, volume } from "../shared/domain/plan";
import { useApp } from "./AthleteApp";
import { fmtDay, fmtKg, fmtNum } from "./util";

export function History() {
  const [guide, setGuide] = useState(false);
  const app = useApp();
  const [open, setOpen] = useState<string | null>(app.logs.find((l) => l.trainerComment)?.id ?? null);
  const [copied, setCopied] = useState("");

  return (
    <section className="stack">
      <div className="hist-head">
        <h2>Historia</h2>
        {app.logs.length > 0 && (
          <button
            className="btn ghost small"
            onClick={() => {
              const txt = JSON.stringify({ klient: app.data.client.name, treningi: app.logs }, null, 2);
              navigator.clipboard?.writeText(txt).then(
                () => setCopied("Skopiowano"),
                () => setCopied("Kopiowanie zablokowane"),
              );
            }}
          >
            {copied || "Kopiuj dane (JSON)"}
          </button>
        )}
      </div>

      {app.logs.length ? (
        <ul className="hist">
          {app.logs.map((l) => {
            const tr = app.training(l.trainingId);
            const isOpen = open === l.id;
            const itemIds = [...new Set(l.sets.map((s) => s.itemId))];
            return (
              <li key={l.id}>
                <button className="head" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : l.id)}>
                  <span className={`no t${((app.data.program?.trainings.findIndex((x) => x.id === l.trainingId) ?? 0) % 2) + 1}`}>
                    {(app.data.program?.trainings.findIndex((x) => x.id === l.trainingId) ?? 0) + 1}
                  </span>
                  <span>
                    <strong>{fmtDay(l.startedAt)}</strong>
                    <small>
                      Tydzień {l.week} · {l.sets.length} serii
                      {l.source === "trainer" ? " · zapisane przez trenera" : ""}
                    </small>
                    {l.trainerComment && <span className="badge-coach">komentarz trenera</span>}
                    {app.pending.has(l.id) && <span className="badge-wait">czeka na wysłanie</span>}
                  </span>
                  <span className="vol num">{fmtNum(volume(l), 0)} kg</span>
                </button>
                {isOpen && (
                  <div className="body">
                    {l.trainerComment && (
                      <div className="coach">
                        <div className="eyebrow">Trener</div>
                        <p>{l.trainerComment}</p>
                      </div>
                    )}
                    <table>
                      <tbody>
                        {itemIds.map((iid) => {
                          const sets = l.sets.filter((s) => s.itemId === iid).sort((a, b) => a.n - b.n);
                          const item = tr?.items.find((i) => i.id === iid);
                          const swapped = item && sets[0].exerciseId !== item.exerciseId;
                          return (
                            <tr key={iid}>
                              <td>{item ? itemLabel(item) : ""}</td>
                              <td>
                                {app.exercise(sets[0].exerciseId)?.name ?? "Ćwiczenie"}
                                {swapped && <div className="muted small">zamiast: {app.exercise(item.exerciseId)?.name}</div>}
                              </td>
                              <td>
                                {sets.map((s) => (
                                  <div key={s.n}>
                                    {fmtKg(s.kg)}×{s.reps}
                                  </div>
                                ))}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                    {l.clientNote && (
                      <p className="note">
                        <b>Twoja notatka:</b> {l.clientNote}
                      </p>
                    )}
                    {l.source !== "trainer" && (
                      <button className="btn ghost small" onClick={() => app.editLog(l.id)}>
                        Popraw trening
                      </button>
                    )}
                    {l.editedAt && <p className="muted small">Poprawiony {fmtDay(l.editedAt)}</p>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="card empty">
          <strong>Brak treningów</strong>
          <p className="muted">Każdy zakończony trening trafi tutaj razem z komentarzem trenera.</p>
        </div>
      )}

      <div className="account">
        <span className="muted small">
          {app.backend.mode === "demo" ? "Tryb demo: dane wspólne z panelem trenera w tej przeglądarce." : `Zalogowano: ${app.email ?? ""}`}
        </span>
        {app.switchDemoClient && (
          <label className="muted small">
            Konto demo:{" "}
            <select id="demo-client" value={app.data.client.id} onChange={(e) => app.switchDemoClient!.pick(e.target.value)}>
              {app.switchDemoClient.options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {app.backend.mode === "demo" && (
          <a className="small" href="./panel/index.html">
            Panel trenera →
          </a>
        )}
        <FeedbackButton />
        <button className="linkbtn" onClick={() => setGuide(true)}>
          Jak zainstalować aplikację na telefonie?
        </button>
        {guide && <InstallGuide onClose={() => setGuide(false)} />}
        {app.onSignOut && (
          <button className="btn ghost small" onClick={app.onSignOut}>
            Wyloguj
          </button>
        )}
      </div>
    </section>
  );
}
