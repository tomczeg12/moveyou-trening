import { useOrg } from "../org";
import { StudioClient } from "./StudioClients";
import { sessionPeople } from "../../shared/domain/packages";
import { InviteActions } from "../components/Invite";
import { useEffect, useMemo, useState } from "react";
import { loadClientConsents, type ConsentInfo } from "../../shared/consents";
import { IntakeCard } from "../components/Intake";
import { QUICK_REPLIES, appendReply } from "../quickReplies";
import { useStore } from "../data/store";
import {
  activeProgram,
  CHART_RANGES,
  inRange,
  type ChartRange,
  assignTemplate,
  compliance,
  currentWeek,
  exerciseName,
  fmtDate,
  fmtKg,
  itemLabel,
  logsFor,
  personalRecords,
  progressSeries,
  prsInLog,
  readyToProgress,
  todayISO,
  variantForWeek,
  volume,
} from "../../shared/domain/plan";
import type { Client, Program, WorkoutLog } from "../../shared/domain/types";
import { go, href } from "../router";
import { ConfirmButton, Empty, Field, LineChart, Modal, Stat } from "../components/ui";
import { ClientForm, Meter, statusLabel } from "./Clients";
import { ApplyAll, ProgressionRow } from "../components/Progression";
import { fmtSessionDate, kindLabel, upcoming } from "../../shared/domain/calendar";
import { ClientPackages } from "../components/Packages";
import { DateInput } from "../../shared/DateInput";

export function ClientDetail({ id }: { id: string }) {
  const s = useStore();
  const client = s.clients.find((c) => c.id === id);
  const [editing, setEditing] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const logs = useMemo(() => logsFor(s.logs, id), [s.logs, id]);
  const program = activeProgram(s.programs, id);
  const exWithData = useMemo(() => [...new Set(logs.flatMap((l) => l.sets.filter((x) => x.kg > 0).map((x) => x.exerciseId)))], [logs]);
  const [chartEx, setChartEx] = useState<string | null>(null);
  const [range, setRange] = useState<ChartRange>("all");
  const org = useOrg();

  // klient innego trenera: administrator widzi podgląd (dane z funkcji studia, tylko do odczytu)
  if (!client && org.admin) return <StudioClient id={id} />;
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
  const series = selEx ? inRange(progressSeries(logs, selEx), range) : [];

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
            <a className="btn" href={href({ page: "sesja", id: `klient-${client.id}` })}>
              Prowadź trening
            </a>
          )}
        </div>
      </header>

      <div className="stats">
        <Stat label="Treningi" value={logs.filter((l) => l.endedAt).length} />
        <Stat label="Wykonanie planu" value={comp === null ? "–" : Math.round(comp * 100)} unit={comp === null ? undefined : "%"} tone={comp !== null && comp < 0.6 ? "warn" : undefined} />
        <Stat label="Ostatni trening" value={logs[0] ? fmtDate(logs[0].startedAt) : "–"} />
        <Stat label="Rekordy" value={prs.size} note="ćwiczeń z wynikiem" />
      </div>

      {/* najpierw to, co trener sprawdza na co dzień: pakiet, najbliższe sesje, plan, treningi */}
      <div className="cols">
        <ClientPackages client={client} />
        <section className="card">
          <h2>Najbliższe sesje</h2>
          <NextSessions clientId={client.id} />
        </section>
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

      </div>

      {ready.length > 0 && program && (
        <section className="card">
          <div className="card-head">
            <h2>Czas dołożyć ciężaru</h2>
            <ApplyAll program={program} list={ready} />
          </div>
          <ul className="rows">
            {ready.map((prog) => (
              <ProgressionRow key={prog.item.id} client={client} program={program} prog={prog} />
            ))}
          </ul>
        </section>
      )}

      <section className="card">
        <h2>Treningi{logs.length ? ` (${logs.length})` : ""}</h2>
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
            <div className="range" role="group" aria-label="Zakres wykresu">
              {CHART_RANGES.map((r) => (
                <button key={r.v} type="button" aria-pressed={range === r.v} onClick={() => setRange(r.v)}>
                  {r.label}
                </button>
              ))}
            </div>
            {selEx && prs.get(selEx) && (
              <p className="muted small">
                Rekord: <b className="num">{fmtKg(prs.get(selEx)!.kg)} kg × {prs.get(selEx)!.reps}</b> · szacowany 1RM{" "}
                <b className="num">{Math.round(prs.get(selEx)!.e1rm)} kg</b> (wzór Epleya)
              </p>
            )}
            {series.length ? (
              <LineChart points={series.map((p) => ({ at: p.at, value: p.e1rm, label: `najcięższa seria ${fmtKg(p.kg)} kg` }))} />
            ) : (
              <p className="muted small">Brak treningów z tym ćwiczeniem w wybranym okresie – wybierz dłuższy zakres.</p>
            )}
          </>
        ) : (
          <Empty title="Brak danych">Wykres pojawi się po pierwszych treningach z ciężarem.</Empty>
        )}
      </section>

      {/* dane klienta: ważne głównie na początku współpracy */}
      <div className="cols">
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
        <AppAccess client={client} demo={s.repo.mode === "demo"} onEdit={() => setEditing(true)} />
      </div>

      <IntakeCard client={client} />

      <div className="danger-zone">
        <ConfirmButton
          label={client.status === "archived" ? "Przywróć klienta" : "Przenieś do archiwum"}
          confirmLabel={client.status === "archived" ? "Tak, przywróć" : "Tak, archiwizuj"}
          className="btn ghost small"
          onConfirm={() => s.saveClient({ ...client, status: client.status === "archived" ? "active" : "archived" }).then(() => go({ page: "klienci" }))}
        />
        {client.status === "archived" && (
          <ConfirmButton
            label="Usuń na stałe"
            confirmLabel="Usuń klienta i wszystkie jego dane"
            className="btn ghost danger small"
            onConfirm={() =>
              void s
                .deleteClientForever(client.id)
                .then(() => (s.toast(`Usunięto ${client.name} i wszystkie dane`), go({ page: "klienci" })))
                .catch((e: Error) => s.toast(e.message, "error"))
            }
          />
        )}
      </div>
      {client.status === "archived" && (
        <p className="muted small" style={{ textAlign: "right", margin: 0 }}>
          „Usuń na stałe” kasuje profil, plany, treningi, sesje i pakiety (RODO: na prośbę klienta). Tego nie da się cofnąć.
        </p>
      )}

      {editing && <ClientForm client={client} onClose={() => setEditing(false)} />}
      {assigning && <AssignModal client={client} onClose={() => setAssigning(false)} />}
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
          <div className="quick-replies" role="group" aria-label="Gotowe odpowiedzi">
            {QUICK_REPLIES.map((q) => (
              <button key={q} type="button" className="chip" onClick={() => setComment((c) => appendReply(c, q))}>
                {q}
              </button>
            ))}
          </div>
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
            <DateInput id="assign-start" required value={start} onChange={setStart} />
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

