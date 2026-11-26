# Testy reguł dostępu

Testy uruchamiają migracje na zwykłym Postgresie z namiastką Supabase (role `anon`/`authenticated`,
`auth.uid()`, `auth.jwt()`) i sprawdzają, kto co widzi i zmienia: trener, drugi trener, konto spoza listy
trenerów i podopieczny.

```bash
createdb mtest
psql -v ON_ERROR_STOP=1 -d mtest -f supabase/tests/00_supabase_stub.sql
psql -v ON_ERROR_STOP=1 -d mtest -f supabase/setup.sql
psql -d mtest -f supabase/tests/10_dostep.sql   # każdy test wypisuje „OK …”, błąd przerywa skrypt
psql -d mtest -f supabase/tests/20_administrator.sql   # administrator, trener, podopieczny, konto spoza listy
psql -d mtest -f supabase/tests/30_para.sql            # pakiety i sesje w parze
psql -d mtest -f supabase/tests/40_biblioteka.sql      # wspólna biblioteka planów
psql -d mtest -f supabase/tests/50_stale_terminy.sql   # stałe terminy i odwoływanie
psql -d mtest -f supabase/tests/60_zgloszenia_studio.sql # zgłoszenia, lista oczekujących, widok studia
psql -d mtest -f supabase/tests/70_zakup_pakietow.sql   # zakup pakietu w aplikacji
psql -d mtest -f supabase/tests/80_aktywny_profil.sql   # jedno konto u dwóch trenerów, prośba o termin w parze
psql -d mtest -f supabase/tests/95_wywiad.sql          # wywiad z klientem
psql -d mtest -f supabase/tests/97_powiadomienia.sql   # powiadomienia push: kto dostaje co
psql -d mtest -f supabase/tests/90_zgody_rodo.sql       # zgoda RODO i usunięcie konta (usuwa konto Tomka – uruchom na końcu)
```

Testy zakładają czystą bazę (przed ponownym uruchomieniem: `dropdb mtest && createdb mtest`).
