import { useMemo, useState } from "react";
import { useStore } from "../data/store";
import { uid } from "../../shared/domain/plan";
import type { Exercise } from "../../shared/domain/types";
import { ConfirmButton, Empty, Field, Modal } from "../components/ui";
import { ChoiceField } from "../components/Choice";
import { canonical, exerciseVocab } from "../../shared/domain/catalog";
import { seedExercises } from "../../shared/domain/seed";
import { supabase } from "../../shared/supabase";
import { useOrg } from "../org";
import { ClipPlayer } from "../../shared/ClipPlayer";
import { clipError, removeClip, uploadClip } from "../../shared/clips";

const blank = (): Exercise => ({ id: uid(), name: "", aliases: [], muscles: [], pattern: "", equipment: "", unilateral: false, videoUrl: "", cues: "" });

/**
 * Ćwiczenia. Trener: baza studia (tylko odczyt, zmienia właściciel) + własne ćwiczenia.
 * Właściciel (scope „studio”): baza ćwiczeń studia – dodawanie, edycja, połączenie duplikatów trenerów.
 */
export function Exercises({ admin = false }: { admin?: boolean }) {
  const s = useStore();
  const org = useOrg();
  // samodzielny trener: bez podziału na bazę studia i własne (wszystko jest jego); trener widzi podział, gdy jest baza studia
  const split = admin ? !org.solo : s.exercises.some((e) => e.studio);
  const [q, setQ] = useState("");
  const [muscle, setMuscle] = useState("");
  const [source, setSource] = useState<"" | "studio" | "own">("");
  const [edit, setEdit] = useState<Exercise | null>(null);
  const pool = s.exercises;
  const hasStudio = split && s.exercises.some((e) => e.studio);
  /** Nowe ćwiczenie administratora bez roli trenera trafia do bazy studia (nie ma „własnych”). */
  const newStudio = admin && !org.trainer;

  const usage = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of s.programs) for (const t of p.trainings) for (const i of t.items) m.set(i.exerciseId, (m.get(i.exerciseId) ?? 0) + 1);
    return m;
  }, [s.programs]);

  const muscles = useMemo(() => [...new Set(pool.flatMap((e) => e.muscles))].filter(Boolean).sort((a, b) => a.localeCompare(b, "pl")), [pool]);
  const query = q.trim().toLowerCase();
  const list = pool
    .filter((e) => !source || (source === "studio") === !!e.studio)
    .filter((e) => (!muscle || e.muscles.includes(muscle)) && (!query || [e.name, ...e.aliases, e.equipment, e.pattern].some((x) => x.toLowerCase().includes(query))))
    .sort((a, b) => a.name.localeCompare(b.name, "pl"));

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">
            {hasStudio ? `${pool.filter((e) => e.studio).length} z bazy studia · ${pool.filter((e) => !e.studio).length} własnych` : `${pool.length} ćwiczeń`}
          </span>
          <h1>Biblioteka ćwiczeń</h1>
        </div>
        <div className="actions">
          <button className="btn" onClick={() => setEdit({ ...blank(), ...(newStudio ? { studio: true } : {}) })}>
            {newStudio ? "Dodaj do bazy studia" : "Dodaj ćwiczenie"}
          </button>
        </div>
      </header>
      {admin && split && <StudioBaseCard empty={!s.exercises.some((e) => e.studio)} />}
      {hasStudio && (
        <p className="muted small" style={{ margin: 0 }}>
          {admin
            ? "Ćwiczenia z bazy studia (oznaczone „studio”) widzą wszyscy trenerzy i ich podopieczni – zmieniasz je tutaj. Ćwiczenia dodane bez zaznaczenia „baza studia” są tylko Twoje."
            : "Ćwiczenia z bazy studia (oznaczone „studio”) są wspólne dla wszystkich trenerów – zmienia je właściciel studia. Własne ćwiczenia widzisz tylko Ty i Twoi podopieczni."}{" "}
          Ćwiczenie dodasz też bezpośrednio podczas układania planu.
        </p>
      )}

      <div className="toolbar">
        <input id="ex-search" className="search" placeholder="Szukaj po nazwie, sprzęcie, wzorcu ruchu" value={q} onChange={(e) => setQ(e.target.value)} />
        {hasStudio && (
          <select id="ex-source" value={source} onChange={(e) => setSource(e.target.value as "" | "studio" | "own")} aria-label="Źródło">
            <option value="">Baza studia i własne</option>
            <option value="studio">Baza studia</option>
            <option value="own">Własne</option>
          </select>
        )}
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
                    {e.studio && hasStudio && <span className="pill tiny">studio</span>}
                    {e.unilateral && <span className="pill ghost tiny">jednostronne</span>}
                    {e.aliases.length > 0 && <div className="muted small">{e.aliases.join(", ")}</div>}
                  </td>
                  <td className="small">{e.muscles.join(", ") || <span className="muted">–</span>}</td>
                  <td className="small">{e.equipment || <span className="muted">–</span>}</td>
                  <td>
                    {e.clipUrl && <span className="pill accent tiny" title="Film ruchu w aplikacji">ruch</span>}
                    {e.videoUrl.startsWith("https://") ? (
                      <a href={e.videoUrl} target="_blank" rel="noopener" onClick={(ev) => ev.stopPropagation()}>
                        Film ↗
                      </a>
                    ) : (
                      !e.clipUrl && <span className="muted">–</span>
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

      {edit &&
        (edit.studio && !admin ? (
          <ExerciseView exercise={edit} onClose={() => setEdit(null)} />
        ) : (
          <ExerciseForm exercise={edit} isNew={!s.exercises.some((x) => x.id === edit.id)} used={usage.get(edit.id) ?? 0} studioChoice={admin && split && org.trainer} onClose={() => setEdit(null)} />
        ))}
    </div>
  );
}

