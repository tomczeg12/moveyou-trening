import { useEffect, useState } from "react";
import { useStore } from "../data/store";
import { activeProgram, compliance, currentWeek, DAY, fmtDate, logsFor, parseDate, uid } from "../../shared/domain/plan";
import { useOrg } from "../org";
import { loadStudioClients, type StudioClientRow } from "../../shared/studio";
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

/** Wiersz wspólnej listy: klient zalogowanego trenera (pełne dane) albo innego trenera (podgląd administratora). */
interface Row {
  id: string;
  name: string;
  goal: string;
  status: ClientStatus;
  trainerId: string;
  /** Nazwa trenera z bazy (także osoby, która nie ma już roli trenera). */
  trainerLabel?: string;
  own: boolean;
  plan: string | null;
  week: string;
  lastLog: number | null;
  compliance: number | null;
  left: number | null;
  toReview: number;
}

/**
 * Klienci. Trener: swoi podopieczni. Administrator: wszyscy klienci studia (swoi + innych trenerów, tylko podgląd),
 * z kolumną i filtrem trenera, gdy w studiu jest kilku trenerów. Dostęp do cudzych danych daje baza (studio_clients).
 */
export function Clients() {
  const s = useStore();
  const org = useOrg();
  const [tab, setTab] = useState<ClientStatus>("active");
  const { usage } = usePackages();
  const { layout } = useDevice();
  const [q, setQ] = useState("");
  const [trainer, setTrainer] = useState("");
  const [sort, setSort] = useState<"name" | "last" | "trainer">("name");
  const [studio, setStudio] = useState<StudioClientRow[]>([]);
  useEffect(() => {
    if (!org.admin) return;
    loadStudioClients()
      .then(setStudio)
      .catch(() => undefined);
  }, [org.admin, s.clients.length]);

  const me = org.me ?? "";
  const ownRows: Row[] = s.clients.map((c) => {
    const p = activeProgram(s.programs, c.id);
    const logs = logsFor(s.logs, c.id);
    return {
      id: c.id,
      name: c.name,
      goal: c.goal,
      status: c.status,
      trainerId: me,
      own: true,
      plan: p?.name ?? null,
      week: p ? (currentWeek(p) === 0 ? "start " + p.startDate : `${currentWeek(p)}/${p.weeks}`) : "–",
      lastLog: logs[0]?.startedAt ?? null,
      compliance: p ? compliance(p, logs) : null,
      left: currentPackage(usage, c.id) ? clientRemaining(usage, c.id) : null,
      toReview: logs.filter((l) => !l.reviewed && l.endedAt).length,
    };
  });
  const own = new Set(ownRows.map((r) => r.id));
  const otherRows: Row[] = studio
    .filter((c) => !own.has(c.id))
    .map((c) => {
      const wk = c.plan?.startDate ? Math.floor((Date.now() - parseDate(c.plan.startDate)) / (7 * DAY)) + 1 : 0;
      return {
        id: c.id,
        name: c.name,
        goal: c.goal ?? "",
        status: (c.status as ClientStatus) ?? "active",
        trainerId: c.trainerId,
        trainerLabel: c.trainerName ?? undefined,
        own: false,
        plan: c.plan?.name ?? null,
        week: c.plan ? (wk <= 0 ? "start " + c.plan.startDate : `${Math.min(wk, c.plan.weeks)}/${c.plan.weeks}`) : "–",
        lastLog: c.lastLog,
        compliance: null,
        left: null,
        toReview: c.toReview ?? 0,
      };
    });
  const all = [...ownRows, ...otherRows].filter((r) => !trainer || r.trainerId === trainer);
  const list = all
    .filter((c) => c.status === tab && c.name.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) =>
      sort === "last" ? (b.lastLog ?? 0) - (a.lastLog ?? 0) : sort === "trainer" ? (a.trainerLabel ?? org.trainerName(a.trainerId)).localeCompare(b.trainerLabel ?? org.trainerName(b.trainerId), "pl") || a.name.localeCompare(b.name, "pl") : a.name.localeCompare(b.name, "pl"),
    );
  const labels = org.showLabels;
  const tName = (c: Row) => (org.trainers.some((t) => t.id === c.trainerId) ? org.trainerName(c.trainerId) : (c.trainerLabel ?? "Trener"));

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">
            {all.filter((c) => c.status === "active").length} aktywnych{labels && !trainer ? " w studiu" : ""}
          </span>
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
              {x.label} <span className="num muted">{all.filter((c) => c.status === x.v).length}</span>
            </button>
          ))}
        </div>
        <div className="toolbar-right">
          {org.showFilters && (
            <select id="client-trainer" value={trainer} onChange={(e) => setTrainer(e.target.value)} aria-label="Trener">
              <option value="">Wszyscy trenerzy</option>
              {org.trainers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.id === me ? `${t.name} (Ty)` : t.name}
                </option>
              ))}
            </select>
          )}
          {labels && (
            <select id="client-sort" value={sort} onChange={(e) => setSort(e.target.value as "name" | "last" | "trainer")} aria-label="Sortowanie">
              <option value="name">Nazwisko A–Z</option>
              <option value="last">Ostatni trening</option>
              <option value="trainer">Trener</option>
            </select>
          )}
          <input id="client-search" className="search" placeholder="Szukaj klienta" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      {list.length && layout === "phone" ? (
        <ul className="client-cards">
          {list.map((c) => (
            <li key={c.id}>
              <a href={href({ page: "klient", id: c.id })}>
                <div className="cc-top">
                  <b>{c.name}</b>
                  {c.toReview > 0 && <span className="pill accent">{c.toReview} do przejrzenia</span>}
                </div>
                {labels && (
                  <div className="small trainer-tag">
                    <span className="dot" style={{ background: org.color(c.trainerId) }} /> {tName(c)}
                  </div>
                )}
                <div className="cc-meta muted small">
                  <span>{c.plan ? `${c.plan} · ${c.week.startsWith("start") ? c.week : `tydz. ${c.week}`}` : "brak planu"}</span>
                  <span>{c.lastLog ? `ostatnio ${fmtDate(c.lastLog)}` : "bez treningów"}</span>
                  {c.left !== null && <span className={c.left <= 2 ? "warn-text" : ""}>pakiet: zostało {c.left}</span>}
                </div>
                {c.compliance !== null && <Meter value={c.compliance} />}
              </a>
            </li>
          ))}
        </ul>
      ) : list.length ? (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Klient</th>
                {labels && <th>Trener</th>}
                <th>Plan</th>
                <th>Tydzień</th>
                <th>Ostatni trening</th>
                <th>Wykonanie</th>
                <th>Pakiet</th>
                <th>Do przejrzenia</th>
              </tr>
            </thead>
            <tbody>
              {list.map((c) => (
                <tr key={c.id} className="clickable" onClick={() => go({ page: "klient", id: c.id })}>
                  <td>
                    <a href={href({ page: "klient", id: c.id })} onClick={(e) => e.stopPropagation()}>
                      <b>{c.name}</b>
                    </a>
                    {c.goal && <div className="muted small">{c.goal}</div>}
                  </td>
                  {labels && (
                    <td className="small trainer-tag">
                      <span className="dot" style={{ background: org.color(c.trainerId) }} /> {tName(c)}
                    </td>
                  )}
                  <td>{c.plan ?? <span className="muted">brak planu</span>}</td>
                  <td className="num">{c.week}</td>
                  <td className="num">{c.lastLog ? fmtDate(c.lastLog) : <span className="muted">–</span>}</td>
                  <td>{c.compliance === null ? <span className="muted">–</span> : <Meter value={c.compliance} />}</td>
                  <td className="num">{c.left !== null ? <span className={c.left <= 2 ? "warn-text" : ""}>zostało {c.left}</span> : <span className="muted">–</span>}</td>
                  <td className="num">{c.toReview ? <span className="pill accent">{c.toReview}</span> : <span className="muted">0</span>}</td>
                </tr>
              ))}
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
