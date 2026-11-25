import type { Package, PaymentInfo } from "./types";
import { fmtZl } from "./packages";

export const defaultPayment = (): PaymentInfo => ({ recipient: "", iban: "", blik: "", title: "{pakiet} – {klient}", note: "" });

/** Czy trener podał jakiekolwiek dane do płatności. */
export const hasPayment = (p?: PaymentInfo) => !!p && !!(p.iban.trim() || p.blik.trim());

/** Tytuł przelewu z szablonu. */
export function paymentTitle(p: PaymentInfo | undefined, pkg: Pick<Package, "name" | "price">, clientName: string): string {
  const tpl = p?.title?.trim() || "{pakiet} – {klient}";
  return tpl.replace(/\{pakiet\}/g, pkg.name).replace(/\{klient\}/g, clientName).replace(/\{kwota\}/g, fmtZl(pkg.price)).trim();
}

/** IBAN w czytelnych grupach: PL61 1090 1014 0000 0712 1981 2874 */
export function fmtIban(iban: string): string {
  const raw = iban.replace(/\s+/g, "").toUpperCase();
  const withCc = /^\d{26}$/.test(raw) ? `PL${raw}` : raw;
  return withCc.replace(/(.{4})/g, "$1 ").trim();
}

/** Treść przypomnienia o płatności (WhatsApp / SMS). */
export function paymentReminder(p: PaymentInfo | undefined, pkg: Pick<Package, "name" | "price">, clientName: string): string {
  const first = clientName.trim().split(/\s+/)[0] ?? "";
  const lines = [`Cześć${first ? ` ${first}` : ""}! Przypomnienie o płatności za ${pkg.name}: ${fmtZl(pkg.price)}.`];
  if (p?.iban.trim()) lines.push(`Przelew: ${p.recipient.trim() ? `${p.recipient.trim()}, ` : ""}${fmtIban(p.iban)}`);
  if (p?.blik.trim()) lines.push(`BLIK na telefon: ${p.blik.trim()}`);
  if (p?.iban.trim() || p?.blik.trim()) lines.push(`Tytuł: ${paymentTitle(p, pkg, clientName)}`);
  if (p?.note.trim()) lines.push(p.note.trim());
  lines.push("Dziękuję!");
  return lines.join("\n");
}
