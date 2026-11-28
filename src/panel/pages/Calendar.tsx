import { useEffect, useMemo, useState } from "react";
import { useStore } from "../data/store";
import {
  addDays,
  blocking,
  dateOf,
  defaultAvailability,
  fmtSessionDate,
  kindLabel,
  minutesOf,
  overlaps,
  statusLabel,
  timeOf,
  toLocal,
  toMs,
  weekStart,
  WEEKDAYS,
  hhmm,
  eventLanes,
} from "../../shared/domain/calendar";
import { uid } from "../../shared/domain/plan";
import { SessionPeople, absentNames } from "../components/People";
import type { Availability, Session, SessionKind, SessionStatus } from "../../shared/domain/types";
import { go } from "../router";
import { ConfirmButton, Empty, Field, Modal } from "../components/ui";
import { usePackages } from "../components/Packages";
import { isMember, pairPartners, sessionPeople, withPair } from "../../shared/domain/packages";
import { namesOf, sessionWho, nameOf, usePeople } from "../names";
import { isoWeekday, SERIES_WEEKS, seriesLabel } from "../../shared/domain/series";
import { GoogleSyncModal, useExternalBusy } from "../components/GoogleSync";
import { useStudioRules } from "../../shared/studioSettings";
import { useOrg } from "../org";
import { loadStudio, type StudioSession } from "../../shared/studio";
import { StudioSessionForm } from "../components/StudioSessionForm";
import type { ExternalBusy } from "../../shared/calendarSync";
import { TimeInput } from "../components/TimeInput";
import { DateInput } from "../../shared/DateInput";

const HOUR_PX = 44;
const DAY_KEYS = ["1", "2", "3", "4", "5", "6", "7"] as const;

