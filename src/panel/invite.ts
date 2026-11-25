import qrcode from "qrcode-generator";
import type { Client } from "../shared/domain/types";

/** Adres aplikacji podopiecznego (panel jest pod /panel/). */
export const appUrl = () => new URL("../", location.href).href.split("#")[0].split("?")[0];

/** Link do aplikacji z wpisanym już adresem e-mail klienta. */
export function inviteLink(client: Pick<Client, "email">): string {
  const u = new URL(appUrl());
  if (client.email.trim()) u.searchParams.set("email", client.email.trim().toLowerCase());
  return u.href;
}

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? "";

export function inviteText(client: Pick<Client, "name" | "email">): string {
  const hi = firstName(client.name);
  return [
    `Cześć${hi ? ` ${hi}` : ""}! Twój plan treningowy czeka w aplikacji MOVEYOU:`,
    inviteLink(client),
    client.email
      ? `Zaloguj się adresem ${client.email.trim().toLowerCase()} – przez Google albo e-mailem, bez hasła.`
      : "Zaloguj się adresem e-mail podanym przy zapisie – przez Google albo e-mailem, bez hasła.",
    "Na telefonie dodaj stronę do ekranu głównego (Safari: Udostępnij → Do ekranu początkowego), wtedy działa jak aplikacja.",
  ].join("\n");
}

/** Numer w formacie międzynarodowym bez plusa (dla WhatsApp). Polskie 9 cyfr dostaje 48 z przodu. */
export function phoneDigits(phone: string): string {
  let d = phone.replace(/[^\d+]/g, "");
  if (d.startsWith("+")) d = d.slice(1);
  else if (d.startsWith("00")) d = d.slice(2);
  else if (/^\d{9}$/.test(d)) d = `48${d}`;
  return d.replace(/\D/g, "");
}

export const whatsappUrl = (phone: string, text: string) => `https://wa.me/${phoneDigits(phone)}?text=${encodeURIComponent(text)}`;

/** Działa na iPhonie i Androidzie (iOS czyta „&body”, Android „?body”). */
export const smsUrl = (phone: string, text: string) => `sms:${phone ? `+${phoneDigits(phone)}` : ""}?&body=${encodeURIComponent(text)}`;

export const mailtoUrl = (email: string, text: string) =>
  `mailto:${encodeURIComponent(email.trim())}?subject=${encodeURIComponent("Twój plan w aplikacji MOVEYOU")}&body=${encodeURIComponent(text)}`;

/** Kod QR jako ścieżka SVG (klient skanuje aparatem telefonu przy trenerze). */
export function qrPath(text: string): { size: number; d: string } {
  const qr = qrcode(0, "M");
  qr.addData(text, "Byte");
  qr.make();
  const n = qr.getModuleCount();
  let d = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
  return { size: n, d };
}

/** Wiersze wklejone z Excela albo notatek: „Imię Nazwisko, e-mail, telefon” (przecinek, średnik albo tabulator). */
export interface ParsedPerson {
  name: string;
  email: string;
  phone: string;
  line: number;
  problem?: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parsePeople(text: string): ParsedPerson[] {
  const out: ParsedPerson[] = [];
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    const parts = line.split(/\t|;|,/).map((x) => x.trim()).filter(Boolean);
    let name = "", email = "", phone = "", bad = "";
    for (const p of parts) {
      if (!email && EMAIL.test(p)) email = p.toLowerCase();
      else if (p.includes("@") && !/\s/.test(p)) bad = p;
      else if (!phone && /^[+\d][\d\s()-]{6,}$/.test(p)) phone = p;
      else if (!name) name = p;
      else name = `${name} ${p}`;
    }
    // „Jan Kowalski jan@x.pl” bez separatorów
    if (!email) {
      const m = line.match(/\S+@\S+\.\S+/);
      if (m) {
        email = m[0].replace(/[,;]$/, "").toLowerCase();
        name = name.replace(m[0], "").trim();
      }
    }
    if (!phone) {
      const m = name.match(/\+?\d[\d\s-]{7,}\d/);
      if (m) {
        phone = m[0].trim();
        name = name.replace(m[0], "").trim();
      }
    }
    name = name.replace(/\s+/g, " ").trim();
    const person: ParsedPerson = { name, email, phone, line: i + 1 };
    if (!name) person.problem = "brak imienia";
    else if (bad || (email && !EMAIL.test(email))) person.problem = `błędny e-mail${bad ? `: ${bad}` : ""}`;
    out.push(person);
  });
  return out;
}
