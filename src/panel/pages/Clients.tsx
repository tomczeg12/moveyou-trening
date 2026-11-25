import { useState } from "react";
import { useStore } from "../data/store";
import { activeProgram, compliance, currentWeek, fmtDate, logsFor, uid } from "../../shared/domain/plan";
import type { Client, ClientStatus } from "../../shared/domain/types";
import { go, href } from "../router";
import { Empty, Field, Modal } from "../components/ui";
import { usePackages } from "../components/Packages";
import { openAddClient } from "./AddClient";
import { useDevice } from "../../shared/device";
import { clientRemaining, currentPackage } from "../../shared/domain/packages";

const STATUS: { v: ClientStatus; label: string }[] = [
  { v: "active", label: "Aktywni" },
  { v: "paused", label: "Pauza" },
  { v: "archived", label: "Archiwum" },
];

export const statusLabel = (s: ClientStatus) => (s === "active" ? "Aktywny" : s === "paused" ? "Pauza" : "Archiwum");

export function Clients() {
  const s = useStore();
  const [tab, setTab] = useState<ClientStatus>("active");
  const { usage } = usePackages();
  const { layout } = useDevice();
  const [q, setQ] = useState("");
  const list = s.clients
    .filter((c) => c.status === tab && c.name.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name, "pl"));

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">{s.clients.filter((c) => c.status === "active").length} aktywnych</span>
          <h1>Klienci</h1>
        </div>
        <div className="actions">
          <button className="btn hide-phone" onClick={() => openAddClient()}>
            Dodaj podopiecznego
          </button>
        </div>
      </header>

      <div className="toolbar">
        <div className="tabs" role="tablist">
          {STATUS.map((x) => (
            <button key={x.v} role="tab" aria-selected={tab === x.v} onClick={() => setTab(x.v)}>
              {x.label} <span className="num muted">{s.clients.filter((c) => c.status === x.v).length}</span>
            </button>
          ))}
        </div>
        <input id="client-search" className="search" placeholder="Szukaj klienta" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {list.length && layout === "phone" ? (
        <ul className="client-cards">
          {list.map((c) => {
            const p = activeProgram(s.programs, c.id);
            const logs = logsFor(s.logs, c.id);
            const comp = p ? compliance(p, logs) : null;
            const pending = logs.filter((l) => !l.reviewed && l.endedAt).length;
            const left = currentPackage(usage, c.id) ? clientRemaining(usage, c.id) : null;
            return (
              <li key={c.id}>
                <a href={href({ page: "klient", id: c.id })}>
                  <div className="cc-top">
                    <b>{c.name}</b>
                    {pending > 0 && <span className="pill accent">{pending} do przejrzenia</span>}
                  </div>
                  <div className="cc-meta muted small">
                    <span>{p ? `${p.name} · ${currentWeek(p) === 0 ? "start " + p.startDate : `tydz. ${currentWeek(p)}/${p.weeks}`}` : "brak planu"}</span>
                    <span>{logs[0] ? `ostatnio ${fmtDate(logs[0].startedAt)}` : "bez treningów"}</span>
                    {left !== null && <span className={left <= 2 ? "warn-text" : ""}>pakiet: zostało {left}</span>}
                  </div>
                  {comp !== null && <Meter value={comp} />}
                </a>
              </li>
            );
          })}
        </ul>
      ) : list.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Klient</th>
                <th>Plan</th>
                <th>Tydzień</th>
                <th>Ostatni trening</th>
                <th>Wykonanie</th>
                <th>Pakiet</th>
                <th>Do przejrzenia</th>
              </tr>
            </thead>
            <tbody>
              {list.map((c) => {
                const p = activeProgram(s.programs, c.id);
                const logs = logsFor(s.logs, c.id);
                const comp = p ? compliance(p, logs) : null;
                const pending = logs.filter((l) => !l.reviewed && l.endedAt).length;
                return (
                  <tr key={c.id} className="clickable" onClick={() => go({ page: "klient", id: c.id })}>
                    <td>
                      <a href={href({ page: "klient", id: c.id })} onClick={(e) => e.stopPropagation()}>
                        <b>{c.name}</b>
                      </a>
                      {c.goal && <div className="muted small">{c.goal}</div>}
                    </td>
                    <td>{p ? p.name : <span className="muted">brak planu</span>}</td>
                    <td className="num">{p ? (currentWeek(p) === 0 ? "start " + p.startDate : `${currentWeek(p)}/${p.weeks}`) : "–"}</td>
                    <td className="num">{logs[0] ? fmtDate(logs[0].startedAt) : <span className="muted">–</span>}</td>
                    <td>{comp === null ? <span className="muted">–</span> : <Meter value={comp} />}</td>
                    <td className="num">
                      {currentPackage(usage, c.id) ? (
                        <span className={clientRemaining(usage, c.id) <= 2 ? "warn-text" : ""}>zostało {clientRemaining(usage, c.id)}</span>
                      ) : (
                        <span className="muted">–</span>
                      )}
                    </td>
                    <td className="num">{pending ? <span className="pill accent">{pending}</span> : <span className="muted">0</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <Empty title={tab === "active" ? "Brak aktywnych klientów" : "Pusto"}>
          {tab === "active" && (
            <button className="btn" onClick={() => openAddClient()}>
              Dodaj pierwszego klienta
            </button>
          )}
        </Empty>
      )}

    </div>
  );
}

export function Meter({ value }: { value: number }) {
  const pct = Math.round(value * 100);
  return (
    <span className={`meter ${pct < 60 ? "low" : ""}`} title={`${pct}% zaplanowanych treningów`}>
      <i style={{ width: `${pct}%` }} />
      <b className="num">{pct}%</b>
    </span>
  );
}

export function ClientForm({ client, onClose }: { client?: Client; onClose: () => void }) {
  const s = useStore();
  const [c, setC] = useState<Client>(
    client ?? { id: uid(), name: "", email: "", phone: "", goal: "", injuries: "", notes: "", status: "active", createdAt: Date.now() },
  );
  const set = <K extends keyof Client>(k: K, v: Client[K]) => setC((x) => ({ ...x, [k]: v }));
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!c.name.trim()) return;
    await s.saveClient({ ...c, name: c.name.trim() });
    s.toast(client ? "Zapisano zmiany" : `Dodano klienta ${c.name.trim()}`);
    onClose();
    if (!client) go({ page: "klient", id: c.id });
  }
  return (
    <Modal title={client ? "Edytuj klienta" : "Nowy klient"} onClose={onClose}>
      <form className="form" onSubmit={save}>
        <Field label="Imię i nazwisko">
          <input id="client-name" required autoFocus value={c.name} onChange={(e) => set("name", e.target.value)} />
        </Field>
        <div className="grid2">
          <Field label="E-mail" hint="Do zaproszenia do aplikacji">
            <input id="client-email" type="email" value={c.email} onChange={(e) => set("email", e.target.value)} />
          </Field>
          <Field label="Telefon">
            <input id="client-phone" type="tel" value={c.phone} onChange={(e) => set("phone", e.target.value)} />
          </Field>
        </div>
        <Field label="Cel">
          <input id="client-goal" value={c.goal} placeholder="np. siła i sylwetka, 2 treningi w tygodniu" onChange={(e) => set("goal", e.target.value)} />
        </Field>
        <Field label="Kontuzje i ograniczenia" hint="Dane o zdrowiu: widoczne tylko dla trenera">
          <textarea id="client-injuries" rows={2} value={c.injuries} onChange={(e) => set("injuries", e.target.value)} />
        </Field>
        <Field label="Notatki trenera" hint="Niewidoczne dla klienta">
          <textarea id="client-notes" rows={3} value={c.notes} onChange={(e) => set("notes", e.target.value)} />
        </Field>
        {client && (
          <Field label="Status">
            <select id="client-status" value={c.status} onChange={(e) => set("status", e.target.value as ClientStatus)}>
              {STATUS.map((x) => (
                <option key={x.v} value={x.v}>
                  {statusLabel(x.v)}
                </option>
              ))}
            </select>
          </Field>
        )}
        <div className="form-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            Anuluj
          </button>
          <button className="btn">{client ? "Zapisz" : "Dodaj klienta"}</button>
        </div>
      </form>
    </Modal>
  );
}
