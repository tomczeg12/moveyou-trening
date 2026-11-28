import { useMemo, useState } from "react";
import { useStore } from "../data/store";
import { assignTemplate, todayISO, uid } from "../../shared/domain/plan";
import { addDaysISO } from "../../shared/domain/packages";
import type { Client, Id, Package, PackageOffer } from "../../shared/domain/types";
import { Field, Modal } from "../components/ui";
import { usePackages } from "../components/Packages";
import { packageMembers, sesje } from "../../shared/domain/packages";
import { namesOf, usePeople } from "../names";
import { InviteActions } from "../components/Invite";
import { parsePeople } from "../invite";
import { go } from "../router";
import { useOrg } from "../org";
import { adminCreateClients } from "../../shared/studio";
import { DateInput } from "../../shared/DateInput";

const NO = "";
const JOIN = "dolacz:";
const osoby = (n: number) => (n === 1 ? "osobę" : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? "osoby" : "osób");

function packageFromOffer(o: PackageOffer, clientId: Id): Package {
  return {
    id: uid(),
    clientId,
    name: o.name,
    sessions: o.sessions,
    kind: o.kind,
    price: o.price,
    purchasedAt: todayISO(),
    validUntil: o.validDays ? addDaysISO(todayISO(), o.validDays) : null,
    paid: false,
    paidAt: null,
    note: "",
    status: "active",
    createdAt: Date.now(),
  };
}

const OPEN = "moveyou:dodaj-podopiecznego";
/** Otwiera okno dodawania z dowolnego miejsca panelu (okno żyje w powłoce aplikacji). */
export const openAddClient = () => window.dispatchEvent(new Event(OPEN));
export function onOpenAddClient(cb: () => void) {
  window.addEventListener(OPEN, cb);
  return () => window.removeEventListener(OPEN, cb);
}

const blank = (): Client => ({ id: uid(), name: "", email: "", phone: "", goal: "", injuries: "", notes: "", status: "active", createdAt: Date.now() });

/**
 * Dodanie podopiecznego w jednym kroku: dane, plan z szablonu, pakiet z cennika,
 * a na końcu gotowe zaproszenie (WhatsApp, SMS, e-mail, kod QR). Albo wiele osób naraz z wklejonej listy.
 */