export function Calendar() {
  const s = useStore();
  const named = usePeople();
  const av = s.settings.find((x) => x.id === "availability") ?? defaultAvailability();
  const [week, setWeek] = useState(() => weekStart(Date.now()));
  const [edit, setEdit] = useState<Session | null>(null);
  const [hours, setHours] = useState(false);
  const [google, setGoogle] = useState(false);
  const ext = useExternalBusy();
  // ---------- jeden kalendarz dla trenera i studia ----------
  const org = useOrg();
  const me = org.me ?? "";
  /** Sesje innych trenerów (administrator); własne są w magazynie danych i edytuje się je jak dotąd. */
  const [others, setOthers] = useState<StudioSession[]>([]);
  const [sel, setSel] = useState<string[]>([]);
  const [studioEdit, setStudioEdit] = useState<{ s: Session; trainerId: string } | null>(null);
  const studioView = org.admin && org.showLabels;
  const wFrom = toLocal(week).slice(0, 10);
  const wTo = toLocal(addDays(week, 7)).slice(0, 10);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!studioView) return;
    loadStudio(wFrom, wTo)
      .then((d) => setOthers(d.sessions.filter((x) => x.trainerId !== me)))
      .catch(() => setOthers([]));
  }, [studioView, wFrom, wTo, me, tick]);
  const shown = (trainerId: string) => !sel.length || sel.includes(trainerId);
  const showOwn = org.trainer && shown(me);
  const otherWeek = others.filter((x) => shown(x.trainerId));
  const personName = (id: string | null) => (id ? (org.clients.find((c) => c.id === id)?.name ?? "Klient") : "Blokada");
  const otherWho = (x: StudioSession) => [x.clientName ?? personName(x.clientId), ...(x.partnerIds ?? []).map(personName)].join(" + ");
  const tc = (trainerId: string) => (studioView ? ({ "--tc": org.color(trainerId) } as React.CSSProperties) : {});
  // administrator widzi też prośby klientów innych trenerów (nie ma ich w magazynie danych trenera)
  const clientName = (id: string | null) => (id ? nameOf(named, id) : "Blokada");
  const trainerOf = (id: string | null) => {
    const t = studioView && id ? org.clients.find((c) => c.id === id)?.trainerId : undefined;
    return t ? ` · trener: ${org.trainerName(t)}` : "";
  };
  const who = (x: Session) => sessionWho(named, x);

  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(week, i)), [week]);
  // własne sesje; sesje innych trenerów (administrator ma je też w magazynie) idą osobno z kolorem trenera –
  // bez tego pokazywały się dwa razy i każda zajmowała pół szerokości dnia
  const inWeek = showOwn
    ? s.sessions.filter((x) => {
        const ms = toMs(x.start);
        return org.mine(x) && ms >= week && ms < addDays(week, 7);
      })
    : [];
  // wydarzenia z kalendarza Google trenera w tym tygodniu (całodniowe osobno, nad siatką godzin)
  const extWeek = ext.busy.filter((b) => {
    const ms = toMs(b.start);
    return ms >= week && ms < addDays(week, 7);
  });
  const extTimed = extWeek.filter((b) => !b.allDay);
  const showSunday = !!av.days["7"] || [...inWeek, ...otherWeek].some((x) => new Date(toMs(x.start)).getDay() === 0);
  const visible = showSunday ? days : days.slice(0, 6);

  // zakres godzin siatki: godziny pracy i sesje z tego tygodnia
  const starts = [...Object.values(av.days).map((w) => minutesOf(w![0])), ...inWeek.map((x) => minutesOf(timeOf(x.start))), ...otherWeek.map((x) => minutesOf(timeOf(x.start))), ...extTimed.map((x) => minutesOf(timeOf(x.start)))];
  const ends = [...Object.values(av.days).map((w) => minutesOf(w![1])), ...inWeek.map((x) => minutesOf(timeOf(x.start)) + x.durationMin), ...otherWeek.map((x) => minutesOf(timeOf(x.start)) + x.durationMin), ...extTimed.map((x) => Math.min(24 * 60, minutesOf(timeOf(x.start)) + x.durationMin))];
  const h0 = Math.floor(Math.min(6 * 60, ...starts) / 60);
  const h1 = Math.ceil(Math.max(22 * 60, ...ends) / 60);
  const requests = s.sessions.filter((x) => x.status === "requested").sort((a, b) => a.start.localeCompare(b.start));
  const seriesRequests = s.series.filter((x) => x.status === "requested");
  const waiting = s.waitlist.filter((w) => toMs(w.start) > Date.now()).sort((a, b) => a.start.localeCompare(b.start));
  const activeSeries = s.series.filter((x) => x.status === "active").sort((a, b) => a.weekday - b.weekday || a.time.localeCompare(b.time));
  const today = toLocal(Date.now()).slice(0, 10);

  /** Nowa sesja: własna (trener) albo w kalendarzu innego trenera (administrator bez roli trenera / wybrany filtr). */
  const newAt = (date: string, minute: number) => {
    const blank: Session = { id: uid(), clientId: null, start: `${date}T${hhmm(minute)}`, durationMin: av.slotMin, kind: "1:1", status: "confirmed", note: "", createdBy: "trainer", updatedAt: Date.now() };
    const target = sel.length === 1 ? sel[0] : org.trainer ? me : org.trainers[0]?.id;
    if (!target) return s.toast("W studiu nie ma jeszcze trenera – dodaj go w Ustawienia → Zespół", "error");
    if (target === me && org.trainer) setEdit(blank);
    else setStudioEdit({ s: blank, trainerId: target });
  };

  const label = `${new Date(week).toLocaleDateString("pl-PL", { day: "numeric", month: "short" })} – ${new Date(addDays(week, 6)).toLocaleDateString("pl-PL", { day: "numeric", month: "short", year: "numeric" })}`;

  return (
    <div className="page wide">
      <header className="page-head">
        <div>
          <span className="eyebrow">{label}</span>
          <h1>Kalendarz</h1>
        </div>
        <div className="actions">
          <button className="btn ghost small" onClick={() => setWeek(addDays(week, -7))} aria-label="Poprzedni tydzień">
            ‹
          </button>
          <button className="btn ghost small" onClick={() => setWeek(weekStart(Date.now()))}>
            Dziś
          </button>
          <button className="btn ghost small" onClick={() => setWeek(addDays(week, 7))} aria-label="Następny tydzień">
            ›
          </button>
          {org.trainer && (
            <button className="btn ghost" onClick={() => setHours(true)}>
              Godziny pracy
            </button>
          )}
          <button hidden={!org.trainer} className={`btn ghost ${ext.cal?.lastError ? "warn" : ""}`} onClick={() => setGoogle(true)} title={ext.cal ? (ext.cal.lastError ? "Błąd synchronizacji z Google" : "Połączono z Google") : "Synchronizacja z Google Calendar"}>
            {ext.cal ? (ext.cal.lastError ? "Google: błąd" : "Google ✓") : "Kalendarz Google"}
          </button>
          <button
            className="btn"
            onClick={() => {
              // najbliższa pełna godzina; po 23:00 – jutro rano (godzina „24:00” nie istnieje)
              const open = minutesOf(av.days["1"]?.[0] ?? "07:00");
              const next = (new Date().getHours() + 1) * 60;
              if (next >= 24 * 60) newAt(toLocal(addDays(new Date().setHours(0, 0, 0, 0), 1)).slice(0, 10), open);
              else newAt(today, Math.max(open, next));
            }}
          >
            Dodaj sesję
          </button>
        </div>
      </header>

      {org.showFilters && (
        <div className="legend trainer-filter" role="group" aria-label="Trenerzy">
          {org.trainers.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`legend-btn ${sel.includes(t.id) ? "on" : ""}`}
              aria-pressed={sel.includes(t.id)}
              onClick={() => setSel((x) => (x.includes(t.id) ? x.filter((y) => y !== t.id) : [...x, t.id]))}
            >
              <span className="dot" style={{ background: org.color(t.id) }} /> {t.id === me ? `${t.name} (Ty)` : t.name}
            </button>
          ))}
          {sel.length > 0 && (
            <button type="button" className="link small" onClick={() => setSel([])}>
              Wszyscy
            </button>
          )}
        </div>
      )}

      {(requests.length > 0 || seriesRequests.length > 0) && (
        <section className="card requests">
          <h2>Prośby o termin</h2>
          <ul className="rows">
            {seriesRequests.map((r) => (
              <li key={r.id} className="row-link static">
                <span>
                  <b>{clientName(r.clientId)}</b> <span className="muted">· stały termin {seriesLabel(r)}{trainerOf(r.clientId)}</span>
                  {r.note && <span className="muted small"> · „{r.note}”</span>}
                </span>
                <span className="actions">
                  <button
                    className="btn small"
                    onClick={() => {
                      const partners = r.kind === "konsultacja" ? [] : pairPartners(s.packages, r.clientId, today);
                      void s
                        .saveSeries({ ...r, status: "active", ...(partners.length ? { kind: "para" as const, partnerIds: partners } : {}) })
                        .then(() => s.toast(`Potwierdzono stały termin ${seriesLabel(r)}`));
                    }}
                  >
                    Potwierdź
                  </button>
                  <button className="btn ghost small" onClick={() => void s.saveSeries({ ...r, status: "rejected" }).then(() => s.toast("Odrzucono prośbę o stały termin"))}>
                    Odrzuć
                  </button>
                </span>
              </li>
            ))}
            {requests.map((r) => (
              <li key={r.id} className="row-link static">
                <span>
                  <b>{clientName(r.clientId)}</b> <span className="muted">· {fmtSessionDate(r.start)}{trainerOf(r.clientId)}</span>
                  {r.note && <span className="muted small"> · „{r.note}”</span>}
                </span>
                <span className="actions">
                  <button className="btn small" onClick={() => s.saveSession(withPair({ ...r, status: "confirmed", confirmedAt: Date.now() }, s.packages, toLocal(Date.now()).slice(0, 10))).then(() => s.toast("Potwierdzono termin"))}>
                    Potwierdź
                  </button>
                  <button className="btn ghost small" onClick={() => s.saveSession({ ...r, status: "cancelled", cancelledBy: "trainer", cancelledAt: Date.now(), rejected: true }).then(() => s.toast("Odrzucono prośbę"))}>
                    Odrzuć
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* widok tygodnia (szeroki ekran) */}
      <div className="cal-wrap">
        <div className="cal" style={{ gridTemplateColumns: `48px repeat(${visible.length}, minmax(110px, 1fr))` }}>
          <div className="cal-corner" />
          {visible.map((d) => {
            const date = toLocal(d).slice(0, 10);
            return (
              <div key={date} className={`cal-day-head ${date === today ? "today" : ""}`}>
                <span>{WEEKDAYS[(new Date(d).getDay() + 6) % 7]}</span>
                <b className="num">{new Date(d).getDate()}</b>
              </div>
            );
          })}
          <div className="cal-hours" style={{ height: (h1 - h0) * HOUR_PX }}>
            {Array.from({ length: h1 - h0 }, (_, i) => (
              <span key={i} style={{ top: i * HOUR_PX }} className="num">
                {hhmm((h0 + i) * 60)}
              </span>
            ))}
          </div>
          {visible.map((d) => {
            const date = toLocal(d).slice(0, 10);
            const win = av.days[String(((new Date(d).getDay() + 6) % 7) + 1) as (typeof DAY_KEYS)[number]];
            const y = (min: number) => ((min - h0 * 60) / 60) * HOUR_PX;
            return (
              <div
                key={date}
                className={`cal-col ${date === today ? "today" : ""}`}
                style={{ height: (h1 - h0) * HOUR_PX }}
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest(".cal-ev")) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const min = h0 * 60 + Math.floor(((e.clientY - rect.top) / HOUR_PX) * 2) * 30;
                  newAt(date, min);
                }}
              >
                {Array.from({ length: h1 - h0 }, (_, i) => (
                  <i key={i} className="cal-line" style={{ top: i * HOUR_PX }} />
                ))}
                {win ? (
                  <>
                    <i className="cal-off" style={{ top: 0, height: Math.max(0, y(minutesOf(win[0]))) }} />
                    <i className="cal-off" style={{ top: y(minutesOf(win[1])), bottom: 0 }} />
                  </>
                ) : (
                  <i className="cal-off" style={{ top: 0, bottom: 0 }} />
                )}
                {extWeek
                  .filter((b) => b.allDay && dateOf(b.start) === date)
                  .slice(0, 1)
                  .map((b) => (
                    <div key={`d${b.id}`} className="cal-ext-day" title={`${b.title || "Zajęte"} · cały dzień · Google`}>
                      <span>{b.title || "Zajęte"} · cały dzień</span>
                    </div>
                  ))}
                {(() => {
                  // nakładające się sesje (np. odwołana i nowa o tej samej godzinie) i wydarzenia z Google obok siebie
                  const day = inWeek.filter((x) => dateOf(x.start) === date);
                  const extDay = extTimed.filter((b) => dateOf(b.start) === date);
                  const otherDay = otherWeek.filter((x) => dateOf(x.start) === date);
                  const lanes = eventLanes([...day, ...otherDay, ...extDay.map((b) => ({ id: `ext-${b.id}`, start: b.start, durationMin: b.durationMin }))]);
                  const laneStyle = (id: string) => {
                    const ln = lanes.get(id) ?? { col: 0, cols: 1 };
                    return ln.cols > 1 ? { left: `calc(3px + (100% - 6px) * ${ln.col / ln.cols})`, right: "auto", width: `calc((100% - 6px) / ${ln.cols} - 2px)` } : {};
                  };
                  return [
                    ...otherDay.map((x) => (
                      <button
                        key={`o-${x.id}`}
                        className={`cal-ev tc st-${x.status} ${x.status !== "cancelled" && (x.absentIds?.length ?? 0) > 0 ? "partial" : ""}`}
                        style={{ ...tc(x.trainerId), top: y(minutesOf(timeOf(x.start))), height: Math.max(22, (x.durationMin / 60) * HOUR_PX - 2), ...laneStyle(x.id) }}
                        onClick={() => setStudioEdit({ s: x, trainerId: x.trainerId })}
                        title={`${timeOf(x.start)} ${otherWho(x)} · ${org.trainerName(x.trainerId)} · ${statusLabel(x.status)}`}
                      >
                        <span className="cal-ev-who">
                          <b className="num">{timeOf(x.start)}</b> {otherWho(x)}
                        </span>
                        {x.durationMin >= 45 && <small>{org.trainerName(x.trainerId)}</small>}
                      </button>
                    )),
                    ...extDay.map((b) => (
                      <div
                        key={`ext-${b.id}`}
                        className="cal-ext"
                        style={{ top: y(minutesOf(timeOf(b.start))), height: Math.max(22, (Math.min(b.durationMin, 24 * 60 - minutesOf(timeOf(b.start))) / 60) * HOUR_PX - 2), ...laneStyle(`ext-${b.id}`) }}
                        title={`${timeOf(b.start)}–${timeOf(toLocal(toMs(b.start) + b.durationMin * 60000))} ${b.title || "Zajęte"} · z kalendarza Google`}
                      >
                        <span className="cal-ev-who">
                          <b className="num">{timeOf(b.start)}</b> {b.title || "Zajęte"}
                        </span>
                        {b.durationMin >= 45 && <small>Google</small>}
                      </div>
                    )),
                    ...day.map((x) => {
                    return (
                    <button
                      key={x.id}
                      className={`cal-ev ${studioView ? "tc" : ""} st-${x.status} ${x.status !== "cancelled" && (x.absentIds?.length ?? 0) > 0 ? "partial" : ""}`}
                      style={{
                        ...tc(me),
                        top: y(minutesOf(timeOf(x.start))),
                        height: Math.max(22, (x.durationMin / 60) * HOUR_PX - 2),
                        ...laneStyle(x.id),
                      }}
                      onClick={() => setEdit(x)}
                      title={`${timeOf(x.start)} ${who(x)} · ${kindLabel(x.kind)} · ${statusLabel(x.status)}`}
                    >
                      <span className="cal-ev-who">
                        <b className="num">{timeOf(x.start)}</b> <SessionPeople clients={named} s={x} short />
                      </span>
                      {x.durationMin >= 45 && <small>{x.status === "requested" ? "prośba" : x.status !== "cancelled" && (x.absentIds?.length ?? 0) > 0 ? (x.absentIds!.length === 1 ? "1 osoba nie przyjdzie" : "nikt nie przyjdzie") : kindLabel(x.kind)}</small>}
                    </button>
                    );
                    }),
                  ];
                })()}
              </div>
            );
          })}
        </div>
      </div>

      {/* lista dni (telefon) */}
      <div className="agenda">
        {visible.map((d) => {
          const date = toLocal(d).slice(0, 10);
          const list = inWeek.filter((x) => dateOf(x.start) === date);
          const oList = otherWeek.filter((x) => dateOf(x.start) === date);
          const merged = [...list.map((x) => ({ x, own: true as const })), ...oList.map((x) => ({ x, own: false as const }))].sort((a, b) => a.x.start.localeCompare(b.x.start));
          const extList = extWeek.filter((b) => dateOf(b.start) === date);
          return (
            <section key={date} className={`agenda-day ${date === today ? "today" : ""}`}>
              <h3>{new Date(d).toLocaleDateString("pl-PL", { weekday: "long", day: "numeric", month: "long" })}</h3>
              {extList.length > 0 && (
                <ul className="rows agenda-ext-list">
                  {extList.map((b) => (
                    <li key={b.id} className="agenda-ext">
                      <span>
                        <b className="num">{b.allDay ? "cały dzień" : timeOf(b.start)}</b> {b.title || "Zajęte"}
                      </span>
                      <span className="muted small">Google{b.allDay ? "" : ` · do ${timeOf(toLocal(toMs(b.start) + b.durationMin * 60000))}`}</span>
                    </li>
                  ))}
                </ul>
              )}
              {merged.length ? (
                <ul className="rows">
                  {merged.map(({ x, own }) =>
                    own ? (
                      <li key={x.id}>
                        <button className={`row-link agenda-ev ${studioView ? "tc" : ""} st-${x.status} ${x.status !== "cancelled" && (x.absentIds?.length ?? 0) > 0 ? "partial" : ""}`} style={tc(me)} onClick={() => setEdit(x)}>
                          <span>
                            <b className="num">{timeOf(x.start)}</b> <SessionPeople clients={named} s={x} />
                          </span>
                          <span className="muted small">
                            {studioView ? `${org.trainerName(me)} · ` : ""}
                            {x.status === "confirmed" && (x.absentIds?.length ?? 0) > 0 ? `${absentNames(named, x)} nie przyjdzie` : x.status === "confirmed" ? kindLabel(x.kind) : statusLabel(x.status)}
                          </span>
                        </button>
                      </li>
                    ) : (
                      <li key={`o-${x.id}`}>
                        <button className={`row-link agenda-ev tc st-${x.status}`} style={tc((x as StudioSession).trainerId)} onClick={() => setStudioEdit({ s: x, trainerId: (x as StudioSession).trainerId })}>
                          <span>
                            <b className="num">{timeOf(x.start)}</b> {otherWho(x as StudioSession)}
                          </span>
                          <span className="muted small">
                            {org.trainerName((x as StudioSession).trainerId)} · {x.status === "confirmed" ? kindLabel(x.kind) : statusLabel(x.status)}
                          </span>
                        </button>
                      </li>
                    ),
                  )}
                </ul>
              ) : (
                !extList.length && <p className="muted small">Brak sesji</p>
              )}
            </section>
          );
        })}
      </div>

      {activeSeries.length > 0 && (
        <details className="card series-list">
          <summary>
            <h2>Stałe terminy</h2>
            <span className="muted small">{activeSeries.length} · sesje tworzą się same na {SERIES_WEEKS} tygodni do przodu</span>
          </summary>
          <ul className="rows">
            {activeSeries.map((r) => (
              <li key={r.id} className="row-link static">
                <span>
                  <b>{sessionWho(named, { clientId: r.clientId, partnerIds: r.partnerIds })}</b> <span className="muted">· {seriesLabel(r)} · {r.durationMin} min</span>
                  {r.endDate && <span className="muted small"> · do {r.endDate}</span>}
                </span>
                <ConfirmButton className="btn ghost danger small" label="Zakończ" confirmLabel="Zakończ stały termin" onConfirm={() => void s.endSeries(r.id).then(() => s.toast("Zakończono stały termin"))} />
              </li>
            ))}
          </ul>
        </details>
      )}

      {waiting.length > 0 && (
        <details className="card series-list">
          <summary>
            <h2>Lista oczekujących</h2>
            <span className="muted small">{waiting.length} · klienci czekają na zajęte godziny; po odwołaniu widzą wolny termin w aplikacji</span>
          </summary>
          <ul className="rows">
            {waiting.map((w) => (
              <li key={w.id} className="row-link static">
                <span>
                  <b>{clientName(w.clientId)}</b> <span className="muted">· {fmtSessionDate(w.start)}</span>
                </span>
                <span className="row-meta small">zapis {new Date(w.createdAt).toLocaleDateString("pl-PL", { day: "numeric", month: "short" })}</span>
              </li>
            ))}
          </ul>
        </details>
      )}

      {!s.sessions.length && <Empty title="Pusty kalendarz">Kliknij w siatce albo użyj „Dodaj sesję”.</Empty>}

      {edit && (
        <SessionForm
          session={edit}
          onClose={() => setEdit(null)}
          googleBusy={ext.busy}
          // administrator w studiu: nowa sesja może trafić do kalendarza innego trenera
          otherTrainers={org.showFilters && !s.sessions.some((x) => x.id === edit.id) ? org.trainers.filter((t) => t.id !== me) : []}
          onOtherTrainer={(trainerId, draft) => (setEdit(null), setStudioEdit({ s: { ...draft, clientId: null, partnerIds: undefined }, trainerId }))}
        />
      )}
      {studioEdit && <StudioSessionForm value={studioEdit} onClose={() => setStudioEdit(null)} onSaved={() => (setStudioEdit(null), setTick((t) => t + 1))} />}
      {hours && <AvailabilityForm value={av} onClose={() => setHours(false)} />}
      {google && <GoogleSyncModal cal={ext.cal} onChanged={ext.reload} onClose={() => setGoogle(false)} />}
    </div>
  );
}

