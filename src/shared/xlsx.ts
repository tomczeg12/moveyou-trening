import type { Sheet, SheetRow } from "./importPlan";

/** Odczyt pliku .xlsx do prostych wierszy tekstu z linkami. Biblioteka ładuje się dopiero przy imporcie. */
export async function readXlsx(data: ArrayBuffer): Promise<Sheet[]> {
  const mod = await import("exceljs");
  const ExcelJS = (mod as unknown as { default?: typeof mod }).default ?? mod;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(data);
  return wb.worksheets.map((ws) => {
    const rows: SheetRow[] = [];
    ws.eachRow({ includeEmpty: false }, (row, r) => {
      const cells: SheetRow = [];
      row.eachCell({ includeEmpty: false }, (c, col) => {
        const text = String(c.text ?? "").trim();
        const link = c.hyperlink || (/^https?:\/\//i.test(text) ? text : undefined);
        cells[col - 1] = { text, link: link?.trim() };
      });
      for (let i = 0; i < cells.length; i++) cells[i] ??= { text: "" };
      rows[r - 1] = cells;
    });
    for (let i = 0; i < rows.length; i++) rows[i] ??= [];
    return { name: ws.name, rows };
  });
}