/** Baza studia: utworzenie z ćwiczeń startowych MOVEYOU i połączenie duplikatów trenerów (ta sama nazwa). */
function StudioBaseCard({ empty }: { empty: boolean }) {
  const s = useStore();
  const [busy, setBusy] = useState(false);
  const sb = supabase();
  if (!sb) return null;
  const run = async () => {
    setBusy(true);
    try {
      const { data, error } = await sb.rpc("studio_build_exercise_base", { p_seed: seedExercises.map(({ studio: _s, ...e }) => e) });
      if (error) throw new Error(error.message);
      const r = data as { studio: number; merged: number; updated: number };
      s.toast(`Baza studia: ${r.studio} ćwiczeń · połączono ${r.merged} duplikatów trenerów (${r.updated} planów i treningów)`);
      setTimeout(() => location.reload(), 1200);
    } catch (e) {
      s.toast((e as Error).message, "error");
      setBusy(false);
    }
  };
  return (
    <section className="card">
      <h2>{empty ? "Utwórz bazę studia" : "Połącz duplikaty trenerów"}</h2>
      <p className="muted small" style={{ margin: 0 }}>
        {empty
          ? `Baza studia powstanie z ${seedExercises.length} ćwiczeń startowych MOVEYOU. `
          : "Uruchom po dodaniu ćwiczeń do bazy studia albo nowego trenera. "}
        Ćwiczenia trenerów o tej samej nazwie co ćwiczenie studia zostaną zastąpione ćwiczeniem studia w ich planach i treningach (kopie zostaną usunięte, a baza zachowa kopię zapasową). Własne ćwiczenia o innych nazwach zostają bez zmian.
      </p>
      <div className="form-actions">
        <button className="btn" disabled={busy} onClick={() => void run()}>
          {busy ? "Łączę…" : empty ? "Utwórz bazę studia" : "Połącz duplikaty"}
        </button>
      </div>
    </section>
  );
}

