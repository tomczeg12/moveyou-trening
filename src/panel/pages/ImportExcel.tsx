import { useState } from "react";
import { useStore } from "../data/store";
import { assignTemplate, fmtKg, fmtRest, todayISO } from "../../shared/domain/plan";
import { buildProgram, parsePlanSheet, proposeMatches, variantOf, type ImportRow, type ParsedPlan } from "../../shared/importPlan";
import { readXlsx } from "../../shared/xlsx";
import { downloadPlanTemplate } from "../../shared/planTemplate";
import { go } from "../router";
import { Field, Modal } from "../components/ui";
import { DateInput } from "../../shared/DateInput";

interface Parsed {
  sheet: string;
  plan: ParsedPlan;
}

/** Import planu z pliku Excel: odczyt, podgląd z dopasowaniem ćwiczeń do bazy, zapis jako szablon. */
export function ImportExcel({ onClose }: { onClose: () => void }) {
  const s = useStore();
  const [parsed, setParsed] = useState<Parsed[]>([]);
  const [sheetIdx, setSheetIdx] = useState(0);
  const [rows, setRows] = useState<ImportRow[]>([]);
  const [name, setName] = useState("");
  const [weeks, setWeeks] = useState(8);
  const [clientId, setClientId] = useState("");
  const [start, setStart] = useState(todayISO());
  const [state, setState] = useState<"pick" | "reading" | "preview" | "saving">("pick");
  const [error, setError] = useState("");
  const [tplBusy, setTplBusy] = useState(false);

  const cur = parsed[sheetIdx];
  const choose = (list: Parsed[], i: number, fileName: string) => {
    const p = list[i].plan;
    setSheetIdx(i);
    setRows(proposeMatches(p, s.exercises));
    setWeeks(p.weeks);
    setName(p.title ? `Plan · ${p.title}` : fileName.replace(/\.xlsx$/i, ""));
  };

  async function onFile(f: File | undefined) {
    if (!f) return;
    setError("");
    setState("reading");
    try {
      const sheets = await readXlsx(await f.arrayBuffer());
      const list = sheets.map((sh) => ({ sheet: sh.name, plan: parsePlanSheet(sh) })).filter((x) => x.plan.trainings.length);
      if (!list.length) throw new Error("W pliku nie ma ćwiczeń w rozpoznawalnym układzie (wiersze typu „A1. Nazwa ćwiczenia”).");
      setParsed(list);
      const best = list.reduce((bi, x, i) => (x.plan.trainings.flatMap((t) => t.items).length > list[bi].plan.trainings.flatMap((t) => t.items).length ? i : bi), 0);
      choose(list, best, f.name);
      setState("preview");
    } catch (e) {
      setError((e as Error).message || "Nie udało się odczytać pliku.");
      setState("pick");
    }
  }

  async function create() {
    if (!cur) return;
    setState("saving");
    try {
      const { program, newExercises, updatedExercises } = buildProgram(cur.plan, rows, s.exercises, { name, weeks });
      for (const e of [...newExercises, ...updatedExercises]) await s.saveExercise(e);
      await s.saveProgram(program);
      if (clientId) await s.saveProgram(assignTemplate(program, clientId, start));
      s.toast(
        `Zaimportowano plan „${program.name}”` +
          (newExercises.length ? ` · ${newExercises.length} nowych ćwiczeń` : "") +
          (clientId ? " · przypisany klientowi" : ""),
      );
      onClose();
      go({ page: "plan", id: program.id });
    } catch (e) {
      setError((e as Error).message);
      setState("preview");
    }
  }

  const exOptions = [...s.exercises].sort((a, b) => a.name.localeCompare(b.name, "pl"));
  const clients = s.clients.filter((c) => c.status === "active").sort((a, b) => a.name.localeCompare(b.name, "pl"));
  const newCount = new Set(rows.filter((r) => !r.exerciseId).map((r) => r.item.name.toLowerCase())).size;

  return (
    <Modal title="Import planu z Excela" onClose={onClose} wide>
      {state === "pick" || state === "reading" ? (
        <div className="form">
          <p className="muted">
            Wybierz plik .xlsx z planem. Rozpoznaję bloki treningów (wiersz z numerem albo nazwą treningu), wiersze typu „A1. Nazwa ćwiczenia” i kolumny Seria, Powtórzenia, Przerwa,
            Ciężar, RIR oraz linki do filmów. Pary A1/A2 rotują co tydzień, ćwiczenia bez pary są na każdym treningu.
          </p>
          <div className="template-box">
            <div>
              <b>Nie masz pliku w tym układzie?</b>
              <span className="muted small">Pobierz szablon z przykładowym planem i instrukcją, wypełnij go i wgraj poniżej.</span>
            </div>
            <button
              type="button"
              className="btn ghost"
              disabled={tplBusy}
              onClick={() => {
                setTplBusy(true);
                downloadPlanTemplate()
                  .catch((e: Error) => s.toast(`Nie udało się przygotować szablonu: ${e.message}`, "error"))
                  .finally(() => setTplBusy(false));
              }}
            >
              {tplBusy ? "Przygotowuję…" : "Pobierz szablon Excel"}
            </button>
          </div>
          <label className="file-drop">
            <input id="import-file" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => void onFile(e.target.files?.[0])} />
            <span>{state === "reading" ? "Czytam plik…" : "Wybierz plik Excel (.xlsx)"}</span>
          </label>
          {error && <p className="error-text">{error}</p>}
        </div>
      ) : (
        cur && (
          <div className="form">
            {parsed.length > 1 && (
              <Field label="Arkusz">
                <select id="import-sheet" value={sheetIdx} onChange={(e) => choose(parsed, Number(e.target.value), name)}>
                  {parsed.map((p, i) => (
                    <option key={p.sheet} value={i}>
                      {p.sheet}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <div className="grid2">
              <Field label="Nazwa szablonu">
                <input id="import-name" value={name} onChange={(e) => setName(e.target.value)} />
              </Field>
              <Field label="Liczba tygodni">
                <input id="import-weeks" type="number" min={1} max={52} value={weeks} onChange={(e) => setWeeks(Math.max(1, Number(e.target.value) || 1))} />
              </Field>
            </div>
            {cur.plan.warnings.length > 0 && (
              <ul className="warn-list">
                {cur.plan.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            )}
            {cur.plan.trainings.map((t, ti) => (
              <div key={ti} className="import-training">
                <h3>{t.name}</h3>
                <div className="table-wrap">
                  <table className="table compact">
                    <thead>
                      <tr>
                        <th></th>
                        <th>W arkuszu</th>
                        <th>Ćwiczenie w bazie</th>
                        <th>Serie × powt.</th>
                        <th>RIR</th>
                        <th>Przerwa</th>
                        <th>Kiedy</th>
                        <th>Film</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows
                        .map((r, ri) => ({ r, ri }))
                        .filter(({ r }) => r.training === ti)
                        .map(({ r, ri }) => {
                          const v = variantOf(t, r.item);
                          return (
                            <tr key={ri}>
                              <td className="lbl">
                                {r.item.group}
                                {r.item.variantNo ?? ""}
                              </td>
                              <td className="small">{r.item.name}</td>
                              <td>
                                <select
                                  id={`imp-ex-${ri}`}
                                  className={r.exerciseId ? "" : "new-ex"}
                                  value={r.exerciseId ?? ""}
                                  onChange={(e) => setRows((rs) => rs.map((x, i) => (i === ri ? { ...x, exerciseId: e.target.value || null } : x)))}
                                >
                                  <option value="">+ Nowe: {r.item.name}</option>
                                  {exOptions.map((e) => (
                                    <option key={e.id} value={e.id}>
                                      {e.name}
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="num">
                                {r.item.sets} × {r.item.reps}
                                {r.item.perSide ? " /str." : ""}
                                {r.item.targetKg != null && <div className="muted small">{fmtKg(r.item.targetKg)} kg</div>}
                              </td>
                              <td className="num">{r.item.rir}</td>
                              <td className="num">{fmtRest(r.item.restSec)}</td>
                              <td className="small">{v === 0 ? "co tydzień" : v === 1 ? "nieparzyste" : "parzyste"}</td>
                              <td>{r.item.videoUrl ? <a href={r.item.videoUrl} target="_blank" rel="noopener">film ↗</a> : <span className="muted">–</span>}</td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
            <p className="muted small">
              {rows.length - rows.filter((r) => !r.exerciseId).length} z {rows.length} ćwiczeń dopasowanych do bazy
              {newCount ? `, ${newCount} zostanie dodanych jako nowe` : ""}. Brakujące filmy uzupełnię w bazie z linków w arkuszu.
            </p>
            <div className="grid2">
              <Field label="Przypisz od razu klientowi (opcjonalnie)">
                <select id="import-client" value={clientId} onChange={(e) => setClientId(e.target.value)}>
                  <option value="">— tylko szablon</option>
                  {clients.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
              {clientId && (
                <Field label="Data startu">
                  <DateInput id="import-start" value={start} onChange={setStart} />
                </Field>
              )}
            </div>
            {error && <p className="error-text">{error}</p>}
            <div className="form-actions">
              <button type="button" className="btn ghost" onClick={() => (setState("pick"), setParsed([]))}>
                Inny plik
              </button>
              <button className="btn" disabled={state === "saving"} onClick={create}>
                {state === "saving" ? "Zapisuję…" : "Utwórz szablon"}
              </button>
            </div>
          </div>
        )
      )}
    </Modal>
  );
}
