import { useMemo, useState } from "react";
import { useStore } from "../data/store";
import { uid } from "../../shared/domain/plan";
import type { Exercise } from "../../shared/domain/types";
import { ConfirmButton, Empty, Field, Modal } from "../components/ui";
import { ChoiceField } from "../components/Choice";
import { canonical, exerciseVocab } from "../../shared/domain/catalog";

const blank = (): Exercise => ({ id: uid(), name: "", aliases: [], muscles: [], pattern: "", equipment: "", unilateral: false, videoUrl: "", cues: "" });

export function Exercises() {
  const s = useStore();
  const [q, setQ] = useState("");
  const [muscle, setMuscle] = useState("");
  const [edit, setEdit] = useState<Exercise | null>(null);

  const usage = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of s.programs) for (const t of p.trainings) for (const i of t.items) m.set(i.exerciseId, (m.get(i.exerciseId) ?? 0) + 1);
    return m;
  }, [s.programs]);

  const muscles = useMemo(() => [...new Set(s.exercises.flatMap((e) => e.muscles))].filter(Boolean).sort((a, b) => a.localeCompare(b, "pl")), [s.exercises]);
  const query = q.trim().toLowerCase();
  const list = s.exercises
    .filter((e) => (!muscle || e.muscles.includes(muscle)) && (!query || [e.name, ...e.aliases, e.equipment, e.pattern].some((x) => x.toLowerCase().includes(query))))
    .sort((a, b) => a.name.localeCompare(b.name, "pl"));

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">{s.exercises.length} ćwiczeń</span>
          <h1>Ćwiczenia</h1>
        </div>
        <div className="actions">
          <button className="btn" onClick={() => setEdit(blank())}>
            Dodaj ćwiczenie
          </button>
        </div>
      </header>

      <div className="toolbar">
        <input id="ex-search" className="search" placeholder="Szukaj po nazwie, sprzęcie, wzorcu ruchu" value={q} onChange={(e) => setQ(e.target.value)} />
        <select id="ex-muscle" value={muscle} onChange={(e) => setMuscle(e.target.value)} aria-label="Partia mięśniowa">
          <option value="">Wszystkie partie</option>
          {muscles.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </div>

      {list.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Ćwiczenie</th>
                <th>Partie</th>
                <th>Sprzęt</th>
                <th>Film</th>
                <th>W planach</th>
              </tr>
            </thead>
            <tbody>
              {list.map((e) => (
                <tr key={e.id} className="clickable" onClick={() => setEdit(e)}>
                  <td>
                    <b>{e.name}</b>
                    {e.unilateral && <span className="pill ghost tiny">jednostronne</span>}
                    {e.aliases.length > 0 && <div className="muted small">{e.aliases.join(", ")}</div>}
                  </td>
                  <td className="small">{e.muscles.join(", ") || <span className="muted">–</span>}</td>
                  <td className="small">{e.equipment || <span className="muted">–</span>}</td>
                  <td>
                    {e.videoUrl.startsWith("https://") ? (
                      <a href={e.videoUrl} target="_blank" rel="noopener" onClick={(ev) => ev.stopPropagation()}>
                        Film ↗
                      </a>
                    ) : (
                      <span className="muted">–</span>
                    )}
                  </td>
                  <td className="num">{usage.get(e.id) ?? 0}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty title="Nic nie pasuje">Zmień wyszukiwanie albo dodaj nowe ćwiczenie.</Empty>
      )}

      {edit && <ExerciseForm exercise={edit} isNew={!s.exercises.some((x) => x.id === edit.id)} used={usage.get(edit.id) ?? 0} onClose={() => setEdit(null)} />}
    </div>
  );
}

function ExerciseForm({ exercise, isNew, used, onClose }: { exercise: Exercise; isNew: boolean; used: number; onClose: () => void }) {
  const s = useStore();
  const [e, setE] = useState(exercise);
  const [aliases, setAliases] = useState(exercise.aliases.join(", "));
  const vocab = useMemo(() => exerciseVocab(s.exercises), [s.exercises]);
  const set = <K extends keyof Exercise>(k: K, v: Exercise[K]) => setE((x) => ({ ...x, [k]: v }));
  const split = (v: string) =>
    v
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
  const badUrl = e.videoUrl.trim() !== "" && !e.videoUrl.trim().startsWith("https://");

  async function save(ev: React.FormEvent) {
    ev.preventDefault();
    if (!e.name.trim() || badUrl) return;
    await s.saveExercise({
      ...e,
      name: e.name.trim(),
      aliases: split(aliases),
      muscles: e.muscles.map(canonical),
      equipment: canonical(e.equipment),
      pattern: canonical(e.pattern),
      videoUrl: e.videoUrl.trim(),
    });
    s.toast(isNew ? "Dodano ćwiczenie" : "Zapisano ćwiczenie");
    onClose();
  }

  return (
    <Modal title={isNew ? "Nowe ćwiczenie" : "Edytuj ćwiczenie"} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <Field label="Nazwa">
          <input id="exf-name" required autoFocus value={e.name} onChange={(x) => set("name", x.target.value)} />
        </Field>
        <Field label="Inne nazwy" hint="Po przecinku, np. RDL, romanian deadlift">
          <input id="exf-aliases" value={aliases} onChange={(x) => setAliases(x.target.value)} />
        </Field>
        <Field group label="Partie mięśniowe" hint="Wybierz z listy (najpierw główną) albo dodaj nową">
          <ChoiceField id="exf-muscles" label="Partie mięśniowe" multiple options={vocab.muscles} value={e.muscles} onChange={(v) => set("muscles", v)} noun="partię" placeholder="Szukaj partii, np. pośladki" />
        </Field>
        <div className="grid2">
          <Field group label="Sprzęt">
            <ChoiceField id="exf-equipment" label="Sprzęt" options={vocab.equipment} value={e.equipment ? [e.equipment] : []} onChange={(v) => set("equipment", v[0] ?? "")} noun="sprzęt" placeholder="Wybierz sprzęt" />
          </Field>
          <Field group label="Wzorzec ruchu">
            <ChoiceField id="exf-pattern" label="Wzorzec ruchu" options={vocab.patterns} value={e.pattern ? [e.pattern] : []} onChange={(v) => set("pattern", v[0] ?? "")} noun="wzorzec" placeholder="np. zawias biodrowy" />
          </Field>
        </div>
        <label className="check">
          <input id="exf-uni" type="checkbox" checked={e.unilateral} onChange={(x) => set("unilateral", x.target.checked)} />
          Jednostronne (zapis na rękę lub nogę)
        </label>
        <Field label="Film z techniką" hint={badUrl ? "Link musi zaczynać się od https://" : "Link do YouTube albo nagrania studia"}>
          <input id="exf-video" type="url" value={e.videoUrl} placeholder="https://" onChange={(x) => set("videoUrl", x.target.value)} />
        </Field>
        <Field label="Wskazówki techniczne" hint="2–3 krótkie punkty widoczne dla klienta">
          <textarea id="exf-cues" rows={3} value={e.cues} onChange={(x) => set("cues", x.target.value)} />
        </Field>
        <div className="form-actions">
          {!isNew &&
            (used ? (
              <span className="muted small grow">Używane w {used} pozycjach planów, nie można usunąć.</span>
            ) : (
              <span className="grow">
                <ConfirmButton
                  label="Usuń"
                  confirmLabel="Tak, usuń"
                  onConfirm={() => s.removeExercise(e.id).then(() => (s.toast("Usunięto ćwiczenie"), onClose()))}
                />
              </span>
            ))}
          <button type="button" className="btn ghost" onClick={onClose}>
            Anuluj
          </button>
          <button className="btn">{isNew ? "Dodaj" : "Zapisz"}</button>
        </div>
      </form>
    </Modal>
  );
}