/** Ćwiczenie z bazy studia u trenera: podgląd (zmienia właściciel studia). */
function ExerciseView({ exercise: e, onClose }: { exercise: Exercise; onClose: () => void }) {
  return (
    <Modal title={e.name} onClose={onClose}>
      <dl className="kv">
        {e.aliases.length > 0 && (<><dt>Inne nazwy</dt><dd>{e.aliases.join(", ")}</dd></>)}
        <dt>Partie</dt>
        <dd>{e.muscles.join(", ") || "–"}</dd>
        <dt>Sprzęt</dt>
        <dd>{e.equipment || "–"}</dd>
        <dt>Wzorzec</dt>
        <dd>{e.pattern || "–"}</dd>
        {e.videoUrl.startsWith("https://") && (<><dt>Film</dt><dd><a href={e.videoUrl} target="_blank" rel="noopener">Otwórz ↗</a></dd></>)}
        {e.clipUrl && (<><dt>Ruch</dt><dd><ClipPlayer url={e.clipUrl} label={`Ruch: ${e.name}`} className="clip-panel" /></dd></>)}
        {e.cues && (<><dt>Wskazówki</dt><dd>{e.cues}</dd></>)}
      </dl>
      <p className="muted small">Ćwiczenie z bazy studia – zmienia je właściciel studia. Potrzebujesz innej wersji? Dodaj własne ćwiczenie.</p>
      <div className="form-actions">
        <button type="button" className="btn" onClick={onClose}>
          Zamknij
        </button>
      </div>
    </Modal>
  );
}

function ExerciseForm({ exercise, isNew, used, onClose, studioChoice = false }: { exercise: Exercise; isNew: boolean; used: number; onClose: () => void; studioChoice?: boolean }) {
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
    // podmieniony albo usunięty film: stary plik nie jest już potrzebny
    if (exercise.clipUrl && exercise.clipUrl !== e.clipUrl) void removeClip(exercise.clipUrl);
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
        <Field group label="Film ruchu w aplikacji" hint="Krótka pętla bez dźwięku: MP4, najlepiej 5 s i 720p (do 30 MB). Klient widzi ją przy ćwiczeniu podczas treningu.">
          <ClipField exerciseId={e.id} studio={!!e.studio} url={e.clipUrl} onChange={(url) => set("clipUrl", url)} />
        </Field>
        <Field label="Film z techniką (link)" hint={badUrl ? "Link musi zaczynać się od https://" : "Opcjonalnie: dłuższe omówienie, np. YouTube"}>
          <input id="exf-video" type="url" value={e.videoUrl} placeholder="https://" onChange={(x) => set("videoUrl", x.target.value)} />
        </Field>
        {studioChoice && isNew && (
          <label className="check">
            <input id="exf-studio" type="checkbox" checked={!!e.studio} onChange={(x) => set("studio", x.target.checked)} />
            Baza studia (widzą wszyscy trenerzy)
          </label>
        )}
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

/** Film ruchu ćwiczenia: podgląd, wgranie (z kontrolą formatu, rozmiaru i długości), zmiana albo usunięcie. */
function ClipField({ exerciseId, studio, url, onChange }: { exerciseId: string; studio: boolean; url?: string; onChange: (url: string | undefined) => void }) {
  const s = useStore();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setErr("");
    const bad = await clipError(file);
    if (bad) return setErr(bad);
    setBusy(true);
    try {
      onChange(await uploadClip(file, exerciseId, studio));
      s.toast("Film wgrany – zapisz ćwiczenie");
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="clip-field">
      {url ? <ClipPlayer key={url} url={url} label="Podgląd filmu" className="clip-panel" /> : <div className="clip-empty muted small">Brak filmu</div>}
      <div className="clip-actions">
        <label className={`btn ghost small ${busy ? "disabled" : ""}`}>
          {busy ? "Wysyłam…" : url ? "Zmień film" : "Wgraj film"}
          <input id="exf-clip" type="file" accept="video/mp4,video/webm,video/quicktime" hidden disabled={busy} onChange={(x) => void pick(x.target.files?.[0]).then(() => (x.target.value = ""))} />
        </label>
        {url && !busy && (
          <button type="button" className="btn ghost small" onClick={() => onChange(undefined)}>
            Usuń film
          </button>
        )}
      </div>
      {err && <p className="error-text">{err}</p>}
    </div>
  );
}
