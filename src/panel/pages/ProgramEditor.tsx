import { useEffect, useState, useLayoutEffect, useRef } from "react";
import { useStore } from "../data/store";
import { assignTemplate, currentWeek, duplicateProgram, fmtRest, itemLabel, todayISO, uid, variantForWeek, nameWithMode, trainingMode } from "../../shared/domain/plan";
import type { Exercise, PlanItem, Program, Training, Variant, TrainingMode } from "../../shared/domain/types";
import { go, href } from "../router";
import { ConfirmButton, Empty, ExerciseField, Field, Modal } from "../components/ui";
import { DateInput } from "../../shared/DateInput";

const VARIANTS: { v: Variant; label: string }[] = [
  { v: 0, label: "Co tydzień" },
  { v: 1, label: "Nieparzyste" },
  { v: 2, label: "Parzyste" },
];

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function nextGroup(items: PlanItem[]): string {
  const used = items.map((i) => i.group.toUpperCase().charCodeAt(0)).filter((c) => c >= 65 && c <= 90);
  return String.fromCharCode(used.length ? Math.max(...used) + 1 : 65);
}

export function ProgramEditor({ id }: { id: string }) {
  const s = useStore();
  const stored = s.programs.find((p) => p.id === id);
  const [draft, setDraft] = useState<Program | null>(stored ? clone(stored) : null);
  const [loadedId, setLoadedId] = useState(id);
  const [preview, setPreview] = useState<0 | 1 | 2>(0);
  const [assigning, setAssigning] = useState(false);

  if (loadedId !== id || (!draft && stored)) {
    setLoadedId(id);
    setDraft(stored ? clone(stored) : null);
  }

  const dirty = !!draft && !!stored && JSON.stringify({ ...draft, updatedAt: 0 }) !== JSON.stringify({ ...stored, updatedAt: 0 });
  useEffect(() => {
    if (!dirty) return;
    const on = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", on);
    return () => window.removeEventListener("beforeunload", on);
  }, [dirty]);

  if (!draft || !stored)
    return (
      <div className="page">
        <Empty title="Nie ma takiego planu">
          <a className="btn" href="#plany">
            Wróć do planów
          </a>
        </Empty>
      </div>
    );

  const client = draft.clientId ? s.clients.find((c) => c.id === draft.clientId) : undefined;
  const isTemplate = draft.kind === "template";
  const set = (patch: Partial<Program>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const setTraining = (tid: string, fn: (t: Training) => Training) => setDraft((d) => (d ? { ...d, trainings: d.trainings.map((t) => (t.id === tid ? fn(t) : t)) } : d));
  const setItem = (tid: string, iid: string, patch: Partial<PlanItem>) =>
    setTraining(tid, (t) => ({ ...t, items: t.items.map((i) => (i.id === iid ? { ...i, ...patch } : i)) }));

  const createExercise = (name: string) => {
    const ex: Exercise = { id: uid(), name, aliases: [], muscles: [], pattern: "", equipment: "", unilateral: false, videoUrl: "", cues: "" };
    void s.saveExercise(ex).then(() => s.toast(`Dodano „${name}” do bazy ćwiczeń`));
    return ex.id;
  };

  async function save() {
    if (!draft) return;
    await s.saveProgram({ ...draft, name: draft.name.trim() || "Bez nazwy" });
    s.toast("Zapisano plan");
  }

  const week = client ? currentWeek(draft) : 0;
  const back = client ? href({ page: "klient", id: client.id }) : "#plany";

  return (
    <div className="page wide">
      <a className="back" href={back}>
        ‹ {client ? client.name : "Plany"}
      </a>
      <header className="page-head">
        <div className="grow">
          <span className="eyebrow">{isTemplate ? "Szablon" : `Plan klienta${week ? ` · tydzień ${week} z ${draft.weeks}` : ""}`}</span>
          <input id="plan-name" className="title-input" value={draft.name} aria-label="Nazwa planu" onChange={(e) => set({ name: e.target.value })} />
        </div>
        <div className="actions">
          {isTemplate && (
            <button className="btn ghost" onClick={() => setAssigning(true)}>
              Przypisz klientowi
            </button>
          )}
          <button
            className="btn ghost"
            onClick={async () => {
              const copy = duplicateProgram(draft, `${draft.name} (szablon)`);
              await s.saveProgram(copy);
              s.toast("Zapisano jako nowy szablon");
              go({ page: "plan", id: copy.id });
            }}
          >
            {isTemplate ? "Duplikuj" : "Zapisz jako szablon"}
          </button>
          <button className="btn" disabled={!dirty} onClick={save}>
            {dirty ? "Zapisz zmiany" : "Zapisano"}
          </button>
        </div>
      </header>

      <div className="plan-settings">
        <Field label="Liczba tygodni">
          <input id="plan-weeks" type="number" min={1} max={52} value={draft.weeks} onChange={(e) => set({ weeks: Math.max(1, Math.min(52, Number(e.target.value) || 1)) })} />
        </Field>
        {!isTemplate && (
          <Field label="Data startu">
            <DateInput id="plan-start" value={draft.startDate ?? todayISO()} onChange={(v) => set({ startDate: v })} />
          </Field>
        )}
        <Field label="Opis dla klienta">
          <AutoGrowTextarea id="plan-desc" value={draft.description} onChange={(v) => set({ description: v })} />
        </Field>
      </div>

      {isTemplate && (
        <label className="check share-toggle">
          <input id="plan-shared" type="checkbox" checked={!!draft.shared} onChange={(e) => set({ shared: e.target.checked })} />
          <span>
            <b>Udostępnij w bibliotece MOVEYOU</b>
            <span className="muted small">Inni trenerzy zobaczą ten szablon (z Twoim imieniem) i mogą skopiować go do siebie. Nie mogą go zmienić. Dane klientów nigdy nie są udostępniane.</span>
          </span>
        </label>
      )}
      {draft.libraryAuthor && <p className="muted small">Skopiowany z biblioteki MOVEYOU · autor: {draft.libraryAuthor}</p>}

      {!isTemplate && <p className="notice slim">Zmiany dotyczą kolejnych treningów klienta. Zapisane treningi zostają bez zmian.</p>}

      <div className="toolbar">
        <div className="tabs" role="tablist" aria-label="Podgląd tygodnia">
          <span className="muted small">Podgląd:</span>
          {([0, 1, 2] as const).map((v) => (
            <button key={v} role="tab" aria-selected={preview === v} onClick={() => setPreview(v)}>
              {v === 0 ? "Wszystkie pozycje" : v === 1 ? "Tydzień nieparzysty" : "Tydzień parzysty"}
            </button>
          ))}
        </div>
        {week > 0 && (
          <button className="link" onClick={() => setPreview(variantForWeek(week))}>
            Pokaż bieżący tydzień ({week})
          </button>
        )}
      </div>

      {draft.trainings.map((t) => (
        <section key={t.id} className="card training">
          <div className="training-head">
            <input id={`t-name-${t.id}`} className="training-name" aria-label="Nazwa treningu" value={t.name} onChange={(e) => setTraining(t.id, (x) => ({ ...x, name: e.target.value }))} />
            {/* rodzaj treningu: klient widzi go w aplikacji (dopisek w nazwie) */}
            <select
              id={`t-mode-${t.id}`}
              className="training-mode"
              aria-label="Rodzaj treningu"
              value={trainingMode(t) ?? ""}
              onChange={(e) => {
                const mode = (e.target.value || undefined) as TrainingMode | undefined;
                setTraining(t.id, (x) => ({ ...x, mode, name: nameWithMode(x.name, mode) }));
              }}
            >
              <option value="">Rodzaj: nie określono</option>
              <option value="trainer">Z trenerem</option>
              <option value="self">Samodzielnie</option>
            </select>
            <span className="muted small num">
              {t.items.filter((i) => !preview || i.variant === 0 || i.variant === preview).reduce((n, i) => n + i.sets, 0)} serii
            </span>
            {draft.trainings.length > 1 && (
              <ConfirmButton
                label="Usuń trening"
                confirmLabel="Usuń"
                className="btn ghost small"
                onConfirm={() => setDraft((d) => (d ? { ...d, trainings: d.trainings.filter((x) => x.id !== t.id) } : d))}
              />
            )}
          </div>
          <div className="table-wrap">
            <table className="table grid-edit">
              <thead>
                <tr>
                  <th className="c-lbl"></th>
                  <th className="c-grp">Grupa</th>
                  <th className="c-var">Kiedy</th>
                  <th className="c-ex">Ćwiczenie</th>
                  <th className="c-num">Serie</th>
                  <th className="c-txt">Powt.</th>
                  <th className="c-txt">RIR</th>
                  <th className="c-num" title="Ciężar od trenera w kg. Aplikacja klienta zacznie od niego kolejny trening.">Kg</th>
                  <th className="c-num" title="Przerwa w sekundach">Przerwa</th>
                  <th className="c-note">Uwagi</th>
                  <th className="c-act"></th>
                </tr>
              </thead>
              <tbody>
                {t.items.map((it, ii) => {
                  const hidden = preview !== 0 && it.variant !== 0 && it.variant !== preview;
                  return (
                    <tr key={it.id} className={hidden ? "dim" : ""}>
                      <td className="lbl">{itemLabel(it)}</td>
                      <td>
                        <input id={`g-${it.id}`} className="c-grp-in" maxLength={2} value={it.group} aria-label="Grupa" onChange={(e) => setItem(t.id, it.id, { group: e.target.value.toUpperCase() })} />
                      </td>
                      <td>
                        <select id={`v-${it.id}`} value={it.variant} aria-label="Kiedy" onChange={(e) => setItem(t.id, it.id, { variant: Number(e.target.value) as Variant })}>
                          {VARIANTS.map((v) => (
                            <option key={v.v} value={v.v}>
                              {v.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <ExerciseField id={`ex-${it.id}`} exercises={s.exercises} value={it.exerciseId} onChange={(exId) => setItem(t.id, it.id, { exerciseId: exId })} onCreate={createExercise} />
                      </td>
                      <td>
                        <input id={`s-${it.id}`} type="number" min={1} max={10} value={it.sets} aria-label="Serie" onChange={(e) => setItem(t.id, it.id, { sets: Math.max(1, Number(e.target.value) || 1) })} />
                      </td>
                      <td>
                        <input id={`r-${it.id}`} value={it.reps} aria-label="Powtórzenia" placeholder="8-12" onChange={(e) => setItem(t.id, it.id, { reps: e.target.value })} />
                      </td>
                      <td>
                        <input id={`rir-${it.id}`} value={it.rir} aria-label="RIR" placeholder="1-2" onChange={(e) => setItem(t.id, it.id, { rir: e.target.value })} />
                      </td>
                      <td>
                        <input
                          id={`kg-${it.id}`}
                          type="number"
                          min={0}
                          step={0.25}
                          value={it.targetKg ?? ""}
                          placeholder="–"
                          aria-label="Ciężar od trenera w kg"
                          onChange={(e) => {
                            const n = e.target.valueAsNumber;
                            setItem(t.id, it.id, { targetKg: e.target.value === "" || !Number.isFinite(n) ? null : Math.max(0, n) });
                          }}
                        />
                      </td>
                      <td>
                        <input
                          id={`rest-${it.id}`}
                          type="number"
                          min={0}
                          step={15}
                          value={it.restSec}
                          aria-label="Przerwa w sekundach"
                          title={fmtRest(it.restSec)}
                          onChange={(e) => setItem(t.id, it.id, { restSec: Math.max(0, Number(e.target.value) || 0) })}
                        />
                      </td>
                      <td>
                        <input id={`n-${it.id}`} value={it.note} aria-label="Uwagi" onChange={(e) => setItem(t.id, it.id, { note: e.target.value })} />
                      </td>
                      <td className="row-actions">
                        <button className="icon-btn" title="Wyżej" aria-label="Przesuń wyżej" disabled={ii === 0} onClick={() => setTraining(t.id, (x) => ({ ...x, items: move(x.items, ii, ii - 1) }))}>
                          ↑
                        </button>
                        <button className="icon-btn" title="Niżej" aria-label="Przesuń niżej" disabled={ii === t.items.length - 1} onClick={() => setTraining(t.id, (x) => ({ ...x, items: move(x.items, ii, ii + 1) }))}>
                          ↓
                        </button>
                        <button
                          className="icon-btn"
                          title="Dodaj wariant parzysty"
                          aria-label="Dodaj wariant tej grupy"
                          onClick={() =>
                            setTraining(t.id, (x) => ({
                              ...x,
                              items: [...x.items.slice(0, ii + 1), { ...it, id: uid(), exerciseId: "", variant: it.variant === 1 ? 2 : 1 }, ...x.items.slice(ii + 1)],
                            }))
                          }
                        >
                          ⇄
                        </button>
                        <button className="icon-btn danger" title="Usuń" aria-label="Usuń pozycję" onClick={() => setTraining(t.id, (x) => ({ ...x, items: x.items.filter((y) => y.id !== it.id) }))}>
                          ×
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <button
            className="btn ghost small add-row"
            onClick={() =>
              setTraining(t.id, (x) => ({
                ...x,
                items: [...x.items, { id: uid(), exerciseId: "", group: nextGroup(x.items), variant: 0, sets: 3, reps: "8-12", rir: "1-2", restSec: 90, note: "" }],
              }))
            }
          >
            + Ćwiczenie
          </button>
        </section>
      ))}

      <div className="actions">
        <button className="btn ghost" onClick={() => setDraft((d) => (d ? { ...d, trainings: [...d.trainings, { id: uid(), name: `Trening ${d.trainings.length + 1}`, note: "", items: [] }] } : d))}>
          + Trening
        </button>
      </div>

      <p className="muted small legend">
        <b>Kiedy:</b> „Co tydzień” to ćwiczenie na każdym treningu. Warianty nieparzysty i parzysty dają rotację A1/A2 z tygodnia na tydzień. Przycisk ⇄ dodaje drugi wariant tej samej grupy.
        Wpisanie nazwy spoza bazy dodaje nowe ćwiczenie.
      </p>

      {isTemplate && (
        <div className="danger-zone">
          <ConfirmButton
            label="Usuń szablon"
            confirmLabel="Tak, usuń szablon"
            onConfirm={() => s.removeProgram(draft.id).then(() => (s.toast("Usunięto szablon"), go({ page: "plany" })))}
          />
        </div>
      )}

      {assigning && <AssignFromTemplate template={draft} dirty={dirty} onClose={() => setAssigning(false)} />}
    </div>
  );
}

function move<T>(arr: T[], from: number, to: number): T[] {
  const a = [...arr];
  const [x] = a.splice(from, 1);
  a.splice(to, 0, x);
  return a;
}

function AssignFromTemplate({ template, dirty, onClose }: { template: Program; dirty: boolean; onClose: () => void }) {
  const s = useStore();
  const clients = s.clients.filter((c) => c.status === "active").sort((a, b) => a.name.localeCompare(b.name, "pl"));
  const [picked, setPicked] = useState<string[]>([]);
  const [start, setStart] = useState(todayISO());
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!picked.length) return;
    if (dirty) await s.saveProgram(template);
    for (const cid of picked) await s.saveProgram(assignTemplate(template, cid, start));
    s.toast(picked.length === 1 ? "Przypisano plan" : `Przypisano plan ${picked.length} klientom`);
    onClose();
  }
  return (
    <Modal title="Przypisz plan" onClose={onClose}>
      {clients.length ? (
        <form className="form" onSubmit={save}>
          <fieldset className="checklist">
            <legend className="field-label">Klienci</legend>
            {clients.map((c) => (
              <label key={c.id}>
                <input type="checkbox" checked={picked.includes(c.id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, c.id] : p.filter((x) => x !== c.id)))} />
                {c.name}
              </label>
            ))}
          </fieldset>
          <Field label="Data startu">
            <DateInput id="assign2-start" required value={start} onChange={setStart} />
          </Field>
          {dirty && <p className="muted small">Najpierw zapiszę niezapisane zmiany w szablonie.</p>}
          <div className="form-actions">
            <button type="button" className="btn ghost" onClick={onClose}>
              Anuluj
            </button>
            <button className="btn" disabled={!picked.length}>
              Przypisz
            </button>
          </div>
        </form>
      ) : (
        <Empty title="Brak aktywnych klientów">
          <a className="btn" href="#klienci" onClick={onClose}>
            Dodaj klienta
          </a>
        </Empty>
      )}
    </Modal>
  );
}

/** Pole tekstowe, które rośnie z treścią: jedna linijka ma wysokość zwykłego pola, kolejne linijki je powiększają. */
function AutoGrowTextarea({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + (el.offsetHeight - el.clientHeight)}px`;
  }, [value]);
  return <textarea ref={ref} id={id} rows={1} value={value} onChange={(e) => onChange(e.target.value)} />;
}
