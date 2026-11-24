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
