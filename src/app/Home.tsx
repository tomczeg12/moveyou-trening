import { IntakeCard } from "./Intake";
import { PushCard } from "./Push";
import { useEffect, useState } from "react";
import { itemLabel, parseDate, variantForWeek } from "../shared/domain/plan";
import { planWeek, useApp, weekItems } from "./AthleteApp";
import { fmtDay, fmtKg, fmtT, notifyState, notifyStateAsync, requestNotify } from "./util";
import { fmtSessionDate, freeSlots, kindLabel, statusLabel, toMs, upcoming } from "../shared/domain/calendar";
import { seriesLabel } from "../shared/domain/series";
import { InstallBanner, isIOS } from "./Install";
import { isNative } from "./native";

const reserveText = (rir: string) => `${rir.replace("-", "–")} powt.`;

export function Home() {
  const app = useApp();
  const { data, logs, local } = app;
  const program = data.program;
  const [pick, setPick] = useState<string | null>(null);
  // podgląd innego tygodnia planu (klik w pasek tygodni); null = bieżący tydzień
  const [viewWeek, setViewWeek] = useState<number | null>(null);
  const [notif, setNotif] = useState(notifyState());
  useEffect(() => {
    void notifyStateAsync().then(setNotif);
  }, []);
  // ukryty komentarz trenera (krzyżyk na karcie): nowy albo zmieniony komentarz pokaże się znowu
  const [hiddenComments, hideCommentKey] = useHidden(HIDDEN_COMMENTS_KEY);
  const hideComment = (l: { id: string; trainerComment?: string }) => hideCommentKey(commentKey(l));

  if (!program)
    return (
      <section>
        <div className="card empty">
          <strong>Czekamy na plan</strong>
          <p className="muted">Trener jeszcze nie przypisał Ci planu. Gdy to zrobi, zobaczysz tu dzisiejszy trening.</p>
        </div>
      </section>
    );

  const week = planWeek(data);
  const notStarted = week === 0;
  const wk = Math.max(1, week);
  const shown = viewWeek ?? wk;
  const preview = shown !== wk;
  const variant = variantForWeek(shown);
  const doneIn = (w: number) => new Set(logs.filter((l) => l.programId === program.id && l.week === w).map((l) => l.trainingId));
  const done = doneIn(shown);
  const suggested = program.trainings.find((t) => !done.has(t.id))?.id ?? program.trainings[0]?.id;
  const tid = pick ?? suggested;
  const training = program.trainings.find((t) => t.id === tid);
  const items = weekItems(training, shown);
  const act = local.active;
  const lastComment = logs.find((l) => l.trainerComment);
  const varLabels = program.trainings.flatMap((t) => t.items.filter((i) => i.variant === variant).map(itemLabel));
  const uniqueVar = [...new Set(varLabels)].sort().join(", ");
  const finished = !preview && week === program.weeks && program.trainings.every((t) => done.has(t.id));

  const lastTop = (exId: string) => {
    const l = logs.find((x) => x.sets.some((s) => s.exerciseId === exId && s.kg > 0));
    if (!l) return null;
    return l.sets.filter((s) => s.exerciseId === exId).reduce((a, b) => (b.kg > a.kg ? b : a));
  };

  return (
    <div className="home">
        {!act && app.liveNote && (
          <div className="live-offer done" role="status">
            <span>
              <b>{app.liveNote}</b>
            </span>
            <button className="btn ghost small" onClick={app.clearLiveNote}>
              OK
            </button>
          </div>
        )}
        {!act && app.liveOffer && (
          <div className="live-offer" role="status">
            <span>
              <b>
                <i aria-hidden /> Trener prowadzi Twój trening
              </b>
              <small>
                {program.trainings.find((t) => t.id === app.liveOffer!.trainingId)?.name.split("·")[0].trim() ?? "Trening"} · tydzień {app.liveOffer.week} · zapisane serie: {app.liveOffer.sets.filter((x) => !x.removed).length}
              </small>
            </span>
            <button className="btn primary block" onClick={app.joinLive}>
              Dołącz do treningu
            </button>
          </div>
        )}
      <div className="hero h-side">
        <div className="eyebrow">{notStarted ? "Plan startuje" : "Tydzień planu"}</div>
        <div className="weekrow">
          {notStarted ? (
            <div className="weekbig num" style={{ fontSize: 64 }}>
              {program.startDate ? new Date(parseDate(program.startDate)).toLocaleDateString("pl-PL", { day: "numeric", month: "long" }) : "wkrótce"}
            </div>
          ) : (
            <div className="weekbig num">
              {String(week).padStart(2, "0")}
              <small>/{program.weeks}</small>
            </div>
          )}
        </div>
        <div className="weekbar" style={{ gridTemplateColumns: `repeat(${program.weeks}, 1fr)` }} aria-label="Postęp tygodni">
          {Array.from({ length: program.weeks }, (_, i) => {
            const w = i + 1, d = doneIn(w);
            const full = program.trainings.length > 0 && program.trainings.every((t) => d.has(t.id));
            const half = !full && d.size > 0;
            return (
              <button
                key={w}
                type="button"
                id={`wk-${w}`}
                className={`wb ${full ? "full" : ""} ${w === week ? "cur" : ""} ${w === shown && preview ? "sel" : ""}`}
                title={w === wk ? `Tydzień ${w} (bieżący)` : `Pokaż ćwiczenia tygodnia ${w}`}
                aria-pressed={w === shown}
                onClick={() => setViewWeek(w === wk ? null : w)}
              >
                {half && <i className="h" />}
                <span>{w}</span>
              </button>
            );
          })}
        </div>
        <p className="variant">
          {program.name}
          {uniqueVar && (
            <>
              <br />
              Wariant <b>{variant}</b>: {preview ? `w tygodniu ${shown}` : "w tym tygodniu"} <b>{uniqueVar}</b>, reszta na każdym treningu.
            </>
          )}
        </p>
        {finished && (
          <p className="variant">
            <b style={{ color: "var(--good)" }}>Cały plan zrobiony.</b> Trener przygotuje kolejny blok.
          </p>
        )}
      </div>

      {act && (
        <section className="h-main">
          <div className="resume">
            <div>
              <strong>Trening w toku</strong>
              {app.training(act.trainingId)?.name ?? "Trening"} · {act.sets.length} serii zapisanych
            </div>
            <button className="btn small" onClick={() => app.go("workout")}>
              Wróć
            </button>
          </div>
        </section>
      )}

      <Welcome />
      <IntakeCard />
      <PushCard />
      <InstallBanner />
      <TermChanges />
      <NextSession />

      {lastComment && !hiddenComments.includes(commentKey(lastComment)) && (
        <section className="h-side">
          <div className="card coach dismissable">
            <button className="card-x" aria-label="Ukryj komentarz trenera (zostaje w Historii)" title="Ukryj (komentarz zostaje w Historii)" onClick={() => hideComment(lastComment)}>
              ×
            </button>
            <div className="eyebrow">Od trenera · {fmtDay(lastComment.startedAt)}</div>
            <p>{lastComment.trainerComment}</p>
          </div>
        </section>
      )}

      <section className="stack h-main h-train">
        {program.trainings.length > 1 && (
          <div className="seg" role="group" aria-label="Wybierz trening" style={{ gridTemplateColumns: `repeat(${Math.min(3, program.trainings.length)}, 1fr)` }}>
            {program.trainings.map((t) => (
              <button key={t.id} aria-pressed={t.id === tid} onClick={() => setPick(t.id)}>
                <strong>{t.name.split("·")[0].trim()}</strong>
                {t.name.includes("·") && <small>{t.name.split("·").slice(1).join("·").trim()}</small>}
                {done.has(t.id) && <span className="ok">✓ zrobiony {preview ? `w tygodniu ${shown}` : "w tym tygodniu"}</span>}
              </button>
            ))}
          </div>
        )}
        <div className="card">
          <div className="eyebrow">
            {preview ? `Tydzień ${shown} – podgląd` : "Dzisiaj"} · {items.length} ćwiczeń · {items.reduce((s, e) => s + e.sets, 0)} serii
          </div>
          <ul className="exlist">
            {items.map((it) => {
              const ex = app.exercise(it.exerciseId);
              const top = lastTop(it.exerciseId);
              return (
                <li key={it.id}>
                  <div className={`tag ${it.variant ? "" : "always"}`}>{itemLabel(it)}</div>
                  <div>
                    <div className="exname">{ex?.name ?? "Ćwiczenie"}</div>
                    <div className="exmeta">
                      {it.sets} × {it.reps}
                      {ex?.unilateral ? " na stronę" : ""} · przerwa {fmtT(app.restFor(it))} · zapas {reserveText(it.rir)}
                    </div>
                    {it.targetKg != null && (!top || it.targetKg > top.kg) ? (
                      <div className="exlast new">Nowy ciężar od trenera: {fmtKg(it.targetKg)} kg</div>
                    ) : (
                      top && (
                        <div className="exlast">
                          Ostatnio: {fmtKg(top.kg)} kg × {top.reps}
                        </div>
                      )
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
        {preview ? (
          <button id="wk-back" className="btn ghost big block" onClick={() => setViewWeek(null)}>
            Wróć do bieżącego tygodnia ({wk})
          </button>
        ) : (
          !act &&
          training && (
            <button className="btn primary big block" disabled={!items.length} onClick={() => app.startWorkout(training.id, wk)}>
              Zaczynamy {training.name.split("·")[0].trim()}
            </button>
          )
        )}
        {isIOS() && !isNative() ? (
          // iPhone (Safari / ekran główny): iOS zatrzymuje stronę w tle, więc powiadomienie z telefonu nie przyjdzie.
          <p className="muted small ios-hint">Na iPhonie zostaw ekran włączony podczas treningu – aplikacja nie wygasi go sama i da sygnał dźwiękowy na koniec przerwy (także przy wyciszonym telefonie).</p>
        ) : (
          notif === "default" && (
            <button
              className="btn ghost block"
              onClick={async () => {
                setNotif(await requestNotify());
              }}
            >
              Włącz powiadomienie o końcu przerwy
            </button>
          )
        )}
      </section>

      <section className="h-side">
        <details className="rules">
          <summary>Jak czytać plan</summary>
          {/* treść punktu w jednym elemencie: wiersz jest flexem (gwiazdka + tekst), a pogrubienia nie mogą być osobnymi kolumnami */}
          <ul>
            {program.description && (
              <li>
                <span>{program.description}</span>
              </li>
            )}
            <li>
              <span>
                Tygodnie nieparzyste to ćwiczenia z końcówką <b>1</b>, parzyste z końcówką <b>2</b>. Pozostałe robisz na każdym treningu.
              </span>
            </li>
            <li>
              <span>
                Zawsze zapisuj <b>ciężar i liczbę powtórzeń</b>. Trener widzi każdy trening.
              </span>
            </li>
            <li>
              <span>
                <b>Zapas (RIR)</b> to liczba powtórzeń, które dałbyś radę jeszcze zrobić. „1–2” oznacza, że kończysz serię, gdy zostały Ci jeszcze 1–2 powtórzenia.
              </span>
            </li>
            <li>
              <span>Gdy sprzęt jest zajęty, użyj przycisku „Zamień ćwiczenie”. Trener zobaczy, które ćwiczenie było zamiast.</span>
            </li>
          </ul>
        </details>
      </section>
    </div>
  );
}

function NextSession() {
  const app = useApp();
  // sesja w parze, z której zrezygnowała ta osoba, nie jest już „jej najbliższą sesją”
  const me = app.data.client.id;
  const next = upcoming(app.data.sessions, Date.now()).filter((x) => !(x.absentIds ?? []).includes(me))[0];
  // ukryta karta (krzyżyk): dotyczy tej sesji w tym stanie – następna sesja, nowy termin albo potwierdzenie pokażą ją znowu
  const [hidden, hide] = useHidden(HIDDEN_SESSIONS_KEY);
  if (!next) return null;
  const key = `${next.id}:${next.start}:${next.status}`;
  if (hidden.includes(key)) return null;
  return (
    <section className="h-side">
      <div className="card next-sess dismissable">
        <button className="next-sess-open" onClick={() => app.go("sessions")}>
          <span className="eyebrow">Najbliższa sesja</span>
          <b className="num">{fmtSessionDate(next.start)}</b>
          <span className="muted small">
            {next.status === "confirmed" ? kindLabel(next.kind) : statusLabel(next.status)}
            {(next.absentIds ?? []).length > 0 && " · druga osoba z pary nie przyjdzie"}
          </span>
        </button>
        <button className="card-x" aria-label="Ukryj kartę najbliższej sesji (sesja zostaje w zakładce Sesje)" title="Ukryj (sesja zostaje w zakładce Sesje)" onClick={() => hide(key)}>
          ×
        </button>
      </div>
    </section>
  );
}

const SEEN_KEY = "moveyou-seen-changes";
const loadSeen = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]") as string[];
  } catch {
    return [];
  }
};

/**
 * Zmiany od trenera (zamiast powiadomień push): odwołane przez trenera sesje i decyzje o stałym terminie
 * z ostatnich 14 dni. Znikają po „OK, widzę”.
 */
function TermChanges() {
  const app = useApp();
  const [seen, setSeen] = useState<string[]>(loadSeen);
  const since = Date.now() - 14 * 864e5;
  const items = [
    ...app.data.sessions
      .filter((x) => x.cancelledBy === "trainer" && (x.cancelledAt ?? 0) >= since && toMs(x.start) >= Date.now() - 864e5)
      .map((x) => ({ key: `c:${x.id}:${x.cancelledAt}`, text: x.rejected ? `Trener nie przyjął prośby o termin ${fmtSessionDate(x.start)}. Wybierz inną godzinę w „Sesje”.` : `Trener odwołał sesję ${fmtSessionDate(x.start)}.` })),
    ...app.data.sessions
      .filter((x) => x.status === "confirmed" && x.createdBy === "client" && (x.confirmedAt ?? 0) >= since && toMs(x.start) >= Date.now())
      .map((x) => ({ key: `ok:${x.id}`, text: `Trener potwierdził termin ${fmtSessionDate(x.start)}.` })),
    ...app.data.series
      .filter((r) => r.createdBy === "client" && r.updatedAt >= since && (r.status === "active" || r.status === "rejected"))
      .map((r) => ({
        key: `s:${r.id}:${r.status}`,
        text: r.status === "active" ? `Trener potwierdził Twój stały termin: ${seriesLabel(r)}. Sesje są już w kalendarzu.` : `Trener nie przyjął prośby o stały termin ${seriesLabel(r)}. Napisz do niego.`,
      })),
    // lista oczekujących: zwolniona godzina (wolna w kalendarzu trenera)
    ...app.data.waitlist
      .filter((w) => toMs(w.start) > Date.now() && freeSlots(app.data.availability, app.data.busy, Date.now(), w.durationMin).some((d) => d.slots.includes(w.start)))
      .map((w) => ({ key: `w:${w.id}`, text: `Zwolnił się termin ${fmtSessionDate(w.start)}, na który czekasz – zarezerwuj w „Sesje”.` })),
    ...app.data.series
      .filter((r) => r.status === "ended" && r.endedBy === "trainer" && r.updatedAt >= since)
      .map((r) => ({ key: `e:${r.id}`, text: `Trener zakończył stały termin ${seriesLabel(r)}.` })),
  ].filter((i) => !seen.includes(i.key));
  if (!items.length) return null;
  const ok = () => {
    const next = [...seen, ...items.map((i) => i.key)].slice(-200);
    setSeen(next);
    try {
      localStorage.setItem(SEEN_KEY, JSON.stringify(next));
    } catch {
      /* bez pamięci: komunikat wróci po odświeżeniu */
    }
  };
  return (
    <section className="h-side">
      <div className="card changes">
        <div className="eyebrow">Zmiany w terminach</div>
        <ul>
          {items.map((i) => (
            <li key={i.key}>{i.text}</li>
          ))}
        </ul>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="btn small primary" onClick={() => app.go("sessions")}>
            Moje sesje
          </button>
          <button className="btn small ghost" onClick={ok}>
            OK, widzę
          </button>
        </div>
      </div>
    </section>
  );
}

const HIDDEN_COMMENTS_KEY = "moveyou-hidden-comments";
const HIDDEN_SESSIONS_KEY = "moveyou-hidden-sessions";

/** Karty ukryte krzyżykiem (zapamiętane w tym urządzeniu): lista kluczy i ukrycie kolejnej. */
function useHidden(storageKey: string): [string[], (key: string) => void] {
  const [list, setList] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(storageKey) ?? "[]") as string[];
    } catch {
      return [];
    }
  });
  const hide = (key: string) => {
    const next = [...list.filter((k) => k !== key), key].slice(-100);
    setList(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      /* bez pamięci: karta wróci po odświeżeniu */
    }
  };
  return [list, hide];
}
/** Klucz komentarza: trening + treść (zmiana treści = nowy komentarz). */
function commentKey(l: { id: string; trainerComment?: string }): string {
  const t = l.trainerComment ?? "";
  let h = 0;
  for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0;
  return `${l.id}:${h}`;
}

