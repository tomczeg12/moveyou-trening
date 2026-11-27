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
