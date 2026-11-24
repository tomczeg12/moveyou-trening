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
