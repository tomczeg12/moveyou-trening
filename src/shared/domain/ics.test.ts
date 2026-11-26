import { describe, expect, it } from "vitest";
import ICAL from "ical.js";
import { addMinutesLocal, buildFeed, busyFromIcs, fold, localIn, utcOfWall, type FeedRow } from "../../../supabase/functions/kalendarz/ics";

// Fragment kalendarza w formacie, jaki daje „adres prywatny w formacie iCal” w Google Calendar.
const GOOGLE = [
  "BEGIN:VCALENDAR",
  "PRODID:-//Google Inc//Google Calendar 70.9054//EN",
  "VERSION:2.0",
  "X-WR-TIMEZONE:Europe/Warsaw",
  "BEGIN:VTIMEZONE",
  "TZID:Europe/Warsaw",
  "BEGIN:DAYLIGHT",
  "TZOFFSETFROM:+0100",
  "TZOFFSETTO:+0200",
  "TZNAME:CEST",
  "DTSTART:19700329T020000",
  "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU",
  "END:DAYLIGHT",
  "BEGIN:STANDARD",
  "TZOFFSETFROM:+0200",
  "TZOFFSETTO:+0100",
  "TZNAME:CET",
  "DTSTART:19701025T030000",
  "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU",
  "END:STANDARD",
  "END:VTIMEZONE",
  // co tydzień we wtorek 12:00–13:30 od października; 8 grudnia usunięte, 15 grudnia przeniesione na 14:00
  "BEGIN:VEVENT",
  "DTSTART;TZID=Europe/Warsaw:20261006T120000",
  "DTEND;TZID=Europe/Warsaw:20261006T133000",
  "RRULE:FREQ=WEEKLY;BYDAY=TU;COUNT=20",
  "EXDATE;TZID=Europe/Warsaw:20261208T120000",
  "UID:basen@google.com",
  "SUMMARY:Basen\\, Ewa",
  "TRANSP:OPAQUE",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART;TZID=Europe/Warsaw:20261215T140000",
  "DTEND;TZID=Europe/Warsaw:20261215T150000",
  "RECURRENCE-ID;TZID=Europe/Warsaw:20261215T120000",
  "UID:basen@google.com",
  "SUMMARY:Basen (później)",
  "END:VEVENT",
  // urlop: 2 dni całodniowe, zajęte
  "BEGIN:VEVENT",
  "DTSTART;VALUE=DATE:20261203",
  "DTEND;VALUE=DATE:20261205",
  "UID:urlop@google.com",
  "SUMMARY:Urlop",
  "TRANSP:OPAQUE",
  "END:VEVENT",
  // święto/urodziny: całodniowe „wolny” (domyślne w Google) – nie blokuje
  "BEGIN:VEVENT",
  "DTSTART;VALUE=DATE:20261201",
  "DTEND;VALUE=DATE:20261202",
  "UID:urodziny@google.com",
  "SUMMARY:Urodziny Ani",
  "TRANSP:TRANSPARENT",
  "END:VEVENT",
  // w UTC (zima: +1 h)
  "BEGIN:VEVENT",
  "DTSTART:20261202T090000Z",
  "DTEND:20261202T094500Z",
  "UID:dentysta@google.com",
  "SUMMARY:Dentysta",
  "END:VEVENT",
  // inna strefa bez VTIMEZONE (Nowy Jork 9:00 = 15:00 w Polsce)
  "BEGIN:VEVENT",
  "DTSTART;TZID=America/New_York:20261210T090000",
  "DTEND;TZID=America/New_York:20261210T100000",
  "UID:call@google.com",
  "SUMMARY:Rozmowa z USA",
  "END:VEVENT",
  // odwołane
  "BEGIN:VEVENT",
  "DTSTART;TZID=Europe/Warsaw:20261211T100000",
  "DTEND;TZID=Europe/Warsaw:20261211T110000",
  "UID:odwolane@google.com",
  "STATUS:CANCELLED",
  "SUMMARY:Odwołane",
  "END:VEVENT",
  // sesja MOVEYOU, która wróciła z Google – pomijana
  "BEGIN:VEVENT",
  "DTSTART;TZID=Europe/Warsaw:20261211T180000",
  "DTEND;TZID=Europe/Warsaw:20261211T190000",
  "UID:s1@trening.moveyou.pl",
  "SUMMARY:Ewa",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

const FROM = utcOfWall(2026, 12, 1, 0, 0);
const TO = utcOfWall(2026, 12, 31, 0, 0);

describe("odczyt kalendarza Google", () => {
  const busy = busyFromIcs(ICAL, GOOGLE, FROM, TO);
  const at = (start: string) => busy.filter((b) => b.start === start);

  it("powtarzające się wydarzenie z usuniętym i przeniesionym powtórzeniem", () => {
    const basen = busy.filter((b) => b.title.startsWith("Basen"));
    expect(basen.map((b) => `${b.start}/${b.durationMin}`)).toEqual(["2026-12-01T12:00/90", "2026-12-15T14:00/60", "2026-12-22T12:00/90", "2026-12-29T12:00/90"]);
    expect(at("2026-12-01T12:00")[0].title).toBe("Basen, Ewa");
  });

  it("całodniowe: zajęte blokują każdy dzień, „wolne” są pomijane", () => {
    expect(busy.filter((b) => b.allDay).map((b) => `${b.start}/${b.durationMin}`)).toEqual(["2026-12-03T00:00/1440", "2026-12-04T00:00/1440"]);
    expect(busy.some((b) => b.title === "Urodziny Ani")).toBe(false);
  });

  it("strefy czasowe: UTC i strefa bez definicji w pliku", () => {
    expect(at("2026-12-02T10:00")[0]).toMatchObject({ title: "Dentysta", durationMin: 45 });
    expect(at("2026-12-10T15:00")[0]).toMatchObject({ title: "Rozmowa z USA", durationMin: 60 });
  });

  it("pomija odwołane i sesje MOVEYOU", () => {
    expect(busy.some((b) => b.title === "Odwołane")).toBe(false);
    expect(at("2026-12-11T18:00")).toEqual([]);
  });

  it("tylko okno czasu", () => {
    const early = busyFromIcs(ICAL, GOOGLE, utcOfWall(2026, 10, 1, 0, 0), utcOfWall(2026, 10, 14, 0, 0));
    expect(early.map((b) => b.start)).toEqual(["2026-10-06T12:00", "2026-10-13T12:00"]);
  });
});

describe("link z sesjami MOVEYOU", () => {
  const row = (p: Partial<FeedRow>): FeedRow => ({
    scope: "trainer",
    id: "s1",
    start: "2026-12-02T10:00",
    duration_min: 60,
    status: "confirmed",
    kind: "1:1",
    note: "",
    updated_at: 1_790_000_000_000,
    people: [{ name: "Ewa Nowak", absent: false }],
    trainer_name: null,
    me_absent: false,
    ...p,
  });
  const ics = buildFeed(
    [
      row({}),
      row({ id: "s2", kind: "para", people: [{ name: "Ewa Nowak", absent: false }, { name: "Jan Para", absent: true }], note: "kolano; uważać, lekko" }),
      row({ id: "s3", status: "cancelled" }),
      row({ id: "s4", status: "requested", start: "2026-12-31T23:30" }),
    ],
    { name: "MOVEYOU – sesje", appUrl: "https://trening.moveyou.pl", now: Date.UTC(2026, 10, 26) },
  );
  const ev = (id: string) => ics.slice(ics.indexOf(`UID:${id}@`), ics.indexOf("END:VEVENT", ics.indexOf(`UID:${id}@`)));

  it("czytelny dla biblioteki kalendarza i z poprawnymi godzinami", () => {
    const back = busyFromIcs(ICAL, ics.replace(/@trening\.moveyou\.pl/g, "@x"), FROM, utcOfWall(2027, 1, 2, 0, 0));
    expect(back.map((b) => `${b.start}/${b.durationMin}`)).toEqual(["2026-12-02T10:00/60", "2026-12-02T10:00/60", "2026-12-31T23:30/60"]);
    expect(ics).toContain("X-WR-CALNAME:MOVEYOU – sesje");
    expect(ics.split("\r\n").every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
  });

  it("tytuły i statusy", () => {
    expect(ev("s1")).toContain("SUMMARY:Ewa Nowak");
    expect(ev("s1")).toContain("STATUS:CONFIRMED");
    expect(ev("s2")).toContain("SUMMARY:Ewa Nowak (bez: Jan Para)");
    expect(ev("s2").replace(/\r\n /g, "")).toContain("Notatka: kolano\\; uważać\\, lekko");
    expect(ev("s3")).toContain("STATUS:CANCELLED");
    expect(ev("s4")).toContain("STATUS:TENTATIVE");
    expect(ev("s4")).toContain("DTEND;TZID=Europe/Warsaw:20270101T003000");
  });

  it("podopieczny: bez danych innych osób", () => {
    const k = buildFeed([row({ scope: "client", people: [], trainer_name: "Anna Trenerka" }), row({ scope: "client", id: "s5", me_absent: true })], { name: "x", appUrl: "https://a" });
    expect(k).toContain("SUMMARY:Trening MOVEYOU");
    expect(k).toContain("Anna Trenerka");
    expect(k).not.toContain("Ewa");
    expect(k.slice(k.indexOf("UID:s5"))).toContain("STATUS:CANCELLED");
  });
});

describe("pomocnicze", () => {
  it("czas lokalny i zmiana czasu", () => {
    expect(localIn(Date.UTC(2026, 6, 1, 8, 0))).toBe("2026-07-01T10:00");
    expect(localIn(utcOfWall(2026, 3, 29, 3, 30))).toBe("2026-03-29T03:30");
    expect(addMinutesLocal("2026-12-31T23:30", 60)).toBe("2027-01-01T00:30");
  });
  it("zawijanie długich linii z polskimi znakami", () => {
    const l = "DESCRIPTION:" + "żółć ".repeat(40);
    const f = fold(l);
    expect(f.split("\r\n").every((x) => new TextEncoder().encode(x).length <= 75)).toBe(true);
    expect(f.replace(/\r\n /g, "")).toBe(l);
  });
});
