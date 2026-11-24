import { useMemo, useState } from "react";
import { useStore } from "../data/store";
import {
  activeProgram,
  assignTemplate,
  compliance,
  currentWeek,
  exerciseName,
  fmtDate,
  fmtKg,
  itemLabel,
  itemsForWeek,
  logsFor,
  personalRecords,
  progressSeries,
  prsInLog,
  readyToProgress,
  todayISO,
  uid,
  variantForWeek,
  volume,
} from "../../shared/domain/plan";
import type { Client, LoggedSet, Program, WorkoutLog } from "../../shared/domain/types";
import { go, href } from "../router";
import { ConfirmButton, Empty, Field, LineChart, Modal, Stat } from "../components/ui";
import { ClientForm, Meter, statusLabel } from "./Clients";

export function ClientDetail({ id }: { id: string }) {
  const s = useStore();
  const client = s.clients.find((c) => c.id === id);
  const [editing, setEditing] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [logging, setLogging] = useState(false);
  const logs = useMemo(() => logsFor(s.logs, id), [s.logs, id]);
  const program = activeProgram(s.programs, id);
  const exWithData = useMemo(() => [...new Set(logs.flatMap((l) => l.sets.filter((x) => x.kg > 0).map((x) => x.exerciseId)))], [logs]);
  const [chartEx, setChartEx] = useState<string | null>(null);

  if (!client)
    return (
      <div className="page">
        <Empty title="Nie ma takiego klienta">
          <a className="btn" href="#klienci">
            Wróć do listy
          </a>
        </Empty>
      </div>
    );

  const week = program ? currentWeek(program) : 0;
  const comp = program ? compliance(program, logs) : null;
  const prs = personalRecords(logs);
  const ready = program ? readyToProgress(program, logs) : [];
  const selEx = chartEx && exWithData.includes(chartEx) ? chartEx : exWithData[0];
  const series = selEx ? progressSeries(logs, selEx) : [];

  return (
    <div className="page">
      <a className="back" href="#klienci">
        ‹ Klienci
      </a>
      <header className="page-head">
        <div>
          <span className="eyebrow">
            {statusLabel(client.status)}
            {client.goal ? ` · ${client.goal}` : ""}
          </span>
          <h1>{client.name}</h1>
        </div>
        <div className="actions">
          <button className="btn ghost" onClick={() => setEditing(true)}>
            Edytuj dane
          </button>
          {program && (
            <button className="btn" onClick={() => setLogging(true)}>
              Zapisz trening
            </button>
          )}
        </div>
      </header>

      <div className="stats">
        <Stat label="Treningi" value={logs.filter((l) => l.endedAt).length} />
        <Stat label="Wykonanie planu" value={comp === null ? "–" : Math.round(comp * 100)} unit={comp === null ? undefined : "%"} tone={comp !== null && comp < 0.6 ? "warn" : undefined} />
        <Stat label="Ostatni trening" value={logs[0] ? fmtDate(logs[0].startedAt) : "–"} />
        <Stat label="Rekordy" value={prs.size} note="ćwiczeń z wynikiem" />
      </div>

      <div className="cols">
        <section className="card">
          <h2>Plan</h2>
          {program ? (
            <div className="stack">
              <div>
                <b>{program.name}</b>
                <div className="muted small">
                  {week === 0 ? `Start ${program.startDate}` : `Tydzień ${week} z ${program.weeks} · wariant ${variantForWeek(week)}`}
                  {program.startDate && week > 0 ? ` · start ${program.startDate}` : ""}
                </div>
              </div>
              {comp !== null && <Meter value={comp} />}
              <div className="actions">
                <a className="btn small" href={href({ page: "plan", id: program.id })}>
                  Edytuj plan klienta
                </a>
                <button className="btn ghost small" onClick={() => setAssigning(true)}>
                  Przypisz nowy plan
                </button>
              </div>
            </div>
          ) : (
            <Empty title="Brak planu">
              <button className="btn" onClick={() => setAssigning(true)}>
                Przypisz plan z szablonu
              </button>
            </Empty>
          )}
        </section>

        <AppAccess client={client} demo={s.repo.mode === "demo"} onEdit={() => setEditing(true)} />

        <section className="card">
          <h2>Profil</h2>
          <dl className="dl">
            <dt>E-mail</dt>
            <dd>{client.email || <span className="muted">–</span>}</dd>
            <dt>Telefon</dt>
            <dd>{client.phone || <span className="muted">–</span>}</dd>
            <dt>Kontuzje</dt>
            <dd>{client.injuries || <span className="muted">brak</span>}</dd>
            <dt>Notatki</dt>
            <dd className="pre">{client.notes || <span className="muted">–</span>}</dd>
          </dl>
        </section>
      </div>

      {ready.length > 0 && (
        <section className="card">
          <h2>Czas dołożyć ciężaru</h2>
          <ul className="rows">
            {ready.map((it) => (
              <li key={it.id} className="row-link static">
                <span>
                  <b>{itemLabel(it)}</b> {exerciseName(s.exercises, it.exerciseId)}
                </span>
                <span className="muted small">
                  wszystkie serie na górze zakresu {it.reps} · sugestia: +2,5 kg
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card">
        <h2>Progres</h2>
        {exWithData.length ? (
          <>
            <div className="chips">
              {exWithData.map((ex) => (
                <button key={ex} className="chip" aria-pressed={ex === selEx} onClick={() => setChartEx(ex)}>
                  {exerciseName(s.exercises, ex)}
                </button>
              ))}
            </div>
            {selEx && prs.get(selEx) && (
              <p className="muted small">
                Rekord: <b className="num">{fmtKg(prs.get(selEx)!.kg)} kg × {prs.get(selEx)!.reps}</b> · szacowany 1RM{" "}
                <b className="num">{Math.round(prs.get(selEx)!.e1rm)} kg</b> (wzór Epleya)
              </p>
            )}
            <LineChart points={series.map((p) => ({ at: p.at, value: p.e1rm, label: `najcięższa seria ${fmtKg(p.kg)} kg` }))} />
          </>
        ) : (
          <Empty title="Brak danych">Wykres pojawi się po pierwszych treningach z ciężarem.</Empty>
        )}
      </section>

      <section className="card">
        <h2>Treningi</h2>
        {logs.length ? (
          <div className="logs">
            {logs.map((l) => (
              <LogCard key={l.id} log={l} program={s.programs.find((p) => p.id === l.programId)} allLogs={logs} />
            ))}
          </div>
        ) : (
          <Empty title="Brak treningów">Treningi pojawią się, gdy klient zapisze je w aplikacji albo gdy zapiszesz trening podczas wspólnej sesji.</Empty>
        )}
      </section>

      <div className="danger-zone">
        <ConfirmButton
          label={client.status === "archived" ? "Przywróć klienta" : "Przenieś do archiwum"}
          confirmLabel={client.status === "archived" ? "Tak, przywróć" : "Tak, archiwizuj"}
          className="btn ghost small"
          onConfirm={() => s.saveClient({ ...client, status: client.status === "archived" ? "active" : "archived" }).then(() => go({ page: "klienci" }))}
        />
      </div>

      {editing && <ClientForm client={client} onClose={() => setEditing(false)} />}
      {assigning && <AssignModal client={client} onClose={() => setAssigning(false)} />}
      {logging && program && <LogEditor client={client} program={program} onClose={() => setLogging(false)} />}
    </div>
  );
}

function LogCard({ log, program, allLogs }: { log: WorkoutLog; program?: Program; allLogs: WorkoutLog[] }) {
  const s = useStore();
  const [comment, setComment] = useState(log.trainerComment);
  const training = program?.trainings.find((t) => t.id === log.trainingId);
  const prs = prsInLog(log, allLogs);
  const exIds = [...new Set(log.sets.map((x) => x.exerciseId))];
  const minutes = log.endedAt ? Math.round((log.endedAt - log.startedAt) / 60000) : null;

  const save = (reviewed: boolean) =>
    s.saveLog({ ...log, trainerComment: comment.trim(), reviewed }).then(() => s.toast(reviewed ? "Oznaczono jako przejrzany" : "Zapisano komentarz"));

  return (
    <details className={`log ${log.reviewed ? "" : "unreviewed"}`} open={!log.reviewed}>
      <summary>
        <span className="log-date num">{fmtDate(log.startedAt)}</span>
        <span className="log-title">
          <b>{training?.name ?? "Trening"}</b>
          <span className="muted"> · tydzień {log.week}</span>
        </span>
        <span className="log-meta num">
          {prs.length > 0 && <span className="pill accent">{prs.length} PR</span>}
          {!log.reviewed && <span className="pill">nowy</span>}
          {log.demo && <span className="pill ghost">przykład</span>}
          {log.clientNote && <span className="pill warn">notatka</span>}
          {log.source === "app" && <span className="pill ghost">z aplikacji</span>}
          {log.editedAt && <span className="pill warn">poprawiony przez klienta</span>}
          {Math.round(volume(log)).toLocaleString("pl-PL")} kg
          {minutes !== null && ` · ${minutes} min`}
        </span>
      </summary>
      <div className="log-body">
        <table className="table compact">
          <thead>
            <tr>
              <th></th>
              <th>Ćwiczenie</th>
              <th>Plan</th>
              <th>Wykonanie</th>
            </tr>
          </thead>
          <tbody>
            {exIds.map((ex) => {
              const sets = log.sets.filter((x) => x.exerciseId === ex).sort((a, b) => a.n - b.n);
              const item = training?.items.find((i) => i.id === sets[0].itemId);
              const hi = item ? parseInt(item.reps.split("-")[1] ?? item.reps, 10) : 0;
              const lo = item ? parseInt(item.reps, 10) : 0;
              return (
                <tr key={ex}>
                  <td className="lbl">{item ? itemLabel(item) : ""}</td>
                  <td>
                    {exerciseName(s.exercises, ex)}
                    {prs.includes(ex) && <span className="pill accent tiny">PR</span>}
                    {item && item.exerciseId !== ex && <div className="swap-note">zamiennik za: {exerciseName(s.exercises, item.exerciseId)}</div>}
                  </td>
                  <td className="muted num">{item ? `${item.sets} × ${item.reps} · RIR ${item.rir}` : "–"}</td>
                  <td className="num sets">
                    {sets.map((x) => (
                      <span key={x.n} className={x.reps < lo ? "below" : hi && x.reps >= hi ? "top" : ""} title={x.rir !== null ? `RIR ${x.rir}` : undefined}>
                        {fmtKg(x.kg)}×{x.reps}
                      </span>
                    ))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {log.clientNote && (
          <p className="client-note">
            <span className="eyebrow">Notatka klienta</span>
            {log.clientNote}
          </p>
        )}
        <div className="review">
          <textarea
            id={`comment-${log.id}`}
            rows={2}
            placeholder="Komentarz dla klienta, np. co poprawić albo ile dołożyć"
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
          <div className="actions">
            {log.reviewed ? (
              <button className="btn ghost small" onClick={() => save(true)} disabled={comment.trim() === log.trainerComment}>
                Zapisz komentarz
              </button>
            ) : (
              <button className="btn small" onClick={() => save(true)}>
                Oznacz jako przejrzany
              </button>
            )}
          </div>
        </div>
      </div>
    </details>
  );
}

function AssignModal({ client, onClose }: { client: Client; onClose: () => void }) {
  const s = useStore();
  const templates = s.programs.filter((p) => p.kind === "template").sort((a, b) => a.name.localeCompare(b.name, "pl"));
  const [tpl, setTpl] = useState(templates[0]?.id ?? "");
  const [start, setStart] = useState(todayISO());
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const t = templates.find((x) => x.id === tpl);
    if (!t) return;
    const plan = assignTemplate(t, client.id, start);
    await s.saveProgram(plan);
    s.toast(`Przypisano plan „${t.name}”`);
    onClose();
  }
  return (
    <Modal title={`Plan dla: ${client.name}`} onClose={onClose}>
      {templates.length ? (
        <form className="form" onSubmit={save}>
          <Field label="Szablon">
            <select id="assign-template" value={tpl} onChange={(e) => setTpl(e.target.value)}>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.weeks} tyg.)
                </option>
              ))}
            </select>
          </Field>
          <Field label="Data startu" hint="Od tej daty liczą się tygodnie planu i rotacja wariantów">
            <input id="assign-start" type="date" required value={start} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <p className="muted small">Klient dostaje własną kopię szablonu. Zmiany w jego planie nie zmieniają szablonu.</p>
          <div className="form-actions">
            <button type="button" className="btn ghost" onClick={onClose}>
              Anuluj
            </button>
            <button className="btn">Przypisz plan</button>
          </div>
        </form>
      ) : (
        <Empty title="Brak szablonów">
          <a className="btn" href="#plany" onClick={onClose}>
            Utwórz szablon
          </a>
        </Empty>
      )}
    </Modal>
  );
}

/** Zapis treningu przez trenera podczas wspólnej sesji. Pola wypełnione ostatnim wynikiem. */
function LogEditor({ client, program, onClose }: { client: Client; program: Program; onClose: () => void }) {
  const s = useStore();
  const logs = logsFor(s.logs, client.id);
  const wk = Math.max(1, currentWeek(program));
  const doneThisWeek = new Set(logs.filter((l) => l.programId === program.id && l.week === wk).map((l) => l.trainingId));
  const [week, setWeek] = useState(wk);
  const [trainingId, setTrainingId] = useState(program.trainings.find((t) => !doneThisWeek.has(t.id))?.id ?? program.trainings[0]?.id ?? "");
  const training = program.trainings.find((t) => t.id === trainingId);
  const items = training ? itemsForWeek(training, week) : [];

  const initial = () =>
    Object.fromEntries(
      items.map((it) => {
        const last = logs.find((l) => l.sets.some((x) => x.exerciseId === it.exerciseId));
        const prev = last?.sets.filter((x) => x.exerciseId === it.exerciseId).sort((a, b) => a.n - b.n) ?? [];
        return [it.id, Array.from({ length: it.sets }, (_, n) => ({ kg: String(prev[n]?.kg ?? prev.at(-1)?.kg ?? ""), reps: String(prev[n]?.reps ?? parseInt(it.reps, 10)) }))];
      }),
    ) as Record<string, { kg: string; reps: string }[]>;
  const [vals, setVals] = useState(initial);
  const [key, setKey] = useState(`${trainingId}-${week}`);
  if (key !== `${trainingId}-${week}`) {
    setKey(`${trainingId}-${week}`);
    setVals(initial());
  }

  const num = (v: string) => parseFloat(v.replace(",", ".")) || 0;
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const sets: LoggedSet[] = items.flatMap((it) =>
      (vals[it.id] ?? [])
        .map((v, n) => ({ itemId: it.id, exerciseId: it.exerciseId, n: n + 1, kg: num(v.kg), reps: Math.round(num(v.reps)), rir: null }))
        .filter((x) => x.reps > 0),
    );
    if (!sets.length) return s.toast("Wpisz co najmniej jedną serię", "error");
    const now = Date.now();
    const log: WorkoutLog = { id: uid(), clientId: client.id, programId: program.id, trainingId, week, startedAt: now, endedAt: now, sets, reviewed: true, trainerComment: "", source: "trainer" };
    await s.saveLog(log);
    const newPRs = prsInLog(log, [...logs, log]);
    s.toast(newPRs.length ? `Zapisano trening · ${newPRs.length} nowe rekordy` : "Zapisano trening");
    onClose();
  }

  return (
    <Modal title={`Trening: ${client.name}`} onClose={onClose} wide>
      <form className="form" onSubmit={save}>
        <div className="grid2">
          <Field label="Trening">
            <select id="log-training" value={trainingId} onChange={(e) => setTrainingId(e.target.value)}>
              {program.trainings.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                  {doneThisWeek.has(t.id) ? " (zrobiony w tym tygodniu)" : ""}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Tydzień planu" hint={`Wariant ${variantForWeek(week)}`}>
            <input id="log-week" type="number" min={1} max={program.weeks} value={week} onChange={(e) => setWeek(Math.min(program.weeks, Math.max(1, Number(e.target.value) || 1)))} />
          </Field>
        </div>
        <div className="log-grid">
          {items.map((it) => (
            <div key={it.id} className="log-ex">
              <div>
                <b className="lbl">{itemLabel(it)}</b> {exerciseName(s.exercises, it.exerciseId)}
                <div className="muted small">
                  {it.sets} × {it.reps} · RIR {it.rir}
                </div>
              </div>
              <div className="set-inputs">
                {(vals[it.id] ?? []).map((v, n) => (
                  <span key={n} className="set-in">
                    <input
                      id={`kg-${it.id}-${n}`}
                      inputMode="decimal"
                      aria-label={`Seria ${n + 1} kg`}
                      value={v.kg}
                      placeholder="kg"
                      onChange={(e) => setVals((x) => ({ ...x, [it.id]: x[it.id].map((y, i) => (i === n ? { ...y, kg: e.target.value } : y)) }))}
                    />
                    ×
                    <input
                      id={`reps-${it.id}-${n}`}
                      inputMode="numeric"
                      aria-label={`Seria ${n + 1} powtórzenia`}
                      value={v.reps}
                      onChange={(e) => setVals((x) => ({ ...x, [it.id]: x[it.id].map((y, i) => (i === n ? { ...y, reps: e.target.value } : y)) }))}
                    />
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
        <p className="muted small">Pola są wypełnione ostatnim wynikiem klienta. Serie z 0 powtórzeń są pomijane.</p>
        <div className="form-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            Anuluj
          </button>
          <button className="btn">Zapisz trening</button>
        </div>
      </form>
    </Modal>
  );
}


/** Status połączenia klienta z aplikacją i instrukcja zaproszenia. */
function AppAccess({ client, demo, onEdit }: { client: Client; demo: boolean; onEdit: () => void }) {
  const s = useStore();
  const appUrl = new URL("../", location.href).href.split("#")[0];
  const [copied, setCopied] = useState(false);
  const invite = `Cześć! Twój plan treningowy jest w aplikacji MOVEYOU: ${appUrl} . Zaloguj się adresem ${client.email || "[e-mail]"} (dostaniesz link na maila, bez hasła). Na telefonie dodaj stronę do ekranu głównego.`;
  return (
    <section className="card">
      <h2>Aplikacja klienta</h2>
      {demo ? (
        <p className="muted small">
          Tryb demo: aplikacja podopiecznego w tej przeglądarce pokazuje plan aktywnego klienta.{" "}
          <a href="../index.html">
            Otwórz aplikację →
          </a>
        </p>
      ) : client.appLinked ? (
        <p>
          <span className="pill accent">połączona</span> <span className="muted small">Klient loguje się adresem {client.email}.</span>
        </p>
      ) : client.email ? (
        <div className="stack">
          <p className="muted small">
            Klient jeszcze się nie zalogował. Wyślij mu zaproszenie. Po zalogowaniu adresem <b>{client.email}</b> konto połączy się samo.
          </p>
          <div className="actions">
            <button
              className="btn small"
              onClick={() =>
                navigator.clipboard?.writeText(invite).then(
                  () => {
                    setCopied(true);
                    s.toast("Skopiowano zaproszenie");
                  },
                  () => s.toast("Przeglądarka zablokowała kopiowanie", "error"),
                )
              }
            >
              {copied ? "Skopiowano" : "Kopiuj zaproszenie"}
            </button>
          </div>
        </div>
      ) : (
        <div className="stack">
          <p className="muted small">Dodaj e-mail klienta. Klient zaloguje się nim w aplikacji i zobaczy swój plan.</p>
          <div className="actions">
            <button className="btn ghost small" onClick={onEdit}>
              Dodaj e-mail
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
