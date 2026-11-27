import type { Availability, InvoiceData, Package, PaymentInfo, PayMethod, PayOption } from "./types";
import { fmtZl } from "./packages";

/** Formy płatności w ustawieniach trenera (kolejność jak na ekranie). */
export const PAY_OPTIONS: { v: PayOption; label: string; sub: string; soon?: boolean }[] = [
  { v: "cash", label: "Gotówka", sub: "na miejscu, u trenera" },
  { v: "transfer", label: "BLIK / przelew", sub: "na telefon albo na konto" },
  { v: "invoice", label: "Faktura", sub: "klient podaje dane do faktury, płaci przelewem" },
  { v: "p24", label: "Przelewy24", sub: "płatność online – wkrótce", soon: true },
];
const DEFAULT_OPTIONS: PayOption[] = ["cash", "transfer"];
/** Włączone formy płatności (Przelewy24 jeszcze niedostępne, więc nigdy nie są aktywne). */
export const payOptions = (av: Pick<Availability, "payMethods"> | undefined): PayOption[] =>
  (av?.payMethods ?? DEFAULT_OPTIONS).filter((x) => x !== "p24" && PAY_OPTIONS.some((o) => o.v === x));

/** Czy klient może zapłacić tą formą (gotówka = onsite, BLIK / przelew = transfer lub blik, faktura = invoice). */
export function allowedMethod(av: Pick<Availability, "payMethods"> | undefined, m: PayMethod): boolean {
  const on = payOptions(av);
  if (m === "onsite") return on.includes("cash");
  if (m === "transfer" || m === "blik") return on.includes("transfer");
  if (m === "invoice") return on.includes("invoice");
  return false;
}

export const emptyInvoice = (): InvoiceData => ({ name: "", nip: "", street: "", postal: "", city: "", email: "" });
/** NIP: 10 cyfr z poprawną sumą kontrolną (myślniki i spacje dozwolone). */
export function validNip(nip: string): boolean {
  const d = nip.replace(/[\s-]/g, "").replace(/^PL/i, "");
  if (!/^\d{10}$/.test(d)) return false;
  const w = [6, 5, 7, 2, 3, 4, 5, 6, 7];
  const sum = w.reduce((n, x, i) => n + x * Number(d[i]), 0);
  return sum % 11 === Number(d[9]);
}
/** Błąd w danych do faktury albo null. */
export function invoiceError(i: InvoiceData): string | null {
  if (!i.name.trim()) return "Podaj nazwę firmy albo imię i nazwisko.";
  if (i.nip.trim() && !validNip(i.nip)) return "Nieprawidłowy NIP (10 cyfr).";
  if (!i.street.trim() || !i.city.trim()) return "Podaj adres: ulicę i miasto.";
  if (!/^\d{2}-\d{3}$/.test(i.postal.trim())) return "Kod pocztowy w formacie 00-000.";
  if (i.email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(i.email.trim())) return "Nieprawidłowy e-mail do faktury.";
  return null;
}
/** Dane do faktury w jednej linii (panel trenera, kopiowanie). */
export const invoiceText = (i: InvoiceData) =>
  [i.name.trim(), i.nip.trim() ? `NIP ${i.nip.trim()}` : "osoba prywatna", `${i.street.trim()}, ${i.postal.trim()} ${i.city.trim()}`, i.email.trim()].filter(Boolean).join(" · ");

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