export function SessionForm({
  session,
  onClose,
  googleBusy = [],
  otherTrainers = [],
  onOtherTrainer,
}: {
  session: Session;
  onClose: () => void;
  googleBusy?: ExternalBusy[];
  otherTrainers?: { id: string; name: string }[];
  onOtherTrainer?: (trainerId: string, draft: Session) => void;
}) {
  const s = useStore();
  const named = usePeople();
  const isNew = !s.sessions.some((x) => x.id === session.id);
  const today = toLocal(Date.now()).slice(0, 10);
  // nowa sesja albo prośba klienta z pakietem w parze: od razu obie osoby
  const [x, setX] = useState(() => (isNew || session.status === "requested" ? withPair(session, s.packages, today) : session));
  const set = <K extends keyof Session>(k: K, v: Session[K]) => setX((p) => ({ ...p, [k]: v }));
  const clients = s.clients.filter((c) => c.status !== "archived").sort((a, b) => a.name.localeCompare(b.name, "pl"));
  const { usage } = usePackages();
  const clientPkgs = [...usage.balances.values()].filter((b) => isMember(b.pkg, x.clientId) && b.pkg.status === "active");
  // sesja w parze: druga osoba domyślnie z pakietu w parze klienta
  const pairDefault = pairPartners(s.packages, x.clientId, today);
  const setKindOrClient = (patch: Partial<Session>) =>
    setX((p) => {
      let n: Session = { ...p, ...patch };
      // inny klient: para z jego pakietu w parze (o ile to nie konsultacja)
      if ("clientId" in patch) n = withPair({ ...n, partnerIds: undefined, absentIds: undefined, kind: n.kind === "para" ? "1:1" : n.kind }, s.packages, today);
      if (n.kind !== "para" || !n.clientId) return { ...n, partnerIds: undefined, absentIds: undefined };
      if (!n.partnerIds?.length) {
        const partners = pairPartners(s.packages, n.clientId, today);
        n = { ...n, partnerIds: partners.length ? partners : undefined };
      }
      return n;
    });
  const googleClash = x.status !== "cancelled" ? googleBusy.filter((b) => overlaps(toMs(b.start), b.durationMin, toMs(x.start), x.durationMin)) : [];
  const waiters = s.waitlist.filter((w) => w.clientId !== x.clientId && toMs(w.start) > Date.now() && overlaps(toMs(w.start), w.durationMin, toMs(x.start), x.durationMin));
  const suggestPair = x.kind === "1:1" && !x.partnerIds?.length ? pairPartners(s.packages, x.clientId, today) : [];
  const people = x.kind === "para" ? sessionPeople(x) : [];
  const toggleAbsent = (id: string, present: boolean) =>
    setX((p) => {
      const a = new Set(p.absentIds ?? []);
      if (present) a.delete(id);
      else a.add(id);
      return { ...p, absentIds: a.size ? [...a] : undefined };
    });
  // pakiet, z którego zejdzie ta sesja: najstarszy aktywny pasujący rodzajem (1:1 / w parze), ważny i z wolnym saldem
  const cur =
    clientPkgs
      .filter((b) => (b.pkg.kind === "any" || b.pkg.kind === x.kind) && !b.expired && b.remaining > 0)
      .sort((a, b) => a.pkg.purchasedAt.localeCompare(b.pkg.purchasedAt) || a.pkg.createdAt - b.pkg.createdAt)[0];
  const billingHint = x.packageId === "none" ? "Sesja nie zejdzie z żadnego pakietu" : cur && !cur.expired && cur.remaining > 0 ? `Odbyta sesja zejdzie z: ${cur.pkg.name} (zostało ${cur.remaining})` : "Klient nie ma wolnych sesji w pakiecie: sesja trafi do rozliczenia";
  const conflict = s.sessions.find((o) => o.id !== x.id && blocking(o) && blocking(x) && overlaps(toMs(o.start), o.durationMin, toMs(x.start), x.durationMin));

  const [repeat, setRepeat] = useState(false);
  const series = x.seriesId ? s.series.find((r) => r.id === x.seriesId) : undefined;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (isNew && repeat && x.clientId) {
      // stały termin: sesje (także ta) powstaną same, od razu potwierdzone
      const date = dateOf(x.start);
      await s.saveSeries({
        id: uid(),
        clientId: x.clientId,
        ...(x.partnerIds?.length ? { partnerIds: x.partnerIds } : {}),
        weekday: isoWeekday(date),
        time: timeOf(x.start),
        durationMin: x.durationMin,
        kind: x.kind,
        status: "active",
        startDate: date,
        endDate: null,
        note: x.note,
        createdBy: "trainer",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
      s.toast(`Dodano stały termin ${seriesLabel({ weekday: isoWeekday(date), time: timeOf(x.start) })}`);
      onClose();
      return;
    }
    // odwołanie przez trenera: klient zobaczy powiadomienie w aplikacji
    const cancelledNow = x.status === "cancelled" && session.status !== "cancelled";
    await s.saveSession(cancelledNow ? { ...x, cancelledBy: "trainer", cancelledAt: Date.now(), lateCancel: false } : x);
    s.toast(isNew ? "Dodano sesję" : cancelledNow ? "Odwołano sesję – klient zobaczy to w aplikacji" : "Zapisano sesję");
    onClose();
  }

  return (
    <Modal title={isNew ? "Nowa sesja" : "Sesja"} onClose={onClose}>
      <form className="form" onSubmit={save}>
        {x.status === "requested" && (
          <div className="notice slim">
            Prośba klienta{x.note ? `: „${x.note}”` : ""}.{" "}
            <button type="button" className="link" onClick={() => set("status", "confirmed")}>
              Potwierdź termin
            </button>
          </div>
        )}
        {otherTrainers.length > 0 && onOtherTrainer && (
          <Field label="Trener">
            <select id="ses-trainer" value="" onChange={(e) => e.target.value && onOtherTrainer(e.target.value, x)}>
              <option value="">Ty (Twój kalendarz)</option>
              {otherTrainers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Klient">
          <select id="ses-client" value={x.clientId ?? ""} onChange={(e) => setKindOrClient({ clientId: e.target.value || null })}>
            <option value="">— bez klienta (blokada czasu)</option>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        <div className="grid2">
          <Field label="Data">
            <DateInput id="ses-date" required value={dateOf(x.start)} onChange={(v) => set("start", `${v}T${timeOf(x.start)}`)} />
          </Field>
          <Field label="Godzina">
            <TimeInput id="ses-time" step={15} required value={timeOf(x.start)} onChange={(v) => set("start", `${dateOf(x.start)}T${v}`)} />
          </Field>
        </div>
        <div className="grid2">
          <Field label="Czas trwania">
            <select id="ses-dur" value={x.durationMin} onChange={(e) => set("durationMin", Number(e.target.value))}>
              {[30, 45, 60, 75, 90, 120].map((m) => (
                <option key={m} value={m}>
                  {m} min
                </option>
              ))}
            </select>
          </Field>
          <Field label="Rodzaj">
            <select id="ses-kind" value={x.kind} onChange={(e) => setKindOrClient({ kind: e.target.value as SessionKind })}>
              {(["1:1", "para", "konsultacja"] as SessionKind[]).map((k) => (
                <option key={k} value={k}>
                  {kindLabel(k)}
                </option>
              ))}
            </select>
          </Field>
        </div>
        {x.kind === "para" && x.clientId && (
          <Field label="Druga osoba w parze" hint={pairDefault.length ? "z pakietu w parze klienta" : "obie osoby zobaczą sesję w aplikacji"}>
            <select id="ses-partner" value={x.partnerIds?.[0] ?? ""} onChange={(e) => set("partnerIds", e.target.value ? [e.target.value] : undefined)}>
              <option value="">— bez drugiej osoby</option>
              {clients
                .filter((c) => c.id !== x.clientId)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </Field>
        )}
        {googleClash.length > 0 && (
          <div className="notice slim warn">
            <span>
              W kalendarzu Google masz w tym czasie: <b>{googleClash.map((b) => (b.allDay ? `${b.title || "zajęte"} (cały dzień)` : `${b.title || "zajęte"} ${timeOf(b.start)}`)).join(", ")}</b>.
            </span>
          </div>
        )}
        {waiters.length > 0 && (
          <div className="notice slim">
            <span>
              Na ten termin czeka: <b>{namesOf(named, waiters.map((w) => w.clientId))}</b>. Gdy odwołasz sesję, zobaczą wolny termin w aplikacji – albo wpisz od razu jedną z tych osób.
            </span>
          </div>
        )}
        {suggestPair.length > 0 && (
          <div className="notice slim">
            <span>
              {namesOf(named, [x.clientId ?? ""])} ma pakiet w parze z: <b>{namesOf(named, suggestPair)}</b>.
            </span>
            <button type="button" className="btn small" onClick={() => setX((p) => ({ ...p, kind: "para", partnerIds: suggestPair }))}>
              Zamień na sesję w parze
            </button>
          </div>
        )}
        {people.length > 1 && (
          <Field group label="Obecni na sesji" hint="Odznacz osobę, której nie było: sesja zejdzie z pakietu raz, a u tej osoby będzie widać nieobecność.">
            <div className="presence">
              {people.map((id) => (
                <label key={id} className="check">
                  <input id={`ses-present-${id}`} type="checkbox" checked={!(x.absentIds ?? []).includes(id)} onChange={(e) => toggleAbsent(id, e.target.checked)} />
                  {namesOf(named, [id])}
                </label>
              ))}
            </div>
            {people.every((id) => (x.absentIds ?? []).includes(id)) && <span className="warn-text small">Nikogo nie było – ustaw status „nieobecność”.</span>}
          </Field>
        )}
        {isNew && x.clientId && x.kind !== "konsultacja" && (
          <label className="check share-toggle">
            <input id="ses-repeat" type="checkbox" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} />
            <span>
              <b>Stały termin – {seriesLabel({ weekday: isoWeekday(dateOf(x.start)), time: timeOf(x.start) })}</b>
              <span className="muted small">Sesje powstaną same na {SERIES_WEEKS} tygodni do przodu i będą od razu potwierdzone. Klient tylko odwołuje terminy, w których go nie będzie.</span>
            </span>
          </label>
        )}
        {series && (
          <div className="notice slim">
            <span>
              Stały termin: <b>{seriesLabel(series)}</b>
              {series.status !== "active" ? " (zakończony)" : ""}. Zmiana tej sesji dotyczy tylko tego dnia.
            </span>
            {series.status === "active" && (
              <ConfirmButton className="btn ghost danger small" label="Zakończ stały termin" confirmLabel="Tak, zakończ" onConfirm={() => void s.endSeries(series.id).then(() => (s.toast("Zakończono stały termin"), onClose()))} />
            )}
          </div>
        )}
        <Field label="Status">
          <select
            id="ses-status"
            value={x.status}
            onChange={(e) => {
              const st = e.target.value as SessionStatus;
              // ręczne odwołanie w panelu: klient zobaczy, że odwołał trener
              setX((p) =>
                st === "cancelled" && p.status !== "cancelled"
                  ? { ...p, status: st, cancelledBy: p.cancelledBy ?? "trainer", cancelledAt: p.cancelledAt ?? Date.now() }
                  : st === "confirmed" && p.status === "requested"
                    ? { ...p, status: st, confirmedAt: Date.now() }
                    : { ...p, status: st },
              );
            }}
          >
            {(["requested", "confirmed", "done", "no-show", "cancelled"] as SessionStatus[]).map((st) => (
              <option key={st} value={st}>
                {statusLabel(st)}
              </option>
            ))}
          </select>
        </Field>
        {x.clientId && x.kind !== "konsultacja" && (
          <Field label="Rozliczenie" hint={billingHint}>
            <select id="ses-billing" value={x.packageId ?? ""} onChange={(e) => set("packageId", e.target.value || null)}>
              <option value="">Automatycznie z pakietu</option>
              {clientPkgs.map((b) => (
                <option key={b.pkg.id} value={b.pkg.id}>
                  {b.pkg.name} (od {b.pkg.purchasedAt}, zostało {b.remaining})
                </option>
              ))}
              <option value="none">Bez pakietu (nie rozliczaj)</option>
            </select>
          </Field>
        )}
        <Field label="Notatka">
          <input id="ses-note" value={x.note} onChange={(e) => set("note", e.target.value)} />
        </Field>
        {conflict && (
          <p className="error-text">
            Nakłada się na: {fmtSessionDate(conflict.start)} ({conflict.clientId ? (s.clients.find((c) => c.id === conflict.clientId)?.name ?? "klient") : "blokada"}).
          </p>
        )}
        <div className="form-actions">
          {!isNew && (
            <span className="grow">
              {x.seriesId || (x.clientId && x.status !== "cancelled" && session.start > toLocal(Date.now())) ? (
                // termin z klientem w przyszłości: odwołanie (klient dostaje informację w aplikacji, godzina zwalnia się dla listy oczekujących);
                // termin ze stałego terminu po usunięciu wróciłby przy kolejnym otwarciu panelu
                <ConfirmButton
                  label="Odwołaj termin"
                  confirmLabel="Tak, odwołaj"
                  onConfirm={() =>
                    void s.saveSession({ ...x, status: "cancelled", cancelledBy: "trainer", cancelledAt: Date.now(), lateCancel: false }).then(() => (s.toast("Odwołano termin – klient zobaczy to w aplikacji"), onClose()))
                  }
                />
              ) : (
                <ConfirmButton label="Usuń" confirmLabel="Tak, usuń" onConfirm={() => s.removeSession(x.id).then(() => (s.toast("Usunięto sesję"), onClose()))} />
              )}
            </span>
          )}
          {!isNew && x.clientId && x.status !== "cancelled" && (
            <button
              type="button"
              className="btn ghost"
              onClick={async () => {
                if (JSON.stringify(x) !== JSON.stringify(session)) await s.saveSession(x);
                onClose();
                go({ page: "sesja", id: x.id });
              }}
            >
              Prowadź sesję
            </button>
          )}
          {isNew && (
            <button type="button" className="btn ghost" onClick={onClose}>
              Anuluj
            </button>
          )}
          <button className="btn">{isNew ? (repeat ? "Dodaj stały termin" : "Dodaj") : "Zapisz"}</button>
        </div>
      </form>
    </Modal>
  );
}

function AvailabilityForm({ value, onClose }: { value: Availability; onClose: () => void }) {
  const s = useStore();
  const studio = useStudioRules();
  const org = useOrg();
  const open = studio.openHours;
  const [a, setA] = useState<Availability>(value);
  const setDay = (k: (typeof DAY_KEYS)[number], w: [string, string] | undefined) => setA((p) => ({ ...p, days: { ...p.days, [k]: w } }));
  return (
    <Modal title="Godziny pracy i rezerwacje" onClose={onClose}>
      <form
        className="form"
        onSubmit={async (e) => {
          e.preventDefault();
          const days = Object.fromEntries(Object.entries(a.days).filter(([, w]) => w && minutesOf(w[1]) > minutesOf(w[0])));
          await s.saveAvailability({ ...a, days });
          s.toast(open ? "Zapisano godziny pracy (w ramach godzin otwarcia studia)" : "Zapisano godziny pracy");
          onClose();
        }}
      >
        {open && (
          <p className="muted small" style={{ margin: 0 }}>
            Godziny otwarcia studia:{" "}
            {DAY_KEYS.map((k, i) => (open[k] ? `${WEEKDAYS[i]} ${open[k]![0]}–${open[k]![1]}` : null))
              .filter(Boolean)
              .join(", ")}
            . Godziny pracy poza nimi zostaną przycięte.
          </p>
        )}
        <div className="hours-grid">
          {DAY_KEYS.map((k, i) => {
            const w = a.days[k];
            return (
              <div key={k} className="hours-row">
                <label className="check">
                  <input id={`av-on-${k}`} type="checkbox" checked={!!w} onChange={(e) => setDay(k, e.target.checked ? ["08:00", "20:00"] : undefined)} />
                  {WEEKDAYS[i]}
                </label>
                {w ? (
                  <>
                    <TimeInput id={`av-from-${k}`} value={w[0]} label={`${WEEKDAYS[i]} od`} onChange={(v) => setDay(k, [v, w[1]])} />
                    <span className="muted">–</span>
                    <TimeInput id={`av-to-${k}`} value={w[1]} label={`${WEEKDAYS[i]} do`} onChange={(v) => setDay(k, [w[0], v])} />
                  </>
                ) : (
                  <span className="muted small">wolne</span>
                )}
              </div>
            );
          })}
        </div>
        <label className="check">
          <input id="av-self" type="checkbox" checked={a.selfBooking} onChange={(e) => setA({ ...a, selfBooking: e.target.checked })} />
          Klienci mogą prosić o termin w aplikacji
        </label>
        <div className="grid2">
          <Field label="Długość terminu">
            <select id="av-slot" value={a.slotMin} onChange={(e) => setA({ ...a, slotMin: Number(e.target.value) })}>
              {[30, 45, 60, 90].map((m) => (
                <option key={m} value={m}>
                  {m} min
                </option>
              ))}
            </select>
          </Field>
          <Field label="Rezerwacja do przodu" hint="dni">
            <input id="av-days" type="number" min={1} max={60} disabled={studio.centralRules} value={a.bookingDays} onChange={(e) => setA({ ...a, bookingDays: Math.max(1, Number(e.target.value) || 14) })} />
          </Field>
        </div>
        <div className="grid2">
          <Field label="Najwcześniej przed sesją" hint="godzin wyprzedzenia przy prośbie">
            <input id="av-notice" type="number" min={0} max={168} disabled={studio.centralRules} value={a.minNoticeHours} onChange={(e) => setA({ ...a, minNoticeHours: Math.max(0, Number(e.target.value) || 0) })} />
          </Field>
          <Field label="Odwołanie przez klienta" hint="najpóźniej tyle godzin przed">
            <input id="av-cancel" type="number" min={0} max={168} disabled={studio.centralRules} value={a.cancelHours} onChange={(e) => setA({ ...a, cancelHours: Math.max(0, Number(e.target.value) || 0) })} />
          </Field>
        </div>
        {studio.centralRules && (
          <p className="muted small" style={{ margin: 0 }}>
            {org.admin ? "Zasady rezerwacji i odwołań zmienisz w Ustawieniach (wspólne dla wszystkich trenerów)." : "Zasady rezerwacji i odwołań ustala właściciel studia."}
          </p>
        )}
        <div className="form-actions">
          <button type="button" className="btn ghost" onClick={onClose}>
            Anuluj
          </button>
          <button className="btn">Zapisz</button>
        </div>
      </form>
    </Modal>
  );
}
