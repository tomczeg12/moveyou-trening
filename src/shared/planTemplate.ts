// Szablon Excela do importu planu: ten sam układ, który rozpoznaje parsePlanSheet (importPlan.ts).
// Trener pobiera plik, wypełnia go i wgrywa w „Importuj z Excela”.

export const TEMPLATE_WEEKS = 12;
export const TEMPLATE_FILE = "szablon-planu-moveyou.xlsx";

const HEADER = ["Ćwiczenie", "Seria", "Powtórzenia", "Przerwa", "Ciężar (kg)", "RIR (zapas powt.)", "Link do filmu", ...Array.from({ length: TEMPLATE_WEEKS }, (_, i) => `Tydzień ${i + 1}`)];

type Row = (string | number)[];

/** Zawartość arkusza „Plan”: tytuł, nagłówek, dwa przykładowe treningi z rotacją A1/A2. */
export const TEMPLATE_ROWS: Row[] = [
  ["Imię klienta"],
  HEADER,
  ["Trening 1 · samodzielnie"],
  ["A1. Wyciskanie sztangi na ławce płaskiej", 3, "6-8", "2 min", "", "1-2"],
  ["A2. Wyciskanie hantli na ławce płaskiej", 3, "8-12", "2 min", "", "1-2"],
  ["B1. Wiosłowanie hantlami naprzemiennie, leżąc na ławce", 3, "8-12", "90 s", "", "1-2"],
  ["B2. Przyciąganie jednorącz linki wyciągu poziomo, siedząc", 3, "10-12 na rękę", "90 s", "", "1-2"],
  ["C1. Leg press", 3, "8-12", "90 s", 100, "2-3"],
  ["D1. Wznosy hantli bokiem", 2, "12-15", "60 s", "", "0-1"],
  [],
  ["Trening 2 · z trenerem"],
  ["A1. Przysiad ze sztangą", 3, "6-8", "2 min", "", "2-3"],
  ["A2. Bułgarski przysiad wykroczny", 3, "8-10 na nogę", "90 s", "", "1-2"],
  ["B1. RDL – rumuński martwy ciąg", 3, "8-12", "2 min", "", "2-3"],
  ["C1. Podciąganie nachwytem", 3, "6-10", "2 min", "", "1-2"],
  ["D1. Hip thrust", 3, "10-12", "90 s", "", "1-2"],
  ["E1. Face pull", 2, "12-15", "60 s", "", "0-1"],
];

export const TEMPLATE_HELP: string[] = [
  "Jak wypełnić szablon planu MOVEYOU",
  "",
  "0. Pierwszy wiersz: imię klienta albo nazwa planu – po imporcie szablon nazywa się „Plan · …”.",
  "1. Każdy trening zaczyna się wierszem z samą nazwą w kolumnie „Ćwiczenie”, np. „Trening 1”, „Trening 2” albo „Dzień A”.",
  "1a. Rodzaj treningu dopisz po nazwie: „Trening 1 · samodzielnie” albo „Trening 2 · z trenerem” (albo wpisz „samodzielnie” / „z trenerem” w kolumnie obok nazwy). Klient zobaczy w aplikacji, który trening robi sam.",
  "2. Ćwiczenie zapisz jako: litera grupy + numer wariantu + kropka + nazwa, np. „A1. Wyciskanie sztangi na ławce płaskiej”.",
  "3. Para A1 i A2 rotuje co tydzień: A1 w tygodnie nieparzyste, A2 w parzyste. Ćwiczenie bez pary (np. samo C1) jest na każdym treningu.",
  "4. Powtórzenia: „8-12” albo „10 na rękę”. Przerwa: „2 min” albo „90 s”.",
  "5. Ciężar w kg jest opcjonalny – aplikacja podpowie go klientowi jako ciężar od trenera.",
  "6. RIR to zapas powtórzeń do upadku, np. „1-2”. Może być też skala 1–10 (np. „8-9”) – zamienię ją na zapas.",
  "7. Link do filmu (np. YouTube) jest opcjonalny. Ćwiczenia z bazy mają już swoje filmy.",
  "8. Liczba kolumn „Tydzień” = długość planu. Usuń albo dopisz kolumny; mogą zostać puste.",
  "9. Nazwy ćwiczeń dopasuję do bazy nawet z literówkami. Przed zapisem zobaczysz podgląd i zmienisz dopasowanie; nowe ćwiczenia trafią do bazy.",
  "10. Możesz dodać kolejne arkusze z innymi planami – przy imporcie wybierzesz arkusz.",
];

/** Buduje plik .xlsx (ExcelJS ładuje się dopiero przy pobraniu). */
export async function buildPlanTemplate(): Promise<ArrayBuffer> {
  const mod = await import("exceljs");
  const ExcelJS = (mod as unknown as { default?: typeof mod }).default ?? mod;
  const wb = new ExcelJS.Workbook();
  wb.creator = "MOVEYOU";

  const ws = wb.addWorksheet("Plan", { views: [{ state: "frozen", ySplit: 2 }] });
  ws.columns = HEADER.map((_, i) => ({ width: i === 0 ? 56 : i === 6 ? 30 : i < 6 ? 14 : 11 }));
  TEMPLATE_ROWS.forEach((r) => ws.addRow(r));

  const lime = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFC8F27C" } };
  const dark = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FF1E1E22" } };
  const weekFill = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFF1F1EE" } };
  ws.getRow(1).font = { bold: true, size: 16 };
  const head = ws.getRow(2);
  head.font = { bold: true };
  head.alignment = { vertical: "middle", wrapText: true };
  head.height = 30;
  head.eachCell((c, col) => (c.fill = col <= 7 ? lime : weekFill));
  ws.eachRow((row, n) => {
    if (n <= 2) return;
    const v = String(row.getCell(1).value ?? "");
    if (/^Trening\s/.test(v)) {
      row.font = { bold: true, color: { argb: "FFFFFFFF" } };
      for (let c = 1; c <= HEADER.length; c++) row.getCell(c).fill = dark;
    } else if (v) {
      for (let c = 2; c <= 6; c++) row.getCell(c).alignment = { horizontal: "center" };
    }
  });

  const help = wb.addWorksheet("Instrukcja");
  help.getColumn(1).width = 120;
  TEMPLATE_HELP.forEach((t) => help.addRow([t]));
  help.getRow(1).font = { bold: true, size: 14 };
  help.eachRow((r) => (r.alignment = { wrapText: true, vertical: "top" }));

  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

/** Pobranie szablonu w przeglądarce. */
export async function downloadPlanTemplate(): Promise<void> {
  const data = await buildPlanTemplate();
  const url = URL.createObjectURL(new Blob([data], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = TEMPLATE_FILE;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
