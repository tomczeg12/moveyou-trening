import { useCallback, useEffect, useState } from "react";
import { addTrainer, listTrainers, removeTrainer, type TrainerRow } from "../../shared/auth";
import { useStore } from "../data/store";
import { ConfirmButton, Empty, Field } from "../components/ui";

/** Trenerzy studia: administrator dodaje i usuwa osoby z dostępem do panelu. */
export function Trainers({ me }: { me: string | null }) {
  const s = useStore();
  const [list, setList] = useState<TrainerRow[] | null>(null);
  const [err, setErr] = useState("");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    listTrainers()
      .then((x) => (setList(x), setErr("")))
      .catch((e: Error) => setErr(e.message));
  }, []);
  useEffect(load, [load]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await addTrainer(email, name);
      s.toast(`Dodano trenera ${name.trim() || email.trim()}`);
      setEmail("");
      setName("");
      load();
    } catch (x) {
      s.toast((x as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">Administrator</span>
          <h1>Trenerzy</h1>
        </div>
      </header>
      <p className="muted small" style={{ margin: 0 }}>
        Do panelu wchodzą tylko osoby z tej listy. Podopieczni dodani przez trenerów mają dostęp wyłącznie do aplikacji. Każdy trener widzi tylko swoich klientów.
      </p>

      <section className="card">
        <h2>Dodaj trenera</h2>
        <form className="form" onSubmit={add}>
          <div className="grid2">
            <Field label="E-mail trenera" hint="Tym adresem (Google albo e-mail) trener zaloguje się do panelu">
              <input id="trainer-email" type="email" inputMode="email" required autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="Imię i nazwisko">
              <input id="trainer-name" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
            </Field>
          </div>
          <div className="form-actions">
            <button className="btn" disabled={busy || !email.trim()}>
              {busy ? "Dodaję…" : "Dodaj trenera"}
            </button>
          </div>
        </form>
        <p className="muted small" style={{ margin: 0 }}>
          Po dodaniu wyślij trenerowi adres panelu: <b>{new URL("./", location.href).href.split("#")[0]}</b> (przy logowaniu wybiera „Trener”).
        </p>
      </section>

      {err ? (
        <div className="notice error">{err}</div>
      ) : !list ? (
        <p className="muted">Ładuję…</p>
      ) : list.length ? (
        <ul className="client-cards trainer-list">
          {list.map((t) => (
            <li key={t.email}>
              <div className="trainer-row">
                <div className="grow">
                  <div className="cc-top">
                    <b>{t.name || t.email}</b>
                    {t.is_admin ? <span className="pill accent">administrator</span> : t.joined ? <span className="pill">aktywny</span> : <span className="pill ghost">jeszcze się nie logował</span>}
                  </div>
                  <span className="muted small">
                    {t.email}
                    {t.email === me?.toLowerCase() ? " · to Ty" : ""}
                  </span>
                </div>
                {!t.is_admin && (
                  <ConfirmButton
                    className="btn ghost danger small"
                    label="Odbierz dostęp"
                    confirmLabel="Na pewno?"
                    onConfirm={() =>
                      void removeTrainer(t.email)
                        .then(() => (s.toast(`Odebrano dostęp: ${t.email}`), load()))
                        .catch((e: Error) => s.toast(e.message, "error"))
                    }
                  />
                )}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <Empty title="Brak trenerów" />
      )}
      <p className="muted small" style={{ margin: 0 }}>
        Odebranie dostępu nie usuwa danych trenera ani jego klientów; po ponownym dodaniu wszystko wraca.
      </p>
    </div>
  );
}
