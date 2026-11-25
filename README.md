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

Podopieczny ma dostęp tylko do swojego planu, ćwiczeń swojego trenera i swoich treningów (reguły RLS w `…_aplikacja_podopiecznego.sql`). Nie widzi tabeli klientów, więc nie widzi notatek trenera.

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
- **Chmura (Supabase)**: logowanie przez Google albo 6-cyfrowym kodem z e-maila, dane w bazie Postgres w UE, panel tylko dla adresów z listy trenerów, każdy trener widzi tylko swoje dane (reguły RLS).

### Podłączenie Supabase (darmowy plan wystarczy do testów)

1. **Projekt:** supabase.com → New project, region **Central EU (Frankfurt)**. Hasło do bazy zapisz w menedżerze haseł.
2. **Baza:** SQL Editor → New query → wklej cały plik `supabase/setup.sql` → Run (można uruchomić ponownie, nic nie zepsuje). W projekcie MoveYou (`ivxydmpklovbxsbnfqjc`) jest to już zrobione (wszystkie 9 migracji z `supabase/migrations`).
3. **Lista trenerów** (tylko te adresy mają dostęp do panelu), w SQL Editor:
   ```sql
   insert into public.trainers (email, name) values
     ('twoj.adres@example.com', 'Właściciel'),
     ('trener@example.com', 'Trener')
   on conflict (email) do nothing;
   ```
4. **Logowanie przez Google:**
   - Google Cloud Console → APIs & Services → OAuth consent screen: typ External, nazwa „MOVEYOU”, e-mail kontaktowy.
   - Credentials → Create credentials → OAuth client ID → Web application. W „Authorized redirect URIs” wklej adres callback, który pokazuje Supabase w Authentication → Sign In / Providers → Google (ma postać `https://<projekt>.supabase.co/auth/v1/callback`).
   - Client ID i Client Secret wklej w Supabase w ustawieniach providera Google i włącz go.
5. **Maile logowania (Resend + polskie szablony):**
   - resend.com → Domains → Add domain `moveyou.pl` → rekordy DNS dodaj w Cloudflare (Resend potrafi zrobić to sam przyciskiem „Auto configure” / „Sign in to Cloudflare”). Poczekaj na status *Verified*.
   - Najprościej: Resend → Settings → Integrations → **Supabase** → wybierz projekt. Resend sam wpisze SMTP w Supabase. Ręcznie: Supabase → Authentication → Emails → SMTP Settings: host `smtp.resend.com`, port `465`, użytkownik `resend`, hasło = klucz API Resend (*Sending access*), nadawca `trening@moveyou.pl`, nazwa `MOVEYOU`.
   - Szablony: `npm run emails` generuje `supabase/templates/*.html` (podgląd) i `supabase/templates/auth-config.json`. Wgrywa się je przez Management API (`PATCH /v1/projects/<ref>/config/auth` z zawartością pliku) albo ręcznie w Authentication → Emails → Templates. Supabase pozwala zmieniać szablony dopiero po podpięciu własnego SMTP.
   - Mail zawiera 6-cyfrowy kod i link. Na iPhonie podopieczny wpisuje kod (link otworzyłby Safari, nie aplikację).
6. **Adresy powrotu:** Authentication → URL Configuration:
   - Site URL: `https://trening.moveyou.pl/`
   - Redirect URLs: `https://trening.moveyou.pl/**`, adres testowy Workera `https://moveyou-trening.<twoja-subdomena>.workers.dev/**` i `http://localhost:5173/**`.
7. **Klucze:** projekt MoveYou ma adres i klucz publishable w pliku `.env.production` (publiczne z założenia), więc Cloudflare nic nie potrzebuje. Dla innego projektu: w Supabase skopiuj Project URL i klucz **publishable** (`sb_publishable_…`; w starszych projektach `anon`). Klucz jest publiczny, dane chronią reguły w bazie. **Nigdy nie używaj klucza secret / service_role w aplikacji.** W Cloudflare: Workers & Pages → `moveyou-trening` → Settings → Build → zmienne budowania: `VITE_SUPABASE_URL` i `VITE_SUPABASE_PUBLISHABLE_KEY` (albo `VITE_SUPABASE_ANON_KEY`). Potem ponowne wdrożenie.
8. **Start:** wejdź na `/panel/`, zaloguj się adresem z listy trenerów i kliknij „Wczytaj bazę startową” (ćwiczenia, szablon, godziny pracy, cennik). Dodaj klienta z jego e-mailem i przypisz plan. Klient loguje się w aplikacji tym samym adresem (Google albo kod) i od razu widzi swój plan.

**Darmowy plan Supabase:** projekt usypia się po tygodniu bez ruchu (wznawia się go w panelu Supabase) i nie ma automatycznych kopii zapasowych. Do testów to wystarczy; przed prawdziwym użyciem przejdź na Pro.

**Bezpieczeństwo (sprawdzone testami SQL na Postgres 16):** trener widzi i zmienia tylko swoje dane; konto spoza listy trenerów nie założy klienta ani planu; trener nie podrzuci planu, sesji ani pakietu klientowi innego trenera; podopieczny widzi tylko swój plan, ćwiczenia trenera, swoje sesje, pakiety i treningi, nie widzi tabeli klientów (notatek trenera), dopisuje treningi i prośby o termin tylko przez funkcje sprawdzające zasady, a poprawka treningu nie zmienia komentarza trenera.

