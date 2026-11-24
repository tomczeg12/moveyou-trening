# MOVEYOU – trening

Aplikacja webowa do prowadzenia 12-tygodniowego planu treningowego: dzisiejszy trening (rotacja A1/B1… i A2/B2… co tydzień), zapis ciężaru i powtórzeń dla każdej serii, automatyczny timer przerwy oraz statystyki progresu.

- Cała aplikacja to jeden plik `public/index.html` (HTML + CSS + JS, bez budowania).
- Dane zapisują się w przeglądarce telefonu (`localStorage`). Kopia: Historia → „Kopiuj dane (JSON)”.
- Na iPhonie dodaj stronę do ekranu początkowego, żeby Safari nie czyściło danych.

## Wdrożenie na Cloudflare (trening.moveyou.pl)

Repo jest gotowe pod **Cloudflare Workers (static assets)**, tak jak strona moveyou.pl:

1. Cloudflare → **Workers & Pages** → **Create** → **Import a repository** → wybierz to repo.
2. Build command: *(puste)*. Deploy command: `npx wrangler deploy` (domyślne).
3. `wrangler.jsonc` sam podpina domenę `trening.moveyou.pl` (`custom_domain: true`) i tworzy wpis DNS.

Każdy push na `main` publikuje nową wersję.

Plan treningowy jest zapisany w stałej `PLAN` na początku skryptu w `public/index.html`.
