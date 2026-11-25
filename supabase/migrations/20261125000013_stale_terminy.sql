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
