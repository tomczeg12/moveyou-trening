import { useEffect, useState } from "react";
import { useStore } from "../data/store";
import { Field } from "../components/ui";
import { PaymentSettings, PriceList } from "./Packages";
import { loadStudioSettings, saveStudioSettings, type StudioSettings } from "../../shared/studioSettings";
import { loadStudioPeople, type StudioPeople } from "../../shared/studio";
import { useOrg } from "../org";
import { defaultOffers } from "../../shared/domain/packages";
import { WEEKDAYS, minutesOf } from "../../shared/domain/calendar";
import type { Availability } from "../../shared/domain/types";
import { TimeInput } from "../components/TimeInput";

const DAY_KEYS = ["1", "2", "3", "4", "5", "6", "7"] as const;
const DEFAULTS: StudioSettings = {
  offers: defaultOffers(),
  payMethods: ["cash", "transfer"],
  noShowCounts: true,
  cancelHours: 24,
  minNoticeHours: 12,
  bookingDays: 14,
  openHours: { "1": ["07:00", "21:00"], "2": ["07:00", "21:00"], "3": ["07:00", "21:00"], "4": ["07:00", "21:00"], "5": ["07:00", "21:00"], "6": ["08:00", "14:00"] },
  ownPricing: [],
};

/**
 * Ustawienia studia (właściciel): cennik, płatności, zasady rezerwacji i odwołań, godziny otwarcia
 * oraz trenerzy z własnym cennikiem. Obowiązują u wszystkich trenerów (baza nakłada je na ustawienia trenera).
 */
export function StudioSettingsPage() {
  const s = useStore();
  const [cur, setCur] = useState<StudioSettings | null>(null);
  const [saved, setSaved] = useState(false);
  const [people, setPeople] = useState<StudioPeople | null>(null);
  const [err, setErr] = useState("");
  const org = useOrg();
  // pierwszy raz: wartości startowe z dotychczasowych ustawień trenera (cennik, płatności, zasady)
  const mine = s.settings.find((x) => x.id === "availability") as (Availability & Partial<StudioSettings>) | undefined;
  const fromTrainer: StudioSettings = mine
    ? { offers: mine.offers, payment: mine.payment, payMethods: mine.payMethods, noShowCounts: mine.noShowCounts, cancelHours: mine.cancelHours, minNoticeHours: mine.minNoticeHours, bookingDays: mine.bookingDays }
    : {};
  useEffect(() => {
    loadStudioSettings()
      .then((x) => (setCur({ ...DEFAULTS, ...Object.fromEntries(Object.entries(fromTrainer).filter(([, v]) => v !== undefined)), ...(x ?? {}) }), setSaved(!!x)))
      .catch((e: Error) => setErr(e.message));
    loadStudioPeople()
      .then(setPeople)
      .catch(() => undefined);
  }, []);
  const save = async (patch: Partial<StudioSettings>) => {
    const next = { ...(cur ?? DEFAULTS), ...patch };
    await saveStudioSettings(next);
    setCur(next);
    setSaved(true);
  };
  if (err) return <div className="page"><div className="notice error">{err}</div></div>;
  if (!cur) return <div className="page"><p className="muted">Ładuję…</p></div>;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <span className="eyebrow">{org.solo ? "Twoje zasady" : "Organizacja"}</span>
          <h1>{org.solo ? "Cennik i zasady" : "Ustawienia studia"}</h1>
        </div>
      </header>
      {!saved && (
        <div className="notice">
          <span>
            {org.solo ? (
              <>
                <b>Sprawdź i zapisz.</b> Poniżej Twoje obecne ustawienia (albo wartości startowe). Zapis ustawi cennik, płatności, zasady odwołań i godziny otwarcia.
              </>
            ) : (
              <>
                <b>Ustawienia studia nie są jeszcze zapisane</b> – na razie każdy trener używa swoich. Pierwszy zapis dowolnej sekcji ustawi cennik, płatności, zasady i godziny dla wszystkich trenerów (poniżej wartości startowe).
              </>
            )}
          </span>
        </div>
      )}

      <RulesCard cur={cur} unsaved={!saved} onSave={save} />
      <OpenHoursCard days={cur.openHours ?? {}} unsaved={!saved} onSave={(openHours) => save({ openHours })} />
      <PaymentSettings payment={cur.payment} payMethods={cur.payMethods} unsaved={!saved} onSave={(p) => save(p)} />
      <PriceList
        offers={cur.offers ?? []}
        noShowCounts={cur.noShowCounts ?? true}
        unsaved={!saved}
        note="Cennik studia: trenerzy sprzedają pakiety z tego cennika, a klienci kupują je w aplikacji."
        onSave={(p) => save(p)}
      />

      {org.trainers.length > 1 && (
      <section className="card">
        <h2>Własny cennik trenera</h2>
        <p className="muted small" style={{ margin: 0 }}>
          Zaznaczony trener ustala sam swój cennik, formy płatności i konto (np. trener na własnej działalności). Zasady odwołań i godziny otwarcia nadal są wspólne.
        </p>
        {!people ? (
          <p className="muted small">Ładuję…</p>
        ) : people.trainers.length ? (
          <div className="role-checks">
            {people.trainers.map((t) => (
              <label key={t.id} className="check">
                <input
                  id={`own-${t.id}`}
                  type="checkbox"
                  checked={(cur.ownPricing ?? []).includes(t.id)}
                  onChange={(e) =>
                    void save({ ownPricing: e.target.checked ? [...(cur.ownPricing ?? []), t.id] : (cur.ownPricing ?? []).filter((x) => x !== t.id) })
                      .then(() => s.toast(e.target.checked ? `${t.name}: własny cennik` : `${t.name}: cennik studia`))
                      .catch((x: Error) => s.toast(x.message, "error"))
                  }
                />{" "}
                {t.name}
              </label>
            ))}
          </div>
        ) : (
          <p className="muted small">Brak trenerów w zespole.</p>
        )}
      </section>
      )}
    </div>
  );
}

