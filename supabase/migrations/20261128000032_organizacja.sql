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
