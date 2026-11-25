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
