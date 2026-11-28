import { useOrg } from "../org";
import { useEffect, useMemo, useState } from "react";
import { useStore } from "../data/store";
import { currentWeek, duplicateProgram, exerciseName, itemLabel, uid } from "../../shared/domain/plan";
import { defaultAvailability } from "../../shared/domain/calendar";
import type { Id, Program } from "../../shared/domain/types";
import { copyFromLibrary, loadLibrary, type LibraryPlan } from "../../shared/library";
import { go, href } from "../router";
import { ConfirmButton, Empty, Modal } from "../components/ui";
import { ImportExcel } from "./ImportExcel";
import { nameOf, usePeople } from "../names";

export function newTemplate(): Program {
  return {
    id: uid(),
    name: "Nowy plan",
    description: "",
    weeks: 8,
    kind: "template",
    clientId: null,
    startDate: null,
    sourceId: null,
    updatedAt: Date.now(),
    trainings: [{ id: uid(), name: "Trening 1", note: "", items: [] }],
  };
}

type Tab = "mine" | "library" | "fav";

/**
 * Plany: własne szablony, wspólna biblioteka MOVEYOU (szablony udostępnione przez trenerów)
 * i ulubione. Plany klientów poniżej.
 */
/** Plany: trener układa plany; administrator bez roli trenera ogląda plany klientów w „Klienci”. */
export function Programs() {
  const org = useOrg();
  if (!org.trainer)
    return (
      <div className="page">
        <header className="page-head">
          <div>
            <span className="eyebrow">Administrator</span>
            <h1>Plany</h1>
          </div>
        </header>
        <section className="card">
          <p style={{ margin: 0 }}>
            Plany treningowe układają trenerzy dla swoich podopiecznych. Plan, tydzień i zapisane treningi każdego klienta zobaczysz w{" "}
            <a href="#klienci">Klienci</a>. Bazę ćwiczeń studia zmienisz w <a href="#ustawienia-cwiczenia">Ustawienia → Biblioteka ćwiczeń</a>.
          </p>
        </section>
      </div>
    );
  return <TrainerPrograms />;
}