/** Status połączenia klienta z aplikacją i instrukcja zaproszenia. */
function AppAccess({ client, demo, onEdit }: { client: Client; demo: boolean; onEdit: () => void }) {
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
      ) : client.deletionRequestedAt ? (
        <div className="notice error">
          <span>
            <b>Klient usunął konto w aplikacji</b> ({new Date(client.deletionRequestedAt).toLocaleDateString("pl-PL")}) i prosi o usunięcie danych. Przenieś go do archiwum i użyj „Usuń na stałe” na dole strony.
          </span>
        </div>
      ) : client.appLinked ? (
        <p>
          <span className="pill accent">połączona</span> <span className="muted small">Klient loguje się adresem {client.email}.</span>{" "}
          <ConsentPill clientId={client.id} />
        </p>
      ) : client.email ? (
        <div className="stack">
          <p className="muted small">
            Klient jeszcze się nie zalogował. Wyślij mu zaproszenie. Po zalogowaniu adresem <b>{client.email}</b> konto połączy się samo.
          </p>
          <InviteActions client={client} />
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

function NextSessions({ clientId }: { clientId: string }) {
  const s = useStore();
  const list = upcoming(s.sessions.filter((x) => sessionPeople(x).includes(clientId)), Date.now()).slice(0, 3);
  if (!list.length) return <p className="muted small">Brak zaplanowanych sesji.</p>;
  return (
    <ul className="mini-list">
      {list.map((x) => (
        <li key={x.id}>
          <span className="num">{fmtSessionDate(x.start)}</span> <span className="muted small">· {x.status === "requested" ? "prośba klienta" : kindLabel(x.kind)}</span>
        </li>
      ))}
    </ul>
  );
}

/** Zgoda RODO klienta (udzielona w aplikacji przy pierwszym wejściu). */
function ConsentPill({ clientId }: { clientId: string }) {
  const [c, setC] = useState<ConsentInfo | null | undefined>(undefined);
  useEffect(() => {
    void loadClientConsents().then((m) => setC(m.get(clientId) ?? null));
  }, [clientId]);
  if (c === undefined) return null;
  return c ? (
    <span className="muted small">· zgoda RODO: {new Date(c.givenAt).toLocaleDateString("pl-PL")}</span>
  ) : (
    <span className="pill warn">brak zgody RODO</span>
  );
}

