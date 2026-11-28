import { useEffect, useMemo, useState } from "react";
import { useStore } from "../data/store";
import { activeProgram, compliance, currentWeek, DAY, fmtDate, logsFor, parseDate, uid } from "../../shared/domain/plan";
import { useOrg } from "../org";
import { loadStudioClients, loadStudioStats, type StudioClientRow, type StudioStats } from "../../shared/studio";
import type { Client, ClientStatus } from "../../shared/domain/types";
import { go, href } from "../router";
import { Empty, Field, Modal } from "../components/ui";
import { usePackages } from "../components/Packages";
import { openAddClient } from "./AddClient";
import { useDevice } from "../../shared/device";
import { clientRemaining, currentPackage, packageUsage, type Usage } from "../../shared/domain/packages";

const STATUS: { v: ClientStatus; label: string }[] = [
  { v: "active", label: "Aktywni" },
  { v: "paused", label: "Pauza" },
  { v: "archived", label: "Archiwum" },
];

/** Kolumny listy, po których można sortować (klik w nagłówek: rosnąco → malejąco → domyślnie). */
type SortKey = "name" | "trainer" | "plan" | "week" | "last" | "compliance" | "left" | "review";
type Sort = { key: SortKey; dir: 1 | -1 } | null;
const weekNum = (w: string) => (/^\d+\//.test(w) ? Number(w.split("/")[0]) : w.startsWith("start") ? 0 : null);

/** Saldo pakietów klientów innych trenerów: każdy trener ma własne ustawienie „nieobecność schodzi z pakietu”. */
function studioUsage(st: StudioStats, now: number): Usage {
  const out: Usage = { balances: new Map(), unbilled: [] };
  for (const t of new Set(st.packages.map((p) => p.trainerId))) {
    const u = packageUsage(
      st.packages.filter((p) => p.trainerId === t),
      st.sessions.filter((x) => x.trainerId === t),
      now,
      st.noShowCounts[t] ?? true,
    );
    u.balances.forEach((b, k) => out.balances.set(k, b));
  }
  return out;
}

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
  const [sort, setSort] = useState<Sort>(null);
  const [studio, setStudio] = useState<StudioClientRow[]>([]);
  const [stats, setStats] = useState<StudioStats | null>(null);
  useEffect(() => {
    if (!org.admin) return;
    loadStudioClients()
      .then(setStudio)
      .catch(() => undefined);
    loadStudioStats()
      .then(setStats)
      .catch(() => undefined);
  }, [org.admin, s.clients.length]);
  const otherUsage = useMemo(() => (stats ? studioUsage(stats, Date.now()) : null), [stats]);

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
  // klienci innych trenerów (administrator): wykonanie planu i saldo pakietu z danych studia
  const otherStats = (id: string): Pick<Row, "compliance" | "left"> => {
    if (!stats || !otherUsage) return { compliance: null, left: null };
    const p = activeProgram(stats.programs, id);
    return {
      compliance: p ? compliance(p, logsFor(stats.logs, id)) : null,
      left: currentPackage(otherUsage, id) ? clientRemaining(otherUsage, id) : null,
    };
  };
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
        ...otherStats(c.id),
        toReview: c.toReview ?? 0,
      };
    });
  const all = [...ownRows, ...otherRows].filter((r) => !trainer || r.trainerId === trainer);
  const tName = (c: Row) => (org.trainers.some((t) => t.id === c.trainerId) ? org.trainerName(c.trainerId) : (c.trainerLabel ?? "Trener"));
  const value = (c: Row, k: SortKey): string | number | null =>
    k === "name" ? c.name : k === "trainer" ? tName(c) : k === "plan" ? c.plan : k === "week" ? weekNum(c.week) : k === "last" ? c.lastLog : k === "compliance" ? c.compliance : k === "left" ? c.left : c.toReview;
  const list = all
    .filter((c) => c.status === tab && c.name.toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => {
      if (!sort) return a.name.localeCompare(b.name, "pl");
      const va = value(a, sort.key);
      const vb = value(b, sort.key);
      // puste („–”) zawsze na końcu, w obu kierunkach
      if (va === null || vb === null) return va === vb ? a.name.localeCompare(b.name, "pl") : va === null ? 1 : -1;
      const d = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb), "pl");
      return d * sort.dir || a.name.localeCompare(b.name, "pl");
    });
  /** Klik w nagłówek: rosnąco → malejąco → domyślna kolejność (alfabetycznie). */
  const cycle = (key: SortKey) => setSort((x) => (!x || x.key !== key ? { key, dir: 1 } : x.dir === 1 ? { key, dir: -1 } : null));
  const th = (k: SortKey, children: string) => {
    const on = sort?.key === k;
    return (
      <th key={k} aria-sort={on ? (sort!.dir === 1 ? "ascending" : "descending") : undefined}>
        <button type="button" id={`sort-${k}`} className={`th-sort ${on ? "on" : ""}`} onClick={() => cycle(k)} title="Sortuj: rosnąco, malejąco, domyślnie">
          {children}
          <span className="th-arrow" aria-hidden="true">
            {on ? (sort!.dir === 1 ? "↑" : "↓") : "↕"}
          </span>
        </button>
      </th>
    );
  };
  const labels = org.showLabels;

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

      <div className="toolbar clients-toolbar">
        <div className="tabs" role="tablist">
          {STATUS.map((x) => (
            <button key={x.v} role="tab" aria-selected={tab === x.v} onClick={() => setTab(x.v)}>
              {x.label} <span className="num muted">{all.filter((c) => c.status === x.v).length}</span>
            </button>
          ))}
        </div>
        <input id="client-search" type="search" className="search" placeholder="Szukaj klienta" aria-label="Szukaj klienta" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {org.showFilters && (
        <div id="client-trainer" className="legend trainer-filter" role="group" aria-label="Trener">
          <button type="button" id="client-trainer-all" className={`legend-btn ${!trainer ? "on" : ""}`} aria-pressed={!trainer} onClick={() => setTrainer("")}>
            Wszyscy trenerzy
          </button>
          {org.trainers.map((t) => (
            <button key={t.id} type="button" className={`legend-btn ${trainer === t.id ? "on" : ""}`} aria-pressed={trainer === t.id} onClick={() => setTrainer(trainer === t.id ? "" : t.id)}>
              <span className="dot" style={{ background: org.color(t.id) }} /> {t.id === me ? `${t.name} (Ty)` : t.name}
            </button>
          ))}
        </div>
      )}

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
                {th("name", "Klient")}
                {labels && th("trainer", "Trener")}
                {th("plan", "Plan")}
                {th("week", "Tydzień")}
                {th("last", "Ostatni trening")}
                {th("compliance", "Wykonanie")}
                {th("left", "Pakiet")}
                {th("review", "Do przejrzenia")}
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
                  <td className="num">{c.toReview ? <span className="pill accent">{c.toReview}</span> : <span className="muted">–</span>}</td>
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
