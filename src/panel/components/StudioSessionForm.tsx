import { useState } from "react";
import { useStore } from "../data/store";
import { Field, Modal } from "./ui";
import { dateOf, statusLabel, timeOf } from "../../shared/domain/calendar";
import { saveStudioSession } from "../../shared/studio";
import type { Session, SessionKind, SessionStatus } from "../../shared/domain/types";
import { useOrg } from "../org";
import { TimeInput } from "./TimeInput";
import { DateInput } from "../../shared/DateInput";

/**
 * Sesja w kalendarzu innego trenera (administrator): dodanie, przeniesienie, zmiana statusu, odwołanie.
 * Zapis przez regułę bazy „wlasciciel_sesje”; trener i klient dostają powiadomienie.
 */
export function StudioSessionForm({ value, onClose, onSaved }: { value: { s: Session; trainerId: string }; onClose: () => void; onSaved: () => void }) {
  const st = useStore();
  const org = useOrg();
  const people = { trainers: org.trainers, clients: org.clients };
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
            <DateInput id="sts-date" required value={dateOf(x.start)} onChange={(v) => setX({ ...x, start: `${v}T${timeOf(x.start)}` })} />
          </Field>
          <Field label="Godzina">
            <TimeInput id="sts-time" step={15} required value={timeOf(x.start)} onChange={(v) => setX({ ...x, start: `${dateOf(x.start)}T${v}` })} />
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
