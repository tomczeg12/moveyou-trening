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
- Motyw ciemny (domyślny), jasny albo jak w systemie: w aplikacji Konto → Motyw, w panelu menu konta. Wybór zapamiętany w tym urządzeniu (wspólny dla aplikacji i panelu). Kolory w tokenach CSS (`src/app/app.css`, `src/panel/styles.css`: `:root` i `:root[data-theme="light"]`); akcent jako tekst lub linia to `--accent-fg` (w jasnym motywie oliwka – limonka na białym byłaby nieczytelna). Scenariusz e2e 21 sprawdza kontrast każdego tekstu (WCAG AA) we wszystkich ekranach na komputerze, Androidzie i iPhonie.
- Tryb treningu: seria po serii, pola wypełnione ostatnim wynikiem (z podpisem, skąd jest ciężar), timer przerwy z dźwiękiem i wibracją, poprawianie serii, dodatkowa seria. Pasek treningu (ćwiczenie X z Y, zakładki, Zakończ) przypięty u góry, „Zapisz serię” przypięty u dołu – cała seria mieści się na ekranie bez przewijania. Film ćwiczenia jako miniatura przy nazwie (stuknięcie powiększa), docelowy zapas powtórzeń wyróżniony, zmiana długości przerwy (±15 s na ekranie przerwy) zapamiętywana dla danego ćwiczenia. Przerwę można zwinąć do paska z odliczaniem („Podgląd następnego ćwiczenia”), żeby w trakcie sprawdzić następne ćwiczenie i ciężar; pierwszy sygnał dźwiękowy 10 s przed końcem, potem 3-2-1.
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
- **Logowanie z wyborem roli**: na starcie „Podopieczny” albo „Trener”. Trener po zalogowaniu trafia do panelu, ale panel wpuszcza tylko adresy z listy trenerów; podopieczni dodani przez trenera mają dostęp wyłącznie do aplikacji.
- **Jedna nawigacja dla trenera i studia**: Pulpit, Kalendarz, Klienci, Pakiety, Plany, Ustawienia. Role trenera i administratora są niezależne (Ustawienia → Zespół). Panel sam dopasowuje się do składu studia (`src/panel/org.tsx`): samodzielny trener (jedyna osoba z obiema rolami) nie widzi filtrów ani etykiet trenerów; w studiu administrator widzi w Kalendarzu i Klientach dane wszystkich trenerów z filtrem i kolorem trenera (cudze dane tylko przez funkcje administratora w bazie: `studio_clients`, `studio_overview`, reguła `wlasciciel_sesje`), a trener – tylko swoje. Administrator bez roli trenera nie jest „dostępnym trenerem”; „+ Podopieczny” przypisuje nowego klienta wybranemu trenerowi (`admin_create_clients`). Stare adresy (#studio, #trenerzy, #cwiczenia…) przekierowują do nowych miejsc.
- **Dodawanie podopiecznych** („+ Podopieczny” z każdego miejsca panelu): dane, plan z szablonu z datą startu i pakiet z cennika w jednym kroku, potem gotowe zaproszenie przez WhatsApp, SMS, e-mail, udostępnianie z telefonu albo kod QR do zeskanowania przy trenerze. Link otwiera aplikację z wpisanym adresem klienta. „Kilka naraz”: wklejona lista (imię i nazwisko, e-mail, telefon; także kolumny z Excela) z podglądem, pominięciem duplikatów i błędnych adresów.
- **Telefon i komputer**: strona rozpoznaje urządzenie (rodzaj ekranu dotykowego i szerokość, `src/shared/device.ts`). Panel na telefonie ma dolny pasek (Pulpit, Kalendarz, Klienci, Plany, Więcej), karty klientów zamiast tabeli i okna na cały ekran z przyciskami pod kciukiem; na komputerze boczne menu i tabele. Aplikacja podopiecznego na telefonie ma zakładki na dole, na komputerze menu w nagłówku, ekran główny w dwóch kolumnach (trening obok tygodnia planu, sesji i komentarza trenera) i statystyki w siatce.
- **Klienci**: lista z planem, tygodniem, ostatnim treningiem i % wykonania planu; profil, kontuzje, notatki trenera; archiwizacja.
- **Widok klienta**: przypisanie planu z szablonu z datą startu, przegląd treningów (plan vs wykonanie, rekordy) z komentarzem i oznaczeniem „przejrzany”, wykres szacowanego 1RM, zapis treningu przez trenera podczas wspólnej sesji.
- **Kreator planów**: tabela jak w Excelu (grupa, wariant tygodnia, ćwiczenie, serie, powtórzenia, RIR, przerwa, uwagi), rotacja A1/A2 (tygodnie nieparzyste i parzyste), podgląd tygodnia, kopiowanie i przypisanie szablonu kilku klientom. Wpisanie nazwy spoza bazy dodaje ćwiczenie.
- **Plany: biblioteka MOVEYOU, ulubione, usuwanie**: zakładki „Moje szablony”, „Biblioteka MOVEYOU” i „Ulubione” (gwiazdka na karcie, ulubione na górze listy). Trener sam decyduje, czy udostępnia szablon („Udostępnij w bibliotece MOVEYOU” w edytorze); inni trenerzy widzą go z imieniem autora, podglądają i kopiują do siebie („Kopiuj do moich” dopasowuje ćwiczenia do ich bazy, brakujące dodaje). Plany klientów nigdy nie trafiają do biblioteki. Usuwanie szablonów i planów klientów z potwierdzeniem (zapisane treningi zostają).
- **Import z Excela** (Plany → „Importuj z Excela”): rozpoznaje bloki treningów, wiersze „A1. Nazwa”, kolumny Seria / Powtórzenia / Przerwa / Ciężar / RIR (skala „8-9” zamieniana na zapas RIR), liczbę tygodni i linki do filmów. Dopasowuje nazwy do bazy mimo literówek, w podglądzie można zmienić dopasowanie, nowe ćwiczenia trafiają do bazy. Opcjonalnie od razu przypisuje plan klientowi.
- **Kalendarz**: tydzień z sesjami (1:1, w parze, konsultacja), statusy (prośba, potwierdzona, odbyta, odwołana, nieobecność), godziny pracy i zasady rezerwacji, prośby klientów do potwierdzenia, ostrzeżenie o kolizji; na telefonie lista dni; synchronizacja z Google Calendar w obie strony (rozdział „Kalendarz Google”).
- **Stałe terminy** (co tydzień ten sam dzień i godzina, także dla pary): trener zaznacza „Stały termin” przy nowej sesji, klient może o niego poprosić w aplikacji („Stały termin” przy wyborze godziny), trener potwierdza. Sesje powstają same na 10 tygodni do przodu i są od razu potwierdzone – klient tylko odwołuje dni, w których go nie będzie. Odwołanie ponad 24 h przed (ustawienie „odwołanie przez klienta”) jest bezpłatne, później dozwolone, ale sesja schodzi z pakietu (jak nieobecność). W parze każda osoba odwołuje tylko siebie („Nie przyjdę”). Trener odwołuje pojedynczy termin albo kończy stały termin; klient widzi „Zmiany w terminach” na ekranie głównym, trener – „Odwołania klientów” na pulpicie.
- **Lista oczekujących**: w aplikacji zajęte godziny są widoczne („zajęte”) i można zapisać się na listę; gdy termin się zwolni, klient widzi „Zwolnił się termin” i rezerwuje jednym przyciskiem. Trener widzi listę w kalendarzu i w oknie sesji („Na ten termin czeka: …”).
- **Płatności (tymczasowo)**: Pakiety → „Dane do płatności” (odbiorca, IBAN, BLIK na telefon, tytuł z {pakiet}/{klient}/{kwota}). Klient widzi je przy nieopłaconym pakiecie z przyciskami „Kopiuj”; „Przypomnij” przy pakiecie wysyła je przez WhatsApp (albo e-mail).
- **Zakup pakietu w aplikacji**: podopieczny w „Sesje → Kup pakiet” wybiera pakiet z cennika trenera i formę płatności (przelew, BLIK – gdy trener podał dane; na miejscu; Przelewy24 jako „wkrótce”). Zamówienie ma status „czeka na potwierdzenie”: nie zużywa się na sesje, klient widzi dane do zapłaty i może je anulować. Trener widzi je na pulpicie („Wymaga uwagi”), w Pakietach i w widoku klienta („Zamówienia z aplikacji”) i potwierdza wpłatę jednym przyciskiem – pakiet staje się opłacony i aktywny, ważność liczy się od dnia potwierdzenia. Cena i liczba sesji zawsze z cennika trenera (funkcja `request_package` w bazie). Przelewy24: potwierdzenie przyjdzie automatycznie z serwera płatności (wymaga konta sprzedawcy P24 i funkcji serwerowej – do zrobienia).
- **Pierwsze kroki i pomoc**: lista „Pierwsze kroki” na pulpicie trenera (odhacza się sama), „Jak to działa” przy pierwszym wejściu podopiecznego, instrukcja instalacji na iPhonie (Safari → Udostępnij → Do ekranu początkowego, z rysunkami) i link do APK na Androidzie, jednostronicowa instrukcja PDF dla studia (`static/instrukcja-moveyou.pdf`, generuje ją `npm run instrukcja`).
- **Zgłoszenia i błędy**: „Zgłoś problem / pomysł” w aplikacji i panelu (z ekranem, wersją i urządzeniem); błędy strony i widoków zgłaszają się same. Administrator widzi wszystko w zakładce „Zgłoszenia”.
- **Ustawienia**: Organizacja (cennik, płatności, zasady odwołań, godziny otwarcia, własny cennik trenera), Zespół (role, odebranie i przywrócenie dostępu; studio ma zawsze administratora), Zgłoszenia (znacznik przy „Ustawienia” i na Pulpicie), Biblioteka ćwiczeń (baza studia + własne; ćwiczenie dodasz też wprost w edytorze planu). Wyniki studia w miesiącu (sesje, odwołania, sprzedaż na trenera) są na Pulpicie administratora.
- **Pakiety sesji z saldem** (zakładka Pakiety, karta w widoku klienta): sprzedaż z cennika albo własny pakiet (liczba sesji, rodzaj, cena, ważność, płatność). Saldo liczy się z kalendarza: odbyta sesja (i domyślnie nieobecność) schodzi z najstarszego ważnego pakietu; przy sesji można wybrać pakiet ręcznie albo „bez pakietu”. Konsultacje nie schodzą z pakietu. Alerty na pulpicie: zostały 2 sesje lub mniej, pakiet wygasa, nieopłacony, sesje do rozliczenia. Cennik z cenami startowymi z zakresu ze strony MOVEYOU.
- **Pakiety w parze**: jeden pakiet dla dwóch osób ze wspólnym saldem. Kupujący jest właścicielem, druga osoba jest dopisana (w oknie pakietu „Druga osoba w parze” albo przy dodawaniu podopiecznego „Dołącz do pakietu w parze” – bez nowego zakupu). Sesja w parze to jedna sesja z dwiema osobami: schodzi z pakietu raz, w kalendarzu widać „Tomek + Anna”, obie osoby widzą ją i wspólne saldo w aplikacji (druga osoba tylko do odczytu; odwołuje kupujący albo trener). Baza pilnuje, żeby partner był klientem tego samego trenera.
- **Tryb sesji na telefonie**: z pulpitu („Dzisiejsze sesje” → Prowadź) albo z klienta („Prowadź trening”). Wszystkie serie ćwiczenia na jednym ekranie, pola wypełnione ciężarem od trenera lub ostatnim wynikiem, odhaczenie serii uruchamia przerwę, szkic zapisuje się w telefonie. Zakończenie zapisuje trening z komentarzem dla klienta i oznacza sesję jako odbytą. Sesja w parze: przełącznik osób u góry (z liczbą odhaczonych serii), każda osoba ma swój plan, tydzień i podpowiedzi ciężaru, przerwa jest wspólna; zapis tworzy osobny trening z osobnym komentarzem dla każdej osoby z odhaczonymi seriami i zamyka sesję.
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
5. **Kod z e-maila:** na darmowym planie z wbudowaną wysyłką Supabase nie pozwala zmieniać szablonów, więc mail zawiera tylko link logowania (aplikacja to obsługuje). Po podłączeniu własnego SMTP: Authentication → Emails → Templates → „Magic Link” i „Confirm signup”: dopisz `Twój kod logowania: {{ .Token }}`. Domyślna wysyłka maili w Supabase ma bardzo niski limit i może wysyłać tylko do członków zespołu projektu (sprawdź aktualne zasady). Do testu wystarczy logowanie przez Google; na produkcję podłącz własny SMTP (np. Resend).
6. **Adresy powrotu:** Authentication → URL Configuration:
   - Site URL: `https://trening.moveyou.pl/`
   - Redirect URLs: `https://trening.moveyou.pl/**`, adres testowy Workera `https://moveyou-trening.<twoja-subdomena>.workers.dev/**` i `http://localhost:5173/**`.
7. **Klucze:** projekt MoveYou ma adres i klucz publishable w pliku `.env.production` (publiczne z założenia), więc Cloudflare nic nie potrzebuje. Dla innego projektu: w Supabase skopiuj Project URL i klucz **publishable** (`sb_publishable_…`; w starszych projektach `anon`). Klucz jest publiczny, dane chronią reguły w bazie. **Nigdy nie używaj klucza secret / service_role w aplikacji.** W Cloudflare: Workers & Pages → `moveyou-trening` → Settings → Build → zmienne budowania: `VITE_SUPABASE_URL` i `VITE_SUPABASE_PUBLISHABLE_KEY` (albo `VITE_SUPABASE_ANON_KEY`). Potem ponowne wdrożenie.
8. **Start:** wejdź na `/panel/`, zaloguj się adresem z listy trenerów i kliknij „Wczytaj bazę startową” (ćwiczenia, szablon, godziny pracy, cennik). Dodaj klienta z jego e-mailem i przypisz plan. Klient loguje się w aplikacji tym samym adresem (Google albo kod) i od razu widzi swój plan. Każdy trener dostaje własną kopię bazy startowej, więc kolejni trenerzy wczytują ją bez konfliktu.
   Konto (zgłoszenie problemu, instrukcja, wylogowanie) jest w panelu w dolnym rogu menu (na telefonie w „Więcej”), a w aplikacji podopiecznego pod kółkiem z inicjałami w nagłówku. Gdy jedno konto klienta jest połączone z profilami u dwóch trenerów, aplikacja pokazuje jeden aktywny profil, a w koncie można przełączyć „Twój trener” (migracja 0016).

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
npm run e2e        # testy end-to-end na prawdziwej bazie (opis niżej)
```

**Testy end-to-end** (`e2e/`): lokalny Postgres ze wszystkimi migracjami, mały serwer udający API Supabase
(`e2e/server.mjs`, tylko do testów: kod logowania 123456) i Playwright. Scenariusze w `e2e/scenariusze/` przechodzą
jako administrator, 2 trenerów i 8 klientów: dodawanie klientów (też w parze), rezerwacje, stałe terminy, lista
oczekujących, zakup pakietu, odwołania (też płatne), trening i komentarz, biblioteka planów, widok studia, RODO,
telefon i komputer. Wymaga `PGHOST`/`PGUSER`/`PGPASSWORD` do Postgresa z prawem tworzenia baz. Zrzuty: `e2e/zrzuty/`.
Na GitHubie wszystko (typy, testy jednostkowe, SQL, e2e) uruchamia `.github/workflows/testy.yml` przy każdym pushu.

## Wdrożenie

Cloudflare Workers (static assets) podpięty do tego repo. `wrangler.jsonc` uruchamia `npm run build` i publikuje katalog `dist/` pod `trening.moveyou.pl` oraz pod adresem testowym `moveyou-trening.<subdomena>.workers.dev` (działa, nawet gdy domena jeszcze nie jest podpięta). Każdy push na `main` publikuje nową wersję.

## Aplikacja na Androida (Capacitor)

Ta sama aplikacja podopiecznego i panel trenera, zapakowane w natywną aplikację (`android/`). Pliki są w aplikacji, więc ekran treningu działa bez internetu; dane synchronizują się z Supabase, gdy jest zasięg.

**Pobranie:** https://trening.moveyou.pl/moveyou.apk – otwórz na telefonie, zezwól na instalację z tego źródła. Każdy push na `main` buduje nową wersję (`.github/workflows/android.yml`, ok. 5 min); instaluje się jako aktualizacja, bez utraty danych.

Adres we własnej domenie przekierowuje (`static/_redirects`) do pliku w Supabase Storage (bucket `aplikacja`, migracja 39), więc pobieranie nie zależy od GitHuba. Budowa wgrywa tam APK, gdy w GitHubie jest sekret **`SUPABASE_SERVICE_KEY`** (Supabase → Project Settings → API Keys → klucz *secret*, `sb_secret_…`; tylko w sekretach GitHuba, nigdy w kodzie). Bez sekretu plik trafia tylko do wydania `android` na GitHubie (https://github.com/tomczeg12/moveyou-trening/releases/download/android/moveyou.apk).

Co działa inaczej niż w przeglądarce:
- **Logowanie:** wybór Podopieczny/Trener jak na stronie. Google otwiera się w karcie Chrome, a link z maila otwiera aplikację; powrót przez `pl.moveyou.trening://login` (PKCE – do aplikacji wraca jednorazowy kod, nie tokeny). Adres musi być na liście Supabase: Authentication → URL Configuration → Redirect URLs.
- **Koniec przerwy:** powiadomienie planowane w systemie (także przy zablokowanym ekranie) i wibracja. Przy „Włącz powiadomienie o końcu przerwy” aplikacja prosi o powiadomienia i o „Alarmy i przypomnienia” (dokładny czas na Androidzie 12+).
- **Wstecz:** zamyka okno, wraca do zakładki „Trening”, na niej minimalizuje aplikację.
- Sesja logowania w natywnych Preferences, tylko pion, ikona i ekran startowy z `resources/`.

**Podpis:** bez sekretów APK jest podpisany kluczem testowym `android/keystores/moveyou-testowy.jks` (hasło jawne – klucz jest publiczny, więc ktoś mógłby podpisać nim podróbkę, którą telefon przyjmie jako aktualizację). **Przed przekazaniem klientom** ustaw własny klucz:

```bash
keytool -genkeypair -v -keystore moveyou.jks -alias moveyou -keyalg RSA -keysize 4096 -validity 10000
base64 -w0 moveyou.jks > moveyou.jks.b64
```

i dodaj w GitHubie (Settings → Secrets and variables → Actions) sekrety `MOVEYOU_KEYSTORE_BASE64` (zawartość `moveyou.jks.b64`) i `MOVEYOU_KEYSTORE_PASSWORD`. Kolejne budowy podpisze klucz produkcyjny. Plik `.jks` i hasło przechowuj bezpiecznie poza repozytorium (bez nich nie wydasz aktualizacji). Zmiana klucza oznacza jednorazowe odinstalowanie starej wersji na telefonach testowych.

Lokalnie (z Android Studio): `npm run android:sync`, potem `npm run android:open`.

## Ograniczenia

- Timer w tle: przeglądarka na telefonie może wstrzymać odliczanie przy zablokowanym ekranie (szczególnie iPhone). Po powrocie do aplikacji przerwa pokazuje właściwy czas. Pewne powiadomienia przy zablokowanym ekranie wymagają push z serwera albo aplikacji natywnej.
- Na iPhonie powiadomienia działają tylko po dodaniu strony do ekranu głównego (iOS 16.4+).
- Logowanie linkiem tworzy konto każdemu adresowi. Konto podopiecznego wejdzie do `/panel/`, ale zobaczy pusty panel (bez cudzych danych).

## RODO

- Przy pierwszym wejściu do aplikacji podopieczny wyraża zgodę na przetwarzanie danych o zdrowiu (migracja 0017, tabela `consents`). Trener widzi ją w profilu klienta. Zmiana treści zgody: podbij `CONSENT_VERSION` w `src/shared/athlete.ts`, aplikacja poprosi o zgodę ponownie.
- Polityka prywatności: `static/prywatnosc.html` (projekt – **uzupełnij dane firmy studia w nawiasach i zweryfikuj z prawnikiem**).
- Podopieczny usuwa konto w aplikacji (kółko z inicjałami → „Usuń konto”); trener dostaje prośbę na pulpicie i w profilu, a dane usuwa „Usuń na stałe” (po archiwizacji).
- Kopia danych: Historia → „Kopiuj dane”.

## Wywiad z klientem

Po zalogowaniu klient widzi na ekranie głównym prośbę o wywiad (cel, doświadczenie, liczba treningów w tygodniu, pora dnia, kontuzje, skrócona ankieta zdrowotna na wzór PAR-Q, leki). Poprawi go później w menu konta. Trener widzi wywiad w profilu klienta („Przepisz cel i kontuzje do profilu”, „Przeczytane”), a nowy wywiad i każde „tak” w ankiecie zdrowotnej na pulpicie w „Wymaga uwagi”. Migracja 0018, tabela `intakes` (osobno od profilu, żeby zapis trenera nie nadpisał odpowiedzi).

## Powiadomienia push

Web Push: Chrome, Edge i Firefox (Android, komputer) oraz iPhone po dodaniu aplikacji do ekranu początkowego (iOS 16.4+).
Klient włącza je kartą na ekranie głównym albo w menu konta, trener na pulpicie albo w menu konta w panelu.

- **Kto dostaje co** (migracja 0019, wyzwalacze w bazie; osoba, która coś zmieniła, nie dostaje powiadomienia o własnej akcji):
  klient – nowa sesja od trenera, potwierdzenie albo odrzucenie prośby, odwołanie i przeniesienie sesji przez trenera, stały termin
  potwierdzony / nieprzyjęty / zakończony, aktywny pakiet, komentarz trenera, zwolniony termin z listy oczekujących,
  przypomnienie wieczorem dzień przed sesją; trener – prośba o termin i o stały termin, odwołanie (płatne / bezpłatne, też jednej
  osoby z pary), zamówienie pakietu, nowy trening do przejrzenia, nowy wywiad.
- **Wysyłka:** powiadomienia trafiają do tabeli `notifications`, a funkcja `supabase/functions/push-send` wysyła je na urządzenia
  z `push_subscriptions` (pg_net budzi ją po każdym wpisie, pg_cron co 5 minut i codziennie o 18:30 UTC dopisuje przypomnienia).
- **Klucze VAPID:** publiczny w `.env.production` (`VITE_VAPID_PUBLIC_KEY`), prywatny tylko w sekretach funkcji
  (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`). Wdrożenie funkcji: `supabase functions deploy push-send --no-verify-jwt`.
- **Wylogowanie** usuwa subskrypcję urządzenia, więc następna osoba na tym telefonie nie dostanie cudzych powiadomień.
- **Aplikacja na Androida (APK)** dostaje powiadomienia przez Firebase Cloud Messaging (migracja 0021, token urządzenia
  w `push_subscriptions` z `kind = 'fcm'`; ta sama funkcja `push-send`). Do włączenia potrzebne są dwa sekrety:
  1. [Konsola Firebase](https://console.firebase.google.com) → nowy projekt (np. „MOVEYOU”, bez Google Analytics) →
     „Dodaj aplikację” → Android, nazwa pakietu `pl.moveyou.trening` → pobierz `google-services.json`.
  2. GitHub → Settings → Secrets and variables → Actions → sekret `GOOGLE_SERVICES_JSON` = cała zawartość pliku.
     Kolejna budowa APK włączy push (bez sekretu APK działa jak dotąd, bez powiadomień).
  3. Firebase → Ustawienia projektu → Konta usługi → „Wygeneruj nowy klucz prywatny” (plik JSON).
     Supabase → Edge Functions → Secrets → sekret `FCM_SERVICE_ACCOUNT` = cała zawartość tego pliku.
     Plik trzymaj w bezpiecznym miejscu i nie wysyłaj go nikomu (daje prawo wysyłania powiadomień w imieniu aplikacji).
- Testy: `supabase/tests/97_powiadomienia.sql` (kto dostaje co) i `npm run test:push` (funkcja wysyłająca: szyfrowanie, VAPID,
  Firebase z logowaniem kontem serwisowym, wygasłe urządzenia, brak podwójnej wysyłki).

## Kalendarz Google

Synchronizacja w obie strony bez weryfikacji aplikacji w Google (format iCal, działa też z Apple i Outlookiem). Migracja 0023,
funkcja `supabase/functions/kalendarz` (wdrożenie: `supabase functions deploy kalendarz --no-verify-jwt`).

- **MOVEYOU → Google:** panel → Kalendarz → „Kalendarz Google” → „Dodaj do Google Calendar” (albo „Kopiuj link” i w Google:
  Inne kalendarze → + → Z adresu URL). Trener widzi wszystkie sesje z imionami klientów, prośby (do potwierdzenia) i odwołania;
  klient w aplikacji (menu konta → „Treningi w moim kalendarzu”) tylko swoje sesje. Link to prywatny token (`calendar_feeds`);
  „Nowy link” unieważnia stary. Google odświeża subskrybowane kalendarze sam, zwykle co kilka godzin.
- **Google → MOVEYOU:** trener wkleja „Adres prywatny w formacie iCal” swojego kalendarza (Google Calendar na komputerze →
  Ustawienia → kalendarz → Integracja kalendarza). Funkcja pobiera go co 15 minut (pg_cron) i po kliknięciu „Synchronizuj teraz”,
  z wydarzeniami powtarzającymi się, wyjątkami i całodniowymi, na 4 miesiące do przodu (`external_busy`). Trener widzi wydarzenia
  w kalendarzu panelu i ostrzeżenie w oknie sesji; klient widzi te godziny jako zajęte (bez tytułów), a prośba o taki termin jest
  odrzucana. Wydarzenia „Wolny” (np. urodziny) i odwołane nie blokują. Przyjmowane są tylko adresy calendar.google.com, iCloud
  i Outlook (https).
- Testy: `src/shared/domain/ics.test.ts` (odczyt i budowa iCal), `supabase/tests/98_kalendarz.sql` (dostęp, blokada próśb),
  `e2e/scenariusze/13-kalendarz-google.mjs` (cała ścieżka z udawanym kalendarzem Google).
- Natychmiastowe zapisywanie sesji w Google (bez czekania na odświeżenie) wymagałoby Google Calendar API, a z nim weryfikacji
  aplikacji przez Google (zakres „calendar”) – możliwe w kolejnym etapie.

## Środowisko testowe (staging)

Osobna kopia MOVEYOU do testów i prezentacji: **https://staging.trening.moveyou.pl**, własna baza (projekt Supabase
„MoveYou Staging”) z danymi przykładowymi. Nic, co dzieje się na stagingu, nie dotyka danych studia.

- **Przepływ zmian:** gałąź `staging` → staging (strona i baza) → sprawdzenie → scalenie do `main` → produkcja.
- **Konta demo** (logowanie jednym kliknięciem na stronie logowania stagingu, hasło `moveyou-demo`): trenerka Anna Kowalska
  (5 klientów, para, prośby, pakiety), trener Bartek Zieliński, właściciel studia, podopieczni Kasia Nowak, Ewa Dąbrowska
  (w parze) i Piotr Mazur. Adresy `…@demo.moveyou.pl` istnieją tylko w bazie testowej.
- **Dane** generuje `scripts/staging-demo.ts` (daty od dziś: odbyte sesje, dzisiejsze, prośby, odwołania, para z nieobecną
  osobą, kończący się pakiet, nieopłacony pakiet, treningi do przejrzenia, wywiad). Workflow „Staging” odświeża je co noc,
  po każdej zmianie na gałęzi `staging` i na żądanie (GitHub → Actions → Staging → Run workflow). Reset dotyka wyłącznie
  kont demo, a skrypt odmawia pracy na bazie produkcyjnej.
- Testować można też własnym adresem (kod z e-maila): właściciel dopisuje go w panelu stagingu jako trenera. Domyślna
  poczta Supabase wysyła najwyżej 2 maile na godzinę, więc na prezentacje lepsze są konta demo.
- Na stagingu nie działają powiadomienia push (brak kluczy) i logowanie Google, chyba że zostaną osobno skonfigurowane.
  Pomarańczowy pasek u góry i „[TEST]” w tytule karty odróżniają go od produkcji.

**Uruchomienie (jednorazowo):**
1. Supabase → New project → „MoveYou Staging”, region Frankfurt (eu-central-1), darmowy plan. Zapisz hasło bazy.
2. Do `.env.staging` wpisz Project URL i klucz publishable nowego projektu (Settings → API Keys); to dane publiczne.
3. Supabase (staging) → Authentication → URL Configuration: Site URL `https://staging.trening.moveyou.pl`,
   Redirect URLs: `https://staging.trening.moveyou.pl/**`.
4. GitHub → Settings → Secrets and variables → Actions → sekret `STAGING_DB_URL` = Supabase (staging) → Connect → Direct →
   „Session pooler” → URI (z hasłem bazy). Opcjonalnie `STAGING_SUPABASE_TOKEN` (Account → Access Tokens), żeby
   workflow wdrażał też funkcje serwera (kalendarz, push-send) na stagingu.
5. Cloudflare → Workers & Pages → Create → Import a repository → to samo repozytorium; nazwa Workera
   `moveyou-trening-staging`, gałąź produkcyjna `staging`, Deploy command `npx wrangler deploy --env staging`
   (polecenie samo buduje stronę przez `npm run build:staging`). Domena `staging.trening.moveyou.pl` dodaje się z konfiguracji.
6. GitHub → Actions → Staging → Run workflow: schemat bazy i dane demo.

## Formy płatności, trening na żywo, odwołanie w parze

- **Formy płatności** (Pakiety → Płatności; migracja 0026): trener zaznacza, co udostępnia klientom – gotówka, BLIK / przelew,
  faktura; Przelewy24 widać jako „wkrótce”. Klient w aplikacji wybiera tylko spośród włączonych. Przy fakturze podaje dane
  nabywcy (nazwa, NIP – opcjonalnie, adres, e-mail; aplikacja zapamiętuje je na tym telefonie), trener widzi je przy zamówieniu
  z przyciskiem „Kopiuj”. Baza sprawdza formę płatności i dane (`supabase/tests/75_formy_platnosci.sql`).
- **Trening na żywo** (migracja 0027, `src/shared/live.ts`): podopieczny zaczyna trening w aplikacji, trener otwiera tryb sesji
  w panelu i kontynuuje – serie obu stron spotykają się w jednym treningu (odczyt co 4 s, przy tej samej serii wygrywa nowsza
  zmiana). Panel pokazuje „Na żywo z aplikacją”, aplikacja „Na żywo z trenerem”. Kto kliknie „Zakończ”, zapisuje jeden wspólny
  trening (to samo id); druga strona widzi koniec. Gdy zaczyna trener, aplikacja proponuje „Dołącz do treningu”.
  Testy: `supabase/tests/99_trening_na_zywo.sql`, `src/shared/domain/live.test.ts`, `e2e/scenariusze/14-trening-na-zywo.mjs`.
- **Odwołanie sesji w parze** (migracja 0025): „Tylko ja nie przyjdę” (sesja zostaje dla drugiej osoby) albo „Odwołaj dla
  obojga” (sesja odwołana; trener dostaje imię osoby, która odwołała, a druga osoba powiadomienie).

## Powiadomienia e-mail i wybór powiadomień

Każde powiadomienie (przypomnienie o treningu, zmiana terminu, zamówienie pakietu, nowy trening…) może przyjść push
i/lub e-mailem. Klient wybiera w aplikacji (Konto → „Powiadomienia: push i e-mail”), trener w panelu (menu konta →
„Powiadomienia: push i e-mail”). Domyślnie: push – wszystko; e-mail – wszystko poza treningami/komentarzami
i końcem przerwy (ten tylko push). Migracja 41: `notifications.category`, `notification_prefs`, `claim_emails`.

Wysyłka: ta sama funkcja `push-send` (po push) wysyła e-maile przez Resend (API, do 100 w jednym wywołaniu),
z przyciskiem do aplikacji albo panelu i informacją, gdzie zmienić ustawienia. **Włączenie:**
1. Resend → API Keys → nowy klucz z uprawnieniem *Sending access* dla domeny `moveyou.pl` (osobny niż ten w SMTP Supabase).
2. Supabase → Edge Functions → Secrets: `RESEND_API_KEY` = klucz; opcjonalnie `EMAIL_FROM`
   (domyślnie `MOVEYOU <powiadomienia@moveyou.pl>`) i `APP_URL` (domyślnie `https://trening.moveyou.pl`).
3. Wdrożenie funkcji: `supabase functions deploy push-send --no-verify-jwt`.
Bez klucza e-maile są pomijane (push działa jak dotąd). Każde powiadomienie idzie e-mailem najwyżej raz,
a starsze niż 2 dni nie są już wysyłane.

## Filmy ćwiczeń (pętla ruchu)

Ćwiczenie może mieć krótki film ruchu: pętla bez dźwięku, najlepiej **5 s, MP4 (H.264), 720p, pion albo kwadrat**
(ok. 1–3 MB; limit 30 MB i 20 s). Wgrywa się go w Ustawienia → Biblioteka ćwiczeń → ćwiczenie → „Wgraj film”; filmy
do wspólnej bazy studia wgrywa administrator, do własnych ćwiczeń – trener. Klient widzi film przy ćwiczeniu podczas
treningu (odtwarza się sam, w pętli, bez dźwięku; stuknięcie powiększa). Filmy całego treningu pobierają się na
początku treningu i zostają w telefonie, więc działają na siłowni bez zasięgu.

Technicznie: bucket `filmy` w Supabase Storage (migracja 42; ścieżki `studio/…` – administrator, `<id trenera>/…` –
trener), adres w `exercises.data.clipUrl`. Plan darmowy Supabase: 1 GB plików i 5 GB transferu miesięcznie
(przy kilkudziesięciu klientach transfer może się skończyć – plan Pro: 100 GB / 250 GB). Link do YouTube („Film z
techniką”) zostaje jako dodatkowe, dłuższe omówienie.

## Logowanie: hasło i Apple

- **E-mail i hasło:** pierwsze logowanie kodem z e-maila (przy wpisywaniu kodu można od razu ustawić hasło), później
  e-mail + hasło bez czekania na wiadomość. Hasło ustawia się i zmienia też w menu konta („Hasło do logowania”, aplikacja
  i panel). „Nie pamiętam hasła” = kod z e-maila, po zalogowaniu nowe hasło. Wymaga tylko domyślnego dostawcy Email
  w Supabase (Authentication → Sign In / Providers → Email: włączony); hasło min. 8 znaków.
- **Apple** (przycisk pojawia się po ustawieniu `VITE_APPLE_LOGIN=1` w `.env.production`):
  1. Apple Developer Program (99 USD/rok) → Certificates, Identifiers & Profiles.
  2. Identifiers → App ID z włączonym „Sign in with Apple”; potem Services ID (np. `pl.moveyou.trening.web`)
     z „Sign in with Apple” → Configure: domena `trening.moveyou.pl` (i `staging.trening.moveyou.pl`), Return URL
     `https://ivxydmpklovbxsbnfqjc.supabase.co/auth/v1/callback`.
  3. Keys → nowy klucz z „Sign in with Apple” → pobierz plik `.p8` (raz!), zapisz Key ID i Team ID.
  4. Supabase → Authentication → Sign In / Providers → Apple: włącz, Client IDs = Services ID, Secret Key = JWT
     wygenerowany z `.p8` (Supabase ma do tego narzędzie w tym oknie). **Sekret wygasa po 6 miesiącach** – trzeba go
     odnowić, inaczej logowanie Apple przestanie działać.
  5. W repozytorium `.env.production`: `VITE_APPLE_LOGIN=1` (wdrożenie zrobi resztę).
  - Apple pozwala ukryć adres („Ukryj mój e-mail”) – wtedy konto ma adres `…@privaterelay.appleid.com`, którego trener
    nie zna, i klient nie zobaczy swojego planu. Klient powinien wybrać „Udostępnij mój e-mail” albo logować się adresem
    podanym trenerowi.

## Następne kroki

1. Własny serwer poczty (Resend) i polskie szablony maili – bez niego Supabase wysyła najwyżej 2 maile logowania na godzinę.
2. Check-iny tygodniowe i pomiary.
3. Płatności online za pakiety (Przelewy24) i automatyczne wystawianie faktur.
