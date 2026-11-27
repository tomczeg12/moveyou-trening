import { useOrg } from "../org";
import { useCallback, useEffect, useState } from "react";
import { addTrainer, listTrainers, removeTrainer, setStaffRoles, staffSignOut, updateStaffMember, type TrainerRow } from "../../shared/auth";
import { supabase } from "../../shared/supabase";
import { useStore } from "../data/store";
import { ConfirmButton, Empty, Field, Modal } from "../components/ui";

/**
 * Zespół studia (administrator): osoby z dostępem do panelu i ich role.
 * Trener prowadzi własnych klientów; administrator zarządza studiem i widzi klientów wszystkich trenerów.
 * Jedna osoba może mieć obie role. Studio ma zawsze co najmniej jednego administratora.
 */
export function Trainers({ me }: { me: string | null }) {
  const s = useStore();
  const org = useOrg();
  const [list, setList] = useState<TrainerRow[] | null>(null);
  const [err, setErr] = useState("");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [asTrainer, setAsTrainer] = useState(true);
  const [asAdmin, setAsAdmin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<TrainerRow | null>(null);

  const load = useCallback(() => {
    listTrainers()
      .then((x) => (setList(x), setErr(""), org.reload()))
      .catch((e: Error) => setErr(e.message));
  }, []);
  useEffect(load, []); // eslint-disable-line react-hooks/exhaustive-deps
  const mine = (t: TrainerRow) => t.email === me?.toLowerCase();
  const admins = (list ?? []).filter((t) => t.is_admin).length;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await addTrainer(email, name, asTrainer, asAdmin);
      s.toast(`Dodano: ${name.trim() || email.trim()}`);
      setEmail("");
      setName("");
      setAsTrainer(true);
      setAsAdmin(false);
      load();
    } catch (x) {
      s.toast((x as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  const roles = (t: TrainerRow, trainer: boolean, admin: boolean) =>
    void setStaffRoles(t.email, trainer, admin)
      .then(() => {
        s.toast(`Zmieniono role: ${t.name || t.email}`);
        // odebranie sobie uprawnień administratora: panel przełącza się na widok trenera
        if (mine(t) && !admin) location.reload();
        else load();
      })
      .catch((e: Error) => s.toast(e.message, "error"));

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">Administrator</span>
          <h1>Zespół</h1>
        </div>
      </header>
      <p className="muted small" style={{ margin: 0 }}>
        Do panelu wchodzą tylko osoby z tej listy. <b>Trener</b> prowadzi własnych podopiecznych i widzi tylko ich. <b>Administrator</b> zarządza zespołem i widzi klientów oraz treningi wszystkich trenerów
        (w Klienci i Kalendarz, z filtrem trenera). Administrator nie musi być trenerem.
      </p>

      <section className="card">
        <h2>Dodaj osobę</h2>
        <form className="form" onSubmit={add}>
          <div className="grid2">
            <Field label="E-mail" hint="Tym adresem (Google albo e-mail) osoba zaloguje się do panelu">
              <input id="trainer-email" type="email" inputMode="email" required autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="Imię i nazwisko">
              <input id="trainer-name" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
          </div>
          <div className="role-checks" role="group" aria-label="Role">
            <label className="check">
              <input id="new-trainer" type="checkbox" checked={asTrainer} onChange={(e) => setAsTrainer(e.target.checked)} /> Trener
            </label>
            <label className="check">
              <input id="new-admin" type="checkbox" checked={asAdmin} onChange={(e) => setAsAdmin(e.target.checked)} /> Administrator
            </label>
          </div>
          <div className="form-actions">
            <button className="btn" disabled={busy || !email.trim() || (!asTrainer && !asAdmin)}>
              {busy ? "Dodaję…" : "Dodaj"}
            </button>
          </div>
        </form>
        <p className="muted small" style={{ margin: 0 }}>
          Po dodaniu wyślij adres panelu: <b>{new URL("./", location.href).href.split("#")[0]}</b> (przy logowaniu wybiera się „Trener”).
        </p>
      </section>

      {err ? (
        <div className="notice error">{err}</div>
      ) : !list ? (
        <p className="muted">Ładuję…</p>
      ) : list.length ? (
        <ul className="client-cards trainer-list">
          {list.map((t) => {
            const lastAdmin = t.is_admin && admins <= 1;
            return (
              <li key={t.email}>
                <div className="trainer-row">
                  <div className="grow">
                    <div className="cc-top">
                      <b>{t.name || t.email}</b>
                      {t.is_admin && <span className="pill accent">administrator</span>}
                      {t.is_trainer && <span className="pill">trener</span>}
                      {!t.joined && <span className="pill ghost">jeszcze się nie logował</span>}
                    </div>
                    <span className="muted small">
                      {t.email}
                      {t.phone ? ` · ${t.phone}` : ""}
                      {mine(t) ? " · to Ty" : ""}
                    </span>
                    <div className="role-checks small">
                      <label className="check">
                        <input id={`role-trainer-${t.email}`} type="checkbox" checked={t.is_trainer} disabled={!t.is_admin && t.is_trainer} onChange={(e) => roles(t, e.target.checked, t.is_admin)} /> Trener
                      </label>
                      <label className="check" title={lastAdmin ? "Studio musi mieć administratora – najpierw nadaj uprawnienia innej osobie" : undefined}>
                        <input id={`role-admin-${t.email}`} type="checkbox" checked={t.is_admin} disabled={lastAdmin || (t.is_admin && !t.is_trainer)} onChange={(e) => roles(t, t.is_trainer, e.target.checked)} /> Administrator
                      </label>
                    </div>
                    {lastAdmin && <span className="muted small">Jedyny administrator – żeby oddać uprawnienia, najpierw zaznacz „Administrator” u innej osoby.</span>}
                  </div>
                  <span className="trainer-actions">
                  <button type="button" className="btn ghost small" onClick={() => setEditing(t)}>
                    Edytuj
                  </button>
                  {!lastAdmin && (
                    <ConfirmButton
                      className="btn ghost danger small"
                      label={mine(t) ? "Usuń mnie z zespołu" : "Odbierz dostęp"}
                      confirmLabel="Na pewno?"
                      onConfirm={() =>
                        void removeTrainer(t.email)
                          .then(() => {
                            s.toast(`Odebrano dostęp: ${t.email}`);
                            if (mine(t)) location.reload();
                            else load();
                          })
                          .catch((e: Error) => s.toast(e.message, "error"))
                      }
                    />
                  )}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <Empty title="Brak osób" />
      )}
      {editing && <MemberForm member={editing} self={mine(editing)} onClose={() => setEditing(null)} onSaved={() => (setEditing(null), load())} />}
      <p className="muted small" style={{ margin: 0 }}>
        Odebranie dostępu albo roli trenera nie usuwa danych trenera ani jego klientów; po ponownym nadaniu wszystko wraca.
      </p>
    </div>
  );
}

/** Edycja osoby z zespołu: imię i nazwisko, e-mail logowania, telefon; wylogowanie ze wszystkich urządzeń. */
function MemberForm({ member, self, onClose, onSaved }: { member: TrainerRow; self: boolean; onClose: () => void; onSaved: () => void }) {
  const s = useStore();
  const [name, setName] = useState(member.name ?? "");
  const [email, setEmail] = useState(member.email);
  const [phone, setPhone] = useState(member.phone ?? "");
  const [busy, setBusy] = useState(false);
  const emailChanged = email.trim().toLowerCase() !== member.email;
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await updateStaffMember(member.email, email, name, phone);
      if (self && emailChanged) {
        s.toast("Zapisano. Zaloguj się nowym adresem.");
        await supabase()?.auth.signOut();
        return;
      }
      s.toast(emailChanged ? `Zapisano. ${name.trim() || "Ta osoba"} loguje się teraz adresem ${email.trim().toLowerCase()}.` : "Zapisano dane");
      onSaved();
    } catch (x) {
      s.toast((x as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title={member.name || member.email} onClose={onClose}>
      <form className="form" onSubmit={(e) => void save(e)}>
        <Field label="Imię i nazwisko">
          <input id="member-name" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <div className="grid2">
          <Field label="E-mail (adres logowania)" hint={emailChanged ? "Konto przejdzie na nowy adres razem z klientami, planami i treningami." : "Tym adresem osoba loguje się do panelu"}>
            <input id="member-email" type="email" inputMode="email" required autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
          </Field>
          <Field label="Telefon">
            <input id="member-phone" type="tel" inputMode="tel" autoComplete="off" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </Field>
        </div>
        {emailChanged && self && <p className="warn-text small">Zmieniasz własny adres – po zapisaniu zalogujesz się nowym adresem.</p>}
        <div className="form-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            Anuluj
          </button>
          <button className="btn" disabled={busy}>
            {busy ? "Zapisuję…" : "Zapisz"}
          </button>
        </div>
      </form>
      <section className="member-reset">
        <h3>Reset konta</h3>
        <p className="muted small">
          Wylogowuje {self ? "Cię" : "tę osobę"} ze wszystkich urządzeń (np. po zgubieniu telefonu albo odejściu z pracy) i odłącza powiadomienia z tych urządzeń. Klienci, plany i treningi zostają; przy następnym wejściu trzeba zalogować się od nowa. Otwarty
          panel wyloguje się najpóźniej w ciągu godziny.
        </p>
        <ConfirmButton
          className="btn ghost danger"
          label="Wyloguj ze wszystkich urządzeń"
          confirmLabel="Tak, wyloguj wszędzie"
          onConfirm={() =>
            void staffSignOut(member.email)
              .then(async () => {
                s.toast(`Wylogowano ${member.name || member.email} ze wszystkich urządzeń`);
                if (self) await supabase()?.auth.signOut();
                else onClose();
              })
              .catch((e: Error) => s.toast(e.message, "error"))
          }
        />
      </section>
    </Modal>
  );
}
