import { useStore } from "../data/store";
import { currentWeek, duplicateProgram, uid } from "../../shared/domain/plan";
import type { Program } from "../../shared/domain/types";
import { go, href } from "../router";
import { Empty } from "../components/ui";
import { useState } from "react";
import { ImportExcel } from "./ImportExcel";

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

export function Programs() {
  const s = useStore();
  const [importing, setImporting] = useState(false);
  const templates = s.programs.filter((p) => p.kind === "template").sort((a, b) => a.name.localeCompare(b.name, "pl"));
  const clientPlans = s.programs
    .filter((p) => p.kind === "client")
    .sort((a, b) => (b.startDate ?? "").localeCompare(a.startDate ?? ""));
  const clientName = (id: string | null) => s.clients.find((c) => c.id === id)?.name ?? "Klient";

  async function create() {
    const p = newTemplate();
    await s.saveProgram(p);
    go({ page: "plan", id: p.id });
  }
  async function duplicate(p: Program) {
    const copy = duplicateProgram(p, `${p.name} (kopia)`);
    await s.saveProgram(copy);
    s.toast("Utworzono kopię");
    go({ page: "plan", id: copy.id });
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">{templates.length} szablonów</span>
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

      <section>
        <h2 className="section-title">Szablony</h2>
        {templates.length ? (
          <div className="cards">
            {templates.map((p) => {
              const assigned = s.programs.filter((x) => x.kind === "client" && x.sourceId === p.id).length;
              const items = p.trainings.reduce((n, t) => n + t.items.length, 0);
              return (
                <article key={p.id} className="card plan-card">
                  <a className="plan-link" href={href({ page: "plan", id: p.id })}>
                    <h3>{p.name}</h3>
                    <p className="muted small">{p.description || "Bez opisu"}</p>
                  </a>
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
                    <span>
                      <b>{assigned}</b> klientów
                    </span>
                  </div>
                  <div className="actions">
                    <a className="btn small" href={href({ page: "plan", id: p.id })}>
                      Otwórz
                    </a>
                    <button className="btn ghost small" onClick={() => duplicate(p)}>
                      Duplikuj
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <Empty title="Brak szablonów">
            <button className="btn" onClick={create}>
              Utwórz pierwszy szablon
            </button>
          </Empty>
        )}
      </section>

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
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">Plan klienta powstaje po przypisaniu szablonu w widoku klienta.</p>
        )}
      </section>
    </div>
  );
}