const WELCOME_KEY = "moveyou-welcome-seen";

/** Pierwsze wejście: jak korzystać z aplikacji (5 punktów), znika po „OK, zaczynam”. */
function Welcome() {
  const app = useApp();
  const [seen, setSeen] = useState(() => {
    try {
      return localStorage.getItem(WELCOME_KEY) === "1";
    } catch {
      return false;
    }
  });
  if (seen) return null;
  const ok = () => {
    setSeen(true);
    try {
      localStorage.setItem(WELCOME_KEY, "1");
    } catch {
      /* ignoruj */
    }
  };
  return (
    <section className="h-side">
      <div className="card welcome">
        <div className="eyebrow">Witaj{app.data.client.name ? `, ${app.data.client.name.split(" ")[0]}` : ""}</div>
        <h3>Jak to działa</h3>
        <ul>
          <li>
            <b>Trening:</b> wybierz trening i stuknij „Zaczynamy”. Po każdej serii wpisz ciężar i powtórzenia – przerwa odlicza się sama.
          </li>
          <li>
            <b>Plan sam się zmienia:</b> w tygodnie nieparzyste robisz ćwiczenia z „1”, w parzyste z „2”. Aplikacja pokazuje właściwe.
          </li>
          <li>
            <b>Sesje:</b> rezerwujesz i odwołujesz terminy z trenerem (bezpłatnie do {app.data.availability.cancelHours} h przed), możesz poprosić o stały termin.
          </li>
          <li>
            <b>Postępy:</b> statystyki i rekordy liczą się same; pomyłkę w zapisanym treningu poprawisz w Historii.
          </li>
          <li>
            <b>Bez zasięgu?</b> Trening zapisze się w telefonie i wyśle sam, gdy wróci internet.
          </li>
        </ul>
        <button className="btn small primary" onClick={ok}>
          OK, zaczynam
        </button>
      </div>
    </section>
  );
}