function TrainerPrograms() {
  const s = useStore();
  const named = usePeople();
  const [importing, setImporting] = useState(false);
  const [tab, setTab] = useState<Tab>("mine");
  const [library, setLibrary] = useState<LibraryPlan[] | null>(null);
  const [libError, setLibError] = useState("");
  const [preview, setPreview] = useState<LibraryPlan | null>(null);

  const av = s.settings.find((x) => x.id === "availability") ?? defaultAvailability();
  const favs = useMemo(() => new Set(av.favoritePlans ?? []), [av.favoritePlans]);
  const toggleFav = (id: Id) => {
    const next = favs.has(id) ? [...favs].filter((x) => x !== id) : [...favs, id];
    void s.saveAvailability({ ...av, favoritePlans: next }).then(() => s.toast(favs.has(id) ? "Usunięto z ulubionych" : "Dodano do ulubionych"));
  };

  useEffect(() => {
    let stop = false;
    loadLibrary()
      .then((x) => !stop && setLibrary(x))
      .catch((e: Error) => !stop && setLibError(e.message));
    return () => {
      stop = true;
    };
  }, [s.programs]);

  const templates = s.programs
    .filter((p) => p.kind === "template")
    .sort((a, b) => Number(favs.has(b.id)) - Number(favs.has(a.id)) || a.name.localeCompare(b.name, "pl"));
  const others = (library ?? []).filter((l) => !l.mine);
  // biblioteka: wszystkie udostępnione szablony, także Twoje (oznaczone „Twój”)
  const libAll = [...(library ?? [])].sort((a, b) => Number(a.mine) - Number(b.mine) || b.updatedAt - a.updatedAt);
  const favMine = templates.filter((p) => favs.has(p.id));
  const favLib = others.filter((l) => favs.has(l.program.id));
  const clientPlans = s.programs.filter((p) => p.kind === "client").sort((a, b) => (b.startDate ?? "").localeCompare(a.startDate ?? ""));
  const clientName = (id: string | null) => nameOf(named, id);

  async function create() {
    const p = newTemplate();
    await s.saveProgram(p);
    go({ page: "plan", id: p.id });
  }
  async function duplicate(p: Program) {
    const copy = duplicateProgram(p, `${p.name} (kopia)`);
    await s.saveProgram({ ...copy, shared: false });
    s.toast("Utworzono kopię");
    go({ page: "plan", id: copy.id });
  }
  async function remove(p: Program) {
    await s.removeProgram(p.id);
    if (favs.has(p.id)) await s.saveAvailability({ ...av, favoritePlans: [...favs].filter((x) => x !== p.id) });
    s.toast(p.kind === "template" ? `Usunięto szablon „${p.name}”` : `Usunięto plan klienta ${clientName(p.clientId)}`);
  }
  async function copyToMine(lp: LibraryPlan) {
    const { program, newExercises } = copyFromLibrary(lp, s.exercises);
    for (const e of newExercises) await s.saveExercise(e);
    await s.saveProgram(program);
    s.toast(newExercises.length ? `Skopiowano plan · dodano ${newExercises.length} ćwiczeń do bazy` : "Skopiowano plan do Twoich szablonów");
    setPreview(null);
    go({ page: "plan", id: program.id });
  }

  const ownCard = (p: Program) => {
    const assigned = s.programs.filter((x) => x.kind === "client" && x.sourceId === p.id).length;
    return (
      <article key={p.id} className="card plan-card">
        <div className="plan-top">
          <a className="plan-link" href={href({ page: "plan", id: p.id })}>
            <h3>{p.name}</h3>
          </a>
          <FavButton on={favs.has(p.id)} onClick={() => toggleFav(p.id)} />
        </div>
        <div className="plan-badges">
          {p.shared && <span className="pill accent">w bibliotece</span>}
          {p.libraryAuthor && <span className="pill ghost">z biblioteki · {p.libraryAuthor}</span>}
        </div>
        <p className="muted small plan-desc">{p.description || "Bez opisu"}</p>
        <PlanMeta p={p} extra={assigned} />
        <div className="actions">
          <a className="btn small" href={href({ page: "plan", id: p.id })}>
            Otwórz
          </a>
          <button className="btn ghost small" onClick={() => duplicate(p)}>
            Duplikuj
          </button>
          <span className="grow" />
          <ConfirmButton className="btn ghost danger small" label="Usuń" confirmLabel="Usuń" onConfirm={() => void remove(p)} />
        </div>
      </article>
    );
  };

  const libCard = (l: LibraryPlan) => (
    <article key={l.program.id} className="card plan-card">
      <div className="plan-top">
        <button className="plan-link as-button" onClick={() => setPreview(l)}>
          <h3>{l.program.name}</h3>
        </button>
        <FavButton on={favs.has(l.program.id)} onClick={() => toggleFav(l.program.id)} />
      </div>
      <div className="plan-badges">{l.mine ? <span className="pill accent">Twój · udostępniony</span> : <span className="pill ghost">autor: {l.author}</span>}</div>
      <p className="muted small plan-desc">{l.program.description || "Bez opisu"}</p>
      <PlanMeta p={l.program} />
      <div className="actions">
        {l.mine ? (
          <a className="btn small" href={href({ page: "plan", id: l.program.id })}>
            Otwórz
          </a>
        ) : (
          <button className="btn small" onClick={() => void copyToMine(l)}>
            Kopiuj do moich
          </button>
        )}
        <button className="btn ghost small" onClick={() => setPreview(l)}>
          Podgląd
        </button>
      </div>
    </article>
  );

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">
            {templates.length} szablonów{library ? ` · ${libAll.length} w bibliotece` : ""}
          </span>
          <h1>Plany</h1>
        </div>
        <div className="actions">
          <button className="btn ghost" onClick={() => setImporting(true)}>
            Importuj z Excela
          </button>
          <button className="btn" onClick={create}>
            Nowy szablon
          </button>
        </div>
      </header>
      {importing && <ImportExcel onClose={() => setImporting(false)} />}

      <div className="tabs" role="tablist" aria-label="Szablony">
        {(
          [
            ["mine", "Moje szablony", templates.length],
            ["library", "Biblioteka MOVEYOU", libAll.length],
            ["fav", "Ulubione", favMine.length + favLib.length],
          ] as const
        ).map(([v, l, n]) => (
          <button key={v} role="tab" aria-selected={tab === v} onClick={() => setTab(v)}>
            {l} <span className="num muted">{n}</span>
          </button>
        ))}
      </div>

      {tab === "mine" &&
        (templates.length ? (
          <div className="cards">{templates.map(ownCard)}</div>
        ) : (
          <Empty title="Brak szablonów">
            <button className="btn" onClick={create}>
              Utwórz pierwszy szablon
            </button>
          </Empty>
        ))}

      {tab === "library" && (
        <>
          <p className="muted small" style={{ margin: 0 }}>
            Szablony udostępnione przez trenerów MOVEYOU. „Kopiuj do moich” tworzy Twoją kopię (możesz ją zmieniać i przypisywać), a brakujące ćwiczenia trafiają do Twojej bazy. Swój szablon udostępnisz w edytorze planu: „Udostępnij w bibliotece MOVEYOU”.
          </p>
          {libError ? (
            <div className="notice error">Nie udało się wczytać biblioteki: {libError}</div>
          ) : !library ? (
            <p className="muted">Ładuję bibliotekę…</p>
          ) : libAll.length ? (
            <div className="cards">{libAll.map(libCard)}</div>
          ) : (
            <Empty title="Biblioteka jest pusta">Udostępnij swój szablon w edytorze planu albo poczekaj, aż zrobią to inni trenerzy.</Empty>
          )}
        </>
      )}

      {tab === "fav" &&
        (favMine.length + favLib.length ? (
          <div className="cards">
            {favMine.map(ownCard)}
            {favLib.map(libCard)}
          </div>
        ) : (
          <Empty title="Brak ulubionych">Dodaj szablon do ulubionych gwiazdką na karcie planu.</Empty>
        ))}

      <section>
        <h2 className="section-title">Plany klientów</h2>
        {clientPlans.length ? (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Klient</th>
                  <th>Plan</th>
                  <th>Start</th>
                  <th>Tydzień</th>
                  <th className="c-edit">
                    <span className="sr-only">Usuń</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {clientPlans.map((p) => (
                  <tr key={p.id} className="clickable" onClick={() => go({ page: "plan", id: p.id })}>
                    <td>
                      <a href={href({ page: "klient", id: p.clientId ?? "" })} onClick={(e) => e.stopPropagation()}>
                        {clientName(p.clientId)}
                      </a>
                    </td>
                    <td>
                      <a href={href({ page: "plan", id: p.id })} onClick={(e) => e.stopPropagation()}>
                        {p.name}
                      </a>
                    </td>
                    <td className="num">{p.startDate ?? "–"}</td>
                    <td className="num">{currentWeek(p) === 0 ? "nie zaczął" : `${currentWeek(p)}/${p.weeks}`}</td>
                    <td className="c-del" onClick={(e) => e.stopPropagation()}>
                      <ConfirmButton className="btn ghost danger small" label="Usuń" confirmLabel="Usuń plan" onConfirm={() => void remove(p)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">Plan klienta powstaje po przypisaniu szablonu w widoku klienta.</p>
        )}
        {clientPlans.length > 0 && <p className="muted small">Usunięcie planu klienta nie usuwa jego zapisanych treningów.</p>}
      </section>

      {preview && (
        <Modal title={preview.program.name} onClose={() => setPreview(null)} wide>
          <p className="muted small" style={{ margin: 0 }}>
            Autor: {preview.author} · {preview.program.weeks} tyg. · {preview.program.trainings.length} treningi
          </p>
          {preview.program.description && <p style={{ margin: 0 }}>{preview.program.description}</p>}
          {preview.program.trainings.map((t) => (
            <section key={t.id} className="lib-training">
              <h3>{t.name}</h3>
              <ul className="rows">
                {t.items.map((i) => (
                  <li key={i.id} className="row-link static">
                    <span>
                      <b className="lbl-inline">{itemLabel(i)}</b> {exerciseName(preview.exercises.length ? preview.exercises : s.exercises, i.exerciseId)}
                    </span>
                    <span className="row-meta num">
                      {i.sets} × {i.reps} · RIR {i.rir}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <div className="form-actions">
            <button className="btn ghost" onClick={() => setPreview(null)}>
              Zamknij
            </button>
            {!preview.mine && (
              <button className="btn" onClick={() => void copyToMine(preview)}>
                Kopiuj do moich
              </button>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}

function PlanMeta({ p, extra }: { p: Program; extra?: number }) {
  const items = p.trainings.reduce((n, t) => n + t.items.length, 0);
  return (
    <div className="plan-meta num">
      <span>
        <b>{p.weeks}</b> tyg.
      </span>
      <span>
        <b>{p.trainings.length}</b> trening{p.trainings.length === 1 ? "" : "i"}
      </span>
      <span>
        <b>{items}</b> pozycji
      </span>
      {extra !== undefined && (
        <span>
          <b>{extra}</b> klientów
        </span>
      )}
    </div>
  );
}

function FavButton({ on, onClick }: { on: boolean; onClick: () => void }) {
  return (
    <button className={`fav-btn ${on ? "on" : ""}`} aria-pressed={on} aria-label={on ? "Usuń z ulubionych" : "Dodaj do ulubionych"} title={on ? "W ulubionych" : "Dodaj do ulubionych"} onClick={onClick}>
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <path d="M12 3.5l2.6 5.3 5.9.9-4.25 4.1 1 5.8L12 16.9l-5.25 2.7 1-5.8L3.5 9.7l5.9-.9z" fill={on ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
    </button>
  );
}
