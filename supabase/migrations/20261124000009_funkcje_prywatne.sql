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
