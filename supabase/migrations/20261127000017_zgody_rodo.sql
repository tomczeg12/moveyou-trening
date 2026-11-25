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
