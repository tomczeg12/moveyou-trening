# Szablony maili (Supabase → Authentication → Emails → Templates)

Wklej treść pliku w pole „Message body” (zakładka Source/HTML) danego szablonu:

| Szablon w Supabase | Temat | Plik |
| --- | --- | --- |
| Magic Link | `Twój kod logowania do MOVEYOU: {{ .Token }}` | `kod-logowania.html` |
| Confirm signup | `Witaj w MOVEYOU – kod logowania: {{ .Token }}` | `potwierdzenie-konta.html` |

`{{ .Token }}` to 6-cyfrowy kod, `{{ .ConfirmationURL }}` – link logowania. Szablony działają z wbudowaną pocztą
i z własnym serwerem SMTP (Resend).
