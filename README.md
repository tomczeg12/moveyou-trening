# MOVEYOU – trening

Dwie aplikacje na jednym wdrożeniu Cloudflare (trening.moveyou.pl):

| Ścieżka | Co to jest | Kod |
| --- | --- | --- |
| `/` | Aplikacja podopiecznego: dzisiejszy trening, zapis serii, timer przerwy, statystyki | `public/index.html` (jeden plik, bez budowania) |
| `/panel/` | Panel trenera (MVP): pulpit, klienci, plany i szablony, baza ćwiczeń, przegląd treningów | `panel/` (React + TypeScript + Vite) |

## Panel trenera – co już działa

- **Pulpit „Dzisiaj”**: treningi do przejrzenia, alerty (klient bez treningu od 7+ dni, kończący się plan, klient bez planu), ćwiczenia gotowe do dołożenia ciężaru, rekordy z 7 dni.
- **Klienci**: lista z planem, tygodniem, ostatnim treningiem i % wykonania planu; profil, kontuzje, notatki trenera; archiwizacja.
- **Widok klienta**: przypisanie planu z szablonu z datą startu, przegląd treningów (plan vs wykonanie, rekordy) z komentarzem i oznaczeniem „przejrzany”, wykres szacowanego 1RM, zapis treningu przez trenera podczas wspólnej sesji.
- **Kreator planów**: tabela jak w Excelu (grupa, wariant tygodnia, ćwiczenie, serie, powtórzenia, RIR, przerwa, uwagi), rotacja A1/A2 (tygodnie nieparzyste i parzyste), podgląd tygodnia, kopiowanie i przypisanie szablonu kilku klientom. Wpisanie nazwy spoza bazy dodaje ćwiczenie.
- **Baza ćwiczeń**: 38 ćwiczeń startowych (w tym wszystkie z planu trenera, z filmami), wyszukiwanie, partie, sprzęt, zamiana na jednostronne.

## Tryby pracy

- **Demo** (domyślnie, bez konfiguracji): dane przykładowe i zapis w przeglądarce. Dobre do pokazania panelu i testów.
- **Chmura (Supabase)**: logowanie trenera linkiem z e-maila, dane w bazie Postgres w UE, każdy trener widzi tylko swoje dane (reguły RLS).

### Podłączenie Supabase

1. Załóż projekt na supabase.com w regionie UE (np. Frankfurt).
2. SQL Editor → wklej `supabase/migrations/0001_panel_trenera.sql` → Run.
3. Authentication → URL Configuration: dodaj `https://trening.moveyou.pl/panel/` do Redirect URLs.
4. W Cloudflare (Worker `moveyou-trening` → Settings → Variables and Secrets, zmienne **build**) ustaw:
   - `VITE_SUPABASE_URL` = adres projektu (`https://….supabase.co`)
   - `VITE_SUPABASE_ANON_KEY` = klucz `anon` (publiczny, chroniony regułami RLS)
5. Zrób ponowne wdrożenie. Po zalogowaniu panel zaproponuje wczytanie bazy startowej.

Lokalnie te same zmienne wpisz do pliku `.env` (wzór: `.env.example`).

## Praca lokalna

```bash
npm install
npm run dev        # panel na http://localhost:5173
npm test           # testy logiki planu (rotacja, tydzień planu, rekordy, alerty)
npm run build      # dist/ = aplikacja podopiecznego + dist/panel
```

## Wdrożenie

Cloudflare Workers (static assets) podpięty do tego repo. `wrangler.jsonc` uruchamia `npm run build` i publikuje katalog `dist/` pod `trening.moveyou.pl`. Każdy push na `main` publikuje nową wersję.

## Następne kroki

1. Aplikacja podopiecznego czyta plan z bazy (zamiast stałej `PLAN` w kodzie) i zapisuje treningi do Supabase; zaproszenie klienta linkiem.
2. Import planu z Excela w kreatorze.
3. Check-iny tygodniowe i wiadomości.
