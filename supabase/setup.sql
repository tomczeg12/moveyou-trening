-- MOVEYOU · pełna konfiguracja bazy Supabase (wygenerowane z supabase/migrations: npm run db:bundle)
-- Supabase → SQL Editor → New query → wklej całość → Run. Można uruchamiać ponownie.
-- Na końcu dopisz adresy trenerów (sekcja na dole pliku).

-- ===================== 20261124000001_panel_trenera.sql =====================
-- MOVEYOU · panel trenera · schemat MVP
-- Uruchom w Supabase: SQL Editor → wklej → Run. Projekt załóż w regionie UE (np. Frankfurt).
--
-- Każda tabela przechowuje dokument JSON w kolumnie "data" (taki sam kształt jak typy w panel/src/domain/types.ts).
-- Kolumny trainer_id i client_id służą do reguł dostępu i filtrowania.

create table if not exists public.exercises (
  id text primary key,
  trainer_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client_id text,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.clients (
  id text primary key,
  trainer_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client_id text,
  -- konto podopiecznego (do aplikacji klienta w kolejnym etapie)
  user_id uuid references auth.users (id) on delete set null,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.programs (
  id text primary key,
  trainer_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client_id text references public.clients (id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.workout_logs (
  id text primary key,
  trainer_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client_id text not null references public.clients (id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create index if not exists programs_client_idx on public.programs (client_id);
create index if not exists logs_client_idx on public.workout_logs (client_id);

-- Reguły dostępu: trener widzi i zmienia tylko własne wiersze.
alter table public.exercises enable row level security;
alter table public.clients enable row level security;
alter table public.programs enable row level security;
alter table public.workout_logs enable row level security;

do $$
declare t text;
begin
  foreach t in array array['exercises', 'clients', 'programs', 'workout_logs'] loop
    execute format('drop policy if exists "trener_wlasne" on public.%I', t);
    execute format(
      'create policy "trener_wlasne" on public.%I for all to authenticated using (trainer_id = auth.uid()) with check (trainer_id = auth.uid())',
      t
    );
  end loop;
end $$;

-- Dostęp podopiecznych (aplikacja klienta połączona z kontem) dojdzie w osobnej migracji:
-- funkcja security definer sprawdzająca clients.user_id = auth.uid() oraz zapis treningów
-- z trainer_id ustawianym na trenera klienta.


-- ===================== 20261124000002_aplikacja_podopiecznego.sql =====================
-- MOVEYOU · połączenie aplikacji podopiecznego z panelem trenera
-- Uruchom po migracji 1 (panel_trenera) (SQL Editor → wklej → Run). Można uruchamiać ponownie.
--
-- Jak to działa:
-- 1. Trener zakłada klienta w panelu i wpisuje jego e-mail.
-- 2. Podopieczny loguje się w aplikacji linkiem wysłanym na ten e-mail.
-- 3. Aplikacja wywołuje claim_client(): konto zostaje połączone z profilem (clients.user_id).
-- 4. Podopieczny czyta tylko swój plan, ćwiczenia swojego trenera i swoje treningi, i dopisuje nowe treningi.
--    Nie ma dostępu do tabeli clients, więc nie widzi notatek trenera ani danych innych osób.

create or replace function public.my_client_ids()
returns setof text language sql stable security definer set search_path = public as $$
  select id from public.clients where user_id = auth.uid()
$$;

create or replace function public.my_trainer_ids()
returns setof uuid language sql stable security definer set search_path = public as $$
  select trainer_id from public.clients where user_id = auth.uid()
$$;

-- Łączy zalogowane konto z profilem klienta o tym samym adresie e-mail (potwierdzonym linkiem logowania).
-- Zwraca tylko id i imię klienta, bez notatek trenera.
create or replace function public.claim_client()
returns table (id text, name text) language plpgsql security definer set search_path = public as $$
declare
  mail text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if auth.uid() is null or mail = '' then
    return;
  end if;
  update public.clients c
     set user_id = auth.uid()
   where c.user_id is null
     and lower(c.data ->> 'email') = mail
     and coalesce(c.data ->> 'status', 'active') <> 'archived';
  return query
    select c.id, c.data ->> 'name' from public.clients c where c.user_id = auth.uid() order by c.updated_at desc;
end $$;

revoke all on function public.my_client_ids() from public;
revoke all on function public.my_trainer_ids() from public;
revoke all on function public.claim_client() from public;
grant execute on function public.my_client_ids() to authenticated;
grant execute on function public.my_trainer_ids() to authenticated;
grant execute on function public.claim_client() to authenticated;

-- Trening dopisany przez podopiecznego należy do trenera tego klienta.
create or replace function public.set_log_trainer()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  select c.trainer_id into new.trainer_id from public.clients c where c.id = new.client_id;
  if new.trainer_id is null then
    raise exception 'Nieznany klient %', new.client_id;
  end if;
  return new;
end $$;

drop trigger if exists workout_logs_set_trainer on public.workout_logs;
create trigger workout_logs_set_trainer before insert on public.workout_logs
  for each row execute function public.set_log_trainer();

-- Reguły dla podopiecznych (łączą się z regułą "trener_wlasne" przez OR).
drop policy if exists "podopieczny_plan" on public.programs;
create policy "podopieczny_plan" on public.programs for select to authenticated
  using (client_id in (select public.my_client_ids()));

drop policy if exists "podopieczny_cwiczenia" on public.exercises;
create policy "podopieczny_cwiczenia" on public.exercises for select to authenticated
  using (trainer_id in (select public.my_trainer_ids()));

drop policy if exists "podopieczny_treningi_odczyt" on public.workout_logs;
create policy "podopieczny_treningi_odczyt" on public.workout_logs for select to authenticated
  using (client_id in (select public.my_client_ids()));

drop policy if exists "podopieczny_treningi_zapis" on public.workout_logs;
create policy "podopieczny_treningi_zapis" on public.workout_logs for insert to authenticated
  with check (client_id in (select public.my_client_ids()));


-- ===================== 20261124000003_poprawki_treningow.sql =====================
-- MOVEYOU · poprawianie zakończonych treningów przez podopiecznego
-- Uruchom po migracji 2. Można uruchamiać ponownie.
--
-- Podopieczny nie dostaje zwykłego prawa UPDATE/DELETE na workout_logs (mógłby nadpisać komentarz trenera).
-- Zamiast tego dwie funkcje: poprawka zachowuje komentarz trenera i oznacza trening do ponownego przejrzenia,
-- a usunięcie działa tylko na własne treningi.

create or replace function public.update_my_log(p_id text, p_data jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  cur jsonb;
begin
  select l.data into cur
    from public.workout_logs l
   where l.id = p_id and l.client_id in (select public.my_client_ids())
   for update;
  if cur is null then
    raise exception 'Nie znaleziono treningu %', p_id;
  end if;
  update public.workout_logs
     set data = p_data || jsonb_build_object(
           'id', p_id,
           'clientId', cur -> 'clientId',
           'programId', cur -> 'programId',
           'trainerComment', coalesce(cur -> 'trainerComment', to_jsonb(''::text)),
           'reviewed', false,
           'editedAt', (extract(epoch from now()) * 1000)::bigint
         ),
         updated_at = now()
   where id = p_id;
end $$;

create or replace function public.delete_my_log(p_id text)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.workout_logs
   where id = p_id and client_id in (select public.my_client_ids());
end $$;

revoke all on function public.update_my_log(text, jsonb) from public;
revoke all on function public.delete_my_log(text) from public;
grant execute on function public.update_my_log(text, jsonb) to authenticated;
grant execute on function public.delete_my_log(text) to authenticated;


-- ===================== 20261124000004_kalendarz.sql =====================
-- MOVEYOU · kalendarz sesji i rezerwacje
-- Uruchom po migracji 3. Można uruchamiać ponownie.
--
-- sessions: sesje trenera (dokument JSON jak typ Session w src/shared/domain/types.ts),
--           "start" to czas lokalny studia w formacie YYYY-MM-DDTHH:mm.
-- trainer_settings: jeden wiersz na trenera z godzinami pracy i zasadami rezerwacji (typ Availability).
-- Podopieczny widzi swoje sesje, godziny pracy trenera i zajęte terminy (bez nazwisk),
-- prosi o termin i odwołuje sesję tylko przez funkcje, które sprawdzają zasady.

create table if not exists public.sessions (
  id text primary key,
  trainer_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client_id text references public.clients (id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create index if not exists sessions_trainer_idx on public.sessions (trainer_id);
create index if not exists sessions_client_idx on public.sessions (client_id);

create table if not exists public.trainer_settings (
  trainer_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  id text not null default 'availability',
  client_id text,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.sessions enable row level security;
alter table public.trainer_settings enable row level security;

drop policy if exists "trener_wlasne" on public.sessions;
create policy "trener_wlasne" on public.sessions for all to authenticated
  using (trainer_id = auth.uid()) with check (trainer_id = auth.uid());
drop policy if exists "trener_wlasne" on public.trainer_settings;
create policy "trener_wlasne" on public.trainer_settings for all to authenticated
  using (trainer_id = auth.uid()) with check (trainer_id = auth.uid());

drop policy if exists "podopieczny_sesje" on public.sessions;
create policy "podopieczny_sesje" on public.sessions for select to authenticated
  using (client_id in (select public.my_client_ids()));

-- Godziny pracy trenera zalogowanego podopiecznego.
create or replace function public.trainer_availability()
returns jsonb language sql stable security definer set search_path = public as $$
  select s.data from public.trainer_settings s
   where s.trainer_id in (select public.my_trainer_ids())
   limit 1
$$;

-- Zajęte terminy trenera (tylko czas, bez danych innych klientów).
create or replace function public.trainer_busy()
returns table (start text, duration_min int) language sql stable security definer set search_path = public as $$
  select s.data ->> 'start', coalesce((s.data ->> 'durationMin')::int, 60)
    from public.sessions s
   where s.trainer_id in (select public.my_trainer_ids())
     and coalesce(s.data ->> 'status', '') <> 'cancelled'
     and (s.data ->> 'start')::timestamp >= (now() at time zone 'Europe/Warsaw') - interval '1 day'
$$;

-- Prośba o termin: w godzinach pracy, z wyprzedzeniem, bez kolizji z innymi sesjami.
create or replace function public.request_session(p_id text, p_start text, p_duration int, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare
  me record;
  av jsonb;
  t_start timestamp := p_start::timestamp;
  t_end timestamp := p_start::timestamp + make_interval(mins => p_duration);
  local_now timestamp := now() at time zone 'Europe/Warsaw';
  win jsonb;
  dow text := extract(isodow from p_start::timestamp)::text;
begin
  select c.id, c.trainer_id into me from public.clients c where c.user_id = auth.uid() limit 1;
  if me.id is null then
    raise exception 'Konto nie jest połączone z trenerem';
  end if;
  select s.data into av from public.trainer_settings s where s.trainer_id = me.trainer_id;
  if av is null or coalesce((av ->> 'selfBooking')::boolean, false) = false then
    raise exception 'Trener nie przyjmuje próśb o termin w aplikacji';
  end if;
  if p_duration < 15 or p_duration > 180 then
    raise exception 'Nieprawidłowy czas trwania';
  end if;
  if t_start < local_now + make_interval(hours => coalesce((av ->> 'minNoticeHours')::int, 12)) then
    raise exception 'Za krótko przed terminem. Wybierz późniejszą godzinę.';
  end if;
  if t_start > local_now + make_interval(days => coalesce((av ->> 'bookingDays')::int, 14)) then
    raise exception 'Termin jest za daleko w przyszłości';
  end if;
  win := av -> 'days' -> dow;
  if win is null or t_start::time < (win ->> 0)::time or t_end::time > (win ->> 1)::time or t_end::date <> t_start::date then
    raise exception 'Termin poza godzinami pracy trenera';
  end if;
  perform pg_advisory_xact_lock(hashtext(me.trainer_id::text));
  if exists (
    select 1 from public.sessions s
     where s.trainer_id = me.trainer_id
       and coalesce(s.data ->> 'status', '') <> 'cancelled'
       and (s.data ->> 'start')::timestamp < t_end
       and (s.data ->> 'start')::timestamp + make_interval(mins => coalesce((s.data ->> 'durationMin')::int, 60)) > t_start
  ) then
    raise exception 'Ten termin jest już zajęty. Wybierz inny.';
  end if;
  insert into public.sessions (id, trainer_id, client_id, data)
  values (
    p_id, me.trainer_id, me.id,
    jsonb_build_object(
      'id', p_id, 'clientId', me.id, 'start', p_start, 'durationMin', p_duration, 'kind', '1:1',
      'status', 'requested', 'note', left(coalesce(p_note, ''), 500), 'createdBy', 'client',
      'updatedAt', (extract(epoch from now()) * 1000)::bigint
    )
  );
end $$;

-- Odwołanie przez podopiecznego: prośbę zawsze, potwierdzoną sesję najpóźniej cancelHours przed.
create or replace function public.cancel_my_session(p_id text)
returns void language plpgsql security definer set search_path = public as $$
declare
  s_row record;
  hours int;
begin
  select s.* into s_row from public.sessions s
   where s.id = p_id and s.client_id in (select public.my_client_ids())
   for update;
  if s_row.id is null then
    raise exception 'Nie znaleziono sesji';
  end if;
  select coalesce((t.data ->> 'cancelHours')::int, 24) into hours from public.trainer_settings t where t.trainer_id = s_row.trainer_id;
  hours := coalesce(hours, 24);
  if s_row.data ->> 'status' in ('cancelled', 'done', 'no-show') then
    raise exception 'Tej sesji nie można już odwołać';
  end if;
  if s_row.data ->> 'status' <> 'requested'
     and (s_row.data ->> 'start')::timestamp - (now() at time zone 'Europe/Warsaw') < make_interval(hours => hours) then
    raise exception 'Sesję można odwołać najpóźniej % h przed. Napisz do trenera.', hours;
  end if;
  update public.sessions
     set data = data || jsonb_build_object('status', 'cancelled', 'updatedAt', (extract(epoch from now()) * 1000)::bigint),
         updated_at = now()
   where id = p_id;
end $$;

revoke all on function public.trainer_availability() from public;
revoke all on function public.trainer_busy() from public;
revoke all on function public.request_session(text, text, int, text) from public;
revoke all on function public.cancel_my_session(text) from public;
grant execute on function public.trainer_availability() to authenticated;
grant execute on function public.trainer_busy() to authenticated;
grant execute on function public.request_session(text, text, int, text) to authenticated;
grant execute on function public.cancel_my_session(text) to authenticated;


-- ===================== 20261124000005_pakiety.sql =====================
-- MOVEYOU · pakiety sesji
-- Uruchom po migracji 4. Można uruchamiać ponownie.
--
-- packages: pakiety kupione przez klientów (dokument JSON jak typ Package w src/shared/domain/types.ts).
-- Saldo nie jest zapisywane: aplikacja liczy je z odbytych sesji w tabeli sessions,
-- więc poprawka statusu sesji w kalendarzu od razu poprawia saldo.
-- Cennik i zasada liczenia nieobecności są w trainer_settings (pola offers i noShowCounts).

create table if not exists public.packages (
  id text primary key,
  trainer_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client_id text not null references public.clients (id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create index if not exists packages_client_idx on public.packages (client_id);

alter table public.packages enable row level security;

drop policy if exists "trener_wlasne" on public.packages;
create policy "trener_wlasne" on public.packages for all to authenticated
  using (trainer_id = auth.uid()) with check (trainer_id = auth.uid());

-- Podopieczny widzi tylko swoje pakiety (bez zmian).
drop policy if exists "podopieczny_pakiety" on public.packages;
create policy "podopieczny_pakiety" on public.packages for select to authenticated
  using (client_id in (select public.my_client_ids()));


-- ===================== 20261124000006_bezpieczenstwo.sql =====================
-- MOVEYOU · bezpieczeństwo: lista trenerów i spójność właściciela danych
-- Uruchom po migracji 5. Można uruchamiać ponownie.
--
-- 1. Logowanie jest otwarte (Google, kod z e-maila), więc konto samo w sobie nie daje praw trenera.
--    Trenerem jest tylko adres e-mail dopisany do tabeli trainers (robi to właściciel w SQL Editor).
-- 2. Plan, sesja, pakiet i trening mogą wskazywać wyłącznie klienta tego samego trenera,
--    więc nikt nie podrzuci danych cudzemu klientowi.
-- 3. Konto podopiecznego łączy się tylko z profilem założonym przez trenera z listy.

create table if not exists public.trainers (
  email text primary key check (email = lower(email)),
  name text,
  created_at timestamptz not null default now()
);
alter table public.trainers enable row level security;
drop policy if exists "trener_widzi_siebie" on public.trainers;
create policy "trener_widzi_siebie" on public.trainers for select to authenticated
  using (email = lower(coalesce(auth.jwt() ->> 'email', '')));

-- Czy zalogowana osoba jest trenerem (e-mail z tokenu jest potwierdzony przez logowanie).
create or replace function public.is_trainer()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.trainers t where t.email = lower(coalesce(auth.jwt() ->> 'email', '')))
$$;
revoke all on function public.is_trainer() from public;
grant execute on function public.is_trainer() to authenticated;

-- Reguła trenera: własne wiersze i tylko dla osób z listy trenerów.
do $$
declare t text;
begin
  foreach t in array array['exercises', 'clients', 'programs', 'workout_logs', 'sessions', 'trainer_settings', 'packages'] loop
    execute format('drop policy if exists "trener_wlasne" on public.%I', t);
    execute format(
      'create policy "trener_wlasne" on public.%I for all to authenticated using (trainer_id = auth.uid() and public.is_trainer()) with check (trainer_id = auth.uid() and public.is_trainer())',
      t
    );
  end loop;
end $$;

-- Spójność: wskazany klient musi należeć do tego samego trenera co wiersz.
create or replace function public.check_client_owner()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.client_id is not null and not exists (
    select 1 from public.clients c where c.id = new.client_id and c.trainer_id = new.trainer_id
  ) then
    raise exception 'Klient % nie należy do tego trenera', new.client_id using errcode = '42501';
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['programs', 'workout_logs', 'sessions', 'packages'] loop
    -- nazwa zaczyna się od „zz”, żeby wyzwalacz działał po workout_logs_set_trainer (kolejność alfabetyczna)
    execute format('drop trigger if exists zz_check_client_owner on public.%I', t);
    execute format('create trigger zz_check_client_owner before insert or update on public.%I for each row execute function public.check_client_owner()', t);
  end loop;
end $$;

-- Łączenie konta tylko z profilami trenerów z listy.
create or replace function public.claim_client()
returns table (id text, name text) language plpgsql security definer set search_path = public as $$
declare
  mail text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if auth.uid() is null or mail = '' then
    return;
  end if;
  update public.clients c
     set user_id = auth.uid()
   where c.user_id is null
     and lower(c.data ->> 'email') = mail
     and coalesce(c.data ->> 'status', 'active') <> 'archived'
     and exists (
       select 1 from auth.users u join public.trainers t on t.email = lower(u.email)
        where u.id = c.trainer_id
     );
  return query
    select c.id, c.data ->> 'name' from public.clients c where c.user_id = auth.uid() order by c.updated_at desc;
end $$;

-- Dopisanie trenerów (po zmianie adresów uruchom w SQL Editor):
-- insert into public.trainers (email, name) values ('ty@example.com', 'Właściciel'), ('trener@example.com', 'Trener')
--   on conflict (email) do nothing;


-- ===================== 20261124000007_uprawnienia_api.sql =====================
-- MOVEYOU · jawne uprawnienia dla Data API
-- Uruchom po migracji 6. Można uruchamiać ponownie.
--
-- Nowe projekty Supabase mogą nie nadawać automatycznie dostępu do nowych tabel
-- (opcja „Grant API access to new tables automatically”). Nadajemy go tu jawnie:
-- tylko zalogowani (authenticated), a o tym, które wiersze widzą, decydują reguły RLS.
-- Niezalogowani (anon) nie mają dostępu do żadnej tabeli.

grant usage on schema public to anon, authenticated;

revoke all on table
  public.exercises, public.clients, public.programs, public.workout_logs,
  public.sessions, public.trainer_settings, public.packages, public.trainers
from anon;

grant select, insert, update, delete on table
  public.exercises, public.clients, public.programs, public.workout_logs,
  public.sessions, public.trainer_settings, public.packages
to authenticated;

-- lista trenerów: tylko odczyt własnego wpisu (reguła RLS), zmiany wyłącznie w SQL Editor
grant select on table public.trainers to authenticated;

-- RLS włączone na wszystkich tabelach (gdyby któraś migracja została pominięta)
alter table public.exercises enable row level security;
alter table public.clients enable row level security;
alter table public.programs enable row level security;
alter table public.workout_logs enable row level security;
alter table public.sessions enable row level security;
alter table public.trainer_settings enable row level security;
alter table public.packages enable row level security;
alter table public.trainers enable row level security;


-- ===================== 20261124000008_uszczelnienie_uprawnien.sql =====================
-- MOVEYOU · uszczelnienie uprawnień
-- Uruchom po migracji 7. Można uruchamiać ponownie.
--
-- Supabase domyślnie nadaje rolom API także TRUNCATE, TRIGGER i REFERENCES. TRUNCATE omija reguły RLS,
-- a aplikacja żadnego z nich nie potrzebuje, więc je odbieramy. Zostaje tylko SELECT/INSERT/UPDATE/DELETE
-- (a na liście trenerów tylko SELECT), pod kontrolą reguł RLS.
-- Funkcje wyzwalaczy nie są przeznaczone do wywoływania przez API: odbieramy im EXECUTE dla ról API.

revoke truncate, trigger, references on table
  public.exercises, public.clients, public.programs, public.workout_logs,
  public.sessions, public.trainer_settings, public.packages, public.trainers
from anon, authenticated;

revoke insert, update, delete on table public.trainers from anon, authenticated;

revoke all on function public.check_client_owner() from public, anon, authenticated;
revoke all on function public.set_log_trainer() from public, anon, authenticated;


-- ===================== 20261124000009_funkcje_prywatne.sql =====================
-- MOVEYOU · funkcje pomocnicze reguł dostępu poza API
-- Uruchom po migracji 8. Można uruchamiać ponownie.
--
-- my_client_ids() i my_trainer_ids() służą tylko regułom RLS i funkcjom. Przenosimy je do schematu private,
-- którego Data API nie wystawia, więc nie da się ich wywołać przez /rest/v1/rpc (zalecenie Supabase dla
-- funkcji SECURITY DEFINER). Funkcje będące API aplikacji zostają w public i same sprawdzają auth.uid().

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create or replace function private.my_client_ids()
returns setof text language sql stable security definer set search_path = public as $$
  select id from public.clients where user_id = auth.uid()
$$;

create or replace function private.my_trainer_ids()
returns setof uuid language sql stable security definer set search_path = public as $$
  select trainer_id from public.clients where user_id = auth.uid()
$$;

revoke all on function private.my_client_ids() from public;
revoke all on function private.my_trainer_ids() from public;
grant execute on function private.my_client_ids() to authenticated;
grant execute on function private.my_trainer_ids() to authenticated;

-- reguły podopiecznego na funkcjach ze schematu private
drop policy if exists "podopieczny_plan" on public.programs;
create policy "podopieczny_plan" on public.programs for select to authenticated
  using (client_id in (select private.my_client_ids()));

drop policy if exists "podopieczny_cwiczenia" on public.exercises;
create policy "podopieczny_cwiczenia" on public.exercises for select to authenticated
  using (trainer_id in (select private.my_trainer_ids()));

drop policy if exists "podopieczny_treningi_odczyt" on public.workout_logs;
create policy "podopieczny_treningi_odczyt" on public.workout_logs for select to authenticated
  using (client_id in (select private.my_client_ids()));

drop policy if exists "podopieczny_treningi_zapis" on public.workout_logs;
create policy "podopieczny_treningi_zapis" on public.workout_logs for insert to authenticated
  with check (client_id in (select private.my_client_ids()));

drop policy if exists "podopieczny_sesje" on public.sessions;
create policy "podopieczny_sesje" on public.sessions for select to authenticated
  using (client_id in (select private.my_client_ids()));

drop policy if exists "podopieczny_pakiety" on public.packages;
create policy "podopieczny_pakiety" on public.packages for select to authenticated
  using (client_id in (select private.my_client_ids()));

-- funkcje API korzystające z pomocniczych (ta sama logika co w 0003 i 0004)
create or replace function public.update_my_log(p_id text, p_data jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  cur jsonb;
begin
  select l.data into cur
    from public.workout_logs l
   where l.id = p_id and l.client_id in (select private.my_client_ids())
   for update;
  if cur is null then
    raise exception 'Nie znaleziono treningu %', p_id;
  end if;
  update public.workout_logs
     set data = p_data || jsonb_build_object(
           'id', p_id,
           'clientId', cur -> 'clientId',
           'programId', cur -> 'programId',
           'trainerComment', coalesce(cur -> 'trainerComment', to_jsonb(''::text)),
           'reviewed', false,
           'editedAt', (extract(epoch from now()) * 1000)::bigint
         ),
         updated_at = now()
   where id = p_id;
end $$;

create or replace function public.delete_my_log(p_id text)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.workout_logs
   where id = p_id and client_id in (select private.my_client_ids());
end $$;

create or replace function public.trainer_availability()
returns jsonb language sql stable security definer set search_path = public as $$
  select s.data from public.trainer_settings s
   where s.trainer_id in (select private.my_trainer_ids())
   limit 1
$$;

create or replace function public.trainer_busy()
returns table (start text, duration_min int) language sql stable security definer set search_path = public as $$
  select s.data ->> 'start', coalesce((s.data ->> 'durationMin')::int, 60)
    from public.sessions s
   where s.trainer_id in (select private.my_trainer_ids())
     and coalesce(s.data ->> 'status', '') <> 'cancelled'
     and (s.data ->> 'start')::timestamp >= (now() at time zone 'Europe/Warsaw') - interval '1 day'
$$;

create or replace function public.cancel_my_session(p_id text)
returns void language plpgsql security definer set search_path = public as $$
declare
  s_row record;
  hours int;
begin
  select s.* into s_row from public.sessions s
   where s.id = p_id and s.client_id in (select private.my_client_ids())
   for update;
  if s_row.id is null then
    raise exception 'Nie znaleziono sesji';
  end if;
  select coalesce((t.data ->> 'cancelHours')::int, 24) into hours from public.trainer_settings t where t.trainer_id = s_row.trainer_id;
  hours := coalesce(hours, 24);
  if s_row.data ->> 'status' in ('cancelled', 'done', 'no-show') then
    raise exception 'Tej sesji nie można już odwołać';
  end if;
  if s_row.data ->> 'status' <> 'requested'
     and (s_row.data ->> 'start')::timestamp - (now() at time zone 'Europe/Warsaw') < make_interval(hours => hours) then
    raise exception 'Sesję można odwołać najpóźniej % h przed. Napisz do trenera.', hours;
  end if;
  update public.sessions
     set data = data || jsonb_build_object('status', 'cancelled', 'updatedAt', (extract(epoch from now()) * 1000)::bigint),
         updated_at = now()
   where id = p_id;
end $$;

drop function if exists public.my_client_ids();
drop function if exists public.my_trainer_ids();


-- ===================== 20261125000010_administrator.sql =====================
-- MOVEYOU · administrator dodaje trenerów
-- Uruchom po migracji 9. Można uruchamiać ponownie.
--
-- Do panelu trenera wchodzą tylko adresy z tabeli trainers. Podopieczni dodani przez trenera
-- tam nie trafiają, więc panelu nie zobaczą. Nowych trenerów dopisuje administrator w panelu
-- (zakładka „Trenerzy”) zamiast w SQL Editor. Administratora ustawia się raz w SQL:
--   update public.trainers set is_admin = true where email = 'adres@example.com';

alter table public.trainers add column if not exists is_admin boolean not null default false;

-- Czy zalogowana osoba jest administratorem (tylko dla reguł i funkcji, poza API).
create or replace function private.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.trainers t
     where t.email = lower(coalesce(auth.jwt() ->> 'email', '')) and t.is_admin
  )
$$;
revoke all on function private.is_admin() from public;
grant execute on function private.is_admin() to authenticated;

-- Dla aplikacji: czy pokazać zakładkę „Trenerzy”.
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select private.is_admin()
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

-- Lista trenerów z informacją, czy dana osoba już się zalogowała.
-- (drop: późniejsze migracje zmieniają zwracane kolumny; bez tego ponowne uruchomienie setup.sql się wywraca)
drop function if exists public.list_trainers();
create or replace function public.list_trainers()
returns table (email text, name text, is_admin boolean, created_at timestamptz, joined boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not private.is_admin() then
    raise exception 'Tylko administrator zarządza trenerami' using errcode = '42501';
  end if;
  return query
    select t.email, t.name, t.is_admin, t.created_at,
           exists (select 1 from auth.users u where lower(u.email) = t.email)
      from public.trainers t
     order by t.is_admin desc, t.created_at;
end
$$;
revoke all on function public.list_trainers() from public;
grant execute on function public.list_trainers() to authenticated;

-- Dodanie trenera (albo zmiana nazwy istniejącego).
create or replace function public.add_trainer(p_email text, p_name text)
returns void language plpgsql security definer set search_path = public as $$
declare
  mail text := lower(trim(coalesce(p_email, '')));
begin
  if not private.is_admin() then
    raise exception 'Tylko administrator dodaje trenerów' using errcode = '42501';
  end if;
  if mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Nieprawidłowy adres e-mail' using errcode = '22023';
  end if;
  insert into public.trainers (email, name) values (mail, nullif(trim(coalesce(p_name, '')), ''))
  on conflict (email) do update set name = coalesce(excluded.name, public.trainers.name);
end
$$;
revoke all on function public.add_trainer(text, text) from public;
grant execute on function public.add_trainer(text, text) to authenticated;

-- Odebranie dostępu do panelu. Dane trenera zostają w bazie; administratorów zmienia się tylko w SQL.
create or replace function public.remove_trainer(p_email text)
returns void language plpgsql security definer set search_path = public as $$
declare
  mail text := lower(trim(coalesce(p_email, '')));
begin
  if not private.is_admin() then
    raise exception 'Tylko administrator usuwa trenerów' using errcode = '42501';
  end if;
  if exists (select 1 from public.trainers t where t.email = mail and t.is_admin) then
    raise exception 'Nie można usunąć administratora' using errcode = '42501';
  end if;
  delete from public.trainers where email = mail;
end
$$;
revoke all on function public.remove_trainer(text) from public;
grant execute on function public.remove_trainer(text) to authenticated;


-- ===================== 20261125000011_pakiety_w_parze.sql =====================
-- MOVEYOU · pakiety i sesje w parze
-- Uruchom po migracji 10. Można uruchamiać ponownie.
--
-- Pakiet w parze należy do osoby, która go kupiła (client_id), a druga osoba jest w data.partnerIds.
-- Saldo jest wspólne. Sesja w parze to jedna sesja z data.partnerIds. Druga osoba widzi w aplikacji
-- wspólny pakiet i wspólne sesje (tylko do odczytu). Trener może dopisać do pary wyłącznie własnego klienta.

-- Spójność właściciela: klient i wszyscy partnerzy należą do tego samego trenera.
create or replace function public.check_client_owner()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  partner text;
begin
  if new.client_id is not null and not exists (
    select 1 from public.clients c where c.id = new.client_id and c.trainer_id = new.trainer_id
  ) then
    raise exception 'Klient % nie należy do tego trenera', new.client_id using errcode = '42501';
  end if;
  if jsonb_typeof(new.data -> 'partnerIds') = 'array' then
    for partner in select jsonb_array_elements_text(new.data -> 'partnerIds') loop
      if not exists (select 1 from public.clients c where c.id = partner and c.trainer_id = new.trainer_id) then
        raise exception 'Klient % nie należy do tego trenera', partner using errcode = '42501';
      end if;
    end loop;
  end if;
  return new;
end $$;

-- Druga osoba z pary: odczyt wspólnego pakietu i wspólnych sesji.
drop policy if exists "podopieczny_pakiety_para" on public.packages;
create policy "podopieczny_pakiety_para" on public.packages for select to authenticated
  using ((data -> 'partnerIds') ?| array(select private.my_client_ids()));

drop policy if exists "podopieczny_sesje_para" on public.sessions;
create policy "podopieczny_sesje_para" on public.sessions for select to authenticated
  using ((data -> 'partnerIds') ?| array(select private.my_client_ids()));


-- ===================== 20261125000012_biblioteka_planow.sql =====================
-- MOVEYOU · wspólna biblioteka planów
-- Uruchom po migracji 11. Można uruchamiać ponownie.
--
-- Trener decyduje, czy udostępnia swój szablon (data.shared = true). Udostępnione szablony widzą wszyscy
-- trenerzy z listy – tylko do odczytu, z nazwą autora i opisem użytych ćwiczeń, żeby mogli skopiować plan
-- do siebie. Plany klientów (kind = client) nigdy nie trafiają do biblioteki.

create or replace function public.shared_templates()
returns table (id text, data jsonb, author text, mine boolean, exercises jsonb, updated_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_trainer() then
    raise exception 'Biblioteka planów jest tylko dla trenerów' using errcode = '42501';
  end if;
  return query
    select p.id,
           p.data,
           coalesce(nullif(t.name, ''), 'Trener MOVEYOU'),
           p.trainer_id = auth.uid(),
           coalesce((
             select jsonb_agg(e.data || jsonb_build_object('id', e.id))
               from public.exercises e
              where e.trainer_id = p.trainer_id
                and e.id in (select jsonb_path_query(p.data, '$.trainings[*].items[*].exerciseId') #>> '{}')
           ), '[]'::jsonb),
           p.updated_at
      from public.programs p
      left join auth.users u on u.id = p.trainer_id
      left join public.trainers t on t.email = lower(u.email)
     where p.data ->> 'kind' = 'template'
       and p.client_id is null
       and coalesce((p.data ->> 'shared')::boolean, false)
     order by p.updated_at desc;
end
$$;
revoke all on function public.shared_templates() from public;
grant execute on function public.shared_templates() to authenticated;


-- ===================== 20261125000013_stale_terminy.sql =====================
-- MOVEYOU · stałe terminy (cotygodniowe sesje)
-- Uruchom po migracji 12. Można uruchamiać ponownie.
--
-- Stały termin (session_series): klient (albo para) + dzień tygodnia + godzina. Trener tworzy go od razu
-- jako potwierdzony; klient może poprosić o stały termin w aplikacji (status „requested”), a trener go potwierdza.
-- Panel trenera tworzy z niego konkretne sesje na kilka tygodni do przodu (id sesji = seria + data, więc
-- bez duplikatów). Sesje są od razu potwierdzone: klient tylko odwołuje pojedyncze terminy.
--
-- Odwołanie przez klienta (cancel_my_session):
--   * ponad cancelHours przed – za darmo,
--   * później – można odwołać, ale sesja schodzi z pakietu (lateCancel; jak nieobecność),
--   * sesja w parze – każda osoba odwołuje tylko siebie (absentIds); gdy odwołają obie, sesja jest odwołana.

create table if not exists public.session_series (
  id text primary key,
  trainer_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client_id text references public.clients (id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create index if not exists session_series_trainer_idx on public.session_series (trainer_id);
create index if not exists session_series_client_idx on public.session_series (client_id);

alter table public.session_series enable row level security;
revoke all on table public.session_series from anon;
grant select, insert, update, delete on table public.session_series to authenticated;
revoke truncate, trigger, references on table public.session_series from anon, authenticated;

drop policy if exists "trener_wlasne" on public.session_series;
create policy "trener_wlasne" on public.session_series for all to authenticated
  using (trainer_id = auth.uid() and public.is_trainer())
  with check (trainer_id = auth.uid() and public.is_trainer());

drop policy if exists "podopieczny_stale_terminy" on public.session_series;
create policy "podopieczny_stale_terminy" on public.session_series for select to authenticated
  using (client_id in (select private.my_client_ids()) or (data -> 'partnerIds') ?| array(select private.my_client_ids()));

drop trigger if exists zz_check_client_owner on public.session_series;
create trigger zz_check_client_owner before insert or update on public.session_series
  for each row execute function public.check_client_owner();

-- Odwołanie sesji przez klienta (także druga osoba z pary i odwołanie po terminie).
create or replace function public.cancel_my_session(p_id text)
returns void language plpgsql security definer set search_path = public as $$
declare
  s_row record;
  hours int;
  me text;
  people jsonb;
  absent jsonb;
  late boolean;
  now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
begin
  select s.* into s_row from public.sessions s
   where s.id = p_id
     and (s.client_id in (select private.my_client_ids()) or (s.data -> 'partnerIds') ?| array(select private.my_client_ids()))
   for update;
  if s_row.id is null then
    raise exception 'Nie znaleziono sesji';
  end if;
  if s_row.data ->> 'status' in ('cancelled', 'done', 'no-show') then
    raise exception 'Tej sesji nie można już odwołać';
  end if;
  if (s_row.data ->> 'start')::timestamp <= (now() at time zone 'Europe/Warsaw') then
    raise exception 'Sesja już się zaczęła. Napisz do trenera.';
  end if;
  select coalesce((t.data ->> 'cancelHours')::int, 24) into hours from public.trainer_settings t where t.trainer_id = s_row.trainer_id;
  hours := coalesce(hours, 24);
  late := s_row.data ->> 'status' <> 'requested'
          and (s_row.data ->> 'start')::timestamp - (now() at time zone 'Europe/Warsaw') < make_interval(hours => hours);

  -- która z osób odwołuje (klient sesji albo druga osoba z pary)
  select c.id into me from public.clients c
   where c.user_id = auth.uid()
     and (c.id = s_row.client_id or (s_row.data -> 'partnerIds') ? c.id)
   limit 1;

  people := jsonb_build_array(s_row.client_id) || coalesce(s_row.data -> 'partnerIds', '[]'::jsonb);
  if jsonb_array_length(people) > 1 and s_row.data ->> 'status' <> 'requested' then
    absent := coalesce(s_row.data -> 'absentIds', '[]'::jsonb);
    if not absent ? me then
      absent := absent || to_jsonb(me);
    end if;
    update public.sessions
       set data = data || jsonb_build_object('absentIds', absent, 'updatedAt', now_ms)
                       || case when late then jsonb_build_object('lateCancelIds', coalesce(data -> 'lateCancelIds', '[]'::jsonb) || to_jsonb(me)) else '{}'::jsonb end
                       || case when (select bool_and(absent ? x) from jsonb_array_elements_text(people) x)
                               then jsonb_build_object('status', 'cancelled', 'cancelledBy', 'client', 'cancelledAt', now_ms, 'lateCancel', late or coalesce((data ->> 'lateCancel')::boolean, false) or jsonb_array_length(coalesce(data -> 'lateCancelIds', '[]'::jsonb)) > 0)
                               else '{}'::jsonb end,
           updated_at = now()
     where id = p_id;
    return;
  end if;

  update public.sessions
     set data = data || jsonb_build_object('status', 'cancelled', 'cancelledBy', 'client', 'cancelledAt', now_ms, 'lateCancel', late, 'updatedAt', now_ms),
         updated_at = now()
   where id = p_id;
end $$;
revoke all on function public.cancel_my_session(text) from public;
grant execute on function public.cancel_my_session(text) to authenticated;

-- Prośba klienta o stały termin (trener potwierdza w panelu).
create or replace function public.request_series(p_id text, p_weekday int, p_time text, p_duration int, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare
  me record;
  av jsonb;
  win jsonb;
  t_start time := p_time::time;
  t_end time := p_time::time + make_interval(mins => p_duration);
begin
  select c.id, c.trainer_id into me from public.clients c where c.user_id = auth.uid() limit 1;
  if me.id is null then
    raise exception 'Konto nie jest połączone z trenerem';
  end if;
  select s.data into av from public.trainer_settings s where s.trainer_id = me.trainer_id;
  if av is null or coalesce((av ->> 'selfBooking')::boolean, false) = false then
    raise exception 'Trener nie przyjmuje próśb o termin w aplikacji';
  end if;
  if p_weekday < 1 or p_weekday > 7 or p_duration < 15 or p_duration > 180 then
    raise exception 'Nieprawidłowy termin';
  end if;
  win := av -> 'days' -> p_weekday::text;
  if win is null or t_start < (win ->> 0)::time or t_end > (win ->> 1)::time or t_end <= t_start then
    raise exception 'Termin poza godzinami pracy trenera';
  end if;
  insert into public.session_series (id, trainer_id, client_id, data)
  values (
    p_id, me.trainer_id, me.id,
    jsonb_build_object(
      'id', p_id, 'clientId', me.id, 'weekday', p_weekday, 'time', p_time, 'durationMin', p_duration, 'kind', '1:1',
      'status', 'requested', 'note', left(coalesce(p_note, ''), 500), 'createdBy', 'client',
      'startDate', to_char(now() at time zone 'Europe/Warsaw', 'YYYY-MM-DD'), 'endDate', null,
      'createdAt', (extract(epoch from now()) * 1000)::bigint, 'updatedAt', (extract(epoch from now()) * 1000)::bigint
    )
  );
end $$;
revoke all on function public.request_series(text, int, text, int, text) from public;
grant execute on function public.request_series(text, int, text, int, text) to authenticated;

-- Klient kończy swój stały termin (albo wycofuje prośbę): przyszłe terminy ponad cancelHours zostają odwołane.
create or replace function public.end_my_series(p_id text)
returns void language plpgsql security definer set search_path = public as $$
declare
  r record;
  hours int;
  now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
begin
  select s.* into r from public.session_series s where s.id = p_id and s.client_id in (select private.my_client_ids()) for update;
  if r.id is null then
    raise exception 'Nie znaleziono stałego terminu';
  end if;
  select coalesce((t.data ->> 'cancelHours')::int, 24) into hours from public.trainer_settings t where t.trainer_id = r.trainer_id;
  hours := coalesce(hours, 24);
  update public.session_series
     set data = data || jsonb_build_object('status', 'ended', 'endDate', to_char(now() at time zone 'Europe/Warsaw', 'YYYY-MM-DD'), 'endedBy', 'client', 'updatedAt', now_ms),
         updated_at = now()
   where id = p_id;
  update public.sessions s
     set data = s.data || jsonb_build_object('status', 'cancelled', 'cancelledBy', 'client', 'cancelledAt', now_ms, 'lateCancel', false, 'updatedAt', now_ms),
         updated_at = now()
   where s.data ->> 'seriesId' = p_id
     and s.data ->> 'status' in ('confirmed', 'requested')
     and (s.data ->> 'start')::timestamp - (now() at time zone 'Europe/Warsaw') >= make_interval(hours => hours);
end $$;
revoke all on function public.end_my_series(text) from public;
grant execute on function public.end_my_series(text) to authenticated;


-- ===================== 20261125000014_zgloszenia_studio_lista.sql =====================
-- MOVEYOU · zgłoszenia i błędy, lista oczekujących, widok właściciela studia
-- Uruchom po migracji 13. Można uruchamiać ponownie.

-- 1. Zgłoszenia („Zgłoś problem / pomysł”) i automatycznie zebrane błędy aplikacji.
--    Każdy zalogowany może dodać zgłoszenie (tylko jako on sam), czyta je i oznacza tylko administrator.
create table if not exists public.feedback (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null check (octet_length(data::text) < 20000),
  created_at timestamptz not null default now()
);
alter table public.feedback enable row level security;
revoke all on table public.feedback from anon;
grant select, insert, update on table public.feedback to authenticated;
revoke truncate, trigger, references on table public.feedback from anon, authenticated;

drop policy if exists "zgloszenie_dodaj" on public.feedback;
create policy "zgloszenie_dodaj" on public.feedback for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "zgloszenia_admin" on public.feedback;
create policy "zgloszenia_admin" on public.feedback for select to authenticated using (private.is_admin());
drop policy if exists "zgloszenia_admin_zmiana" on public.feedback;
create policy "zgloszenia_admin_zmiana" on public.feedback for update to authenticated using (private.is_admin()) with check (private.is_admin());

-- 2. Lista oczekujących: klient zapisuje się na zajętą godzinę; gdy termin się zwolni, aplikacja mu to pokazuje.
create table if not exists public.waitlist (
  id text primary key,
  trainer_id uuid not null references auth.users (id) on delete cascade,
  client_id text not null references public.clients (id) on delete cascade,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists waitlist_trainer_idx on public.waitlist (trainer_id);
alter table public.waitlist enable row level security;
revoke all on table public.waitlist from anon;
grant select, insert, update, delete on table public.waitlist to authenticated;
revoke truncate, trigger, references on table public.waitlist from anon, authenticated;

drop policy if exists "trener_wlasne" on public.waitlist;
create policy "trener_wlasne" on public.waitlist for all to authenticated
  using (trainer_id = auth.uid() and public.is_trainer())
  with check (trainer_id = auth.uid() and public.is_trainer());
drop policy if exists "podopieczny_lista_odczyt" on public.waitlist;
create policy "podopieczny_lista_odczyt" on public.waitlist for select to authenticated
  using (client_id in (select private.my_client_ids()));
drop policy if exists "podopieczny_lista_usun" on public.waitlist;
create policy "podopieczny_lista_usun" on public.waitlist for delete to authenticated
  using (client_id in (select private.my_client_ids()));

drop trigger if exists zz_check_client_owner on public.waitlist;
create trigger zz_check_client_owner before insert or update on public.waitlist
  for each row execute function public.check_client_owner();

create or replace function public.join_waitlist(p_id text, p_start text, p_duration int)
returns void language plpgsql security definer set search_path = public as $$
declare
  me record;
begin
  select c.id, c.trainer_id into me from public.clients c where c.user_id = auth.uid() limit 1;
  if me.id is null then
    raise exception 'Konto nie jest połączone z trenerem';
  end if;
  if p_start::timestamp <= now() at time zone 'Europe/Warsaw' or p_duration < 15 or p_duration > 180 then
    raise exception 'Nieprawidłowy termin';
  end if;
  if (select count(*) from public.waitlist w where w.client_id = me.id and (w.data ->> 'start')::timestamp > now() at time zone 'Europe/Warsaw') >= 10 then
    raise exception 'Możesz czekać najwyżej na 10 terminów naraz';
  end if;
  insert into public.waitlist (id, trainer_id, client_id, data)
  values (p_id, me.trainer_id, me.id, jsonb_build_object('id', p_id, 'clientId', me.id, 'start', p_start, 'durationMin', p_duration, 'createdAt', (extract(epoch from now()) * 1000)::bigint))
  on conflict (id) do nothing;
end $$;
revoke all on function public.join_waitlist(text, text, int) from public;
grant execute on function public.join_waitlist(text, text, int) to authenticated;

-- 3. Widok właściciela studia (tylko administrator): sesje i sprzedane pakiety wszystkich trenerów w zakresie dat.
create or replace function public.studio_overview(p_from text, p_to text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not private.is_admin() then
    raise exception 'Widok studia jest tylko dla administratora' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'trainers', coalesce((
      select jsonb_agg(jsonb_build_object('id', u.id, 'name', coalesce(nullif(t.name, ''), t.email), 'email', t.email) order by t.is_admin desc, t.name)
        from public.trainers t join auth.users u on lower(u.email) = t.email
    ), '[]'::jsonb),
    'sessions', coalesce((
      select jsonb_agg(s.data || jsonb_build_object('trainerId', s.trainer_id, 'clientName', c.data ->> 'name') order by s.data ->> 'start')
        from public.sessions s
        left join public.clients c on c.id = s.client_id
       where (s.data ->> 'start') >= p_from and (s.data ->> 'start') < p_to
    ), '[]'::jsonb),
    'packages', coalesce((
      select jsonb_agg(p.data || jsonb_build_object('trainerId', p.trainer_id, 'clientName', c.data ->> 'name'))
        from public.packages p
        left join public.clients c on c.id = p.client_id
       where (p.data ->> 'purchasedAt') >= left(p_from, 10) and (p.data ->> 'purchasedAt') < left(p_to, 10)
    ), '[]'::jsonb)
  );
end $$;
revoke all on function public.studio_overview(text, text) from public;
grant execute on function public.studio_overview(text, text) to authenticated;


-- ===================== 20261126000015_zakup_pakietow.sql =====================
-- MOVEYOU · zakup pakietu w aplikacji podopiecznego
-- Uruchom po migracji 14. Można uruchamiać ponownie.
--
-- Klient wybiera pakiet z cennika trenera i formę płatności. Powstaje pakiet ze statusem „pending”:
-- nie zużywa się na sesje, dopóki trener nie potwierdzi wpłaty (przelew, BLIK, na miejscu).
-- Przelewy24 (docelowo): potwierdzenie przyjdzie automatycznie z serwera płatności, bez udziału trenera.

create or replace function public.request_package(p_id text, p_offer_id text, p_method text)
returns void language plpgsql security definer set search_path = public as $$
declare
  me record;
  offer jsonb;
  now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
  today text := to_char(now() at time zone 'Europe/Warsaw', 'YYYY-MM-DD');
begin
  select c.id, c.trainer_id into me from public.clients c where c.user_id = auth.uid() limit 1;
  if me.id is null then
    raise exception 'Konto nie jest połączone z trenerem';
  end if;
  if p_method not in ('transfer', 'blik', 'onsite') then
    raise exception 'Ta forma płatności nie jest jeszcze dostępna';
  end if;
  select o into offer
    from public.trainer_settings s, jsonb_array_elements(coalesce(s.data -> 'offers', '[]'::jsonb)) o
   where s.trainer_id = me.trainer_id and o ->> 'id' = p_offer_id
   limit 1;
  if offer is null then
    raise exception 'Tego pakietu nie ma już w cenniku';
  end if;
  if (select count(*) from public.packages p where p.client_id = me.id and p.data ->> 'status' = 'pending') >= 3 then
    raise exception 'Masz już zamówienia czekające na potwierdzenie. Poczekaj na trenera albo anuluj jedno z nich.';
  end if;
  insert into public.packages (id, trainer_id, client_id, data)
  values (
    p_id, me.trainer_id, me.id,
    jsonb_build_object(
      'id', p_id, 'clientId', me.id,
      'name', offer ->> 'name', 'sessions', (offer ->> 'sessions')::int, 'kind', coalesce(offer ->> 'kind', '1:1'),
      'price', (offer ->> 'price')::numeric, 'validDays', offer -> 'validDays',
      'purchasedAt', today, 'validUntil', null, 'paid', false, 'paidAt', null, 'note', '',
      'status', 'pending', 'createdAt', now_ms,
      'purchase', jsonb_build_object('method', p_method, 'requestedAt', now_ms, 'by', 'client', 'offerId', p_offer_id)
    )
  );
end $$;
revoke all on function public.request_package(text, text, text) from public;
grant execute on function public.request_package(text, text, text) to authenticated;

-- Klient anuluje swoje zamówienie, dopóki trener go nie potwierdził.
create or replace function public.cancel_package_request(p_id text)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.packages p
   where p.id = p_id and p.client_id in (select private.my_client_ids()) and p.data ->> 'status' = 'pending';
  if not found then
    raise exception 'Nie można anulować – zamówienie zostało już potwierdzone albo nie istnieje';
  end if;
end $$;
revoke all on function public.cancel_package_request(text) from public;
grant execute on function public.cancel_package_request(text) to authenticated;


-- ===================== 20261127000016_aktywny_profil.sql =====================
-- MOVEYOU · jeden aktywny profil podopiecznego
-- Jedno konto może być połączone z kilkoma profilami (klient zmienił trenera albo ćwiczy u dwóch).
-- Dotąd funkcje brały „pierwszy z brzegu” profil, więc aplikacja mogła pokazać plan od jednego trenera,
-- a rezerwację wysłać do drugiego. Teraz wszystko idzie przez jeden aktywny profil:
-- wybrany przez klienta, a bez wyboru najnowszy niezarchiwizowany. Można uruchamiać ponownie.

create table if not exists public.client_profile_choice (
  user_id uuid primary key references auth.users (id) on delete cascade,
  client_id text not null references public.clients (id) on delete cascade,
  updated_at timestamptz not null default now()
);
alter table public.client_profile_choice enable row level security;
revoke all on table public.client_profile_choice from anon, authenticated;

-- Aktywny profil zalogowanej osoby (najwyżej jeden wiersz).
create or replace function private.current_client()
returns table (id text, trainer_id uuid) language sql stable security definer set search_path = public as $$
  select c.id, c.trainer_id
    from public.clients c
    left join public.client_profile_choice ch on ch.user_id = auth.uid() and ch.client_id = c.id
   where c.user_id = auth.uid()
   order by (ch.client_id is not null) desc,
            (coalesce(c.data ->> 'status', 'active') = 'archived') asc,
            coalesce((c.data ->> 'createdAt')::bigint, 0) desc,
            c.id
   limit 1
$$;
revoke all on function private.current_client() from public;
grant execute on function private.current_client() to authenticated;

-- Profile do wyboru w aplikacji: imię u trenera, nazwa trenera i który jest aktywny.
create or replace function public.my_profiles()
returns table (id text, name text, trainer_name text, current boolean) language sql stable security definer set search_path = public as $$
  select c.id, c.data ->> 'name', coalesce(nullif(t.name, ''), split_part(u.email, '@', 1)), c.id = (select cc.id from private.current_client() cc)
    from public.clients c
    left join auth.users u on u.id = c.trainer_id
    left join public.trainers t on t.email = lower(u.email)
   where c.user_id = auth.uid()
     and (coalesce(c.data ->> 'status', 'active') <> 'archived' or c.id = (select cc.id from private.current_client() cc))
   order by c.id = (select cc.id from private.current_client() cc) desc, c.data ->> 'name'
$$;
revoke all on function public.my_profiles() from public;
grant execute on function public.my_profiles() to authenticated;

create or replace function public.choose_profile(p_client text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.clients c where c.id = p_client and c.user_id = auth.uid()) then
    raise exception 'To nie jest Twój profil' using errcode = '42501';
  end if;
  insert into public.client_profile_choice (user_id, client_id) values (auth.uid(), p_client)
  on conflict (user_id) do update set client_id = excluded.client_id, updated_at = now();
end $$;
revoke all on function public.choose_profile(text) from public;
grant execute on function public.choose_profile(text) to authenticated;

-- Godziny pracy i zajęte terminy: trenera z aktywnego profilu.
create or replace function public.trainer_availability()
returns jsonb language sql stable security definer set search_path = public as $$
  select s.data from public.trainer_settings s
   where s.trainer_id = (select cc.trainer_id from private.current_client() cc)
$$;

create or replace function public.trainer_busy()
returns table (start text, duration_min int) language sql stable security definer set search_path = public as $$
  select s.data ->> 'start', coalesce((s.data ->> 'durationMin')::int, 60)
    from public.sessions s
   where s.trainer_id = (select cc.trainer_id from private.current_client() cc)
     and coalesce(s.data ->> 'status', '') <> 'cancelled'
     and (s.data ->> 'start')::timestamp >= (now() at time zone 'Europe/Warsaw') - interval '1 day'
$$;

-- Prośby klienta (termin, stały termin, lista oczekujących, zakup pakietu) idą do aktywnego profilu.
create or replace function public.request_session(p_id text, p_start text, p_duration int, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare
  me record;
  av jsonb;
  t_start timestamp := p_start::timestamp;
  t_end timestamp := p_start::timestamp + make_interval(mins => p_duration);
  local_now timestamp := now() at time zone 'Europe/Warsaw';
  win jsonb;
  dow text := extract(isodow from p_start::timestamp)::text;
  pair record;
  partners jsonb := '[]'::jsonb;
begin
  select c.id, c.trainer_id into me from private.current_client() c;
  if me.id is null then
    raise exception 'Konto nie jest połączone z trenerem';
  end if;
  select s.data into av from public.trainer_settings s where s.trainer_id = me.trainer_id;
  if av is null or coalesce((av ->> 'selfBooking')::boolean, false) = false then
    raise exception 'Trener nie przyjmuje próśb o termin w aplikacji';
  end if;
  if p_duration < 15 or p_duration > 180 then
    raise exception 'Nieprawidłowy czas trwania';
  end if;
  if t_start < local_now + make_interval(hours => coalesce((av ->> 'minNoticeHours')::int, 12)) then
    raise exception 'Za krótko przed terminem. Wybierz późniejszą godzinę.';
  end if;
  if t_start > local_now + make_interval(days => coalesce((av ->> 'bookingDays')::int, 14)) then
    raise exception 'Termin jest za daleko w przyszłości';
  end if;
  win := av -> 'days' -> dow;
  if win is null or t_start::time < (win ->> 0)::time or t_end::time > (win ->> 1)::time or t_end::date <> t_start::date then
    raise exception 'Termin poza godzinami pracy trenera';
  end if;
  perform pg_advisory_xact_lock(hashtext(me.trainer_id::text));
  if exists (
    select 1 from public.sessions s
     where s.trainer_id = me.trainer_id
       and coalesce(s.data ->> 'status', '') <> 'cancelled'
       and (s.data ->> 'start')::timestamp < t_end
       and (s.data ->> 'start')::timestamp + make_interval(mins => coalesce((s.data ->> 'durationMin')::int, 60)) > t_start
  ) then
    raise exception 'Ten termin jest już zajęty. Wybierz inny.';
  end if;
  -- pakiet w parze (jak w panelu): prośba od razu obejmuje drugą osobę, więc widzi ją też partner
  select p.client_id, coalesce(p.data -> 'partnerIds', '[]'::jsonb) as ids into pair
    from public.packages p
   where p.trainer_id = me.trainer_id
     and p.data ->> 'kind' = 'para'
     and coalesce(p.data ->> 'status', 'active') = 'active'
     and (p.data ->> 'validUntil' is null or p.data ->> 'validUntil' >= to_char(local_now, 'YYYY-MM-DD'))
     and jsonb_array_length(coalesce(p.data -> 'partnerIds', '[]'::jsonb)) > 0
     and (p.client_id = me.id or p.data -> 'partnerIds' @> jsonb_build_array(me.id))
   order by p.data ->> 'purchasedAt'
   limit 1;
  if pair.client_id is not null then
    select coalesce(jsonb_agg(x), '[]'::jsonb) into partners
      from jsonb_array_elements_text(jsonb_build_array(pair.client_id) || pair.ids) x
     where x <> me.id;
  end if;
  insert into public.sessions (id, trainer_id, client_id, data)
  values (
    p_id, me.trainer_id, me.id,
    jsonb_build_object(
      'id', p_id, 'clientId', me.id, 'start', p_start, 'durationMin', p_duration, 'kind', case when jsonb_array_length(partners) > 0 then 'para' else '1:1' end,
      'status', 'requested', 'note', left(coalesce(p_note, ''), 500), 'createdBy', 'client',
      'updatedAt', (extract(epoch from now()) * 1000)::bigint
    ) || case when jsonb_array_length(partners) > 0 then jsonb_build_object('partnerIds', partners) else '{}'::jsonb end
  );
end $$;

create or replace function public.request_series(p_id text, p_weekday int, p_time text, p_duration int, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare
  me record;
  av jsonb;
  win jsonb;
  t_start time := p_time::time;
  t_end time := p_time::time + make_interval(mins => p_duration);
begin
  select c.id, c.trainer_id into me from private.current_client() c;
  if me.id is null then
    raise exception 'Konto nie jest połączone z trenerem';
  end if;
  select s.data into av from public.trainer_settings s where s.trainer_id = me.trainer_id;
  if av is null or coalesce((av ->> 'selfBooking')::boolean, false) = false then
    raise exception 'Trener nie przyjmuje próśb o termin w aplikacji';
  end if;
  if p_weekday < 1 or p_weekday > 7 or p_duration < 15 or p_duration > 180 then
    raise exception 'Nieprawidłowy termin';
  end if;
  win := av -> 'days' -> p_weekday::text;
  if win is null or t_start < (win ->> 0)::time or t_end > (win ->> 1)::time or t_end <= t_start then
    raise exception 'Termin poza godzinami pracy trenera';
  end if;
  insert into public.session_series (id, trainer_id, client_id, data)
  values (
    p_id, me.trainer_id, me.id,
    jsonb_build_object(
      'id', p_id, 'clientId', me.id, 'weekday', p_weekday, 'time', p_time, 'durationMin', p_duration, 'kind', '1:1',
      'status', 'requested', 'note', left(coalesce(p_note, ''), 500), 'createdBy', 'client',
      'startDate', to_char(now() at time zone 'Europe/Warsaw', 'YYYY-MM-DD'), 'endDate', null,
      'createdAt', (extract(epoch from now()) * 1000)::bigint, 'updatedAt', (extract(epoch from now()) * 1000)::bigint
    )
  );
end $$;

create or replace function public.join_waitlist(p_id text, p_start text, p_duration int)
returns void language plpgsql security definer set search_path = public as $$
declare
  me record;
begin
  select c.id, c.trainer_id into me from private.current_client() c;
  if me.id is null then
    raise exception 'Konto nie jest połączone z trenerem';
  end if;
  if p_start::timestamp <= now() at time zone 'Europe/Warsaw' or p_duration < 15 or p_duration > 180 then
    raise exception 'Nieprawidłowy termin';
  end if;
  if (select count(*) from public.waitlist w where w.client_id = me.id and (w.data ->> 'start')::timestamp > now() at time zone 'Europe/Warsaw') >= 10 then
    raise exception 'Możesz czekać najwyżej na 10 terminów naraz';
  end if;
  insert into public.waitlist (id, trainer_id, client_id, data)
  values (p_id, me.trainer_id, me.id, jsonb_build_object('id', p_id, 'clientId', me.id, 'start', p_start, 'durationMin', p_duration, 'createdAt', (extract(epoch from now()) * 1000)::bigint))
  on conflict (id) do nothing;
end $$;

create or replace function public.request_package(p_id text, p_offer_id text, p_method text)
returns void language plpgsql security definer set search_path = public as $$
declare
  me record;
  offer jsonb;
  now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
  today text := to_char(now() at time zone 'Europe/Warsaw', 'YYYY-MM-DD');
begin
  select c.id, c.trainer_id into me from private.current_client() c;
  if me.id is null then
    raise exception 'Konto nie jest połączone z trenerem';
  end if;
  if p_method not in ('transfer', 'blik', 'onsite') then
    raise exception 'Ta forma płatności nie jest jeszcze dostępna';
  end if;
  select o into offer
    from public.trainer_settings s, jsonb_array_elements(coalesce(s.data -> 'offers', '[]'::jsonb)) o
   where s.trainer_id = me.trainer_id and o ->> 'id' = p_offer_id
   limit 1;
  if offer is null then
    raise exception 'Tego pakietu nie ma już w cenniku';
  end if;
  if (select count(*) from public.packages p where p.client_id = me.id and p.data ->> 'status' = 'pending') >= 3 then
    raise exception 'Masz już zamówienia czekające na potwierdzenie. Poczekaj na trenera albo anuluj jedno z nich.';
  end if;
  insert into public.packages (id, trainer_id, client_id, data)
  values (
    p_id, me.trainer_id, me.id,
    jsonb_build_object(
      'id', p_id, 'clientId', me.id,
      'name', offer ->> 'name', 'sessions', (offer ->> 'sessions')::int, 'kind', coalesce(offer ->> 'kind', '1:1'),
      'price', (offer ->> 'price')::numeric, 'validDays', offer -> 'validDays',
      'purchasedAt', today, 'validUntil', null, 'paid', false, 'paidAt', null, 'note', '',
      'status', 'pending', 'createdAt', now_ms,
      'purchase', jsonb_build_object('method', p_method, 'requestedAt', now_ms, 'by', 'client', 'offerId', p_offer_id)
    )
  );
end $$;


-- ===================== 20261127000017_zgody_rodo.sql =====================
-- MOVEYOU · RODO: zgoda podopiecznego na przetwarzanie danych i usunięcie własnego konta
-- Uruchom po migracji 16. Można uruchamiać ponownie.

-- 1. Zgoda (art. 9 RODO: dane o zdrowiu, np. kontuzje i wyniki treningów). Jedna aktualna zgoda na konto.
create table if not exists public.consents (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  version text not null,
  given_at timestamptz not null default now()
);
alter table public.consents enable row level security;
revoke all on table public.consents from anon;
grant select on table public.consents to authenticated;
revoke insert, update, delete, truncate, trigger, references on table public.consents from authenticated;

-- podopieczny widzi swoją zgodę; trener widzi zgody swoich klientów przez funkcję client_consents()
drop policy if exists "zgoda_wlasna" on public.consents;
create policy "zgoda_wlasna" on public.consents for select to authenticated using (user_id = auth.uid());

create or replace function public.client_consents()
returns table (client_id text, version text, given_at timestamptz) language sql stable security definer set search_path = public as $$
  select c.id, z.version, z.given_at
    from public.clients c
    join public.consents z on z.user_id = c.user_id
   where c.trainer_id = auth.uid() and public.is_trainer()
$$;
revoke all on function public.client_consents() from public;
grant execute on function public.client_consents() to authenticated;

create or replace function public.give_consent(p_version text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Zaloguj się' using errcode = '42501';
  end if;
  if p_version is null or length(p_version) > 20 then
    raise exception 'Nieprawidłowa wersja zgody';
  end if;
  insert into public.consents (user_id, version) values (auth.uid(), p_version)
  on conflict (user_id) do update set version = excluded.version, given_at = now();
end $$;
revoke all on function public.give_consent(text) from public;
grant execute on function public.give_consent(text) to authenticated;

-- 2. Podopieczny usuwa swoje konto logowania. Trener (administrator danych) widzi prośbę przy kliencie
--    i usuwa jego dane w panelu („Usuń na stałe”). Konta trenera nie da się tak usunąć.
create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  ms bigint := (extract(epoch from now()) * 1000)::bigint;
begin
  if me is null then
    raise exception 'Zaloguj się' using errcode = '42501';
  end if;
  if public.is_trainer() then
    raise exception 'Konto trenera usuwa administrator studia' using errcode = '42501';
  end if;
  update public.clients
     set data = data || jsonb_build_object('deletionRequestedAt', ms)
   where user_id = me;
  delete from auth.users where id = me;
end $$;
revoke all on function public.delete_my_account() from public;
grant execute on function public.delete_my_account() to authenticated;


-- ===================== 20261127000018_wywiad.sql =====================
-- MOVEYOU · wywiad z nowym klientem (cel, doświadczenie, dostępność, ankieta zdrowotna)
-- Klient wypełnia go w aplikacji, trener czyta w profilu klienta. Uruchom po migracji 17. Można uruchamiać ponownie.
-- Osobna tabela (a nie pole w profilu klienta): zapis profilu przez trenera nie nadpisze odpowiedzi klienta.

create table if not exists public.intakes (
  client_id text primary key references public.clients (id) on delete cascade,
  trainer_id uuid not null references auth.users (id) on delete cascade,
  data jsonb not null check (octet_length(data::text) < 20000),
  updated_at timestamptz not null default now()
);
create index if not exists intakes_trainer_idx on public.intakes (trainer_id);
alter table public.intakes enable row level security;
revoke all on table public.intakes from anon;
grant select, update on table public.intakes to authenticated;
revoke insert, delete, truncate, trigger, references on table public.intakes from authenticated;

-- trener: wywiady swoich klientów (czyta i oznacza jako przeczytane)
drop policy if exists "trener_wlasne" on public.intakes;
create policy "trener_wlasne" on public.intakes for select to authenticated
  using (trainer_id = auth.uid() and public.is_trainer());
drop policy if exists "trener_wlasne_zmiana" on public.intakes;
create policy "trener_wlasne_zmiana" on public.intakes for update to authenticated
  using (trainer_id = auth.uid() and public.is_trainer())
  with check (trainer_id = auth.uid() and public.is_trainer());
-- podopieczny: własny wywiad (zapis tylko przez submit_intake)
drop policy if exists "podopieczny_wlasny" on public.intakes;
create policy "podopieczny_wlasny" on public.intakes for select to authenticated
  using (client_id in (select private.my_client_ids()));

create or replace function public.submit_intake(p_data jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  me record;
  ms bigint := (extract(epoch from now()) * 1000)::bigint;
begin
  select c.id, c.trainer_id into me from private.current_client() c;
  if me.id is null then
    raise exception 'Konto nie jest połączone z trenerem';
  end if;
  if jsonb_typeof(p_data) <> 'object' then
    raise exception 'Nieprawidłowy wywiad';
  end if;
  insert into public.intakes (client_id, trainer_id, data)
  values (me.id, me.trainer_id, p_data || jsonb_build_object('submittedAt', ms, 'reviewed', false))
  on conflict (client_id) do update
    set data = excluded.data, trainer_id = excluded.trainer_id, updated_at = now();
end $$;
revoke all on function public.submit_intake(jsonb) from public;
grant execute on function public.submit_intake(jsonb) to authenticated;


-- ===================== 20261127000019_powiadomienia_push.sql =====================
-- MOVEYOU · powiadomienia push (Web Push: iPhone z ekranu początkowego, Android w Chrome, komputer)
-- 1. Urządzenia zapisują subskrypcję (push_subscriptions).
-- 2. Wyzwalacze na sesjach, stałych terminach, pakietach, treningach i wywiadach dopisują powiadomienia do kolejki
--    (notifications). Osoba, która wykonała zmianę, nie dostaje powiadomienia o własnej akcji.
-- 3. Funkcja push-send (supabase/functions/push-send) wysyła kolejkę; budzi ją pg_net po każdym wpisie,
--    a pg_cron co 5 minut (na wypadek zgubionego wywołania) i raz dziennie dopisuje przypomnienia o jutrzejszych sesjach.
-- Bez pg_net / pg_cron (lokalne testy) kolejka działa, tylko nic jej nie wysyła. Można uruchamiać ponownie.

-- ---------- tabele ----------
create table if not exists public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
revoke all on table public.push_subscriptions from anon, authenticated;
grant select on table public.push_subscriptions to authenticated;
drop policy if exists "wlasne_urzadzenia" on public.push_subscriptions;
create policy "wlasne_urzadzenia" on public.push_subscriptions for select to authenticated using (user_id = auth.uid());

create table if not exists public.notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  body text not null,
  url text not null default './',
  tag text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists notifications_unsent_idx on public.notifications (id) where sent_at is null;
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);
alter table public.notifications enable row level security;
revoke all on table public.notifications from anon, authenticated;
grant select on table public.notifications to authenticated;
drop policy if exists "wlasne_powiadomienia" on public.notifications;
create policy "wlasne_powiadomienia" on public.notifications for select to authenticated using (user_id = auth.uid());

-- ---------- subskrypcje (z aplikacji i panelu) ----------
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_ua text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Zaloguj się' using errcode = '42501';
  end if;
  if p_endpoint !~ '^https://' or length(p_endpoint) > 1000 or length(p_p256dh) > 200 or length(p_auth) > 100 then
    raise exception 'Nieprawidłowa subskrypcja';
  end if;
  -- to samo urządzenie po zalogowaniu innej osoby: subskrypcja przechodzi na nowe konto
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth, user_agent)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth, left(p_ua, 300))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent, created_at = now();
end $$;
revoke all on function public.save_push_subscription(text, text, text, text) from public;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;

create or replace function public.remove_push_subscription(p_endpoint text)
returns void language sql security definer set search_path = public as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid()
$$;
revoke all on function public.remove_push_subscription(text) from public;
grant execute on function public.remove_push_subscription(text) to authenticated;

-- ---------- lista oczekujących: pusta godzina była przyjmowana (porównanie z null nie zgłaszało błędu) ----------
create or replace function public.join_waitlist(p_id text, p_start text, p_duration int)
returns void language plpgsql security definer set search_path = public as $$
declare
  me record;
begin
  select c.id, c.trainer_id into me from private.current_client() c;
  if me.id is null then
    raise exception 'Konto nie jest połączone z trenerem';
  end if;
  if p_start is null or p_duration is null or p_start::timestamp <= now() at time zone 'Europe/Warsaw' or p_duration < 15 or p_duration > 180 then
    raise exception 'Nieprawidłowy termin';
  end if;
  if (select count(*) from public.waitlist w where w.client_id = me.id and (w.data ->> 'start')::timestamp > now() at time zone 'Europe/Warsaw') >= 10 then
    raise exception 'Możesz czekać najwyżej na 10 terminów naraz';
  end if;
  insert into public.waitlist (id, trainer_id, client_id, data)
  values (p_id, me.trainer_id, me.id, jsonb_build_object('id', p_id, 'clientId', me.id, 'start', p_start, 'durationMin', p_duration, 'createdAt', (extract(epoch from now()) * 1000)::bigint))
  on conflict (id) do nothing;
end $$;

-- ---------- pomocnicze ----------
-- „sob., 28 lis, 10:00” (jak w aplikacji)
create or replace function private.fmt_pl(p text)
returns text language sql immutable as $$
  select (array['pon.','wt.','śr.','czw.','pt.','sob.','niedz.'])[extract(isodow from p::timestamp)::int] || ', '
      || extract(day from p::timestamp)::int || ' '
      || (array['sty','lut','mar','kwi','maj','cze','lip','sie','wrz','paź','lis','gru'])[extract(month from p::timestamp)::int] || ', '
      || to_char(p::timestamp, 'HH24:MI')
$$;

-- „co sobotę, 08:00”
create or replace function private.series_pl(p_weekday int, p_time text)
returns text language sql immutable as $$
  select 'co ' || (array['poniedziałek','wtorek','środę','czwartek','piątek','sobotę','niedzielę'])[p_weekday] || ', ' || p_time
$$;

create or replace function private.client_name(p_client text)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(nullif(c.data ->> 'name', ''), 'Klient') from public.clients c where c.id = p_client
$$;

-- konta osób (klient i druga osoba z pary), pomijając nieobecnych
create or replace function private.people_users(p_client text, p_data jsonb)
returns setof uuid language sql stable security definer set search_path = public as $$
  select distinct c.user_id
    from public.clients c
   where c.user_id is not null
     and (c.id = p_client or coalesce(p_data -> 'partnerIds', '[]'::jsonb) ? c.id)
     and not coalesce(p_data -> 'absentIds', '[]'::jsonb) ? c.id
$$;

-- dopisanie powiadomienia (nigdy osobie, która wykonała zmianę)
create or replace function private.notify(p_user uuid, p_title text, p_body text, p_url text, p_tag text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_user is null or p_user is not distinct from auth.uid() then
    return;
  end if;
  insert into public.notifications (user_id, title, body, url, tag) values (p_user, p_title, left(p_body, 300), p_url, p_tag);
end $$;

create or replace function private.notify_people(p_client text, p_data jsonb, p_title text, p_body text, p_tag text)
returns void language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  for u in select private.people_users(p_client, p_data) loop
    perform private.notify(u, p_title, p_body, '/', p_tag);
  end loop;
end $$;

-- ---------- sesje ----------
create or replace function private.on_session_push()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  n jsonb := new.data;
  o jsonb := case when tg_op = 'UPDATE' then old.data else '{}'::jsonb end;
  who text := private.client_name(new.client_id);
  pair text := case when jsonb_array_length(coalesce(new.data -> 'partnerIds', '[]'::jsonb)) > 0 then ' (w parze)' else '' end;
  w record;
begin
  -- przeszłe sesje (rozliczanie, poprawki) bez powiadomień
  if new.client_id is null or (n ->> 'start')::timestamp < (now() at time zone 'Europe/Warsaw') - interval '2 hours' then
    return null;
  end if;
  if tg_op = 'INSERT' then
    if n ->> 'status' = 'requested' then
      perform private.notify(new.trainer_id, 'Prośba o termin', who || pair || ': ' || private.fmt_pl(n ->> 'start'), '/panel/#kalendarz', 'req-' || new.id);
    elsif n ->> 'status' = 'confirmed' and n ->> 'seriesId' is null then
      perform private.notify_people(new.client_id, n, 'Nowa sesja z trenerem', private.fmt_pl(n ->> 'start'), 'ses-' || new.id);
    end if;
    return null;
  end if;

  -- zmiana statusu
  if o ->> 'status' is distinct from n ->> 'status' then
    if o ->> 'status' = 'requested' and n ->> 'status' = 'confirmed' then
      perform private.notify_people(new.client_id, n, 'Termin potwierdzony', private.fmt_pl(n ->> 'start'), 'ses-' || new.id);
    elsif n ->> 'status' = 'cancelled' then
      if n ->> 'cancelledBy' = 'client' then
        perform private.notify(new.trainer_id, 'Odwołanie: ' || who,
          private.fmt_pl(n ->> 'start') || case when (n ->> 'lateCancel')::boolean then ' · po terminie, płatne' else ' · bezpłatnie' end,
          '/panel/#pulpit', 'ses-' || new.id);
      elsif coalesce((n ->> 'rejected')::boolean, false) then
        perform private.notify_people(new.client_id, n, 'Prośba o termin nieprzyjęta', private.fmt_pl(n ->> 'start') || ' – wybierz inną godzinę w aplikacji', 'ses-' || new.id);
      else
        perform private.notify_people(new.client_id, n, 'Trener odwołał sesję', private.fmt_pl(n ->> 'start'), 'ses-' || new.id);
      end if;
      -- zwolniona godzina: osoby z listy oczekujących u tego trenera
      if o ->> 'status' = 'confirmed' or o ->> 'status' = 'requested' then
        for w in select wl.client_id from public.waitlist wl where wl.trainer_id = new.trainer_id and wl.data ->> 'start' = n ->> 'start' loop
          perform private.notify_people(w.client_id, '{}'::jsonb, 'Zwolnił się termin', private.fmt_pl(n ->> 'start') || ' – zarezerwuj w aplikacji', 'wait-' || (n ->> 'start'));
        end loop;
      end if;
    end if;
    return null;
  end if;

  -- przeniesienie potwierdzonej sesji
  if n ->> 'status' = 'confirmed' and o ->> 'start' is distinct from n ->> 'start' then
    perform private.notify_people(new.client_id, n, 'Zmiana terminu', private.fmt_pl(o ->> 'start') || ' → ' || private.fmt_pl(n ->> 'start'), 'ses-' || new.id);
    return null;
  end if;

  -- sesja w parze: jedna osoba odwołała swój udział (zmienia to tylko ona; trener zaznacza nieobecność sam)
  if jsonb_array_length(coalesce(n -> 'absentIds', '[]'::jsonb)) > jsonb_array_length(coalesce(o -> 'absentIds', '[]'::jsonb))
     and auth.uid() is distinct from new.trainer_id then
    perform private.notify(new.trainer_id, 'Odwołanie w parze', who || pair || ': ' || private.fmt_pl(n ->> 'start') || ' – jedna osoba nie przyjdzie', '/panel/#pulpit', 'ses-' || new.id);
  end if;
  return null;
exception when others then
  raise warning 'powiadomienie (sesja %): %', new.id, sqlerrm;
  return null;
end $$;
drop trigger if exists zz_push on public.sessions;
create trigger zz_push after insert or update on public.sessions for each row execute function private.on_session_push();

-- ---------- stałe terminy ----------
create or replace function private.on_series_push()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  n jsonb := new.data;
  o jsonb := case when tg_op = 'UPDATE' then old.data else '{}'::jsonb end;
  label text := private.series_pl((new.data ->> 'weekday')::int, new.data ->> 'time');
begin
  if new.client_id is null then
    return null;
  end if;
  if tg_op = 'INSERT' and n ->> 'status' = 'requested' then
    perform private.notify(new.trainer_id, 'Prośba o stały termin', private.client_name(new.client_id) || ': ' || label, '/panel/#kalendarz', 'ser-' || new.id);
  elsif tg_op = 'UPDATE' and o ->> 'status' is distinct from n ->> 'status' then
    if o ->> 'status' = 'requested' and n ->> 'status' = 'active' then
      perform private.notify_people(new.client_id, n, 'Stały termin potwierdzony', label, 'ser-' || new.id);
    elsif o ->> 'status' = 'requested' and n ->> 'status' = 'rejected' then
      perform private.notify_people(new.client_id, n, 'Stały termin nieprzyjęty', label || ' – napisz do trenera', 'ser-' || new.id);
    elsif n ->> 'status' = 'ended' and n ->> 'endedBy' = 'client' then
      perform private.notify(new.trainer_id, 'Koniec stałego terminu', private.client_name(new.client_id) || ': ' || label, '/panel/#kalendarz', 'ser-' || new.id);
    elsif n ->> 'status' = 'ended' then
      perform private.notify_people(new.client_id, n, 'Trener zakończył stały termin', label, 'ser-' || new.id);
    end if;
  end if;
  return null;
exception when others then
  raise warning 'powiadomienie (stały termin %): %', new.id, sqlerrm;
  return null;
end $$;
drop trigger if exists zz_push on public.session_series;
create trigger zz_push after insert or update on public.session_series for each row execute function private.on_series_push();

-- ---------- pakiety ----------
create or replace function private.on_package_push()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  n jsonb := new.data;
  o jsonb := case when tg_op = 'UPDATE' then old.data else '{}'::jsonb end;
begin
  if tg_op = 'INSERT' and n ->> 'status' = 'pending' then
    perform private.notify(new.trainer_id, 'Zamówienie pakietu',
      private.client_name(new.client_id) || ': ' || coalesce(n ->> 'name', 'pakiet') || ' · ' || coalesce(n ->> 'price', '?') || ' zł · '
        || case n -> 'purchase' ->> 'method' when 'transfer' then 'przelew' when 'blik' then 'BLIK' when 'onsite' then 'na miejscu' else 'płatność' end,
      '/panel/#pakiety', 'pkg-' || new.id);
  elsif tg_op = 'UPDATE' and o ->> 'status' = 'pending' and n ->> 'status' = 'active' then
    perform private.notify_people(new.client_id, n, 'Pakiet aktywny', coalesce(n ->> 'name', 'Pakiet') || ' – wpłata potwierdzona', 'pkg-' || new.id);
  end if;
  return null;
exception when others then
  raise warning 'powiadomienie (pakiet %): %', new.id, sqlerrm;
  return null;
end $$;
drop trigger if exists zz_push on public.packages;
create trigger zz_push after insert or update on public.packages for each row execute function private.on_package_push();

-- ---------- treningi ----------
create or replace function private.on_log_push()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  n jsonb := new.data;
  o jsonb := case when tg_op = 'UPDATE' then old.data else '{}'::jsonb end;
  comment text := nullif(trim(coalesce(n ->> 'trainerComment', '')), '');
begin
  if tg_op = 'INSERT' and coalesce(n ->> 'source', 'app') <> 'trainer' then
    perform private.notify(new.trainer_id, 'Nowy trening do przejrzenia', private.client_name(new.client_id) || ' – ' || jsonb_array_length(coalesce(n -> 'sets', '[]'::jsonb)) || ' serii', '/panel/#pulpit', 'log-' || new.id);
  elsif tg_op = 'INSERT' then
    perform private.notify_people(new.client_id, '{}'::jsonb, 'Trening zapisany', coalesce(comment, 'Trener zapisał trening z sesji – zobacz go w Historii.'), 'log-' || new.id);
  elsif comment is not null and comment is distinct from nullif(trim(coalesce(o ->> 'trainerComment', '')), '') then
    perform private.notify_people(new.client_id, '{}'::jsonb, 'Komentarz trenera', comment, 'log-' || new.id);
  end if;
  return null;
exception when others then
  raise warning 'powiadomienie (trening %): %', new.id, sqlerrm;
  return null;
end $$;
drop trigger if exists zz_push on public.workout_logs;
create trigger zz_push after insert or update on public.workout_logs for each row execute function private.on_log_push();

-- ---------- wywiady ----------
create or replace function private.on_intake_push()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  flags int := (select count(*) from jsonb_each(coalesce(new.data -> 'health', '{}'::jsonb)) h where h.value = 'true'::jsonb);
begin
  if tg_op = 'UPDATE' and old.data ->> 'submittedAt' is not distinct from new.data ->> 'submittedAt' then
    return null;
  end if;
  perform private.notify(new.trainer_id, 'Nowy wywiad', private.client_name(new.client_id) || case when flags > 0 then ' – „tak” w ankiecie zdrowotnej' else '' end, '/panel/#pulpit', 'intake-' || new.client_id);
  return null;
exception when others then
  raise warning 'powiadomienie (wywiad %): %', new.client_id, sqlerrm;
  return null;
end $$;
drop trigger if exists zz_push on public.intakes;
create trigger zz_push after insert or update on public.intakes for each row execute function private.on_intake_push();

-- ---------- przypomnienia o jutrzejszych sesjach (raz dziennie, wieczorem) ----------
create or replace function public.queue_session_reminders()
returns int language plpgsql security definer set search_path = public as $$
declare
  s record;
  u uuid;
  cnt int := 0;
  tomorrow date := (now() at time zone 'Europe/Warsaw')::date + 1;
begin
  for s in
    select x.id, x.client_id, x.data from public.sessions x
     where x.data ->> 'status' = 'confirmed' and (x.data ->> 'start')::date = tomorrow and x.client_id is not null
  loop
    for u in select private.people_users(s.client_id, s.data) loop
      if not exists (select 1 from public.notifications nt where nt.user_id = u and nt.tag = 'remind-' || s.id) then
        insert into public.notifications (user_id, title, body, url, tag)
        values (u, 'Jutro trening', 'Sesja z trenerem: ' || private.fmt_pl(s.data ->> 'start') || '. Nie możesz? Odwołaj w aplikacji.', '/', 'remind-' || s.id);
        cnt := cnt + 1;
      end if;
    end loop;
  end loop;
  -- porządek: wysłane powiadomienia starsze niż 60 dni
  delete from public.notifications where sent_at is not null and created_at < now() - interval '60 days';
  return cnt;
end $$;
revoke all on function public.queue_session_reminders() from public, anon, authenticated;

-- ---------- wysyłka ----------
-- partia do wysłania (tylko funkcja push-send z kluczem serwisowym): oznacza jako wysłane przy pobraniu,
-- więc dwa równoległe wywołania nie wyślą tego samego dwa razy
create or replace function public.claim_notifications(p_limit int)
returns setof public.notifications language sql security definer set search_path = public as $$
  update public.notifications n set sent_at = now()
   where n.id in (select id from public.notifications where sent_at is null order by id limit greatest(1, least(p_limit, 500)) for update skip locked)
  returning n.*
$$;
revoke all on function public.claim_notifications(int) from public, anon, authenticated;

-- budzik: po każdym wpisie do kolejki wywołuje funkcję push-send (pg_net, asynchronicznie)
create or replace function private.kick_push()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is not null then
    execute 'select net.http_post(url := $1, body := ''{}''::jsonb, headers := ''{"Content-Type":"application/json"}''::jsonb)'
      using 'https://ivxydmpklovbxsbnfqjc.supabase.co/functions/v1/push-send';
  end if;
  return null;
exception when others then
  raise warning 'push-send: %', sqlerrm;
  return null;
end $$;
drop trigger if exists zz_kick on public.notifications;
create trigger zz_kick after insert on public.notifications for each statement execute function private.kick_push();

-- rozszerzenia i harmonogram (tylko na serwerze Supabase; lokalnie pomijane)
do $$
begin
  begin
    create extension if not exists pg_net;
  exception when others then
    raise notice 'pg_net niedostępne: %', sqlerrm;
  end;
  begin
    create extension if not exists pg_cron;
    perform cron.unschedule(j.jobid) from cron.job j where j.jobname in ('moveyou-push', 'moveyou-przypomnienia');
    perform cron.schedule('moveyou-push', '*/5 * * * *',
      $c$ select net.http_post(url := 'https://ivxydmpklovbxsbnfqjc.supabase.co/functions/v1/push-send', body := '{}'::jsonb, headers := '{"Content-Type":"application/json"}'::jsonb) where exists (select 1 from public.notifications where sent_at is null) $c$);
    -- 18:30 UTC = 19:30 zimą / 20:30 latem w Polsce
    perform cron.schedule('moveyou-przypomnienia', '30 18 * * *', $c$ select public.queue_session_reminders() $c$);
  exception when others then
    raise notice 'pg_cron niedostępne: %', sqlerrm;
  end;
end $$;


-- ===================== 20261127000020_push_uprawnienia.sql =====================
-- MOVEYOU · funkcja push-send działa jako service_role: tylko ona pobiera kolejkę powiadomień.
-- (W migracji 0019 uprawnienie odebrano wszystkim, także tej roli.) Lokalnie, bez roli service_role, pomijane.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.claim_notifications(int) to service_role;
    grant select, delete on table public.push_subscriptions to service_role;
    grant select, update on table public.notifications to service_role;
  end if;
end $$;


-- ===================== 20261127000021_push_android.sql =====================
-- MOVEYOU · powiadomienia push w aplikacji na Androida (Firebase Cloud Messaging)
-- Token urządzenia z Firebase trafia do tej samej tabeli co subskrypcje Web Push:
-- endpoint = 'fcm:<token>', kind = 'fcm'. Funkcja push-send wysyła je przez FCM HTTP v1. Można uruchamiać ponownie.

alter table public.push_subscriptions add column if not exists kind text not null default 'web';
alter table public.push_subscriptions drop constraint if exists push_subscriptions_kind_check;
alter table public.push_subscriptions add constraint push_subscriptions_kind_check check (kind in ('web', 'fcm'));

create or replace function public.save_fcm_token(p_token text, p_ua text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Zaloguj się' using errcode = '42501';
  end if;
  if p_token is null or length(p_token) not between 20 and 4096 or p_token !~ '^[A-Za-z0-9:_-]+$' then
    raise exception 'Nieprawidłowy token urządzenia';
  end if;
  -- ten sam telefon po zalogowaniu innej osoby: token przechodzi na nowe konto
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth, user_agent, kind)
  values ('fcm:' || p_token, auth.uid(), '', '', left(p_ua, 300), 'fcm')
  on conflict (endpoint) do update set user_id = excluded.user_id, user_agent = excluded.user_agent, kind = 'fcm', created_at = now();
end $$;
revoke all on function public.save_fcm_token(text, text) from public;
grant execute on function public.save_fcm_token(text, text) to authenticated;


-- ===================== 20261127000022_para_rezygnacja.sql =====================
-- MOVEYOU · sesja w parze: gdy jedna osoba zrezygnuje, trener dostaje jej imię (i czy płatnie),
-- a druga osoba z pary – informację, że trenuje sama. Uruchom po migracji 21. Można uruchamiać ponownie.
create or replace function private.on_session_push()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  n jsonb := new.data;
  o jsonb := case when tg_op = 'UPDATE' then old.data else '{}'::jsonb end;
  who text := private.client_name(new.client_id);
  pair text := case when jsonb_array_length(coalesce(new.data -> 'partnerIds', '[]'::jsonb)) > 0 then ' (w parze)' else '' end;
  w record;
  gone text;
begin
  -- przeszłe sesje (rozliczanie, poprawki) bez powiadomień
  if new.client_id is null or (n ->> 'start')::timestamp < (now() at time zone 'Europe/Warsaw') - interval '2 hours' then
    return null;
  end if;
  if tg_op = 'INSERT' then
    if n ->> 'status' = 'requested' then
      perform private.notify(new.trainer_id, 'Prośba o termin', who || pair || ': ' || private.fmt_pl(n ->> 'start'), '/panel/#kalendarz', 'req-' || new.id);
    elsif n ->> 'status' = 'confirmed' and n ->> 'seriesId' is null then
      perform private.notify_people(new.client_id, n, 'Nowa sesja z trenerem', private.fmt_pl(n ->> 'start'), 'ses-' || new.id);
    end if;
    return null;
  end if;

  -- zmiana statusu
  if o ->> 'status' is distinct from n ->> 'status' then
    if o ->> 'status' = 'requested' and n ->> 'status' = 'confirmed' then
      perform private.notify_people(new.client_id, n, 'Termin potwierdzony', private.fmt_pl(n ->> 'start'), 'ses-' || new.id);
    elsif n ->> 'status' = 'cancelled' then
      if n ->> 'cancelledBy' = 'client' then
        perform private.notify(new.trainer_id, 'Odwołanie: ' || who,
          private.fmt_pl(n ->> 'start') || case when (n ->> 'lateCancel')::boolean then ' · po terminie, płatne' else ' · bezpłatnie' end,
          '/panel/#pulpit', 'ses-' || new.id);
      elsif coalesce((n ->> 'rejected')::boolean, false) then
        perform private.notify_people(new.client_id, n, 'Prośba o termin nieprzyjęta', private.fmt_pl(n ->> 'start') || ' – wybierz inną godzinę w aplikacji', 'ses-' || new.id);
      else
        perform private.notify_people(new.client_id, n, 'Trener odwołał sesję', private.fmt_pl(n ->> 'start'), 'ses-' || new.id);
      end if;
      -- zwolniona godzina: osoby z listy oczekujących u tego trenera
      if o ->> 'status' = 'confirmed' or o ->> 'status' = 'requested' then
        for w in select wl.client_id from public.waitlist wl where wl.trainer_id = new.trainer_id and wl.data ->> 'start' = n ->> 'start' loop
          perform private.notify_people(w.client_id, '{}'::jsonb, 'Zwolnił się termin', private.fmt_pl(n ->> 'start') || ' – zarezerwuj w aplikacji', 'wait-' || (n ->> 'start'));
        end loop;
      end if;
    end if;
    return null;
  end if;

  -- przeniesienie potwierdzonej sesji
  if n ->> 'status' = 'confirmed' and o ->> 'start' is distinct from n ->> 'start' then
    perform private.notify_people(new.client_id, n, 'Zmiana terminu', private.fmt_pl(o ->> 'start') || ' → ' || private.fmt_pl(n ->> 'start'), 'ses-' || new.id);
    return null;
  end if;

  -- sesja w parze: jedna osoba zrezygnowała (zmienia to tylko ona; trener zaznacza nieobecność sam)
  if jsonb_array_length(coalesce(n -> 'absentIds', '[]'::jsonb)) > jsonb_array_length(coalesce(o -> 'absentIds', '[]'::jsonb))
     and auth.uid() is distinct from new.trainer_id then
    for gone in select x from jsonb_array_elements_text(n -> 'absentIds') x where not coalesce(o -> 'absentIds', '[]'::jsonb) ? x loop
      perform private.notify(new.trainer_id, private.client_name(gone) || ' nie przyjdzie',
        'Sesja w parze: ' || private.fmt_pl(n ->> 'start')
          || case when coalesce(n -> 'lateCancelIds', '[]'::jsonb) ? gone then ' · po terminie, płatne' else ' · bezpłatnie' end
          || ' – trening z drugą osobą zostaje',
        '/panel/#pulpit', 'ses-' || new.id);
      -- druga osoba z pary (obecna) wie, że trenuje sama
      perform private.notify_people(new.client_id, n, 'Druga osoba nie przyjdzie',
        private.client_name(gone) || ' nie przyjdzie na wspólną sesję ' || private.fmt_pl(n ->> 'start') || '. Trening odbędzie się z Tobą.',
        'ses-' || new.id);
    end loop;
  end if;
  return null;
exception when others then
  raise warning 'powiadomienie (sesja %): %', new.id, sqlerrm;
  return null;
end $$;
drop trigger if exists zz_push on public.sessions;
drop trigger if exists zz_push on public.sessions;
create trigger zz_push after insert or update on public.sessions for each row execute function private.on_session_push();


-- ===================== 20261128000023_kalendarz_google.sql =====================
-- MOVEYOU · synchronizacja kalendarza z Google (i każdym kalendarzem obsługującym iCal: Apple, Outlook)
-- Uruchom po migracji 22. Można uruchamiać ponownie.
--
-- 1. MOVEYOU → Google: prywatny link (token) do kalendarza z sesjami. Trener dostaje wszystkie swoje sesje,
--    podopieczny swoje (także w parze). Link czyta funkcja „kalendarz” (Edge Function) przez calendar_feed_events.
--    Nowy link unieważnia stary.
-- 2. Google → MOVEYOU: trener podaje „adres prywatny w formacie iCal” swojego kalendarza. Funkcja „kalendarz”
--    co 15 minut pobiera wydarzenia i zapisuje je jako zajęte terminy (external_busy). Podopieczni widzą je tylko
--    jako zajęte godziny (bez tytułów) i nie mogą wtedy prosić o termin.

-- ---------- 1. link do kalendarza ----------
create table if not exists public.calendar_feeds (
  user_id uuid not null references auth.users (id) on delete cascade,
  scope text not null check (scope in ('trainer', 'client')),
  token text not null unique check (length(token) >= 40),
  created_at timestamptz not null default now(),
  primary key (user_id, scope)
);
alter table public.calendar_feeds enable row level security;
-- bez reguł: token odczytuje i zmienia tylko funkcja my_calendar_feed
revoke all on table public.calendar_feeds from anon, authenticated;

/** Token linku do kalendarza (tworzy go przy pierwszym wywołaniu; p_reset = nowy link, stary przestaje działać). */
create or replace function public.my_calendar_feed(p_scope text, p_reset boolean default false)
returns text language plpgsql security definer set search_path = public as $$
declare
  tok text;
begin
  if auth.uid() is null then
    raise exception 'Zaloguj się';
  end if;
  if p_scope = 'trainer' and not public.is_trainer() then
    raise exception 'Tylko dla trenera';
  end if;
  if p_scope = 'client' and not exists (select 1 from public.clients c where c.user_id = auth.uid()) then
    raise exception 'Konto nie jest połączone z trenerem';
  end if;
  if p_scope not in ('trainer', 'client') then
    raise exception 'Nieprawidłowy kalendarz';
  end if;
  if not p_reset then
    select f.token into tok from public.calendar_feeds f where f.user_id = auth.uid() and f.scope = p_scope;
    if tok is not null then
      return tok;
    end if;
  end if;
  tok := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.calendar_feeds (user_id, scope, token) values (auth.uid(), p_scope, tok)
  on conflict (user_id, scope) do update set token = excluded.token, created_at = now();
  return tok;
end $$;

/** Wyłączenie linku (kalendarz w Google przestaje się odświeżać). */
create or replace function public.drop_calendar_feed(p_scope text)
returns void language sql security definer set search_path = public as $$
  delete from public.calendar_feeds where user_id = auth.uid() and scope = p_scope
$$;

/**
 * Sesje dla linku (tylko funkcja „kalendarz”, rola service_role).
 * people: osoby z sesji [{name, absent}], me_absent: podopieczny zrezygnował z sesji w parze.
 */
create or replace function public.calendar_feed_events(p_token text)
returns table (scope text, id text, start text, duration_min int, status text, kind text, note text, updated_at bigint, people jsonb, trainer_name text, me_absent boolean)
language plpgsql stable security definer set search_path = public as $$
declare
  f record;
begin
  select cf.user_id, cf.scope into f from public.calendar_feeds cf where cf.token = p_token;
  if f.user_id is null then
    return;
  end if;
  if f.scope = 'trainer' then
    return query
      select 'trainer'::text, s.id, s.data ->> 'start', coalesce((s.data ->> 'durationMin')::int, 60), coalesce(s.data ->> 'status', 'confirmed'),
             coalesce(s.data ->> 'kind', '1:1'), coalesce(s.data ->> 'note', ''), coalesce((s.data ->> 'updatedAt')::bigint, 0),
             coalesce((
               select jsonb_agg(jsonb_build_object('name', coalesce(c.data ->> 'name', 'Klient'), 'absent', coalesce(s.data -> 'absentIds', '[]'::jsonb) ? p.cid) order by p.ord)
                 from (select s.client_id as cid, 0 as ord union all select x, n from jsonb_array_elements_text(coalesce(s.data -> 'partnerIds', '[]'::jsonb)) with ordinality as t (x, n)) p
                 join public.clients c on c.id = p.cid and c.trainer_id = s.trainer_id
             ), '[]'::jsonb),
             null::text, false
        from public.sessions s
       where s.trainer_id = f.user_id
         and (s.data ->> 'start')::timestamp between (now() at time zone 'Europe/Warsaw') - interval '60 days' and (now() at time zone 'Europe/Warsaw') + interval '365 days'
       order by s.data ->> 'start'
       limit 3000;
  else
    return query
      select 'client'::text, s.id, s.data ->> 'start', coalesce((s.data ->> 'durationMin')::int, 60), coalesce(s.data ->> 'status', 'confirmed'),
             coalesce(s.data ->> 'kind', '1:1'), ''::text, coalesce((s.data ->> 'updatedAt')::bigint, 0), '[]'::jsonb,
             coalesce(t.name, 'trener'), coalesce(s.data -> 'absentIds', '[]'::jsonb) ? me.id
        from public.clients me
        join public.sessions s on s.trainer_id = me.trainer_id
             and (s.client_id = me.id or coalesce(s.data -> 'partnerIds', '[]'::jsonb) ? me.id)
        left join auth.users u on u.id = me.trainer_id
        left join public.trainers t on t.email = lower(u.email)
       where me.user_id = f.user_id
         and (s.data ->> 'start')::timestamp between (now() at time zone 'Europe/Warsaw') - interval '60 days' and (now() at time zone 'Europe/Warsaw') + interval '365 days'
       order by s.data ->> 'start'
       limit 1000;
  end if;
end $$;

-- ---------- 2. kalendarz Google trenera ----------
create table if not exists public.external_calendars (
  trainer_id uuid primary key references auth.users (id) on delete cascade,
  url text not null,
  last_sync timestamptz,
  last_error text,
  events int not null default 0,
  created_at timestamptz not null default now()
);
create table if not exists public.external_busy (
  id bigserial primary key,
  trainer_id uuid not null references auth.users (id) on delete cascade,
  start text not null check (start ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$'),
  duration_min int not null check (duration_min between 1 and 1440 * 14),
  title text not null default '',
  all_day boolean not null default false
);
create index if not exists external_busy_trainer_idx on public.external_busy (trainer_id, start);
alter table public.external_calendars enable row level security;
alter table public.external_busy enable row level security;
drop policy if exists "trener_wlasne" on public.external_calendars;
create policy "trener_wlasne" on public.external_calendars for select to authenticated using (trainer_id = auth.uid() and public.is_trainer());
drop policy if exists "trener_wlasne" on public.external_busy;
create policy "trener_wlasne" on public.external_busy for select to authenticated using (trainer_id = auth.uid() and public.is_trainer());
revoke all on table public.external_calendars, public.external_busy from anon, authenticated;
grant select on table public.external_calendars, public.external_busy to authenticated;

/** Adres iCal: tylko https (webcal:// zamieniany na https://) i znane usługi kalendarzy – funkcja nie pobierze niczego innego. */
create or replace function private.calendar_url(p_url text)
returns text language plpgsql immutable as $$
declare
  u text := regexp_replace(btrim(coalesce(p_url, '')), '^webcals?://', 'https://', 'i');
  host text := lower(substring(u from '^https://([^/:?#]+)[/?]'));
begin
  if length(u) > 2000 or host is null or u ~ '\s' then
    raise exception 'Wklej pełny adres zaczynający się od https://';
  end if;
  if host not in ('calendar.google.com', 'outlook.office365.com', 'outlook.live.com') and host !~ '^p[0-9]+-caldav\.icloud\.com$' then
    raise exception 'To nie jest adres kalendarza Google (calendar.google.com), Outlooka ani iCloud';
  end if;
  return u;
end $$;

create or replace function public.set_external_calendar(p_url text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_trainer() then
    raise exception 'Tylko dla trenera';
  end if;
  insert into public.external_calendars (trainer_id, url) values (auth.uid(), private.calendar_url(p_url))
  on conflict (trainer_id) do update set url = excluded.url, last_sync = null, last_error = null;
end $$;

create or replace function public.remove_external_calendar()
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.external_busy where trainer_id = auth.uid();
  delete from public.external_calendars where trainer_id = auth.uid();
end $$;

/** Kalendarze do pobrania (funkcja „kalendarz”): jeden trener na żądanie albo wszystkie nieodświeżane od 10 minut. */
create or replace function public.calendars_to_sync(p_trainer uuid default null)
returns table (trainer_id uuid, url text) language sql stable security definer set search_path = public as $$
  select e.trainer_id, e.url from public.external_calendars e
   where (p_trainer is not null and e.trainer_id = p_trainer)
      or (p_trainer is null and (e.last_sync is null or e.last_sync < now() - interval '10 minutes'))
   order by e.last_sync nulls first
   limit 200
$$;

/** Wynik pobrania: nowa lista zajętych terminów albo błąd (wtedy zostają poprzednie). */
create or replace function public.save_external_busy(p_trainer uuid, p_rows jsonb, p_error text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_error is not null then
    update public.external_calendars set last_sync = now(), last_error = left(p_error, 300) where trainer_id = p_trainer;
    return;
  end if;
  if not exists (select 1 from public.external_calendars where trainer_id = p_trainer) then
    return;
  end if;
  delete from public.external_busy where trainer_id = p_trainer;
  insert into public.external_busy (trainer_id, start, duration_min, title, all_day)
  select p_trainer, r.start, r."durationMin", left(coalesce(r.title, ''), 120), coalesce(r."allDay", false)
    from jsonb_to_recordset(coalesce(p_rows, '[]'::jsonb)) as r (start text, "durationMin" int, title text, "allDay" boolean)
   limit 3000;
  update public.external_calendars
     set last_sync = now(), last_error = null, events = (select count(*) from public.external_busy b where b.trainer_id = p_trainer)
   where trainer_id = p_trainer;
end $$;

-- Zajęte terminy dla aplikacji podopiecznego: sesje i wydarzenia z kalendarza trenera (bez tytułów).
create or replace function public.trainer_busy()
returns table (start text, duration_min int) language sql stable security definer set search_path = public as $$
  select s.data ->> 'start', coalesce((s.data ->> 'durationMin')::int, 60)
    from public.sessions s
   where s.trainer_id = (select cc.trainer_id from private.current_client() cc)
     and coalesce(s.data ->> 'status', '') <> 'cancelled'
     and (s.data ->> 'start')::timestamp >= (now() at time zone 'Europe/Warsaw') - interval '1 day'
  union all
  select b.start, b.duration_min
    from public.external_busy b
   where b.trainer_id = (select cc.trainer_id from private.current_client() cc)
     and b.start::timestamp + make_interval(mins => b.duration_min) >= (now() at time zone 'Europe/Warsaw') - interval '1 day'
$$;

-- Prośba podopiecznego o termin zajęty w kalendarzu Google trenera jest odrzucana (jak kolizja z inną sesją).
create or replace function private.check_external_busy()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.data ->> 'createdBy' = 'client' and coalesce(new.data ->> 'status', '') = 'requested' and exists (
    select 1 from public.external_busy b
     where b.trainer_id = new.trainer_id
       and b.start::timestamp < (new.data ->> 'start')::timestamp + make_interval(mins => coalesce((new.data ->> 'durationMin')::int, 60))
       and b.start::timestamp + make_interval(mins => b.duration_min) > (new.data ->> 'start')::timestamp
  ) then
    raise exception 'Ten termin jest już zajęty. Wybierz inny.';
  end if;
  return new;
end $$;
drop trigger if exists check_external_busy on public.sessions;
create trigger check_external_busy before insert on public.sessions for each row execute function private.check_external_busy();

-- ---------- uprawnienia ----------
revoke all on function public.my_calendar_feed(text, boolean) from public, anon;
revoke all on function public.drop_calendar_feed(text) from public, anon;
revoke all on function public.set_external_calendar(text) from public, anon;
revoke all on function public.remove_external_calendar() from public, anon;
revoke all on function public.calendar_feed_events(text) from public, anon, authenticated;
revoke all on function public.calendars_to_sync(uuid) from public, anon, authenticated;
revoke all on function public.save_external_busy(uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.my_calendar_feed(text, boolean) to authenticated;
grant execute on function public.drop_calendar_feed(text) to authenticated;
grant execute on function public.set_external_calendar(text) to authenticated;
grant execute on function public.remove_external_calendar() to authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.calendar_feed_events(text) to service_role;
    grant execute on function public.calendars_to_sync(uuid) to service_role;
    grant execute on function public.save_external_busy(uuid, jsonb, text) to service_role;
  end if;
end $$;

-- ---------- pobieranie co 15 minut (tylko na serwerze Supabase; lokalnie pomijane) ----------
do $$
begin
  begin
    perform cron.schedule('moveyou-kalendarz', '*/15 * * * *',
      $c$ select net.http_post(url := 'https://ivxydmpklovbxsbnfqjc.supabase.co/functions/v1/kalendarz', body := '{}'::jsonb, headers := '{"Content-Type":"application/json"}'::jsonb, timeout_milliseconds := 60000) where exists (select 1 from public.external_calendars) $c$);
  exception when others then
    raise notice 'pg_cron niedostępne: %', sqlerrm;
  end;
end $$;


-- ===================== 20261128000024_adres_funkcji.sql =====================
-- MOVEYOU · adres funkcji serwera (Edge Functions) w ustawieniach bazy zamiast na stałe w kodzie
-- Uruchom po migracji 23. Można uruchamiać ponownie.
--
-- Ta sama baza działa jako produkcja i środowisko testowe (staging, osobny projekt Supabase). Budzik powiadomień
-- i harmonogram kalendarza muszą wywoływać funkcje SWOJEGO projektu, więc adres jest w private.settings:
-- domyślnie produkcja, a środowisko testowe nadpisuje go w supabase/staging/demo.sql.

create table if not exists private.settings (
  key text primary key,
  value text not null
);
revoke all on table private.settings from public;
insert into private.settings (key, value) values ('functions_url', 'https://ivxydmpklovbxsbnfqjc.supabase.co/functions/v1')
on conflict (key) do nothing;

/** Pełny adres funkcji, np. private.fn_url('push-send'). */
create or replace function private.fn_url(p_name text)
returns text language sql stable security definer set search_path = private as $$
  select rtrim(s.value, '/') || '/' || p_name from private.settings s where s.key = 'functions_url'
$$;
revoke all on function private.fn_url(text) from public;

create or replace function private.kick_push()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is not null then
    execute 'select net.http_post(url := $1, body := ''{}''::jsonb, headers := ''{"Content-Type":"application/json"}''::jsonb)'
      using private.fn_url('push-send');
  end if;
  return null;
exception when others then
  raise warning 'push-send: %', sqlerrm;
  return null;
end $$;

-- harmonogram z adresem z ustawień (nadpisuje zadania z migracji 19 i 23)
do $$
begin
  begin
    perform cron.schedule('moveyou-push', '*/5 * * * *',
      $c$ select net.http_post(url := private.fn_url('push-send'), body := '{}'::jsonb, headers := '{"Content-Type":"application/json"}'::jsonb) where exists (select 1 from public.notifications where sent_at is null) $c$);
    perform cron.schedule('moveyou-kalendarz', '*/15 * * * *',
      $c$ select net.http_post(url := private.fn_url('kalendarz'), body := '{}'::jsonb, headers := '{"Content-Type":"application/json"}'::jsonb, timeout_milliseconds := 60000) where exists (select 1 from public.external_calendars) $c$);
  exception when others then
    raise notice 'pg_cron niedostępne: %', sqlerrm;
  end;
end $$;


-- ===================== 20261128000025_para_odwolanie.sql =====================
-- MOVEYOU · sesja w parze: odwołanie „tylko ja” albo „dla obojga”. Uruchom po migracji 24. Można uruchamiać ponownie.
--
-- cancel_my_session(p_id, p_both): w sesji w parze domyślnie osoba odwołuje tylko siebie (absentIds, sesja zostaje
-- dla drugiej osoby); p_both = true odwołuje całą sesję (cancelledById = kto odwołał). Druga osoba dostaje powiadomienie.

drop function if exists public.cancel_my_session(text);
create or replace function public.cancel_my_session(p_id text, p_both boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare
  s_row record;
  hours int;
  me text;
  people jsonb;
  absent jsonb;
  late boolean;
  now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
begin
  select s.* into s_row from public.sessions s
   where s.id = p_id
     and (s.client_id in (select private.my_client_ids()) or (s.data -> 'partnerIds') ?| array(select private.my_client_ids()))
   for update;
  if s_row.id is null then
    raise exception 'Nie znaleziono sesji';
  end if;
  if s_row.data ->> 'status' in ('cancelled', 'done', 'no-show') then
    raise exception 'Tej sesji nie można już odwołać';
  end if;
  if (s_row.data ->> 'start')::timestamp <= (now() at time zone 'Europe/Warsaw') then
    raise exception 'Sesja już się zaczęła. Napisz do trenera.';
  end if;
  select coalesce((t.data ->> 'cancelHours')::int, 24) into hours from public.trainer_settings t where t.trainer_id = s_row.trainer_id;
  hours := coalesce(hours, 24);
  late := s_row.data ->> 'status' <> 'requested'
          and (s_row.data ->> 'start')::timestamp - (now() at time zone 'Europe/Warsaw') < make_interval(hours => hours);

  -- która z osób odwołuje (klient sesji albo druga osoba z pary)
  select c.id into me from public.clients c
   where c.user_id = auth.uid()
     and (c.id = s_row.client_id or (s_row.data -> 'partnerIds') ? c.id)
   limit 1;

  people := jsonb_build_array(s_row.client_id) || coalesce(s_row.data -> 'partnerIds', '[]'::jsonb);
  if jsonb_array_length(people) > 1 and s_row.data ->> 'status' <> 'requested' and not coalesce(p_both, false) then
    absent := coalesce(s_row.data -> 'absentIds', '[]'::jsonb);
    if not absent ? me then
      absent := absent || to_jsonb(me);
    end if;
    update public.sessions
       set data = data || jsonb_build_object('absentIds', absent, 'updatedAt', now_ms)
                       || case when late then jsonb_build_object('lateCancelIds', coalesce(data -> 'lateCancelIds', '[]'::jsonb) || to_jsonb(me)) else '{}'::jsonb end
                       || case when (select bool_and(absent ? x) from jsonb_array_elements_text(people) x)
                               then jsonb_build_object('status', 'cancelled', 'cancelledBy', 'client', 'cancelledAt', now_ms, 'lateCancel', late or coalesce((data ->> 'lateCancel')::boolean, false) or jsonb_array_length(coalesce(data -> 'lateCancelIds', '[]'::jsonb)) > 0)
                               else '{}'::jsonb end,
           updated_at = now()
     where id = p_id;
    return;
  end if;

  update public.sessions
     set data = data || jsonb_build_object('status', 'cancelled', 'cancelledBy', 'client', 'cancelledAt', now_ms, 'lateCancel', late, 'updatedAt', now_ms)
                     || case when jsonb_array_length(people) > 1 then jsonb_build_object('cancelledById', me) else '{}'::jsonb end,
         updated_at = now()
   where id = p_id;
end $$;
revoke all on function public.cancel_my_session(text, boolean) from public;
grant execute on function public.cancel_my_session(text, boolean) to authenticated;

-- powiadomienia: odwołanie dla obojga (imię osoby, która odwołała; druga osoba z pary też dostaje informację)
create or replace function private.on_session_push()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  n jsonb := new.data;
  o jsonb := case when tg_op = 'UPDATE' then old.data else '{}'::jsonb end;
  who text := private.client_name(new.client_id);
  pair text := case when jsonb_array_length(coalesce(new.data -> 'partnerIds', '[]'::jsonb)) > 0 then ' (w parze)' else '' end;
  w record;
  gone text;
begin
  -- przeszłe sesje (rozliczanie, poprawki) bez powiadomień
  if new.client_id is null or (n ->> 'start')::timestamp < (now() at time zone 'Europe/Warsaw') - interval '2 hours' then
    return null;
  end if;
  if tg_op = 'INSERT' then
    if n ->> 'status' = 'requested' then
      perform private.notify(new.trainer_id, 'Prośba o termin', who || pair || ': ' || private.fmt_pl(n ->> 'start'), '/panel/#kalendarz', 'req-' || new.id);
    elsif n ->> 'status' = 'confirmed' and n ->> 'seriesId' is null then
      perform private.notify_people(new.client_id, n, 'Nowa sesja z trenerem', private.fmt_pl(n ->> 'start'), 'ses-' || new.id);
    end if;
    return null;
  end if;

  -- zmiana statusu
  if o ->> 'status' is distinct from n ->> 'status' then
    if o ->> 'status' = 'requested' and n ->> 'status' = 'confirmed' then
      perform private.notify_people(new.client_id, n, 'Termin potwierdzony', private.fmt_pl(n ->> 'start'), 'ses-' || new.id);
    elsif n ->> 'status' = 'cancelled' then
      if n ->> 'cancelledBy' = 'client' then
        -- kto odwołał (sesja w parze odwołana przez drugą osobę dla obojga)
        if n ->> 'cancelledById' is not null then
          who := coalesce(private.client_name(n ->> 'cancelledById'), who);
        end if;
        perform private.notify(new.trainer_id, 'Odwołanie: ' || who || pair,
          private.fmt_pl(n ->> 'start') || case when (n ->> 'lateCancel')::boolean then ' · po terminie, płatne' else ' · bezpłatnie' end,
          '/panel/#pulpit', 'ses-' || new.id);
        if pair <> '' then
          -- druga osoba z pary (ta, która nie odwoływała) wie, że sesji nie będzie
          perform private.notify_people(new.client_id, n, 'Sesja w parze odwołana',
            who || ' odwołał(a) wspólną sesję ' || private.fmt_pl(n ->> 'start') || '.', 'ses-' || new.id);
        end if;
      elsif coalesce((n ->> 'rejected')::boolean, false) then
        perform private.notify_people(new.client_id, n, 'Prośba o termin nieprzyjęta', private.fmt_pl(n ->> 'start') || ' – wybierz inną godzinę w aplikacji', 'ses-' || new.id);
      else
        perform private.notify_people(new.client_id, n, 'Trener odwołał sesję', private.fmt_pl(n ->> 'start'), 'ses-' || new.id);
      end if;
      -- zwolniona godzina: osoby z listy oczekujących u tego trenera
      if o ->> 'status' = 'confirmed' or o ->> 'status' = 'requested' then
        for w in select wl.client_id from public.waitlist wl where wl.trainer_id = new.trainer_id and wl.data ->> 'start' = n ->> 'start' loop
          perform private.notify_people(w.client_id, '{}'::jsonb, 'Zwolnił się termin', private.fmt_pl(n ->> 'start') || ' – zarezerwuj w aplikacji', 'wait-' || (n ->> 'start'));
        end loop;
      end if;
    end if;
    return null;
  end if;

  -- przeniesienie potwierdzonej sesji
  if n ->> 'status' = 'confirmed' and o ->> 'start' is distinct from n ->> 'start' then
    perform private.notify_people(new.client_id, n, 'Zmiana terminu', private.fmt_pl(o ->> 'start') || ' → ' || private.fmt_pl(n ->> 'start'), 'ses-' || new.id);
    return null;
  end if;

  -- sesja w parze: jedna osoba zrezygnowała (zmienia to tylko ona; trener zaznacza nieobecność sam)
  if jsonb_array_length(coalesce(n -> 'absentIds', '[]'::jsonb)) > jsonb_array_length(coalesce(o -> 'absentIds', '[]'::jsonb))
     and auth.uid() is distinct from new.trainer_id then
    for gone in select x from jsonb_array_elements_text(n -> 'absentIds') x where not coalesce(o -> 'absentIds', '[]'::jsonb) ? x loop
      perform private.notify(new.trainer_id, private.client_name(gone) || ' nie przyjdzie',
        'Sesja w parze: ' || private.fmt_pl(n ->> 'start')
          || case when coalesce(n -> 'lateCancelIds', '[]'::jsonb) ? gone then ' · po terminie, płatne' else ' · bezpłatnie' end
          || ' – trening z drugą osobą zostaje',
        '/panel/#pulpit', 'ses-' || new.id);
      -- druga osoba z pary (obecna) wie, że trenuje sama
      perform private.notify_people(new.client_id, n, 'Druga osoba nie przyjdzie',
        private.client_name(gone) || ' nie przyjdzie na wspólną sesję ' || private.fmt_pl(n ->> 'start') || '. Trening odbędzie się z Tobą.',
        'ses-' || new.id);
    end loop;
  end if;
  return null;
exception when others then
  raise warning 'powiadomienie (sesja %): %', new.id, sqlerrm;
  return null;
end $$;
drop trigger if exists zz_push on public.sessions;
create trigger zz_push after insert or update on public.sessions for each row execute function private.on_session_push();


-- ===================== 20261128000026_formy_platnosci.sql =====================
-- MOVEYOU · formy płatności w ustawieniach trenera i dane do faktury. Uruchom po migracji 25. Można uruchamiać ponownie.
--
-- trainer_settings.data.payMethods: ["cash", "transfer", "invoice"] (Przelewy24 – wkrótce). Brak = gotówka i BLIK / przelew.
-- request_package(…, p_invoice): klient wybiera tylko włączoną formę; przy fakturze podaje dane nabywcy
-- (nazwa, NIP opcjonalnie, adres, e-mail), zapisywane w purchase.invoice zamówionego pakietu.

drop function if exists public.request_package(text, text, text);
create or replace function public.request_package(p_id text, p_offer_id text, p_method text, p_invoice jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  me record;
  offer jsonb;
  methods jsonb;
  inv jsonb := null;
  now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
  today text := to_char(now() at time zone 'Europe/Warsaw', 'YYYY-MM-DD');
begin
  select c.id, c.trainer_id into me from private.current_client() c;
  if me.id is null then
    raise exception 'Konto nie jest połączone z trenerem';
  end if;
  select coalesce(s.data -> 'payMethods', '["cash", "transfer"]'::jsonb) into methods from public.trainer_settings s where s.trainer_id = me.trainer_id;
  methods := coalesce(methods, '["cash", "transfer"]'::jsonb);
  if not (case p_method
            when 'onsite' then methods ? 'cash'
            when 'transfer' then methods ? 'transfer'
            when 'blik' then methods ? 'transfer'
            when 'invoice' then methods ? 'invoice'
            else false end) then
    raise exception 'Ta forma płatności nie jest dostępna';
  end if;
  if p_method = 'invoice' then
    inv := jsonb_build_object(
      'name', left(btrim(coalesce(p_invoice ->> 'name', '')), 200),
      'nip', left(regexp_replace(coalesce(p_invoice ->> 'nip', ''), '[^0-9]', '', 'g'), 10),
      'street', left(btrim(coalesce(p_invoice ->> 'street', '')), 200),
      'postal', left(btrim(coalesce(p_invoice ->> 'postal', '')), 6),
      'city', left(btrim(coalesce(p_invoice ->> 'city', '')), 100),
      'email', left(btrim(coalesce(p_invoice ->> 'email', '')), 200));
    if inv ->> 'name' = '' or inv ->> 'street' = '' or inv ->> 'city' = '' or inv ->> 'postal' !~ '^\d{2}-\d{3}$' then
      raise exception 'Uzupełnij dane do faktury: nazwę, ulicę, kod pocztowy (00-000) i miasto';
    end if;
    if inv ->> 'nip' <> '' and length(inv ->> 'nip') <> 10 then
      raise exception 'Nieprawidłowy NIP (10 cyfr)';
    end if;
  end if;
  select o into offer
    from public.trainer_settings s, jsonb_array_elements(coalesce(s.data -> 'offers', '[]'::jsonb)) o
   where s.trainer_id = me.trainer_id and o ->> 'id' = p_offer_id
   limit 1;
  if offer is null then
    raise exception 'Tego pakietu nie ma już w cenniku';
  end if;
  if (select count(*) from public.packages p where p.client_id = me.id and p.data ->> 'status' = 'pending') >= 3 then
    raise exception 'Masz już zamówienia czekające na potwierdzenie. Poczekaj na trenera albo anuluj jedno z nich.';
  end if;
  insert into public.packages (id, trainer_id, client_id, data)
  values (
    p_id, me.trainer_id, me.id,
    jsonb_build_object(
      'id', p_id, 'clientId', me.id,
      'name', offer ->> 'name', 'sessions', (offer ->> 'sessions')::int, 'kind', coalesce(offer ->> 'kind', '1:1'),
      'price', (offer ->> 'price')::numeric, 'validDays', offer -> 'validDays',
      'purchasedAt', today, 'validUntil', null, 'paid', false, 'paidAt', null, 'note', '',
      'status', 'pending', 'createdAt', now_ms,
      'purchase', jsonb_build_object('method', p_method, 'requestedAt', now_ms, 'by', 'client', 'offerId', p_offer_id)
                  || case when inv is not null then jsonb_build_object('invoice', inv) else '{}'::jsonb end
    )
  );
end $$;
revoke all on function public.request_package(text, text, text, jsonb) from public, anon;
grant execute on function public.request_package(text, text, text, jsonb) to authenticated;


-- ===================== 20261128000027_trening_na_zywo.sql =====================
-- MOVEYOU · trening na żywo: podopieczny i trener prowadzą ten sam trening jednocześnie. Uruchom po migracji 26.
-- Można uruchamiać ponownie.
--
-- Scenariusz: podopieczny zaczyna trening w aplikacji, trener przychodzi, otwiera tryb sesji w panelu i kontynuuje.
-- Serie zapisują obie strony; każda strona co kilka sekund pobiera stan i widzi serie drugiej.
-- live_workouts: jeden trening w toku na klienta (data: logId, programId, trainingId, week, startedAt, sets, finished).
-- live_put scala serie po (itemId, n): przy tej samej serii wygrywa nowsza zmiana (pole „at”, ms).
-- live_end oznacza koniec (kto i id zapisanego treningu); druga strona dowiaduje się o tym przy następnym odczycie.

create table if not exists public.live_workouts (
  client_id text primary key references public.clients (id) on delete cascade,
  trainer_id uuid not null references auth.users (id) on delete cascade,
  data jsonb not null check (octet_length(data::text) < 200000),
  updated_at timestamptz not null default now()
);
alter table public.live_workouts enable row level security;
-- bez reguł: tylko przez funkcje poniżej
revoke all on table public.live_workouts from anon, authenticated;

/** Czy zalogowana osoba może prowadzić trening tego klienta (jego trener albo on sam). */
create or replace function private.live_allowed(p_client text)
returns uuid language sql stable security definer set search_path = public as $$
  select c.trainer_id from public.clients c
   where c.id = p_client
     and ((c.trainer_id = auth.uid() and public.is_trainer()) or c.id in (select private.my_client_ids()))
$$;
revoke all on function private.live_allowed(text) from public;

/**
 * Scalenie serii: unia po (itemId, n); przy tej samej serii nowsza zmiana („at”).
 * Cofnięta seria to wpis z removed = true (zostaje w stanie, żeby starsza kopia z drugiej strony jej nie przywróciła).
 */
create or replace function private.live_merge(a jsonb, b jsonb)
returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(x.s order by x.s ->> 'itemId', (x.s ->> 'n')::int), '[]'::jsonb)
    from (
      select distinct on (s ->> 'itemId', (s ->> 'n')::int) s
        from (select jsonb_array_elements(coalesce(a, '[]'::jsonb)) s union all select jsonb_array_elements(coalesce(b, '[]'::jsonb))) all_sets
       order by s ->> 'itemId', (s ->> 'n')::int, coalesce((s ->> 'at')::bigint, 0) desc
    ) x
$$;

create or replace function public.live_get(p_client text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  r record;
begin
  if private.live_allowed(p_client) is null then
    raise exception 'Brak dostępu do tego treningu';
  end if;
  select l.data, l.updated_at into r from public.live_workouts l where l.client_id = p_client;
  -- stary, nieskończony trening (ponad 12 h) nie jest już „na żywo”
  if r.data is null or r.updated_at < now() - interval '12 hours' then
    return null;
  end if;
  return r.data;
end $$;

/**
 * Zapis stanu (serie, plan, tydzień). Nowy trening (inne logId, poprzedni zakończony albo przeterminowany) zastępuje stary;
 * ten sam trening – serie scalane z zapisanymi. Zwraca stan po scaleniu.
 */
create or replace function public.live_put(p_client text, p_data jsonb, p_by text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  t uuid := private.live_allowed(p_client);
  cur record;
  now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
  merged jsonb;
begin
  if t is null then
    raise exception 'Brak dostępu do tego treningu';
  end if;
  if p_by not in ('client', 'trainer') or coalesce(p_data ->> 'logId', '') = '' or jsonb_typeof(p_data -> 'sets') <> 'array' then
    raise exception 'Nieprawidłowe dane treningu';
  end if;
  select l.data, l.updated_at into cur from public.live_workouts l where l.client_id = p_client for update;
  if cur.data is null or cur.data ->> 'logId' is distinct from p_data ->> 'logId' then
    -- trwa inny trening tego klienta (zaczęty przez drugą stronę): nie nadpisujemy go, wywołujący do niego dołącza
    if cur.data is not null and cur.data -> 'finished' is null and cur.updated_at > now() - interval '12 hours' then
      return cur.data;
    end if;
    merged := jsonb_build_object(
      'logId', p_data ->> 'logId', 'clientId', p_client, 'programId', p_data ->> 'programId', 'trainingId', p_data ->> 'trainingId',
      'week', coalesce((p_data ->> 'week')::int, 1), 'startedAt', coalesce((p_data ->> 'startedAt')::bigint, now_ms),
      'startedBy', p_by, 'sets', private.live_merge('[]'::jsonb, p_data -> 'sets'), 'updatedAt', now_ms, 'updatedBy', p_by);
    insert into public.live_workouts (client_id, trainer_id, data, updated_at) values (p_client, t, merged, now())
    on conflict (client_id) do update set trainer_id = excluded.trainer_id, data = excluded.data, updated_at = now();
    return merged;
  end if;
  if cur.data -> 'finished' is not null then
    return cur.data;
  end if;
  merged := cur.data || jsonb_build_object(
    'trainingId', coalesce(p_data ->> 'trainingId', cur.data ->> 'trainingId'),
    'week', coalesce((p_data ->> 'week')::int, (cur.data ->> 'week')::int),
    'sets', private.live_merge(cur.data -> 'sets', p_data -> 'sets'),
    'updatedAt', now_ms, 'updatedBy', p_by)
    || case when p_by = 'trainer' then jsonb_build_object('trainerJoinedAt', coalesce(cur.data -> 'trainerJoinedAt', to_jsonb(now_ms))) else '{}'::jsonb end;
  update public.live_workouts set data = merged, updated_at = now() where client_id = p_client;
  return merged;
end $$;

/** Koniec treningu: kto zakończył, id treningu i czy został zapisany (saved = false: przerwany bez zapisu). */
create or replace function public.live_end(p_client text, p_log_id text, p_by text, p_saved boolean default true)
returns void language plpgsql security definer set search_path = public as $$
begin
  if private.live_allowed(p_client) is null then
    raise exception 'Brak dostępu do tego treningu';
  end if;
  update public.live_workouts
     set data = data || jsonb_build_object('finished', jsonb_build_object('by', p_by, 'at', (extract(epoch from now()) * 1000)::bigint, 'logId', p_log_id, 'saved', coalesce(p_saved, true))),
         updated_at = now()
   where client_id = p_client and data ->> 'logId' = p_log_id and data -> 'finished' is null;
end $$;

revoke all on function public.live_get(text) from public, anon;
revoke all on function public.live_put(text, jsonb, text) from public, anon;
revoke all on function public.live_end(text, text, text, boolean) from public, anon;
grant execute on function public.live_get(text) to authenticated;
grant execute on function public.live_put(text, jsonb, text) to authenticated;
grant execute on function public.live_end(text, text, text, boolean) to authenticated;


-- ===================== 20261128000028_cwiczenia_w_treningu.sql =====================
-- MOVEYOU · trening z ćwiczeniem spoza bazy trenera (np. aplikacja miała jeszcze plan sprzed przeniesienia klienta
-- do innego trenera): seria dostaje ćwiczenie z planu po pozycji (itemId). Uruchom po migracji 27. Można uruchamiać ponownie.

create or replace function private.fix_log_exercises()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  items jsonb;
begin
  if jsonb_typeof(new.data -> 'sets') <> 'array' then
    return new;
  end if;
  -- czy jest choć jedna seria z ćwiczeniem, którego trener nie ma
  if not exists (
    select 1 from jsonb_array_elements(new.data -> 'sets') st
     where not exists (select 1 from public.exercises e where e.id = st ->> 'exerciseId' and e.trainer_id = new.trainer_id)
  ) then
    return new;
  end if;
  select coalesce(jsonb_agg(i), '[]'::jsonb) into items
    from public.programs p, jsonb_array_elements(p.data -> 'trainings') t, jsonb_array_elements(t -> 'items') i
   where p.id = new.data ->> 'programId' and p.trainer_id = new.trainer_id;
  new.data := jsonb_set(new.data, '{sets}', (
    select coalesce(jsonb_agg(
             case
               when exists (select 1 from public.exercises e where e.id = st ->> 'exerciseId' and e.trainer_id = new.trainer_id) then st
               else st || coalesce((select jsonb_build_object('exerciseId', i ->> 'exerciseId') from jsonb_array_elements(items) i where i ->> 'id' = st ->> 'itemId' limit 1), '{}'::jsonb)
             end order by ord), '[]'::jsonb)
      from jsonb_array_elements(new.data -> 'sets') with ordinality as x (st, ord)));
  return new;
end $$;
drop trigger if exists fix_log_exercises on public.workout_logs;
create trigger fix_log_exercises before insert or update on public.workout_logs for each row execute function private.fix_log_exercises();

-- istniejące treningi z takimi seriami (przeliczenie przez wyzwalacz)
update public.workout_logs l set data = l.data
 where exists (
   select 1 from jsonb_array_elements(case when jsonb_typeof(l.data -> 'sets') = 'array' then l.data -> 'sets' else '[]'::jsonb end) st
    where not exists (select 1 from public.exercises e where e.id = st ->> 'exerciseId' and e.trainer_id = l.trainer_id));


-- ===================== 20261128000029_role_administratora.sql =====================
-- MOVEYOU · role w studiu: trener i administrator niezależnie. Uruchom po migracji 28. Można uruchamiać ponownie.
--
-- trainers.is_trainer: prowadzi własnych klientów (panel trenera). trainers.is_admin: zarządza studiem.
-- Administrator nie musi być trenerem. Studio ma zawsze co najmniej jednego administratora: administrator może
-- przekazać uprawnienia komuś innemu i dopiero wtedy odebrać je sobie albo usunąć się z listy.
-- Administrator widzi (tylko do odczytu) klientów, plany, treningi, sesje i pakiety wszystkich trenerów;
-- trener nadal widzi wyłącznie swoich podopiecznych.

alter table public.trainers add column if not exists is_trainer boolean not null default true;

-- trener = osoba z listy z rolą trenera
create or replace function public.is_trainer()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.trainers t where t.email = lower(coalesce(auth.jwt() ->> 'email', '')) and t.is_trainer)
$$;

drop function if exists public.list_trainers();
create or replace function public.list_trainers()
returns table (email text, name text, is_admin boolean, is_trainer boolean, created_at timestamptz, joined boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not private.is_admin() then
    raise exception 'Tylko administrator zarządza zespołem' using errcode = '42501';
  end if;
  return query
    select t.email, t.name, t.is_admin, t.is_trainer, t.created_at,
           exists (select 1 from auth.users u where lower(u.email) = t.email)
      from public.trainers t
     order by t.is_admin desc, t.created_at;
end
$$;

drop function if exists public.add_trainer(text, text);
create or replace function public.add_trainer(p_email text, p_name text, p_trainer boolean default true, p_admin boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare
  mail text := lower(trim(coalesce(p_email, '')));
begin
  if not private.is_admin() then
    raise exception 'Tylko administrator dodaje osoby' using errcode = '42501';
  end if;
  if mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Nieprawidłowy adres e-mail' using errcode = '22023';
  end if;
  if not coalesce(p_trainer, false) and not coalesce(p_admin, false) then
    raise exception 'Zaznacz rolę: trener albo administrator' using errcode = '22023';
  end if;
  insert into public.trainers (email, name, is_trainer, is_admin) values (mail, nullif(trim(coalesce(p_name, '')), ''), coalesce(p_trainer, true), coalesce(p_admin, false))
  on conflict (email) do update set name = coalesce(excluded.name, public.trainers.name), is_trainer = excluded.is_trainer, is_admin = public.trainers.is_admin or excluded.is_admin;
end
$$;

/** Zmiana ról osoby z listy. Ostatniemu administratorowi nie można odebrać uprawnień. */
create or replace function public.set_staff_roles(p_email text, p_trainer boolean, p_admin boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  mail text := lower(trim(coalesce(p_email, '')));
begin
  if not private.is_admin() then
    raise exception 'Tylko administrator zmienia role' using errcode = '42501';
  end if;
  if not exists (select 1 from public.trainers where email = mail) then
    raise exception 'Nie ma takiej osoby na liście' using errcode = '22023';
  end if;
  if not coalesce(p_trainer, false) and not coalesce(p_admin, false) then
    raise exception 'Osoba musi mieć rolę trenera albo administratora (albo usuń ją z listy)' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('moveyou-admins'));
  if not coalesce(p_admin, false) and not exists (select 1 from public.trainers where is_admin and email <> mail) then
    raise exception 'Studio musi mieć administratora. Najpierw nadaj uprawnienia administratora innej osobie.' using errcode = '42501';
  end if;
  update public.trainers set is_trainer = coalesce(p_trainer, false), is_admin = coalesce(p_admin, false) where email = mail;
end
$$;

-- Usunięcie z listy (także siebie). Dane trenera zostają; ostatniego administratora nie można usunąć.
create or replace function public.remove_trainer(p_email text)
returns void language plpgsql security definer set search_path = public as $$
declare
  mail text := lower(trim(coalesce(p_email, '')));
begin
  if not private.is_admin() then
    raise exception 'Tylko administrator usuwa osoby z listy' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtext('moveyou-admins'));
  if exists (select 1 from public.trainers t where t.email = mail and t.is_admin)
     and not exists (select 1 from public.trainers t where t.is_admin and t.email <> mail) then
    raise exception 'Studio musi mieć administratora. Najpierw nadaj uprawnienia administratora innej osobie.' using errcode = '42501';
  end if;
  delete from public.trainers where email = mail;
end
$$;

-- Widok studia: tylko osoby z rolą trenera (albo z danymi z przeszłości)
create or replace function public.studio_overview(p_from text, p_to text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not private.is_admin() then
    raise exception 'Widok studia jest tylko dla administratora' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'trainers', coalesce((
      select jsonb_agg(jsonb_build_object('id', u.id, 'name', coalesce(nullif(t.name, ''), t.email), 'email', t.email) order by t.name)
        from public.trainers t join auth.users u on lower(u.email) = t.email
       where t.is_trainer or exists (select 1 from public.sessions s where s.trainer_id = u.id and (s.data ->> 'start') >= p_from and (s.data ->> 'start') < p_to)
    ), '[]'::jsonb),
    'sessions', coalesce((
      select jsonb_agg(s.data || jsonb_build_object('trainerId', s.trainer_id, 'clientName', c.data ->> 'name') order by s.data ->> 'start')
        from public.sessions s
        left join public.clients c on c.id = s.client_id
       where (s.data ->> 'start') >= p_from and (s.data ->> 'start') < p_to
    ), '[]'::jsonb),
    'packages', coalesce((
      select jsonb_agg(p.data || jsonb_build_object('trainerId', p.trainer_id, 'clientName', c.data ->> 'name'))
        from public.packages p
        left join public.clients c on c.id = p.client_id
       where (p.data ->> 'purchasedAt') >= left(p_from, 10) and (p.data ->> 'purchasedAt') < left(p_to, 10)
    ), '[]'::jsonb)
  );
end $$;

/**
 * Klienci całego studia dla administratora (tylko odczyt): klienci z trenerem, planami, treningami, sesjami i pakietami.
 * p_client = null: lista klientów (bez szczegółów); p_client = id: szczegóły jednego klienta.
 */
create or replace function public.studio_clients(p_client text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  c record;
begin
  if not private.is_admin() then
    raise exception 'Widok studia jest tylko dla administratora' using errcode = '42501';
  end if;
  if p_client is null then
    return coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', cl.id, 'name', cl.data ->> 'name', 'status', coalesce(cl.data ->> 'status', 'active'), 'goal', cl.data ->> 'goal',
               'trainerId', cl.trainer_id, 'trainerName', coalesce(nullif(t.name, ''), u.email), 'appLinked', cl.user_id is not null,
               'logs', (select count(*) from public.workout_logs l where l.client_id = cl.id),
               'lastLog', (select max((l.data ->> 'startedAt')::bigint) from public.workout_logs l where l.client_id = cl.id),
               'nextSession', (select min(s.data ->> 'start') from public.sessions s
                                where (s.client_id = cl.id or coalesce(s.data -> 'partnerIds', '[]'::jsonb) ? cl.id)
                                  and s.data ->> 'status' in ('confirmed', 'requested') and (s.data ->> 'start')::timestamp >= now() at time zone 'Europe/Warsaw'))
             order by coalesce(nullif(t.name, ''), u.email), cl.data ->> 'name')
        from public.clients cl
        left join auth.users u on u.id = cl.trainer_id
        left join public.trainers t on t.email = lower(u.email)
    ), '[]'::jsonb);
  end if;
  select cl.* into c from public.clients cl where cl.id = p_client;
  if c.id is null then
    return null;
  end if;
  return jsonb_build_object(
    'client', c.data || jsonb_build_object('id', c.id, 'trainerId', c.trainer_id, 'appLinked', c.user_id is not null),
    'trainerName', (select coalesce(nullif(t.name, ''), u.email) from auth.users u left join public.trainers t on t.email = lower(u.email) where u.id = c.trainer_id),
    'programs', coalesce((select jsonb_agg(p.data || jsonb_build_object('id', p.id)) from public.programs p where p.client_id = c.id), '[]'::jsonb),
    'logs', coalesce((select jsonb_agg(l.data || jsonb_build_object('id', l.id) order by (l.data ->> 'startedAt')::bigint desc) from public.workout_logs l where l.client_id = c.id), '[]'::jsonb),
    'sessions', coalesce((select jsonb_agg(s.data || jsonb_build_object('id', s.id) order by s.data ->> 'start' desc)
                            from public.sessions s where s.client_id = c.id or coalesce(s.data -> 'partnerIds', '[]'::jsonb) ? c.id), '[]'::jsonb),
    'packages', coalesce((select jsonb_agg(p.data || jsonb_build_object('id', p.id)) from public.packages p
                            where p.client_id = c.id or coalesce(p.data -> 'partnerIds', '[]'::jsonb) ? c.id), '[]'::jsonb),
    -- nazwy ćwiczeń z bazy trenera tego klienta
    'exercises', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.data ->> 'name')) from public.exercises e where e.trainer_id = c.trainer_id), '[]'::jsonb)
  );
end $$;

revoke all on function public.list_trainers() from public;
revoke all on function public.add_trainer(text, text, boolean, boolean) from public, anon;
revoke all on function public.set_staff_roles(text, boolean, boolean) from public, anon;
revoke all on function public.remove_trainer(text) from public, anon;
revoke all on function public.studio_clients(text) from public, anon;
grant execute on function public.list_trainers() to authenticated;
grant execute on function public.add_trainer(text, text, boolean, boolean) to authenticated;
grant execute on function public.set_staff_roles(text, boolean, boolean) to authenticated;
grant execute on function public.remove_trainer(text) to authenticated;
grant execute on function public.studio_clients(text) to authenticated;


-- ===================== 20261128000030_ustawienia_studia.sql =====================
-- MOVEYOU · ustawienia studia (właściciel) i kalendarz studia z edycją. Uruchom po migracji 29. Można uruchamiać ponownie.
--
-- Ustalenia (matryca uprawnień, 27 listopada):
-- • cennik i płatności: domyślnie centralnie (studio), wybrany trener może mieć własne (ownPricing);
-- • zasady odwołań i rezerwacji oraz godziny otwarcia: wspólne dla studia; trener ustawia swoje godziny
--   pracy w ramach godzin studia;
-- • kalendarz studia: właściciel widzi i zmienia sesje wszystkich trenerów (trener dostaje powiadomienie).
--
-- studio_settings.data: { offers, payment, payMethods, noShowCounts, cancelHours, minNoticeHours, bookingDays,
--                         openHours: {"1":["07:00","21:00"], …}, ownPricing: [trainer uuid, …] }
-- Ustawienia trenera (trainer_settings) dostają pola studia automatycznie (wyzwalacz), więc rezerwacje, odwołania
-- i zakup pakietów w bazie i w aplikacji działają bez zmian.

create table if not exists public.studio_settings (
  id text primary key default 'studio' check (id = 'studio'),
  data jsonb not null default '{}'::jsonb check (octet_length(data::text) < 100000),
  updated_at timestamptz not null default now()
);
alter table public.studio_settings enable row level security;
drop policy if exists "odczyt" on public.studio_settings;
create policy "odczyt" on public.studio_settings for select to authenticated using (true);
drop policy if exists "wlasciciel" on public.studio_settings;
create policy "wlasciciel" on public.studio_settings for all to authenticated using (private.is_admin()) with check (private.is_admin());
revoke all on table public.studio_settings from anon;
grant select, insert, update on table public.studio_settings to authenticated;

/** Ustawienia trenera po nałożeniu ustawień studia. */
create or replace function private.studio_apply(p_trainer uuid, d jsonb)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s jsonb;
  k text;
  w jsonb;
  o jsonb;
  days jsonb := '{}'::jsonb;
  f text;
  t text;
begin
  select st.data into s from public.studio_settings st where st.id = 'studio';
  if s is null or s = '{}'::jsonb then
    return d;
  end if;
  -- zasady wspólne dla studia
  foreach k in array array['cancelHours', 'minNoticeHours', 'bookingDays', 'noShowCounts'] loop
    if s ? k then
      d := d || jsonb_build_object(k, s -> k);
    end if;
  end loop;
  -- cennik i płatności: studio, chyba że trener ma zgodę na własne
  if not coalesce(s -> 'ownPricing', '[]'::jsonb) ? p_trainer::text then
    foreach k in array array['offers', 'payment', 'payMethods'] loop
      if s ? k then
        d := d || jsonb_build_object(k, s -> k);
      end if;
    end loop;
  end if;
  -- godziny pracy w ramach godzin otwarcia studia
  if jsonb_typeof(s -> 'openHours') = 'object' and jsonb_typeof(d -> 'days') = 'object' then
    for k, w in select * from jsonb_each(d -> 'days') loop
      o := s -> 'openHours' -> k;
      if o is null or jsonb_typeof(w) <> 'array' then
        continue;
      end if;
      f := greatest(w ->> 0, o ->> 0);
      t := least(w ->> 1, o ->> 1);
      if f < t then
        days := days || jsonb_build_object(k, jsonb_build_array(f, t));
      end if;
    end loop;
    d := jsonb_set(d, '{days}', days);
  end if;
  return d;
end $$;
revoke all on function private.studio_apply(uuid, jsonb) from public;

create or replace function private.trainer_settings_studio()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.data := private.studio_apply(new.trainer_id, new.data);
  return new;
end $$;
drop trigger if exists studio_apply on public.trainer_settings;
create trigger studio_apply before insert or update on public.trainer_settings for each row execute function private.trainer_settings_studio();

-- zmiana ustawień studia: od razu u wszystkich trenerów
create or replace function private.studio_settings_changed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.trainer_settings set data = data, updated_at = now();
  return null;
end $$;
drop trigger if exists studio_changed on public.studio_settings;
create trigger studio_changed after insert or update on public.studio_settings for each statement execute function private.studio_settings_changed();

-- ---------- kalendarz studia: właściciel widzi i zmienia sesje wszystkich trenerów ----------
drop policy if exists "wlasciciel_sesje" on public.sessions;
create policy "wlasciciel_sesje" on public.sessions for all to authenticated using (private.is_admin()) with check (private.is_admin());

/** Trenerzy i ich klienci do formularza sesji właściciela (id, nazwy, pary z pakietów). */
create or replace function public.studio_people()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not private.is_admin() then
    raise exception 'Kalendarz studia jest tylko dla administratora' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'trainers', coalesce((
      select jsonb_agg(jsonb_build_object('id', u.id, 'name', coalesce(nullif(t.name, ''), t.email)) order by t.name)
        from public.trainers t join auth.users u on lower(u.email) = t.email where t.is_trainer
    ), '[]'::jsonb),
    'clients', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.data ->> 'name', 'trainerId', c.trainer_id) order by c.data ->> 'name')
        from public.clients c where coalesce(c.data ->> 'status', 'active') <> 'archived'
    ), '[]'::jsonb)
  );
end $$;
revoke all on function public.studio_people() from public, anon;
grant execute on function public.studio_people() to authenticated;

-- powiadomienie dla trenera, gdy jego sesję zmienia ktoś inny (właściciel studia)
create or replace function private.on_session_by_owner()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  n jsonb := new.data;
  o jsonb := case when tg_op = 'UPDATE' then old.data else '{}'::jsonb end;
  who text := coalesce(private.client_name(new.client_id), 'blokada');
begin
  if auth.uid() is null or auth.uid() = new.trainer_id or not private.is_admin()
     or (n ->> 'start')::timestamp < (now() at time zone 'Europe/Warsaw') - interval '2 hours' then
    return null;
  end if;
  if tg_op = 'INSERT' then
    perform private.notify(new.trainer_id, 'Nowa sesja od właściciela studia', who || ': ' || private.fmt_pl(n ->> 'start'), '/panel/#kalendarz', 'own-' || new.id);
  elsif o ->> 'status' is distinct from n ->> 'status' and n ->> 'status' = 'cancelled' then
    perform private.notify(new.trainer_id, 'Właściciel odwołał sesję', who || ': ' || private.fmt_pl(n ->> 'start'), '/panel/#kalendarz', 'own-' || new.id);
  elsif o ->> 'start' is distinct from n ->> 'start' then
    perform private.notify(new.trainer_id, 'Właściciel przeniósł sesję', who || ': ' || private.fmt_pl(o ->> 'start') || ' → ' || private.fmt_pl(n ->> 'start'), '/panel/#kalendarz', 'own-' || new.id);
  end if;
  return null;
exception when others then
  raise warning 'powiadomienie trenera (sesja %): %', new.id, sqlerrm;
  return null;
end $$;
drop trigger if exists zz_owner_push on public.sessions;
create trigger zz_owner_push after insert or update on public.sessions for each row execute function private.on_session_by_owner();


-- ===================== 20261128000031_baza_cwiczen_studia.sql =====================
-- MOVEYOU · wspólna baza ćwiczeń studia + własne ćwiczenia trenera. Uruchom po migracji 30. Można uruchamiać ponownie.
--
-- Ustalenie (matryca uprawnień, 27 listopada): baza ćwiczeń studia (zarządza właściciel) widoczna dla wszystkich
-- trenerów i ich podopiecznych; trener może dodawać własne ćwiczenia.
-- exercises.studio = true: ćwiczenie z bazy studia (trainer_id = kto je dodał; nie ma znaczenia dla dostępu).
-- studio_build_exercise_base(p_seed): właściciel tworzy bazę studia (ćwiczenia startowe MOVEYOU, istniejące wiersze
-- o tych identyfikatorach przejmuje) i łączy duplikaty: ćwiczenie trenera o tej samej nazwie co ćwiczenie studia
-- zostaje zastąpione w jego planach i treningach, a kopia usunięta (stan sprzed zmiany: private.exercise_merge_backup).

alter table public.exercises add column if not exists studio boolean not null default false;
create index if not exists exercises_studio_idx on public.exercises (studio) where studio;

-- dostęp: własne ćwiczenia trenera; baza studia do odczytu dla trenerów, właściciela i podopiecznych; zmiany – właściciel
drop policy if exists "trener_wlasne" on public.exercises;
create policy "trener_wlasne" on public.exercises for all to authenticated
  using (trainer_id = auth.uid() and public.is_trainer() and not studio)
  with check (trainer_id = auth.uid() and public.is_trainer() and not studio);
drop policy if exists "baza_studia_odczyt" on public.exercises;
create policy "baza_studia_odczyt" on public.exercises for select to authenticated
  using (studio and (public.is_trainer() or private.is_admin() or exists (select 1 from private.my_client_ids())));
drop policy if exists "baza_studia_wlasciciel" on public.exercises;
create policy "baza_studia_wlasciciel" on public.exercises for all to authenticated
  using (studio and private.is_admin()) with check (studio and private.is_admin());

-- ćwiczenia w treningu: ćwiczenie studia też jest „znane” (migracja 28)
create or replace function private.fix_log_exercises()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  items jsonb;
begin
  if jsonb_typeof(new.data -> 'sets') <> 'array' then
    return new;
  end if;
  if not exists (
    select 1 from jsonb_array_elements(new.data -> 'sets') st
     where not exists (select 1 from public.exercises e where e.id = st ->> 'exerciseId' and (e.trainer_id = new.trainer_id or e.studio))
  ) then
    return new;
  end if;
  select coalesce(jsonb_agg(i), '[]'::jsonb) into items
    from public.programs p, jsonb_array_elements(p.data -> 'trainings') t, jsonb_array_elements(t -> 'items') i
   where p.id = new.data ->> 'programId' and p.trainer_id = new.trainer_id;
  new.data := jsonb_set(new.data, '{sets}', (
    select coalesce(jsonb_agg(
             case
               when exists (select 1 from public.exercises e where e.id = st ->> 'exerciseId' and (e.trainer_id = new.trainer_id or e.studio)) then st
               else st || coalesce((select jsonb_build_object('exerciseId', i ->> 'exerciseId') from jsonb_array_elements(items) i where i ->> 'id' = st ->> 'itemId' limit 1), '{}'::jsonb)
             end order by ord), '[]'::jsonb)
      from jsonb_array_elements(new.data -> 'sets') with ordinality as x (st, ord)));
  return new;
end $$;

-- kopia zapasowa łączenia (tylko administrator bazy, poza API)
create table if not exists private.exercise_merge_backup (
  id bigserial primary key,
  at timestamptz not null default now(),
  kind text not null,
  row_id text not null,
  trainer_id uuid,
  data jsonb not null
);

/** Budowa bazy studia i łączenie duplikatów (wywołuje właściciel albo administrator bazy). */
create or replace function private.build_studio_base(p_seed jsonb, p_owner uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  x record;
  s_id text;
  merged int := 0;
  touched int := 0;
  n int;
begin
  -- 1. ćwiczenia startowe jako baza studia (istniejący wiersz o tym id zostaje przejęty, bez zmiany treści)
  insert into public.exercises (id, trainer_id, client_id, data, studio)
  select e ->> 'id', p_owner, null, e, true from jsonb_array_elements(coalesce(p_seed, '[]'::jsonb)) e
  on conflict (id) do update set studio = true;
  -- 2. duplikaty u trenerów: ta sama nazwa co ćwiczenie studia
  for x in
    select e.id, e.trainer_id, e.data,
           (select s.id from public.exercises s where s.studio and lower(btrim(s.data ->> 'name')) = lower(btrim(e.data ->> 'name')) order by s.id limit 1) as studio_id
      from public.exercises e
     where not e.studio
  loop
    s_id := x.studio_id;
    if s_id is null then
      continue;
    end if;
    insert into private.exercise_merge_backup (kind, row_id, trainer_id, data) values ('exercise', x.id, x.trainer_id, x.data);
    -- plany i treningi tego trenera: identyfikator kopii → identyfikator studia
    insert into private.exercise_merge_backup (kind, row_id, trainer_id, data)
      select 'program', p.id, p.trainer_id, p.data from public.programs p
       where p.trainer_id = x.trainer_id and p.data::text like '%"exerciseId": "' || x.id || '"%';
    update public.programs p set data = replace(p.data::text, '"exerciseId": "' || x.id || '"', '"exerciseId": "' || s_id || '"')::jsonb, updated_at = now()
     where p.trainer_id = x.trainer_id and p.data::text like '%"exerciseId": "' || x.id || '"%';
    get diagnostics n = row_count;
    touched := touched + n;
    insert into private.exercise_merge_backup (kind, row_id, trainer_id, data)
      select 'log', l.id, l.trainer_id, l.data from public.workout_logs l
       where l.trainer_id = x.trainer_id and l.data::text like '%"exerciseId": "' || x.id || '"%';
    update public.workout_logs l set data = replace(l.data::text, '"exerciseId": "' || x.id || '"', '"exerciseId": "' || s_id || '"')::jsonb, updated_at = now()
     where l.trainer_id = x.trainer_id and l.data::text like '%"exerciseId": "' || x.id || '"%';
    get diagnostics n = row_count;
    touched := touched + n;
    delete from public.exercises where id = x.id;
    merged := merged + 1;
  end loop;
  return jsonb_build_object('studio', (select count(*) from public.exercises where studio), 'merged', merged, 'updated', touched);
end $$;
revoke all on function private.build_studio_base(jsonb, uuid) from public;

create or replace function public.studio_build_exercise_base(p_seed jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not private.is_admin() then
    raise exception 'Bazę ćwiczeń studia tworzy właściciel studia' using errcode = '42501';
  end if;
  return private.build_studio_base(p_seed, auth.uid());
end $$;
revoke all on function public.studio_build_exercise_base(jsonb) from public, anon;
grant execute on function public.studio_build_exercise_base(jsonb) to authenticated;

-- podgląd klienta w „Klienci studia”: nazwy ćwiczeń także z bazy studia
create or replace function public.studio_clients(p_client text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  c record;
begin
  if not private.is_admin() then
    raise exception 'Widok studia jest tylko dla administratora' using errcode = '42501';
  end if;
  if p_client is null then
    return coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', cl.id, 'name', cl.data ->> 'name', 'status', coalesce(cl.data ->> 'status', 'active'), 'goal', cl.data ->> 'goal',
               'trainerId', cl.trainer_id, 'trainerName', coalesce(nullif(t.name, ''), u.email), 'appLinked', cl.user_id is not null,
               'logs', (select count(*) from public.workout_logs l where l.client_id = cl.id),
               'lastLog', (select max((l.data ->> 'startedAt')::bigint) from public.workout_logs l where l.client_id = cl.id),
               'nextSession', (select min(s.data ->> 'start') from public.sessions s
                                where (s.client_id = cl.id or coalesce(s.data -> 'partnerIds', '[]'::jsonb) ? cl.id)
                                  and s.data ->> 'status' in ('confirmed', 'requested') and (s.data ->> 'start')::timestamp >= now() at time zone 'Europe/Warsaw'))
             order by coalesce(nullif(t.name, ''), u.email), cl.data ->> 'name')
        from public.clients cl
        left join auth.users u on u.id = cl.trainer_id
        left join public.trainers t on t.email = lower(u.email)
    ), '[]'::jsonb);
  end if;
  select cl.* into c from public.clients cl where cl.id = p_client;
  if c.id is null then
    return null;
  end if;
  return jsonb_build_object(
    'client', c.data || jsonb_build_object('id', c.id, 'trainerId', c.trainer_id, 'appLinked', c.user_id is not null),
    'trainerName', (select coalesce(nullif(t.name, ''), u.email) from auth.users u left join public.trainers t on t.email = lower(u.email) where u.id = c.trainer_id),
    'programs', coalesce((select jsonb_agg(p.data || jsonb_build_object('id', p.id)) from public.programs p where p.client_id = c.id), '[]'::jsonb),
    'logs', coalesce((select jsonb_agg(l.data || jsonb_build_object('id', l.id) order by (l.data ->> 'startedAt')::bigint desc) from public.workout_logs l where l.client_id = c.id), '[]'::jsonb),
    'sessions', coalesce((select jsonb_agg(s.data || jsonb_build_object('id', s.id) order by s.data ->> 'start' desc)
                            from public.sessions s where s.client_id = c.id or coalesce(s.data -> 'partnerIds', '[]'::jsonb) ? c.id), '[]'::jsonb),
    'packages', coalesce((select jsonb_agg(p.data || jsonb_build_object('id', p.id)) from public.packages p
                            where p.client_id = c.id or coalesce(p.data -> 'partnerIds', '[]'::jsonb) ? c.id), '[]'::jsonb),
    'exercises', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.data ->> 'name')) from public.exercises e where e.trainer_id = c.trainer_id or e.studio), '[]'::jsonb)
  );
end $$;


-- ===================== 20261128000032_organizacja.sql =====================
-- MOVEYOU · jedna nawigacja dla trenera i studia. Uruchom po migracji 31. Można uruchamiać ponownie.
--
-- • admin_create_clients: administrator dodaje podopiecznych przypisanych do wybranego trenera (np. gdy sam nie jest
--   trenerem albo przyjmuje klienta dla innego trenera). Tylko dane podstawowe; plan i pakiet ustala trener.
-- • studio_clients: lista klientów całego studia z aktywnym planem (kolumna „Plan” we wspólnej liście „Klienci”).

create or replace function public.admin_create_clients(p_trainer uuid, p_clients jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare
  c jsonb;
  n int := 0;
  cid text;
begin
  if not private.is_admin() then
    raise exception 'Tylko administrator przypisuje podopiecznych innym trenerom' using errcode = '42501';
  end if;
  if not exists (select 1 from public.trainers t join auth.users u on lower(u.email) = t.email where u.id = p_trainer and t.is_trainer) then
    raise exception 'Wybrana osoba nie jest trenerem' using errcode = '22023';
  end if;
  if jsonb_typeof(p_clients) <> 'array' or jsonb_array_length(p_clients) > 200 then
    raise exception 'Nieprawidłowa lista podopiecznych' using errcode = '22023';
  end if;
  for c in select * from jsonb_array_elements(p_clients) loop
    cid := coalesce(nullif(c ->> 'id', ''), gen_random_uuid()::text);
    if btrim(coalesce(c ->> 'name', '')) = '' then
      continue;
    end if;
    insert into public.clients (id, trainer_id, client_id, data)
    values (cid, p_trainer, cid, jsonb_build_object(
      'id', cid, 'name', left(btrim(c ->> 'name'), 120), 'email', lower(btrim(coalesce(c ->> 'email', ''))), 'phone', left(btrim(coalesce(c ->> 'phone', '')), 40),
      'goal', left(coalesce(c ->> 'goal', ''), 300), 'injuries', left(coalesce(c ->> 'injuries', ''), 1000), 'notes', left(coalesce(c ->> 'notes', ''), 2000),
      'status', 'active', 'createdAt', (extract(epoch from now()) * 1000)::bigint));
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public.admin_create_clients(uuid, jsonb) from public, anon;
grant execute on function public.admin_create_clients(uuid, jsonb) to authenticated;

create or replace function public.studio_clients(p_client text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  c record;
begin
  if not private.is_admin() then
    raise exception 'Widok studia jest tylko dla administratora' using errcode = '42501';
  end if;
  if p_client is null then
    return coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', cl.id, 'name', cl.data ->> 'name', 'status', coalesce(cl.data ->> 'status', 'active'), 'goal', cl.data ->> 'goal',
               'trainerId', cl.trainer_id, 'trainerName', coalesce(nullif(t.name, ''), u.email), 'appLinked', cl.user_id is not null,
               'logs', (select count(*) from public.workout_logs l where l.client_id = cl.id),
               'lastLog', (select max((l.data ->> 'startedAt')::bigint) from public.workout_logs l where l.client_id = cl.id),
               'toReview', (select count(*) from public.workout_logs l where l.client_id = cl.id and not coalesce((l.data ->> 'reviewed')::boolean, false) and l.data ->> 'endedAt' is not null),
               'plan', (select jsonb_build_object('name', p.data ->> 'name', 'startDate', p.data ->> 'startDate', 'weeks', (p.data ->> 'weeks')::int)
                          from public.programs p where p.client_id = cl.id and p.data ->> 'kind' = 'client'
                         order by p.data ->> 'startDate' desc nulls last limit 1),
               'nextSession', (select min(s.data ->> 'start') from public.sessions s
                                where (s.client_id = cl.id or coalesce(s.data -> 'partnerIds', '[]'::jsonb) ? cl.id)
                                  and s.data ->> 'status' in ('confirmed', 'requested') and (s.data ->> 'start')::timestamp >= now() at time zone 'Europe/Warsaw'))
             order by coalesce(nullif(t.name, ''), u.email), cl.data ->> 'name')
        from public.clients cl
        left join auth.users u on u.id = cl.trainer_id
        left join public.trainers t on t.email = lower(u.email)
    ), '[]'::jsonb);
  end if;
  select cl.* into c from public.clients cl where cl.id = p_client;
  if c.id is null then
    return null;
  end if;
  return jsonb_build_object(
    'client', c.data || jsonb_build_object('id', c.id, 'trainerId', c.trainer_id, 'appLinked', c.user_id is not null),
    'trainerName', (select coalesce(nullif(t.name, ''), u.email) from auth.users u left join public.trainers t on t.email = lower(u.email) where u.id = c.trainer_id),
    'programs', coalesce((select jsonb_agg(p.data || jsonb_build_object('id', p.id)) from public.programs p where p.client_id = c.id), '[]'::jsonb),
    'logs', coalesce((select jsonb_agg(l.data || jsonb_build_object('id', l.id) order by (l.data ->> 'startedAt')::bigint desc) from public.workout_logs l where l.client_id = c.id), '[]'::jsonb),
    'sessions', coalesce((select jsonb_agg(s.data || jsonb_build_object('id', s.id) order by s.data ->> 'start' desc)
                            from public.sessions s where s.client_id = c.id or coalesce(s.data -> 'partnerIds', '[]'::jsonb) ? c.id), '[]'::jsonb),
    'packages', coalesce((select jsonb_agg(p.data || jsonb_build_object('id', p.id)) from public.packages p
                            where p.client_id = c.id or coalesce(p.data -> 'partnerIds', '[]'::jsonb) ? c.id), '[]'::jsonb),
    'exercises', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.data ->> 'name')) from public.exercises e where e.trainer_id = c.trainer_id or e.studio), '[]'::jsonb)
  );
end $$;


-- ===================== 20261128000033_edycja_zespolu.sql =====================
-- MOVEYOU · edycja osoby z zespołu (dane kontaktowe) i wylogowanie ze wszystkich urządzeń. Uruchom po migracji 32.
-- Można uruchamiać ponownie.
--
-- • trainers.phone: telefon kontaktowy.
-- • update_staff_member: administrator zmienia imię i nazwisko, telefon i e-mail. E-mail to też adres logowania:
--   konto (auth.users) dostaje nowy adres, więc klienci, plany i treningi zostają przy tej osobie.
-- • staff_sign_out: wylogowanie osoby ze wszystkich urządzeń (sesje i tokeny odświeżania) i odłączenie powiadomień
--   push z jej urządzeń. Dane zostają; przy następnym wejściu osoba loguje się od nowa. Bieżący token wygasa sam
--   (najpóźniej po godzinie).

alter table public.trainers add column if not exists phone text;

drop function if exists public.list_trainers();
create or replace function public.list_trainers()
returns table (email text, name text, phone text, is_admin boolean, is_trainer boolean, created_at timestamptz, joined boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not private.is_admin() then
    raise exception 'Tylko administrator zarządza zespołem' using errcode = '42501';
  end if;
  return query
    select t.email, t.name, t.phone, t.is_admin, t.is_trainer, t.created_at,
           exists (select 1 from auth.users u where lower(u.email) = t.email)
      from public.trainers t
     order by t.is_admin desc, t.created_at;
end
$$;
revoke all on function public.list_trainers() from public;
grant execute on function public.list_trainers() to authenticated;

create or replace function public.update_staff_member(p_email text, p_new_email text, p_name text, p_phone text)
returns void language plpgsql security definer set search_path = public as $$
declare
  old_mail text := lower(btrim(coalesce(p_email, '')));
  new_mail text := lower(btrim(coalesce(p_new_email, '')));
  uid uuid;
begin
  if not private.is_admin() then
    raise exception 'Tylko administrator zmienia dane zespołu' using errcode = '42501';
  end if;
  if not exists (select 1 from public.trainers where email = old_mail) then
    raise exception 'Nie ma takiej osoby w zespole' using errcode = '22023';
  end if;
  if new_mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Nieprawidłowy adres e-mail' using errcode = '22023';
  end if;
  if new_mail <> old_mail then
    if exists (select 1 from public.trainers where email = new_mail) then
      raise exception 'Ten adres ma już inna osoba z zespołu' using errcode = '22023';
    end if;
    if exists (select 1 from auth.users where lower(email) = new_mail) then
      raise exception 'Z tego adresu korzysta już inne konto (np. podopieczny). Wybierz inny adres.' using errcode = '22023';
    end if;
    select id into uid from auth.users where lower(email) = old_mail;
    -- konto tej osoby dostaje nowy adres logowania (dane zostają przy tym samym koncie)
    if uid is not null then
      update auth.users set email = new_mail where id = uid;
      if to_regclass('auth.identities') is not null then
        execute 'update auth.identities set identity_data = jsonb_set(identity_data, ''{email}'', to_jsonb($1::text)) where user_id = $2 and provider = ''email'''
          using new_mail, uid;
      end if;
    end if;
    update public.trainers set email = new_mail where email = old_mail;
  end if;
  update public.trainers
     set name = nullif(left(btrim(coalesce(p_name, '')), 120), ''),
         phone = nullif(left(btrim(coalesce(p_phone, '')), 40), '')
   where email = new_mail;
end $$;

create or replace function public.staff_sign_out(p_email text)
returns void language plpgsql security definer set search_path = public as $$
declare
  uid uuid;
begin
  if not private.is_admin() then
    raise exception 'Tylko administrator wylogowuje osoby z zespołu' using errcode = '42501';
  end if;
  if not exists (select 1 from public.trainers where email = lower(btrim(coalesce(p_email, '')))) then
    raise exception 'Nie ma takiej osoby w zespole' using errcode = '22023';
  end if;
  select id into uid from auth.users where lower(email) = lower(btrim(p_email));
  if uid is null then
    return; -- jeszcze się nie logowała
  end if;
  if to_regclass('auth.sessions') is not null then
    execute 'delete from auth.sessions where user_id = $1' using uid;
  end if;
  if to_regclass('auth.refresh_tokens') is not null then
    execute 'delete from auth.refresh_tokens where user_id = $1::text' using uid;
  end if;
  delete from public.push_subscriptions where user_id = uid;
end $$;

revoke all on function public.update_staff_member(text, text, text, text) from public, anon;
revoke all on function public.staff_sign_out(text) from public, anon;
grant execute on function public.update_staff_member(text, text, text, text) to authenticated;
grant execute on function public.staff_sign_out(text) to authenticated;


-- ===================== 20261129000034_statystyki_klientow_studia.sql =====================
-- MOVEYOU · dane do listy klientów studia (administrator). Uruchom po migracji 33. Można uruchamiać ponownie.
--
-- studio_client_stats: plany, treningi (bez serii), pakiety i sesje klientów WSZYSTKICH trenerów – tyle, ile potrzeba,
-- żeby lista „Klienci” administratora liczyła wykonanie planu i saldo pakietu tymi samymi funkcjami co u trenera
-- (src/shared/domain: compliance, packageUsage). Tylko do odczytu, tylko administrator.

create or replace function public.studio_client_stats()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not private.is_admin() then
    raise exception 'Tylko administrator widzi dane całego studia' using errcode = '42501';
  end if;
  return jsonb_build_object(
    -- plany: bez treści treningów (wystarczy ich liczba do „wykonania”)
    'programs', coalesce((select jsonb_agg((p.data - 'trainings') || jsonb_build_object(
                    'id', p.id,
                    'trainings', coalesce((select jsonb_agg(jsonb_build_object('id', t ->> 'id', 'items', '[]'::jsonb))
                                             from jsonb_array_elements(case when jsonb_typeof(p.data -> 'trainings') = 'array' then p.data -> 'trainings' else '[]'::jsonb end) t), '[]'::jsonb)))
                  from public.programs p where p.client_id is not null), '[]'::jsonb),
    -- treningi: bez serii
    'logs', coalesce((select jsonb_agg((l.data - 'sets') || jsonb_build_object('id', l.id, 'sets', '[]'::jsonb))
              from public.workout_logs l), '[]'::jsonb),
    'packages', coalesce((select jsonb_agg(p.data || jsonb_build_object('id', p.id, 'trainerId', p.trainer_id)) from public.packages p), '[]'::jsonb),
    'sessions', coalesce((select jsonb_agg(s.data || jsonb_build_object('id', s.id, 'trainerId', s.trainer_id)) from public.sessions s where s.client_id is not null), '[]'::jsonb),
    -- czy nieobecność schodzi z pakietu (ustawienie trenera; domyślnie tak)
    'noShowCounts', coalesce((select jsonb_object_agg(ts.trainer_id, coalesce((ts.data ->> 'noShowCounts')::boolean, true))
                     from public.trainer_settings ts where ts.id = 'availability'), '{}'::jsonb)
  );
end $$;

revoke all on function public.studio_client_stats() from public, anon;
grant execute on function public.studio_client_stats() to authenticated;


-- ===================== 20261129000035_administrator_usuwa_klienta.sql =====================
-- MOVEYOU · administrator archiwizuje i usuwa klienta dowolnego trenera. Uruchom po migracji 34. Można uruchamiać ponownie.
--
-- • admin_set_client_status: aktywny / pauza / archiwum (jak „Przenieś do archiwum” u trenera).
-- • admin_delete_client: usuwa klienta na stałe (RODO) – tylko z archiwum, tak jak u trenera. Plany, treningi, sesje,
--   pakiety, stałe terminy, lista oczekujących, wywiad i trening na żywo usuwa baza (on delete cascade). Wcześniej
--   klient znika z par u innych klientów (partnerIds, absentIds, lateCancelIds), żeby wspólne pakiety i sesje zostały.

create or replace function public.admin_set_client_status(p_client text, p_status text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not private.is_admin() then
    raise exception 'Tylko administrator zmienia status klientów studia' using errcode = '42501';
  end if;
  if p_status not in ('active', 'paused', 'archived') then
    raise exception 'Nieznany status klienta' using errcode = '22023';
  end if;
  update public.clients set data = jsonb_set(data, '{status}', to_jsonb(p_status)) where id = p_client;
  if not found then
    raise exception 'Nie ma takiego klienta' using errcode = '22023';
  end if;
end $$;

-- usuwa identyfikator osoby z listy w jsonb (np. partnerIds)
create or replace function private.without_person(d jsonb, k text, p text)
returns jsonb language sql immutable as $$
  select case when jsonb_typeof(d -> k) = 'array'
              then jsonb_set(d, array[k], coalesce((select jsonb_agg(x) from jsonb_array_elements(d -> k) x where x #>> '{}' <> p), '[]'::jsonb))
              else d end
$$;

create or replace function public.admin_delete_client(p_client text)
returns void language plpgsql security definer set search_path = public as $$
declare
  st text;
begin
  if not private.is_admin() then
    raise exception 'Tylko administrator usuwa klientów studia' using errcode = '42501';
  end if;
  select coalesce(data ->> 'status', 'active') into st from public.clients where id = p_client;
  if st is null then
    raise exception 'Nie ma takiego klienta' using errcode = '22023';
  end if;
  if st <> 'archived' then
    raise exception 'Najpierw przenieś klienta do archiwum' using errcode = '22023';
  end if;
  -- para u innych klientów: zostaje bez tej osoby
  update public.packages set data = private.without_person(data, 'partnerIds', p_client)
   where client_id <> p_client and coalesce(data -> 'partnerIds', '[]'::jsonb) ? p_client;
  update public.sessions set data = private.without_person(private.without_person(private.without_person(data, 'partnerIds', p_client), 'absentIds', p_client), 'lateCancelIds', p_client)
   where client_id is distinct from p_client
     and (coalesce(data -> 'partnerIds', '[]'::jsonb) ? p_client or coalesce(data -> 'absentIds', '[]'::jsonb) ? p_client or coalesce(data -> 'lateCancelIds', '[]'::jsonb) ? p_client);
  update public.session_series set data = private.without_person(data, 'partnerIds', p_client)
   where client_id <> p_client and coalesce(data -> 'partnerIds', '[]'::jsonb) ? p_client;
  delete from public.clients where id = p_client;
end $$;

revoke all on function public.admin_set_client_status(text, text) from public, anon;
revoke all on function public.admin_delete_client(text) from public, anon;
revoke all on function private.without_person(jsonb, text, text) from public;
grant execute on function public.admin_set_client_status(text, text) to authenticated;
grant execute on function public.admin_delete_client(text) to authenticated;


-- ===================== 20261129000036_dane_do_faktury.sql =====================
-- MOVEYOU · dane do faktury zapisane na koncie podopiecznego. Uruchom po migracji 35. Można uruchamiać ponownie.
--
-- billing_profiles: jeden wiersz na konto (auth.uid()); podopieczny widzi i zmienia tylko swoje dane. Aplikacja
-- wypełnia nimi formularz faktury przy zakupie pakietu na każdym urządzeniu. Trener widzi dane przy zamówieniu
-- (packages.data.purchase.invoice), tak jak dotąd – ta tabela służy tylko wygodzie klienta.

create table if not exists public.billing_profiles (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and octet_length(data::text) < 4000),
  updated_at timestamptz not null default now()
);
alter table public.billing_profiles enable row level security;

drop policy if exists "wlasne_dane" on public.billing_profiles;
create policy "wlasne_dane" on public.billing_profiles for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on table public.billing_profiles from anon;
grant select, insert, update, delete on table public.billing_profiles to authenticated;


-- ===================== 20261129000037_przypomnienia_2_dni.sql =====================
-- MOVEYOU · przypomnienia o treningu 2 dni i dzień przed (także o terminie, który czeka na potwierdzenie).
-- Uruchom po migracji 36. Można uruchamiać ponownie.
--
-- queue_session_reminders (pg_cron raz dziennie wieczorem, harmonogram z migracji 19 bez zmian):
-- • podopieczny (i druga osoba z pary, poza tą, która nie przyjdzie): „Pojutrze trening” (2 dni przed) i „Jutro trening”
--   (dzień przed) dla sesji potwierdzonych i próśb o termin; przy prośbie – informacja, że czeka na potwierdzenie trenera;
-- • trener: dzień przed – prośba o termin na jutro, której jeszcze nie potwierdził.
-- Znacznik zawiera godzinę sesji, więc po przesunięciu terminu przypomnienie przyjdzie ponownie (z nową godziną).

create or replace function public.queue_session_reminders()
returns int language plpgsql security definer set search_path = public as $$
declare
  s record;
  u uuid;
  d int;
  cnt int := 0;
  today date := (now() at time zone 'Europe/Warsaw')::date;
  v_tag text;
  v_title text;
  v_body text;
begin
  foreach d in array array[2, 1] loop
    for s in
      select x.id, x.client_id, x.trainer_id, x.data from public.sessions x
       where x.data ->> 'status' in ('confirmed', 'requested')
         and (x.data ->> 'start')::date = today + d
         and x.client_id is not null
    loop
      v_tag := 'remind' || d || '-' || s.id || '-' || (s.data ->> 'start');
      v_title := case when d = 1 then 'Jutro trening' else 'Pojutrze trening' end;
      v_body := case
        when s.data ->> 'status' = 'requested'
          then 'Prośba o termin ' || private.fmt_pl(s.data ->> 'start') || ' czeka jeszcze na potwierdzenie trenera – dostaniesz powiadomienie, gdy ją przyjmie.'
        else 'Sesja z trenerem: ' || private.fmt_pl(s.data ->> 'start') || ' (potwierdzona). Nie możesz? Odwołaj w aplikacji.'
      end;
      for u in select private.people_users(s.client_id, s.data) loop
        -- „remind-” to znacznik z migracji 19 (dzień przed) – bez dubli w dniu wdrożenia
        if not exists (select 1 from public.notifications nt where nt.user_id = u and (nt.tag = v_tag or (d = 1 and nt.tag = 'remind-' || s.id))) then
          insert into public.notifications (user_id, title, body, url, tag) values (u, v_title, v_body, '/', v_tag);
          cnt := cnt + 1;
        end if;
      end loop;
      -- trener: niepotwierdzona prośba na jutro
      if d = 1 and s.data ->> 'status' = 'requested'
         and not exists (select 1 from public.notifications nt where nt.user_id = s.trainer_id and nt.tag = 'remindT-' || s.id || '-' || (s.data ->> 'start')) then
        insert into public.notifications (user_id, title, body, url, tag)
        values (s.trainer_id, 'Prośba na jutro czeka', private.client_name(s.client_id) || ': ' || private.fmt_pl(s.data ->> 'start') || ' – potwierdź albo odrzuć.',
                '/panel/#kalendarz', 'remindT-' || s.id || '-' || (s.data ->> 'start'));
        cnt := cnt + 1;
      end if;
    end loop;
  end loop;
  -- porządek: wysłane powiadomienia starsze niż 60 dni
  delete from public.notifications where sent_at is not null and created_at < now() - interval '60 days';
  return cnt;
end $$;
revoke all on function public.queue_session_reminders() from public, anon, authenticated;


-- ===================== 20261129000038_push_koniec_przerwy.sql =====================
-- MOVEYOU · powiadomienie o końcu przerwy wysyłane przez serwer (push). Uruchom po migracji 37. Można uruchamiać ponownie.
--
-- iPhone (aplikacja z ekranu początkowego) usypia stronę w tle, więc odliczanie przerwy nie może samo pokazać
-- powiadomienia. Aplikacja zamawia je więc na serwerze: wpis w kolejce `notifications` z `send_after` (koniec przerwy),
-- a pg_cron co 10 sekund budzi funkcję push-send, gdy coś jest już do wysłania. Po powrocie do aplikacji, pominięciu
-- albo przedłużeniu przerwy aplikacja odwołuje albo przesuwa zamówione powiadomienie.

alter table public.notifications add column if not exists send_after timestamptz;
create index if not exists notifications_due on public.notifications (send_after) where sent_at is null and send_after is not null;

-- partia do wysłania: tylko wpisy, których czas już minął
create or replace function public.claim_notifications(p_limit int)
returns setof public.notifications language sql security definer set search_path = public as $$
  update public.notifications n set sent_at = now()
   where n.id in (select id from public.notifications
                   where sent_at is null and (send_after is null or send_after <= now())
                   order by id limit greatest(1, least(p_limit, 500)) for update skip locked)
  returning n.*
$$;
revoke all on function public.claim_notifications(int) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.claim_notifications(int) to service_role;
  end if;
end $$;

-- zamówienie powiadomienia o końcu przerwy (zastępuje poprzednie niewysłane); tylko gdy konto ma subskrypcję push
create or replace function public.schedule_rest_push(p_seconds int, p_body text)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Zaloguj się' using errcode = '42501';
  end if;
  delete from public.notifications where user_id = uid and tag = 'rest' and sent_at is null;
  if p_seconds is null or p_seconds < 5 or p_seconds > 1800
     or not exists (select 1 from public.push_subscriptions where user_id = uid) then
    return false;
  end if;
  insert into public.notifications (user_id, title, body, url, tag, send_after)
  values (uid, 'Czas na serię', left(coalesce(nullif(btrim(p_body), ''), 'Przerwa minęła – wracaj do treningu.'), 200), '/', 'rest',
          now() + make_interval(secs => p_seconds));
  return true;
end $$;

-- odwołanie (przerwa pominięta albo aplikacja znów na ekranie)
create or replace function public.cancel_rest_push()
returns void language sql security definer set search_path = public as $$
  delete from public.notifications where user_id = auth.uid() and tag = 'rest' and sent_at is null
$$;

revoke all on function public.schedule_rest_push(int, text) from public, anon;
revoke all on function public.cancel_rest_push() from public, anon;
grant execute on function public.schedule_rest_push(int, text) to authenticated;
grant execute on function public.cancel_rest_push() to authenticated;

-- budzik co 10 sekund (tylko gdy jest zaległe powiadomienie z czasem) i porządek w historii zadań pg_cron
do $$
begin
  begin
    begin
      perform cron.schedule('moveyou-push-czas', '10 seconds',
        $c$ select net.http_post(url := private.fn_url('push-send'), body := '{}'::jsonb, headers := '{"Content-Type":"application/json"}'::jsonb)
             where exists (select 1 from public.notifications where sent_at is null and send_after is not null and send_after <= now()) $c$);
    exception when others then
      -- starszy pg_cron bez harmonogramu w sekundach: co minutę
      perform cron.schedule('moveyou-push-czas', '* * * * *',
        $c$ select net.http_post(url := private.fn_url('push-send'), body := '{}'::jsonb, headers := '{"Content-Type":"application/json"}'::jsonb)
             where exists (select 1 from public.notifications where sent_at is null and send_after is not null and send_after <= now()) $c$);
    end;
    perform cron.schedule('moveyou-cron-porzadek', '17 3 * * *',
      $c$ delete from cron.job_run_details where end_time < now() - interval '3 days' $c$);
  exception when others then
    raise notice 'pg_cron niedostępne: %', sqlerrm;
  end;
end $$;


-- ===================== 20261129000039_aplikacja_android.sql =====================
-- MOVEYOU · publiczny magazyn plików na aplikację na Androida. Uruchom po migracji 38. Można uruchamiać ponownie.
--
-- Bucket „aplikacja” (publiczny odczyt): moveyou.apk wgrywa budowa APK na GitHubie (sekret SUPABASE_SERVICE_KEY),
-- a pobiera się go przez https://trening.moveyou.pl/moveyou.apk (przekierowanie w static/_redirects).
-- Dzięki temu pobieranie nie zależy od wydań na GitHubie. Zapis tylko kluczem serwisowym (brak reguł zapisu).

do $$
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'Brak Supabase Storage (lokalna baza testowa) – pomijam bucket aplikacja';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit)
  values ('aplikacja', 'aplikacja', true, 104857600)
  on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit;
end $$;


-- ===================== 20261129000040_administrator_pakiety.sql =====================
-- MOVEYOU · administrator sprzedaje i edytuje pakiety wszystkich klientów studia. Uruchom po migracji 39.
-- Można uruchamiać ponownie.
--
-- • Reguła „wlasciciel_pakiety”: administrator widzi i zmienia pakiety wszystkich trenerów (jak sesje – migracja 30).
-- • Wyzwalacz „zy_trener_z_klienta” (pakiety i sesje): gdy zapisuje administrator, wiersz dostaje trenera klienta,
--   a nie konto administratora. Bez tego zapis z panelu (trener_id = zalogowany) kończył się błędem
--   „Klient … nie należy do tego trenera”. Nazwa „zy_…” = przed sprawdzeniem „zz_check_client_owner”.

drop policy if exists "wlasciciel_pakiety" on public.packages;
create policy "wlasciciel_pakiety" on public.packages for all to authenticated
  using (private.is_admin()) with check (private.is_admin());

create or replace function private.admin_row_trainer()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  t uuid;
begin
  if new.client_id is null or not private.is_admin() then
    return new;
  end if;
  select c.trainer_id into t from public.clients c where c.id = new.client_id;
  if t is not null and t is distinct from new.trainer_id then
    new.trainer_id := t;
  end if;
  return new;
end $$;
revoke all on function private.admin_row_trainer() from public;

do $$
declare tb text;
begin
  foreach tb in array array['packages', 'sessions'] loop
    execute format('drop trigger if exists zy_trener_z_klienta on public.%I', tb);
    execute format('create trigger zy_trener_z_klienta before insert or update on public.%I for each row execute function private.admin_row_trainer()', tb);
  end loop;
end $$;


-- ===================== 20261129000041_powiadomienia_email.sql =====================
-- MOVEYOU · powiadomienia e-mail i wybór powiadomień (push / e-mail) w ustawieniach. Uruchom po migracji 40.
-- Można uruchamiać ponownie.
--
-- • notifications.category: rodzaj powiadomienia (z prefiksu znacznika), notifications.emailed_at: obsłużone dla e-maila.
-- • notification_prefs: wybór użytkownika {"push": {"<rodzaj>": bool}, "email": {"<rodzaj>": bool}}; brak wpisu =
--   ustawienie domyślne (push: wszystko; e-mail: wszystko poza treningami i końcem przerwy).
-- • claim_notifications (push-send): oznacza partię jako wysłaną, ale zwraca tylko te, które odbiorca chce dostać push.
-- • claim_emails (push-send, ten sam przebieg): partia do wysłania e-mailem (Resend) z adresem i imieniem odbiorcy.
-- Rodzaje: reminders (przypomnienia), sessions (terminy: prośby, potwierdzenia, odwołania, zmiany), waitlist (zwolnione
-- terminy), packages (pakiety i płatności), trainings (treningi i komentarze), intake (wywiady), rest (koniec przerwy –
-- tylko push).

alter table public.notifications add column if not exists category text;
alter table public.notifications add column if not exists emailed_at timestamptz;
-- dotychczasowe powiadomienia nie idą e-mailem (bez zaległej wysyłki po wdrożeniu)
update public.notifications set emailed_at = coalesce(emailed_at, now()) where emailed_at is null and created_at < now() - interval '5 minutes';

create or replace function private.notif_category(p_tag text)
returns text language sql immutable as $$
  select case
    when p_tag = 'rest' then 'rest'
    when p_tag like 'remind%' then 'reminders'
    when p_tag ~ '^(ses|ser|own|req)-' then 'sessions'
    when p_tag like 'wait-%' then 'waitlist'
    when p_tag like 'pkg-%' then 'packages'
    when p_tag like 'log-%' then 'trainings'
    when p_tag like 'intake-%' then 'intake'
    else 'other'
  end
$$;

create or replace function private.notif_set_category()
returns trigger language plpgsql as $$
begin
  new.category := coalesce(new.category, private.notif_category(new.tag));
  return new;
end $$;
drop trigger if exists aa_category on public.notifications;
create trigger aa_category before insert on public.notifications for each row execute function private.notif_set_category();
update public.notifications set category = private.notif_category(tag) where category is null;

create table if not exists public.notification_prefs (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  prefs jsonb not null default '{}'::jsonb check (jsonb_typeof(prefs) = 'object' and octet_length(prefs::text) < 4000),
  updated_at timestamptz not null default now()
);
alter table public.notification_prefs enable row level security;
drop policy if exists "wlasne" on public.notification_prefs;
create policy "wlasne" on public.notification_prefs for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on table public.notification_prefs from anon;
grant select, insert, update, delete on table public.notification_prefs to authenticated;

-- czy odbiorca chce ten rodzaj powiadomienia tym kanałem (bez wyboru: ustawienie domyślne)
create or replace function private.notif_wanted(p_user uuid, p_channel text, p_cat text)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when p_channel = 'email' and p_cat = 'rest' then false
    else coalesce(
      (select (np.prefs -> p_channel ->> p_cat)::boolean from public.notification_prefs np where np.user_id = p_user),
      case when p_channel = 'push' then true else p_cat not in ('trainings', 'rest', 'other') end)
  end
$$;

-- push: partia do wysłania (oznaczona jako wysłana), bez rodzajów wyłączonych przez odbiorcę
create or replace function public.claim_notifications(p_limit int)
returns setof public.notifications language sql security definer set search_path = public as $$
  with c as (
    update public.notifications n set sent_at = now()
     where n.id in (select id from public.notifications
                     where sent_at is null and (send_after is null or send_after <= now())
                     order by id limit greatest(1, least(p_limit, 500)) for update skip locked)
    returning n.*
  )
  select * from c where private.notif_wanted(c.user_id, 'push', coalesce(c.category, 'other'))
$$;

-- e-mail: partia do wysłania (oznaczona jako obsłużona) z adresem i imieniem odbiorcy
create or replace function public.claim_emails(p_limit int)
returns table (id bigint, email text, name text, title text, body text, url text, category text)
language sql security definer set search_path = public as $$
  with c as (
    update public.notifications n set emailed_at = now()
     where n.id in (select x.id from public.notifications x
                     where x.emailed_at is null and (x.send_after is null or x.send_after <= now())
                       and x.created_at > now() - interval '2 days'
                     order by x.id limit greatest(1, least(p_limit, 200)) for update skip locked)
    returning n.*
  )
  select c.id, u.email::text,
         coalesce((select t.name from public.trainers t where t.email = lower(u.email)),
                  (select cl.data ->> 'name' from public.clients cl where cl.user_id = u.id limit 1), ''),
         c.title, c.body, c.url, c.category
    from c join auth.users u on u.id = c.user_id
   where u.email is not null and private.notif_wanted(c.user_id, 'email', coalesce(c.category, 'other'))
$$;

revoke all on function public.claim_notifications(int) from public, anon, authenticated;
revoke all on function public.claim_emails(int) from public, anon, authenticated;
revoke all on function private.notif_wanted(uuid, text, text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.claim_notifications(int) to service_role;
    grant execute on function public.claim_emails(int) to service_role;
  end if;
end $$;


-- ===================== 20261129000042_filmy_cwiczen.sql =====================
-- MOVEYOU · filmy ćwiczeń (krótka pętla ruchu, bez dźwięku). Uruchom po migracji 41. Można uruchamiać ponownie.
--
-- Bucket „filmy” (publiczny odczyt, MP4/WebM/MOV do 30 MB). Ścieżki:
--   studio/<id ćwiczenia>/<czas>.mp4   – baza ćwiczeń studia: wgrywa i usuwa administrator,
--   <id trenera>/<id ćwiczenia>/<czas>.mp4 – własne ćwiczenia trenera: wgrywa i usuwa ten trener.
-- Adres filmu zapisuje się w ćwiczeniu (exercises.data.clipUrl); aplikacja odtwarza go w pętli bez dźwięku.

do $$
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'Brak Supabase Storage (lokalna baza testowa) – pomijam bucket filmy';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('filmy', 'filmy', true, 31457280, array['video/mp4', 'video/webm', 'video/quicktime'])
  on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

  execute 'drop policy if exists "filmy_zapis" on storage.objects';
  execute 'drop policy if exists "filmy_zmiana" on storage.objects';
  execute 'drop policy if exists "filmy_usuwanie" on storage.objects';
  execute 'drop policy if exists "filmy_odczyt" on storage.objects';
  execute $p$create policy "filmy_zapis" on storage.objects for insert to authenticated with check (
    bucket_id = 'filmy' and (
      ((storage.foldername(name))[1] = (select auth.uid())::text and public.is_trainer())
      or ((storage.foldername(name))[1] = 'studio' and private.is_admin())))$p$;
  execute $p$create policy "filmy_zmiana" on storage.objects for update to authenticated using (
    bucket_id = 'filmy' and (
      ((storage.foldername(name))[1] = (select auth.uid())::text and public.is_trainer())
      or ((storage.foldername(name))[1] = 'studio' and private.is_admin())))$p$;
  execute $p$create policy "filmy_usuwanie" on storage.objects for delete to authenticated using (
    bucket_id = 'filmy' and (
      ((storage.foldername(name))[1] = (select auth.uid())::text and public.is_trainer())
      or ((storage.foldername(name))[1] = 'studio' and private.is_admin())))$p$;
  -- lista własnych plików (potrzebna przy usuwaniu); sam film każdy otwiera publicznym adresem
  execute $p$create policy "filmy_odczyt" on storage.objects for select to authenticated using (
    bucket_id = 'filmy' and (
      ((storage.foldername(name))[1] = (select auth.uid())::text and public.is_trainer())
      or ((storage.foldername(name))[1] = 'studio' and private.is_admin())))$p$;
end $$;

-- ===================== Lista trenerów =====================
-- Zamień adresy na swoje i uruchom (możesz też osobno, w dowolnym momencie):
-- insert into public.trainers (email, name) values
--   ('wlasciciel@example.com', 'Właściciel'),
--   ('trener@example.com', 'Trener')
-- on conflict (email) do nothing;
