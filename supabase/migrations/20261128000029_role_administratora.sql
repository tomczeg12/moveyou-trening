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