Lokalnie te same zmienne wpisz do pliku `.env` (wzór: `.env.example`).

## Supabase w Claude Code (MCP)

W `.mcp.json` jest serwer MCP Supabase dla projektu `ivxydmpklovbxsbnfqjc`, a w `.agents/skills` umiejętności Supabase (instalowane `npx skills add supabase/agent-skills`). Po otwarciu repo w Claude Code uruchom `/mcp`, wybierz `supabase` → Authenticate i zaloguj się w przeglądarce.

## Praca lokalna

```bash
npm install
npm run dev        # panel na http://localhost:5173
npm test           # testy logiki (plan, kalendarz, pakiety, import z Excela, poprawki treningów)
npm run db:bundle  # łączy supabase/migrations w supabase/setup.sql
npm run build      # dist/ = aplikacja podopiecznego + dist/panel
```

## Wdrożenie

Cloudflare Workers (static assets) podpięty do tego repo. `wrangler.jsonc` uruchamia `npm run build` i publikuje katalog `dist/` pod `trening.moveyou.pl` oraz pod adresem testowym `moveyou-trening.<subdomena>.workers.dev` (działa, nawet gdy domena jeszcze nie jest podpięta). Każdy push na `main` publikuje nową wersję.

## Aplikacja na iPhone'a (Capacitor)

Ten sam kod co aplikacja podopiecznego, zapakowany w natywny projekt Xcode w `ios/` (Swift Package Manager, bez CocoaPods). Panel trenera zostaje w przeglądarce.

Co działa inaczej niż w przeglądarce:
- **Logowanie kodem z e-maila** (bez Google: Google blokuje logowanie w widoku aplikacji, a Apple przy przycisku Google wymaga też „Zaloguj się przez Apple”). Sesja jest zapisana w natywnych Preferences, więc iOS jej nie wyczyści.
- **Koniec przerwy:** powiadomienie planowane w systemie przychodzi także przy zablokowanym ekranie, do tego wibracja (Haptics).
- Bez service workera; ikona i ekran startowy z `resources/`.

Budowa (wymaga Maca z Xcode 16+):

```bash
npm ci
npm run ios:sync   # build + kopiowanie do ios/App/App/public + wtyczki
npm run ios:open   # otwiera projekt w Xcode
```

W Xcode: target **App** → Signing & Capabilities → wybierz swój Team (konto Apple; do instalacji na własnym telefonie wystarczy darmowe Apple ID, do TestFlight i App Store potrzebne Apple Developer Program, 99 USD/rok). Podłącz iPhone'a → Run. Wydanie: Product → Archive → Distribute App → App Store Connect → TestFlight.

Identyfikator aplikacji: `pl.moveyou.trening`, tylko iPhone, tylko pion.

**Bez Maca (Codemagic → TestFlight):** `codemagic.yaml` buduje aplikację na Macu w chmurze i wysyła ją do TestFlight.
1. Apple Developer Program (można dołączyć w aplikacji Apple Developer na iPhonie).
2. developer.apple.com → Identifiers → nowy App ID `pl.moveyou.trening`; App Store Connect → Apps → nowa aplikacja z tym identyfikatorem.
3. App Store Connect → Users and Access → Integrations → App Store Connect API → nowy klucz zespołu z rolą **Admin** → pobierz plik `.p8` (tylko raz!), zanotuj Key ID i Issuer ID.
4. codemagic.io → zaloguj się GitHubem → dodaj repo → Teams → Integrations → Developer Portal → dodaj klucz pod nazwą `MOVEYOU`.
5. Start new build → workflow `ios-testflight`. Po ok. 15 min wersja pojawia się w aplikacji TestFlight na iPhonie.

Przed wysłaniem do App Store (TestFlight dla testerów wewnętrznych tego nie wymaga):
- **Usuwanie konta w aplikacji** (wymóg Apple 5.1.1(v)) – do zrobienia.
- Adres polityki prywatności i opis danych w App Store Connect (e-mail, dane treningowe; bez śledzenia).
- Zrzuty ekranu 6,9" i 6,5".
- Jeśli wróci logowanie Google na iPhonie, trzeba dodać „Zaloguj się przez Apple”.

## Ograniczenia

- Timer w tle: przeglądarka na telefonie może wstrzymać odliczanie przy zablokowanym ekranie (szczególnie iPhone). Po powrocie do aplikacji przerwa pokazuje właściwy czas. Pewne powiadomienia przy zablokowanym ekranie wymagają push z serwera albo aplikacji natywnej.
- Na iPhonie w przeglądarce powiadomienia działają tylko po dodaniu strony do ekranu głównego (iOS 16.4+). W aplikacji natywnej działają zawsze.
- Logowanie linkiem tworzy konto każdemu adresowi. Konto podopiecznego wejdzie do `/panel/`, ale zobaczy pusty panel (bez cudzych danych).

## Następne kroki

1. Gotowe odpowiedzi przy przeglądzie treningów i formularz wywiadu dla nowego klienta.
2. Płatności online za pakiety (BLIK, Przelewy24) i faktury, check-iny tygodniowe i pomiary.
3. Przypomnienia push o treningu (wymaga serwera wysyłającego powiadomienia).