function RulesCard({ cur, onSave, unsaved }: { cur: StudioSettings; onSave: (p: Partial<StudioSettings>) => Promise<void>; unsaved: boolean }) {
  const s = useStore();
  const [r, setR] = useState({ cancelHours: cur.cancelHours ?? 24, minNoticeHours: cur.minNoticeHours ?? 12, bookingDays: cur.bookingDays ?? 14 });
  const dirty = unsaved || r.cancelHours !== cur.cancelHours || r.minNoticeHours !== cur.minNoticeHours || r.bookingDays !== cur.bookingDays;
  const num = (v: string, min: number, max: number) => Math.min(max, Math.max(min, Number(v) || 0));
  return (
    <section className="card">
      <div className="card-head">
        <h2>Zasady rezerwacji i odwołań</h2>
        {dirty && <span className="unsaved-hint">niezapisane zmiany</span>}
        <button className="btn small" disabled={!dirty} onClick={() => void onSave(r).then(() => s.toast("Zapisano zasady studia")).catch((e: Error) => s.toast(e.message, "error"))}>
          {dirty ? "Zapisz" : "Zapisano"}
        </button>
      </div>
      <div className="grid3">
        <Field label="Bezpłatne odwołanie" hint="najpóźniej tyle godzin przed sesją; później sesja schodzi z pakietu">
          <input id="st-cancel" type="number" min={0} max={168} value={r.cancelHours} onChange={(e) => setR({ ...r, cancelHours: num(e.target.value, 0, 168) })} />
        </Field>
        <Field label="Prośba o termin" hint="najwcześniej tyle godzin przed">
          <input id="st-notice" type="number" min={0} max={168} value={r.minNoticeHours} onChange={(e) => setR({ ...r, minNoticeHours: num(e.target.value, 0, 168) })} />
        </Field>
        <Field label="Rezerwacja do przodu" hint="dni">
          <input id="st-days" type="number" min={1} max={90} value={r.bookingDays} onChange={(e) => setR({ ...r, bookingDays: num(e.target.value, 1, 90) })} />
        </Field>
      </div>
    </section>
  );
}

function OpenHoursCard({ days, onSave, unsaved }: { days: Availability["days"]; onSave: (d: Availability["days"]) => Promise<void>; unsaved: boolean }) {
  const s = useStore();
  const [d, setD] = useState<Availability["days"]>(days);
  const dirty = unsaved || JSON.stringify(d) !== JSON.stringify(days);
  const setDay = (k: (typeof DAY_KEYS)[number], w: [string, string] | undefined) => setD((p) => ({ ...p, [k]: w }));
  return (
    <section className="card">
      <div className="card-head">
        <h2>Godziny otwarcia studia</h2>
        {dirty && <span className="unsaved-hint">niezapisane zmiany</span>}
        <button
          className="btn small"
          disabled={!dirty}
          onClick={() =>
            void onSave(Object.fromEntries(Object.entries(d).filter(([, w]) => w && minutesOf(w[1]) > minutesOf(w[0]))))
              .then(() => s.toast("Zapisano godziny otwarcia"))
              .catch((e: Error) => s.toast(e.message, "error"))
          }
        >
          {dirty ? "Zapisz" : "Zapisano"}
        </button>
      </div>
      <p className="muted small" style={{ margin: 0 }}>
        Trenerzy ustawiają swoje godziny pracy w ramach tych godzin; klienci rezerwują tylko w godzinach otwarcia.
      </p>
      <div className="hours-grid">
        {DAY_KEYS.map((k, i) => {
          const w = d[k];
          return (
            <div key={k} className="hours-row">
              <label className="check">
                <input id={`st-on-${k}`} type="checkbox" checked={!!w} onChange={(e) => setDay(k, e.target.checked ? ["08:00", "20:00"] : undefined)} />
                {WEEKDAYS[i]}
              </label>
              {w ? (
                <>
                  <TimeInput id={`st-from-${k}`} value={w[0]} label={`${WEEKDAYS[i]} od`} onChange={(v) => setDay(k, [v, w[1]])} />
                  <span className="muted">–</span>
                  <TimeInput id={`st-to-${k}`} value={w[1]} label={`${WEEKDAYS[i]} do`} onChange={(v) => setDay(k, [w[0], v])} />
                </>
              ) : (
                <span className="muted small">zamknięte</span>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