export function AddClientModal({ onClose }: { onClose: () => void }) {
  const s = useStore();
  const named = usePeople();
  const org = useOrg();
  // trener prowadzący: domyślnie zalogowany trener; administrator może przypisać innemu (albo jedynemu trenerowi)
  const [trainerId, setTrainerId] = useState(() => (org.trainer ? (org.me ?? "") : (org.trainers[0]?.id ?? "")));
  const other = !!trainerId && (!org.trainer || trainerId !== org.me);
  const chooseTrainer = org.admin && (org.trainers.length > 1 || !org.trainer);
  const { offers, usage } = usePackages();
  // pakiety w parze, do których można dopisać drugą osobę (bez nowego zakupu)
  const joinable = [...usage.balances.values()].filter((b) => b.pkg.kind === "para" && b.pkg.status === "active" && !b.expired && packageMembers(b.pkg).length < 2);
  const templates = useMemo(() => s.programs.filter((p) => p.kind === "template").sort((a, b) => a.name.localeCompare(b.name, "pl")), [s.programs]);
  const [mode, setMode] = useState<"one" | "many">("one");
  const [c, setC] = useState<Client>(blank);
  const [paste, setPaste] = useState("");
  const [tpl, setTpl] = useState<Id>(templates[0]?.id ?? NO);
  const [start, setStart] = useState(todayISO());
  const [offer, setOffer] = useState<Id>(NO);
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState<Client[] | null>(null);

  const emails = useMemo(() => new Set(s.clients.map((x) => x.email.trim().toLowerCase()).filter(Boolean)), [s.clients]);
  const dupOne = c.email.trim() && emails.has(c.email.trim().toLowerCase());
  const people = useMemo(() => (mode === "many" ? parsePeople(paste) : []), [mode, paste]);
  const seen = new Set<string>();
  const rows = people.map((p) => {
    const dup = p.email && (emails.has(p.email) || seen.has(p.email));
    if (p.email) seen.add(p.email);
    return { ...p, problem: p.problem ?? (dup ? "ten e-mail już jest" : undefined) };
  });
  const ok = rows.filter((r) => !r.problem);

  const set = <K extends keyof Client>(k: K, v: Client[K]) => setC((x) => ({ ...x, [k]: v }));

  async function create(list: Client[]) {
    if (other) {
      // klient innego trenera: dane podstawowe przez funkcję administratora; plan i pakiet ustala jego trener
      setBusy(true);
      try {
        await adminCreateClients(trainerId, list);
        org.reload();
        s.toast(`Dodano: ${list.length === 1 ? list[0].name : `${list.length} ${osoby(list.length).replace("osobę", "osoby")}`} · trener ${org.trainerName(trainerId)}`);
        setAdded(list);
      } catch (e) {
        s.toast((e as Error).message, "error");
      } finally {
        setBusy(false);
      }
      return;
    }
    const template = templates.find((t) => t.id === tpl);
    const o = offers.find((x) => x.id === offer);
    const join = offer.startsWith(JOIN) ? joinable.find((b) => b.pkg.id === offer.slice(JOIN.length))?.pkg : undefined;
    setBusy(true);
    try {
      // pakiet w parze przy kilku osobach: kolejne osoby z listy tworzą pary (1. z 2., 3. z 4.) i mają wspólne saldo
      const pairUp = !!o && o.kind === "para" && list.length > 1;
      // najpierw wszyscy klienci: pakiet w parze może wskazywać tylko istniejącego klienta
      for (const client of list) await s.saveClient(client);
      for (const [i, client] of list.entries()) {
        if (template) await s.saveProgram(assignTemplate(template, client.id, start));
        const partner = pairUp && i % 2 === 0 ? list[i + 1] : undefined;
        if (o && (!pairUp || i % 2 === 0)) await s.savePackage({ ...packageFromOffer(o, client.id), ...(partner ? { partnerIds: [partner.id] } : {}) });
        // druga osoba z pary: dopisana do istniejącego pakietu, wspólne saldo
        if (join) await s.savePackage({ ...join, partnerIds: [...(join.partnerIds ?? []), client.id] });
      }
      s.toast(list.length === 1 ? `Dodano: ${list[0].name}` : `Dodano ${list.length} ${osoby(list.length).replace("osobę", "osoba")}`);
      setAdded(list);
    } catch (e) {
      s.toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  const reset = () => {
    setAdded(null);
    setC(blank());
    setPaste("");
  };

  if (added)
    return (
      <Modal title={added.length === 1 ? "Gotowe – zaproś do aplikacji" : `Dodano ${added.length} ${osoby(added.length).replace("osobę", "osoba")}`} onClose={onClose} wide>
        {added.length === 1 ? (
          <div className="stack">
            <div className="invite-lead">
              <p>
                <b>Kliknij jedną z opcji poniżej, żeby od razu wysłać zaproszenie.</b> Otworzy się WhatsApp, SMS albo e-mail z gotową
                wiadomością i linkiem do aplikacji – wystarczy ją wysłać.
              </p>
              <p className="muted small">
                {added[0].email ? (
                  <>
                    {added[0].name} zaloguje się adresem <b>{added[0].email}</b> i od razu zobaczy swój plan.
                  </>
                ) : (
                  <>{added[0].name} nie ma jeszcze e-maila – dopisz go w profilu, żeby mógł się zalogować. Zaproszenie możesz wysłać już teraz.</>
                )}
              </p>
            </div>
            <InviteActions client={added[0]} />
          </div>
        ) : (
          <ul className="invite-list">
            {added.map((x) => (
              <li key={x.id}>
                <div>
                  <b>{x.name}</b>
                  <span className="muted small">{x.email || "bez e-maila"}</span>
                </div>
                <InviteActions client={x} compact />
              </li>
            ))}
          </ul>
        )}
        <div className="form-actions">
          <button className="btn ghost" onClick={reset}>
            Dodaj kolejne
          </button>
          {added.length === 1 ? (
            <button
              className="btn"
              onClick={() => {
                onClose();
                go({ page: "klient", id: added[0].id });
              }}
            >
              Profil klienta
            </button>
          ) : (
            <button className="btn" onClick={onClose}>
              Gotowe
            </button>
          )}
        </div>
      </Modal>
    );

  const trainerField = chooseTrainer ? (
    org.trainers.length ? (
      <Field label="Trener prowadzący" hint={other ? "Plan i pakiet ustali trener prowadzący" : undefined}>
        <select id="add-trainer" value={trainerId} onChange={(e) => setTrainerId(e.target.value)}>
          {org.trainers.map((t) => (
            <option key={t.id} value={t.id}>
              {t.id === org.me ? `${t.name} (Ty)` : t.name}
            </option>
          ))}
        </select>
      </Field>
    ) : (
      <p className="error-text small">W studiu nie ma jeszcze trenera. Dodaj go w Ustawienia → Zespół.</p>
    )
  ) : null;

  const planFields = other ? null : (
    <div className="grid2">
      <Field label="Plan" hint={templates.length ? "Klient dostaje własną kopię szablonu" : "Brak szablonów – dodaj w zakładce Plany"}>
        <select id="add-template" value={tpl} onChange={(e) => setTpl(e.target.value)}>
          <option value={NO}>Bez planu (przypiszę później)</option>
          {templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} ({t.weeks} tyg.)
            </option>
          ))}
        </select>
      </Field>
      {tpl ? (
        <Field label="Start planu">
          <DateInput id="add-start" required value={start} onChange={setStart} />
        </Field>
      ) : (
        <span />
      )}
      <Field label="Pakiet sesji" hint={mode === "many" && offers.find((x) => x.id === offer)?.kind === "para" ? "Kolejne osoby z listy tworzą pary (1. z 2., 3. z 4.) – każda para ma jeden wspólny pakiet" : undefined}>
        <select id="add-offer" value={offer} onChange={(e) => setOffer(e.target.value)}>
          <option value={NO}>Bez pakietu</option>
          <optgroup label="Nowy pakiet z cennika">
            {offers.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name} · {sesje(o.sessions)} · {o.price} zł
              </option>
            ))}
          </optgroup>
          {mode === "one" && joinable.length > 0 && (
            <optgroup label="Dołącz do pakietu w parze (bez zakupu)">
              {joinable.map((b) => (
                <option key={b.pkg.id} value={JOIN + b.pkg.id}>
                  {b.pkg.name} – razem z {namesOf(named, packageMembers(b.pkg))} · zostało {Math.max(0, b.remaining)}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </Field>
    </div>
  );

  return (
    <Modal title="Nowy podopieczny" onClose={onClose} wide={mode === "many"}>
      <div className="seg-switch" role="tablist">
        <button role="tab" aria-selected={mode === "one"} onClick={() => setMode("one")}>
          Jedna osoba
        </button>
        <button role="tab" aria-selected={mode === "many"} onClick={() => (setMode("many"), offer.startsWith(JOIN) && setOffer(NO))}>
          Kilka naraz
        </button>
      </div>

      {mode === "one" ? (
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!c.name.trim()) return;
            void create([{ ...c, name: c.name.trim(), email: c.email.trim().toLowerCase(), phone: c.phone.trim() }]);
          }}
        >
          {trainerField}
          <Field label="Imię i nazwisko">
            <input id="add-name" required autoFocus autoComplete="off" value={c.name} onChange={(e) => set("name", e.target.value)} />
          </Field>
          <div className="grid2">
            <Field label="E-mail" hint={dupOne ? "Klient z tym adresem już jest na liście" : "Tym adresem klient zaloguje się w aplikacji"}>
              <input id="add-email" type="email" inputMode="email" autoComplete="off" value={c.email} onChange={(e) => set("email", e.target.value)} />
            </Field>
            <Field label="Telefon" hint="Do zaproszenia przez WhatsApp lub SMS">
              <input id="add-phone" type="tel" inputMode="tel" autoComplete="off" value={c.phone} onChange={(e) => set("phone", e.target.value)} />
            </Field>
          </div>
          {planFields}
          <details className="more">
            <summary>Cel, kontuzje, notatki</summary>
            <div className="form">
              <Field label="Cel">
                <input id="add-goal" value={c.goal} placeholder="np. siła i sylwetka, 2 treningi w tygodniu" onChange={(e) => set("goal", e.target.value)} />
              </Field>
              <Field label="Kontuzje i ograniczenia" hint="Dane o zdrowiu: widoczne tylko dla trenera">
                <textarea id="add-injuries" rows={2} value={c.injuries} onChange={(e) => set("injuries", e.target.value)} />
              </Field>
              <Field label="Notatki trenera" hint="Niewidoczne dla klienta">
                <textarea id="add-notes" rows={2} value={c.notes} onChange={(e) => set("notes", e.target.value)} />
              </Field>
            </div>
          </details>
          <div className="form-actions">
            <button type="button" className="btn ghost" onClick={onClose}>
              Anuluj
            </button>
            <button className="btn" disabled={busy || !c.name.trim()}>
              {busy ? "Zapisuję…" : "Dodaj i zaproś"}
            </button>
          </div>
        </form>
      ) : (
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!ok.length) return;
            void create(ok.map((p) => ({ ...blank(), id: uid(), name: p.name, email: p.email, phone: p.phone })));
          }}
        >
          {trainerField}
          <Field label="Lista osób" hint="Jedna osoba w wierszu: imię i nazwisko, e-mail, telefon. Możesz wkleić kolumny z Excela.">
            <textarea
              id="add-paste"
              rows={6}
              autoFocus
              placeholder={"Anna Nowak, anna@example.com, 600 100 200\nPiotr Zieliński, piotr@example.com"}
              value={paste}
              onChange={(e) => setPaste(e.target.value)}
            />
          </Field>
          {rows.length > 0 && (
            <div className="table-wrap">
              <table className="table compact">
                <thead>
                  <tr>
                    <th>Imię i nazwisko</th>
                    <th>E-mail</th>
                    <th>Telefon</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.line} className={r.problem ? "bad-row" : ""}>
                      <td>{r.name || <span className="muted">–</span>}</td>
                      <td>{r.email || <span className="muted">brak</span>}</td>
                      <td className="num">{r.phone || <span className="muted">–</span>}</td>
                      <td className="small">{r.problem ? <span className="warn-text">pominę: {r.problem}</span> : <span className="muted">ok</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {planFields}
          <div className="form-actions">
            <button type="button" className="btn ghost" onClick={onClose}>
              Anuluj
            </button>
            <button className="btn" disabled={busy || !ok.length}>
              {busy ? "Zapisuję…" : ok.length ? `Dodaj ${ok.length} ${osoby(ok.length)}` : "Dodaj"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
