# MOVEYOU – trening

Dwie aplikacje na jednym wdrożeniu Cloudflare (trening.moveyou.pl):

| Ścieżka | Co to jest | Kod |
| --- | --- | --- |
| `/` | Aplikacja podopiecznego: plan od trenera, trening z timerem, statystyki, historia z komentarzami | `src/app/` |
| `/panel/` | Panel trenera: pulpit, klienci, plany i szablony, baza ćwiczeń, przegląd treningów | `src/panel/` |
| | Wspólna logika planu (rotacja A1/A2, tydzień planu, rekordy, alerty) i dostęp do danych | `src/shared/` |

Obie części to React + TypeScript budowane jednym Vite (`index.html` i `panel/index.html`). Pliki statyczne (ikony, manifest, service worker) są w `static/`.

## Jak aplikacja łączy się z panelem

1. Trener dodaje klienta w panelu i wpisuje jego e-mail, potem przypisuje plan z datą startu.
2. W widoku klienta kopiuje zaproszenie (link do aplikacji + instrukcja) i wysyła klientowi.
3. Klient loguje się w aplikacji linkiem z e-maila. Funkcja `claim_client()` w bazie łączy konto z profilem o tym samym adresie. W panelu pojawia się status „połączona”.
4. Aplikacja liczy tydzień planu od daty startu i pokazuje dzisiejszy trening z rotacją A1/A2. Zakończony trening trafia do panelu jako „do przejrzenia”.
5. Komentarz trenera do treningu klient widzi na ekranie startowym i w historii. Zmiany planu w panelu klient widzi przy następnym otwarciu aplikacji.

Podopieczny ma dostęp tylko do swojego planu, ćwiczeń swojego trenera i swoich treningów (reguły RLS w `0002_aplikacja_podopiecznego.sql`). Nie widzi tabeli klientów, więc nie widzi notatek trenera.

## Aplikacja podopiecznego – funkcje

- Dzisiejszy trening z planu trenera, tydzień liczony automatycznie, podpowiedź treningu, którego jeszcze nie było w tym tygodniu.
- Tryb treningu: seria po serii, pola wypełnione ostatnim wynikiem, timer przerwy z dźwiękiem i wibracją, poprawianie serii, dodatkowa seria.
- Zamiana ćwiczenia, gdy sprzęt jest zajęty (podpowiedzi według wzorca ruchu i partii). Trener widzi zamiennik.
- Wskazówki techniczne i film z bazy ćwiczeń, uwagi trenera do pozycji planu.
- Notatka dla trenera przy zakończeniu treningu.
- Poprawianie zakończonego treningu (data, ciężar, powtórzenia, RIR, dodawanie i usuwanie serii, notatka) albo usunięcie go. Poprawiony trening wraca u trenera do „do przejrzenia”, komentarz trenera zostaje.
- Bez zasięgu: trening trafia do kolejki i wysyła się po powrocie internetu; service worker trzyma aplikację w pamięci telefonu.
- Powiadomienie o końcu przerwy, gdy aplikacja jest w tle (po zgodzie na powiadomienia).
- Statystyki (objętość, rekordy, szacowany 1RM, seria tygodni) i historia z komentarzami trenera.
- Saldo pakietu („zostały 3 z 10 sesji, ważny do …”) z informacją o zaplanowanych sesjach.
- Sesje z trenerem: najbliższe terminy, prośba o termin z wolnych godzin trenera (najbliższe 14 dni), odwołanie najpóźniej 24 h przed (ustawiane przez trenera).

## Panel trenera – co już działa

