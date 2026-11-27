import { useCallback, useEffect, useState } from "react";
import { useStore } from "../data/store";
import { Empty, Field, Modal } from "../components/ui";
import { addDays, fmtSessionDate, kindLabel, statusLabel, timeOf, toLocal, weekStart, dateOf } from "../../shared/domain/calendar";
import { uid } from "../../shared/domain/plan";
import { loadStudio, loadStudioPeople, saveStudioSession, type StudioData, type StudioPeople, type StudioSession } from "../../shared/studio";
import type { Session, SessionKind, SessionStatus } from "../../shared/domain/types";

const COLORS = ["#C8F27C", "#D8BC8E", "#8EC5FF", "#FF9E8E", "#C9A7FF", "#7FE0C2"];

/** Kalendarz studia (właściciel): sesje wszystkich trenerów w tygodniu; dodawanie, przenoszenie i odwoływanie za trenera. */
export function StudioCalendar() {
  const [week, setWeek] = useState(() => weekStart(Date.now()));
  const [cal, setCal] = useState<StudioData | null>(null);
  const [people, setPeople] = useState<StudioPeople | null>(null);
  const [edit, setEdit] = useState<{ s: Session; trainerId: string } | null>(null);
  const [trainer, setTrainer] = useState("");
  const [err, setErr] = useState("");
  const from = toLocal(week).slice(0, 10);
  const to = toLocal(addDays(week, 7)).slice(0, 10);
  const load = useCallback(() => {
    loadStudio(from, to)
      .then(setCal)
      .catch((e: Error) => setErr(e.message));
  }, [from, to]);
  useEffect(load, [load]);
  useEffect(() => {
    loadStudioPeople()
      .then(setPeople)
      .catch((e: Error) => setErr(e.message));
  }, []);
  const trainers = people?.trainers ?? cal?.trainers ?? [];
  const color = (id: string) => COLORS[Math.max(0, trainers.findIndex((t) => t.id === id)) % COLORS.length];
  const tName = (id: string) => trainers.find((t) => t.id === id)?.name ?? "Trener";
  const sessions = (cal?.sessions ?? []).filter((x) => !trainer || x.trainerId === trainer);
  const today = toLocal(Date.now()).slice(0, 10);
  const add = () => {
    const t = trainer || trainers[0]?.id;
    if (!t) return;
    const h = Math.max(8, new Date().getHours() + 1);
    const day = h >= 23 ? toLocal(addDays(new Date().setHours(0, 0, 0, 0), 1)).slice(0, 10) : today;
    setEdit({ trainerId: t, s: { id: uid(), clientId: null, start: `${day}T${String(h >= 23 ? 8 : h).padStart(2, "0")}:00`, durationMin: 60, kind: "1:1", status: "confirmed", note: "", createdBy: "trainer", updatedAt: Date.now() } });
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">
            {new Date(week).toLocaleDateString("pl-PL", { day: "numeric", month: "short" })} – {new Date(addDays(week, 6)).toLocaleDateString("pl-PL", { day: "numeric", month: "short", year: "numeric" })}
          </span>
          <h1>Kalendarz studia</h1>
        </div>
        <div className="actions">
          <button className="btn ghost small" aria-label="Poprzedni tydzień" onClick={() => setWeek(addDays(week, -7))}>
            ‹
          </button>
          <button className="btn ghost small" onClick={() => setWeek(weekStart(Date.now()))}>
            Dziś
          </button>
          <button className="btn ghost small" aria-label="Następny tydzień" onClick={() => setWeek(addDays(week, 7))}>
            ›
          </button>
          <button className="btn" disabled={!trainers.length} onClick={add}>
            Dodaj sesję
          </button>
        </div>
      </header>
      {err && <div className="notice error">{err}</div>}
      <div className="toolbar">
        <div className="legend">
          {trainers.map((t) => (
            <button key={t.id} type="button" className={`legend-btn ${trainer === t.id ? "on" : ""}`} onClick={() => setTrainer(trainer === t.id ? "" : t.id)} aria-pressed={trainer === t.id}>
              <span className="dot" style={{ background: color(t.id) }} /> {t.name}
            </button>
          ))}
        </div>
        <span className="muted small">Kliknij sesję, żeby ją zmienić albo odwołać. Trener i klient dostaną powiadomienie.</span>
      </div>
      {!cal ? (
        <p className="muted">Ładuję…</p>
      ) : sessions.length ? (
        <div className="studio-days">
          {Array.from({ length: 7 }, (_, i) => toLocal(addDays(week, i)).slice(0, 10)).map((date) => {
            const list = sessions.filter((x) => x.start.startsWith(date)).sort((a, b) => a.start.localeCompare(b.start));
            if (!list.length) return null;
            return (
              <section key={date} className={`card studio-day ${date === today ? "today" : ""}`}>
                <h3>{fmtSessionDate(`${date}T00:00`).split(",")[0]}</h3>
                <ul className="rows">
                  {list.map((x: StudioSession) => (
                    <li key={x.id}>
                      <button className={`row-link st-${x.status}`} onClick={() => setEdit({ s: x, trainerId: x.trainerId })}>
                        <span>
                          <b className="num">{timeOf(x.start)}</b> <span className="dot" style={{ background: color(x.trainerId) }} /> {x.clientName ?? "Blokada"}
                          {(x.partnerIds?.length ?? 0) > 0 ? " + 1" : ""} <span className="muted small">· {tName(x.trainerId)}</span>
                        </span>
                        <span className="row-meta small">{x.status === "confirmed" ? kindLabel(x.kind) : statusLabel(x.status)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      ) : (
        <Empty title="Brak sesji w tym tygodniu">„Dodaj sesję” zapisze sesję w kalendarzu wybranego trenera.</Empty>
      )}
      {edit && people && <StudioSessionForm value={edit} people={people} onClose={() => setEdit(null)} onSaved={() => (setEdit(null), load())} />}
    </div>
  );
}

function StudioSessionForm({ value, people, onClose, onSaved }: { value: { s: Session; trainerId: string }; people: StudioPeople; onClose: () => void; onSaved: () => void }) {
  const st = useStore();
  const isNew = !value.s.updatedAt || value.s.clientId === null;
  const [trainerId, setTrainerId] = useState(value.trainerId);
  const [x, setX] = useState<Session>(value.s);
  const [busy, setBusy] = useState(false);
  const clients = people.clients.filter((c) => c.trainerId === trainerId);
  const pair = (x.partnerIds?.length ?? 0) > 0;
  const save = (patch: Partial<Session> = {}) => {
    const next: Session = { ...x, ...patch, updatedAt: Date.now() };
    if (!next.clientId) return st.toast("Wybierz klienta", "error");
    setBusy(true);
    void saveStudioSession(trainerId, next)
      .then(() => (st.toast(patch.status === "cancelled" ? "Odwołano sesję" : "Zapisano sesję w kalendarzu trenera"), onSaved()))
      .catch((e: Error) => st.toast(e.message.includes("nie należy") ? "Ten klient nie jest klientem wybranego trenera" : e.message, "error"))
      .finally(() => setBusy(false));
  };
  return (
    <Modal title={value.s.clientId ? "Sesja" : "Nowa sesja"} onClose={onClose}>
      <form className="form" onSubmit={(e) => (e.preventDefault(), save())}>
        <div className="grid2">
          <Field label="Trener">
            <select id="sts-trainer" value={trainerId} disabled={!!value.s.clientId} onChange={(e) => (setTrainerId(e.target.value), setX({ ...x, clientId: null, partnerIds: undefined }))}>
              {people.trainers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Klient">
            <select id="sts-client" value={x.clientId ?? ""} disabled={pair} onChange={(e) => setX({ ...x, clientId: e.target.value || null })}>
              <option value="">— wybierz —</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="grid3">
          <Field label="Data">
            <input id="sts-date" type="date" required value={dateOf(x.start)} onChange={(e) => e.target.value && setX({ ...x, start: `${e.target.value}T${timeOf(x.start)}` })} />
          </Field>
          <Field label="Godzina">
            <input id="sts-time" type="time" step={900} required value={timeOf(x.start)} onChange={(e) => e.target.value && setX({ ...x, start: `${dateOf(x.start)}T${e.target.value}` })} />
          </Field>
          <Field label="Czas trwania">
            <select id="sts-dur" value={x.durationMin} onChange={(e) => setX({ ...x, durationMin: Number(e.target.value) })}>
              {[30, 45, 60, 75, 90, 120].map((m) => (
                <option key={m} value={m}>
                  {m} min
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="grid2">
          <Field label="Rodzaj">
            <select id="sts-kind" value={x.kind} disabled={pair} onChange={(e) => setX({ ...x, kind: e.target.value as SessionKind })}>
              <option value="1:1">Trening 1:1</option>
              <option value="konsultacja">Konsultacja</option>
              {pair && <option value="para">Trening w parze</option>}
            </select>
          </Field>
          <Field label="Status">
            <select id="sts-status" value={x.status} onChange={(e) => setX({ ...x, status: e.target.value as SessionStatus, ...(e.target.value === "cancelled" ? { cancelledBy: "trainer" as const, cancelledAt: Date.now() } : {}) })}>
              {(["confirmed", "requested", "done", "no-show", "cancelled"] as SessionStatus[]).map((v) => (
                <option key={v} value={v}>
                  {statusLabel(v)}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Notatka">
          <input id="sts-note" value={x.note} onChange={(e) => setX({ ...x, note: e.target.value })} />
        </Field>
        <div className="form-actions">
          {!isNew && x.status !== "cancelled" && (
            <button type="button" className="btn ghost danger" disabled={busy} onClick={() => save({ status: "cancelled", cancelledBy: "trainer", cancelledAt: Date.now() })}>
              Odwołaj sesję
            </button>
          )}
          <button type="button" className="btn ghost" onClick={onClose}>
            Anuluj
          </button>
          <button className="btn" disabled={busy}>
            {busy ? "Zapisuję…" : "Zapisz"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
