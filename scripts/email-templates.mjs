// Polskie szablony maili logowania (Supabase Auth) w stylu MOVEYOU.
// Uruchom: node scripts/email-templates.mjs
//  - zapisuje podgląd każdego maila do supabase/templates/<nazwa>.html
//  - zapisuje supabase/templates/auth-config.json: pola do PATCH /v1/projects/{ref}/config/auth
// Zmienne Supabase: {{ .Token }} (6-cyfrowy kod), {{ .ConfirmationURL }} (link), {{ .Email }}, {{ .NewEmail }}.
// Szablony da się zmienić dopiero po podpięciu własnego SMTP (np. Resend).
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "supabase", "templates");

const C = { bg: "#0A0A0B", card: "#141416", line: "#26262A", fg: "#F3F1EC", muted: "#8D8D92", mist: "#C9C8C4", accent: "#C8F27C", ink: "#0A0A0B" };
const FONT = "'Montserrat','Helvetica Neue',Arial,sans-serif";
const DISPLAY = "'Barlow Condensed','Arial Narrow',Impact,sans-serif";

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Wspólny układ: ciemne tło, logo, karta z treścią, stopka. Tabele i style inline dla klientów poczty. */
function layout({ preheader, title, body }) {
  return `<!doctype html>
<html lang="pl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark light">
<meta name="supported-color-schemes" content="dark light">
<title>${esc(title)}</title>
</head>
<body style="margin:0;padding:0;background:${C.bg};color:${C.fg};font-family:${FONT};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.bg}" style="background:${C.bg};">
<tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;">
<tr><td style="padding:0 4px 24px;font-family:${DISPLAY};font-size:26px;line-height:1;letter-spacing:2px;text-transform:uppercase;color:${C.fg};">
MOVE<span style="color:${C.accent};font-style:italic;text-transform:none;letter-spacing:0;">you</span>
</td></tr>
<tr><td bgcolor="${C.card}" style="background:${C.card};border:1px solid ${C.line};padding:32px 28px;">
<h1 style="margin:0 0 16px;font-family:${DISPLAY};font-size:30px;line-height:1.05;font-weight:700;font-style:italic;text-transform:uppercase;letter-spacing:.5px;color:${C.fg};">${esc(title)}</h1>
${body}
</td></tr>
<tr><td style="padding:20px 4px 0;font-family:${FONT};font-size:12px;line-height:1.6;color:${C.muted};">
Ten e-mail wysłała aplikacja treningowa MOVEYOU na adres {{ .Email }}. Jeśli to nie Ty, zignoruj go &mdash; bez kodu nikt nie zaloguje się na Twoje konto.
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
}

const p = (html) => `<p style="margin:0 0 16px;font-family:${FONT};font-size:15px;line-height:1.6;color:${C.mist};">${html}</p>`;

const code = `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 20px;"><tr>
<td bgcolor="${C.bg}" style="background:${C.bg};border:1px solid ${C.line};padding:14px 22px;font-family:'SFMono-Regular',Menlo,Consolas,monospace;font-size:32px;line-height:1;letter-spacing:10px;font-weight:700;color:${C.accent};">{{ .Token }}</td>
</tr></table>`;

const button = (label) => `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:4px 0 20px;"><tr>
<td bgcolor="${C.accent}" style="background:${C.accent};"><a href="{{ .ConfirmationURL }}" style="display:inline-block;padding:15px 26px;font-family:${FONT};font-size:12px;font-weight:700;letter-spacing:2.5px;text-transform:uppercase;color:${C.ink};text-decoration:none;">${label} &rarr;</a></td>
</tr></table>`;

const small = (html) => `<p style="margin:0;font-family:${FONT};font-size:12px;line-height:1.6;color:${C.muted};">${html}</p>`;

/** Logowanie kodem albo linkiem (ten sam mail dla nowego i istniejącego konta). */
const login = (intro) =>
  [
    p(intro),
    code,
    p("Kod jest ważny przez 10 minut i działa tylko raz. Możesz też zalogować się jednym kliknięciem na urządzeniu, z którego wysłano prośbę o kod:"),
    button("Zaloguj się"),
    small("W aplikacji na iPhonie wpisz kod &mdash; link otworzy przeglądarkę, a nie aplikację."),
  ].join("\n");

const templates = {
  magic_link: {
    subject: "{{ .Token }} — Twój kod do MOVEYOU",
    title: "Twój kod logowania",
    preheader: "Wpisz ten kod w aplikacji MOVEYOU. Jest ważny 10 minut.",
    body: login("Wpisz ten kod w aplikacji MOVEYOU, żeby się zalogować:"),
  },
  confirmation: {
    subject: "{{ .Token }} — witaj w MOVEYOU",
    title: "Witaj w MOVEYOU",
    preheader: "Twój kod do pierwszego logowania. Jest ważny 10 minut.",
    body: login("To Twoje pierwsze logowanie. Wpisz ten kod w aplikacji, a połączymy konto z planem od trenera:"),
  },
  invite: {
    subject: "Trener zaprasza Cię do MOVEYOU",
    title: "Zaproszenie od trenera",
    preheader: "Twój trener przygotował dla Ciebie plan w aplikacji MOVEYOU.",
    body: [
      p("Twój trener przygotował dla Ciebie plan treningowy w aplikacji MOVEYOU. Kliknij, żeby założyć konto i zobaczyć pierwszy trening:"),
      button("Przyjmij zaproszenie"),
      small("Na iPhonie możesz też pobrać aplikację MOVEYOU i zalogować się kodem wysłanym na ten adres."),
    ].join("\n"),
  },
  email_change: {
    subject: "Potwierdź nowy adres e-mail w MOVEYOU",
    title: "Nowy adres e-mail",
    preheader: "Potwierdź zmianę adresu e-mail w MOVEYOU.",
    body: [p("Potwierdź, że od teraz chcesz logować się adresem <b style=\"color:#F3F1EC;\">{{ .NewEmail }}</b>:"), button("Potwierdź adres"), small("Jeśli to nie Ty zmieniasz adres, zignoruj tę wiadomość &mdash; nic się nie zmieni.")].join("\n"),
  },
  reauthentication: {
    subject: "{{ .Token }} — kod potwierdzający MOVEYOU",
    title: "Kod potwierdzający",
    preheader: "Kod potwierdzający operację w MOVEYOU.",
    body: [p("Wpisz ten kod, żeby potwierdzić operację na koncie:"), code, small("Kod jest ważny przez 10 minut.")].join("\n"),
  },
  recovery: {
    subject: "Odzyskiwanie dostępu do MOVEYOU",
    title: "Odzyskiwanie dostępu",
    preheader: "Link do odzyskania dostępu do MOVEYOU.",
    body: [p("Ktoś poprosił o odzyskanie dostępu do konta MOVEYOU. Kliknij, żeby się zalogować:"), button("Odzyskaj dostęp"), small("Jeśli to nie Ty, zignoruj tę wiadomość.")].join("\n"),
  },
};

mkdirSync(out, { recursive: true });
const config = {};
for (const [name, t] of Object.entries(templates)) {
  const html = layout(t);
  writeFileSync(join(out, `${name}.html`), html);
  config[`mailer_subjects_${name}`] = t.subject;
  config[`mailer_templates_${name}_content`] = html;
}
writeFileSync(join(out, "auth-config.json"), JSON.stringify(config, null, 2) + "\n");
console.log(`Zapisano ${Object.keys(templates).length} szablonów w ${out}`);