- **Pulpit „Dzisiaj”**: treningi do przejrzenia, alerty (klient bez treningu od 7+ dni, kończący się plan, klient bez planu), ćwiczenia gotowe do dołożenia ciężaru, rekordy z 7 dni.
- **Progresja jednym kliknięciem**: gdy klient zrobi górę zakresu we wszystkich seriach, przycisk „Ustaw … kg” (krok 5 kg dla nóg i ciągów, 2,5 kg dla reszty, do zmiany) wpisuje nowy ciężar do planu. W widoku klienta „Zastosuj wszystkie”. Aplikacja zaczyna następny trening od tego ciężaru i od dołu zakresu powtórzeń. Ciężar od trenera można też wpisać w kreatorze (kolumna „Ciężar”).
- **Klienci**: lista z planem, tygodniem, ostatnim treningiem i % wykonania planu; profil, kontuzje, notatki trenera; archiwizacja.
- **Widok klienta**: przypisanie planu z szablonu z datą startu, przegląd treningów (plan vs wykonanie, rekordy) z komentarzem i oznaczeniem „przejrzany”, wykres szacowanego 1RM, zapis treningu przez trenera podczas wspólnej sesji.
- **Kreator planów**: tabela jak w Excelu (grupa, wariant tygodnia, ćwiczenie, serie, powtórzenia, RIR, przerwa, uwagi), rotacja A1/A2 (tygodnie nieparzyste i parzyste), podgląd tygodnia, kopiowanie i przypisanie szablonu kilku klientom. Wpisanie nazwy spoza bazy dodaje ćwiczenie.
- **Import z Excela** (Plany → „Importuj z Excela”): rozpoznaje bloki treningów, wiersze „A1. Nazwa”, kolumny Seria / Powtórzenia / Przerwa / Ciężar / RIR (skala „8-9” zamieniana na zapas RIR), liczbę tygodni i linki do filmów. Dopasowuje nazwy do bazy mimo literówek, w podglądzie można zmienić dopasowanie, nowe ćwiczenia trafiają do bazy. Opcjonalnie od razu przypisuje plan klientowi.
- **Kalendarz**: tydzień z sesjami (1:1, w parze, konsultacja), statusy (prośba, potwierdzona, odbyta, odwołana, nieobecność), godziny pracy i zasady rezerwacji, prośby klientów do potwierdzenia, ostrzeżenie o kolizji; na telefonie lista dni.
- **Pakiety sesji z saldem** (zakładka Pakiety, karta w widoku klienta): sprzedaż z cennika albo własny pakiet (liczba sesji, rodzaj, cena, ważność, płatność). Saldo liczy się z kalendarza: odbyta sesja (i domyślnie nieobecność) schodzi z najstarszego ważnego pakietu; przy sesji można wybrać pakiet ręcznie albo „bez pakietu”. Konsultacje nie schodzą z pakietu. Alerty na pulpicie: zostały 2 sesje lub mniej, pakiet wygasa, nieopłacony, sesje do rozliczenia. Cennik z cenami startowymi z zakresu ze strony MOVEYOU.
- **Tryb sesji na telefonie**: z pulpitu („Dzisiejsze sesje” → Prowadź) albo z klienta („Prowadź trening”). Wszystkie serie ćwiczenia na jednym ekranie, pola wypełnione ciężarem od trenera lub ostatnim wynikiem, odhaczenie serii uruchamia przerwę, szkic zapisuje się w telefonie. Zakończenie zapisuje trening z komentarzem dla klienta i oznacza sesję jako odbytą.
- **Baza ćwiczeń**: 38 ćwiczeń startowych (w tym wszystkie z planu trenera, z filmami), wyszukiwanie, partie, sprzęt, zamiana na jednostronne.

## Tryby pracy

- **Demo** (domyślnie, bez konfiguracji): dane przykładowe i zapis w przeglądarce. Panel i aplikacja w tej samej przeglądarce korzystają z tych samych danych, więc całą pętlę (plan → trening → komentarz) można sprawdzić bez bazy.
- **Chmura (Supabase)**: logowanie trenera linkiem z e-maila, dane w bazie Postgres w UE, każdy trener widzi tylko swoje dane (reguły RLS).

### Podłączenie Supabase

1. Załóż projekt na supabase.com w regionie UE (np. Frankfurt).
2. SQL Editor → uruchom po kolei `supabase/migrations/0001_panel_trenera.sql`, `0002_aplikacja_podopiecznego.sql`, `0003_poprawki_treningow.sql`, `0004_kalendarz.sql` i `0005_pakiety.sql`.
3. Authentication → URL Configuration: Site URL `https://trening.moveyou.pl/`, a w Redirect URLs dodaj `https://trening.moveyou.pl/` i `https://trening.moveyou.pl/panel/`.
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

## Ograniczenia

- Timer w tle: przeglądarka na telefonie może wstrzymać odliczanie przy zablokowanym ekranie (szczególnie iPhone). Po powrocie do aplikacji przerwa pokazuje właściwy czas. Pewne powiadomienia przy zablokowanym ekranie wymagają push z serwera albo aplikacji natywnej.
- Na iPhonie powiadomienia działają tylko po dodaniu strony do ekranu głównego (iOS 16.4+).
- Logowanie linkiem tworzy konto każdemu adresowi. Konto podopiecznego wejdzie do `/panel/`, ale zobaczy pusty panel (bez cudzych danych).

## Następne kroki

1. Gotowe odpowiedzi przy przeglądzie treningów i formularz wywiadu dla nowego klienta.
2. Płatności online za pakiety (BLIK, Przelewy24) i faktury, check-iny tygodniowe i pomiary.
3. Przypomnienia push o treningu (wymaga serwera wysyłającego powiadomienia).
