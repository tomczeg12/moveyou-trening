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
