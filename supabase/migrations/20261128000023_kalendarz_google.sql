-- MOVEYOU · synchronizacja kalendarza z Google (i każdym kalendarzem obsługującym iCal: Apple, Outlook)
-- Uruchom po migracji 22. Można uruchamiać ponownie.
--
-- 1. MOVEYOU → Google: prywatny link (token) do kalendarza z sesjami. Trener dostaje wszystkie swoje sesje,
--    podopieczny swoje (także w parze). Link czyta funkcja „kalendarz” (Edge Function) przez calendar_feed_events.
--    Nowy link unieważnia stary.
-- 2. Google → MOVEYOU: trener podaje „adres prywatny w formacie iCal” swojego kalendarza. Funkcja „kalendarz”
--    co 15 minut pobiera wydarzenia i zapisuje je jako zajęte terminy (external_busy). Podopieczni widzą je tylko
--    jako zajęte godziny (bez tytułów) i nie mogą wtedy prosić o termin.

-- ---------- 1. link do kalendarza ----------
create table if not exists public.calendar_feeds (
  user_id uuid not null references auth.users (id) on delete cascade,
  scope text not null check (scope in ('trainer', 'client')),
  token text not null unique check (length(token) >= 40),
  created_at timestamptz not null default now(),
  primary key (user_id, scope)
);
alter table public.calendar_feeds enable row level security;
-- bez reguł: token odczytuje i zmienia tylko funkcja my_calendar_feed
revoke all on table public.calendar_feeds from anon, authenticated;

/** Token linku do kalendarza (tworzy go przy pierwszym wywołaniu; p_reset = nowy link, stary przestaje działać). */
create or replace function public.my_calendar_feed(p_scope text, p_reset boolean default false)
returns text language plpgsql security definer set search_path = public as $$
declare
  tok text;
begin
  if auth.uid() is null then
    raise exception 'Zaloguj się';
  end if;
  if p_scope = 'trainer' and not public.is_trainer() then
    raise exception 'Tylko dla trenera';
  end if;
  if p_scope = 'client' and not exists (select 1 from public.clients c where c.user_id = auth.uid()) then
    raise exception 'Konto nie jest połączone z trenerem';
  end if;
  if p_scope not in ('trainer', 'client') then
    raise exception 'Nieprawidłowy kalendarz';
  end if;
  if not p_reset then
    select f.token into tok from public.calendar_feeds f where f.user_id = auth.uid() and f.scope = p_scope;
    if tok is not null then
      return tok;
    end if;
  end if;
  tok := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.calendar_feeds (user_id, scope, token) values (auth.uid(), p_scope, tok)
  on conflict (user_id, scope) do update set token = excluded.token, created_at = now();
  return tok;
end $$;

/** Wyłączenie linku (kalendarz w Google przestaje się odświeżać). */
create or replace function public.drop_calendar_feed(p_scope text)
returns void language sql security definer set search_path = public as $$
  delete from public.calendar_feeds where user_id = auth.uid() and scope = p_scope
$$;

/**
 * Sesje dla linku (tylko funkcja „kalendarz”, rola service_role).
 * people: osoby z sesji [{name, absent}], me_absent: podopieczny zrezygnował z sesji w parze.
 */
create or replace function public.calendar_feed_events(p_token text)
returns table (scope text, id text, start text, duration_min int, status text, kind text, note text, updated_at bigint, people jsonb, trainer_name text, me_absent boolean)
language plpgsql stable security definer set search_path = public as $$
declare
  f record;
begin
  select cf.user_id, cf.scope into f from public.calendar_feeds cf where cf.token = p_token;
  if f.user_id is null then
    return;
  end if;
  if f.scope = 'trainer' then
    return query
      select 'trainer'::text, s.id, s.data ->> 'start', coalesce((s.data ->> 'durationMin')::int, 60), coalesce(s.data ->> 'status', 'confirmed'),
             coalesce(s.data ->> 'kind', '1:1'), coalesce(s.data ->> 'note', ''), coalesce((s.data ->> 'updatedAt')::bigint, 0),
             coalesce((
               select jsonb_agg(jsonb_build_object('name', coalesce(c.data ->> 'name', 'Klient'), 'absent', coalesce(s.data -> 'absentIds', '[]'::jsonb) ? p.cid) order by p.ord)
                 from (select s.client_id as cid, 0 as ord union all select x, n from jsonb_array_elements_text(coalesce(s.data -> 'partnerIds', '[]'::jsonb)) with ordinality as t (x, n)) p
                 join public.clients c on c.id = p.cid and c.trainer_id = s.trainer_id
             ), '[]'::jsonb),
             null::text, false
        from public.sessions s
       where s.trainer_id = f.user_id
         and (s.data ->> 'start')::timestamp between (now() at time zone 'Europe/Warsaw') - interval '60 days' and (now() at time zone 'Europe/Warsaw') + interval '365 days'
       order by s.data ->> 'start'
       limit 3000;
  else
    return query
      select 'client'::text, s.id, s.data ->> 'start', coalesce((s.data ->> 'durationMin')::int, 60), coalesce(s.data ->> 'status', 'confirmed'),
             coalesce(s.data ->> 'kind', '1:1'), ''::text, coalesce((s.data ->> 'updatedAt')::bigint, 0), '[]'::jsonb,
             coalesce(t.name, 'trener'), coalesce(s.data -> 'absentIds', '[]'::jsonb) ? me.id
        from public.clients me
        join public.sessions s on s.trainer_id = me.trainer_id
             and (s.client_id = me.id or coalesce(s.data -> 'partnerIds', '[]'::jsonb) ? me.id)
        left join auth.users u on u.id = me.trainer_id
        left join public.trainers t on t.email = lower(u.email)
       where me.user_id = f.user_id
         and (s.data ->> 'start')::timestamp between (now() at time zone 'Europe/Warsaw') - interval '60 days' and (now() at time zone 'Europe/Warsaw') + interval '365 days'
       order by s.data ->> 'start'
       limit 1000;
  end if;
end $$;

-- ---------- 2. kalendarz Google trenera ----------
create table if not exists public.external_calendars (
  trainer_id uuid primary key references auth.users (id) on delete cascade,
  url text not null,
  last_sync timestamptz,
  last_error text,
  events int not null default 0,
  created_at timestamptz not null default now()
);
create table if not exists public.external_busy (
  id bigserial primary key,
  trainer_id uuid not null references auth.users (id) on delete cascade,
  start text not null check (start ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$'),
  duration_min int not null check (duration_min between 1 and 1440 * 14),
  title text not null default '',
  all_day boolean not null default false
);
create index if not exists external_busy_trainer_idx on public.external_busy (trainer_id, start);
alter table public.external_calendars enable row level security;
alter table public.external_busy enable row level security;
drop policy if exists "trener_wlasne" on public.external_calendars;
create policy "trener_wlasne" on public.external_calendars for select to authenticated using (trainer_id = auth.uid() and public.is_trainer());
drop policy if exists "trener_wlasne" on public.external_busy;
create policy "trener_wlasne" on public.external_busy for select to authenticated using (trainer_id = auth.uid() and public.is_trainer());
revoke all on table public.external_calendars, public.external_busy from anon, authenticated;
grant select on table public.external_calendars, public.external_busy to authenticated;

/** Adres iCal: tylko https (webcal:// zamieniany na https://) i znane usługi kalendarzy – funkcja nie pobierze niczego innego. */
create or replace function private.calendar_url(p_url text)
returns text language plpgsql immutable as $$
declare
  u text := regexp_replace(btrim(coalesce(p_url, '')), '^webcals?://', 'https://', 'i');
  host text := lower(substring(u from '^https://([^/:?#]+)[/?]'));
begin
  if length(u) > 2000 or host is null or u ~ '\s' then
    raise exception 'Wklej pełny adres zaczynający się od https://';
  end if;
  if host not in ('calendar.google.com', 'outlook.office365.com', 'outlook.live.com') and host !~ '^p[0-9]+-caldav\.icloud\.com$' then
    raise exception 'To nie jest adres kalendarza Google (calendar.google.com), Outlooka ani iCloud';
  end if;
  return u;
end $$;

create or replace function public.set_external_calendar(p_url text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_trainer() then
    raise exception 'Tylko dla trenera';
  end if;
  insert into public.external_calendars (trainer_id, url) values (auth.uid(), private.calendar_url(p_url))
  on conflict (trainer_id) do update set url = excluded.url, last_sync = null, last_error = null;
end $$;

create or replace function public.remove_external_calendar()
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.external_busy where trainer_id = auth.uid();
  delete from public.external_calendars where trainer_id = auth.uid();
end $$;

/** Kalendarze do pobrania (funkcja „kalendarz”): jeden trener na żądanie albo wszystkie nieodświeżane od 10 minut. */
create or replace function public.calendars_to_sync(p_trainer uuid default null)
returns table (trainer_id uuid, url text) language sql stable security definer set search_path = public as $$
  select e.trainer_id, e.url from public.external_calendars e
   where (p_trainer is not null and e.trainer_id = p_trainer)
      or (p_trainer is null and (e.last_sync is null or e.last_sync < now() - interval '10 minutes'))
   order by e.last_sync nulls first
   limit 200
$$;

/** Wynik pobrania: nowa lista zajętych terminów albo błąd (wtedy zostają poprzednie). */
create or replace function public.save_external_busy(p_trainer uuid, p_rows jsonb, p_error text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_error is not null then
    update public.external_calendars set last_sync = now(), last_error = left(p_error, 300) where trainer_id = p_trainer;
    return;
  end if;
  if not exists (select 1 from public.external_calendars where trainer_id = p_trainer) then
    return;
  end if;
  delete from public.external_busy where trainer_id = p_trainer;
  insert into public.external_busy (trainer_id, start, duration_min, title, all_day)
  select p_trainer, r.start, r."durationMin", left(coalesce(r.title, ''), 120), coalesce(r."allDay", false)
    from jsonb_to_recordset(coalesce(p_rows, '[]'::jsonb)) as r (start text, "durationMin" int, title text, "allDay" boolean)
   limit 3000;
  update public.external_calendars
     set last_sync = now(), last_error = null, events = (select count(*) from public.external_busy b where b.trainer_id = p_trainer)
   where trainer_id = p_trainer;
end $$;

-- Zajęte terminy dla aplikacji podopiecznego: sesje i wydarzenia z kalendarza trenera (bez tytułów).
create or replace function public.trainer_busy()
returns table (start text, duration_min int) language sql stable security definer set search_path = public as $$
  select s.data ->> 'start', coalesce((s.data ->> 'durationMin')::int, 60)
    from public.sessions s
   where s.trainer_id = (select cc.trainer_id from private.current_client() cc)
     and coalesce(s.data ->> 'status', '') <> 'cancelled'
     and (s.data ->> 'start')::timestamp >= (now() at time zone 'Europe/Warsaw') - interval '1 day'
  union all
  select b.start, b.duration_min
    from public.external_busy b
   where b.trainer_id = (select cc.trainer_id from private.current_client() cc)
     and b.start::timestamp + make_interval(mins => b.duration_min) >= (now() at time zone 'Europe/Warsaw') - interval '1 day'
$$;

-- Prośba podopiecznego o termin zajęty w kalendarzu Google trenera jest odrzucana (jak kolizja z inną sesją).
create or replace function private.check_external_busy()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.data ->> 'createdBy' = 'client' and coalesce(new.data ->> 'status', '') = 'requested' and exists (
    select 1 from public.external_busy b
     where b.trainer_id = new.trainer_id
       and b.start::timestamp < (new.data ->> 'start')::timestamp + make_interval(mins => coalesce((new.data ->> 'durationMin')::int, 60))
       and b.start::timestamp + make_interval(mins => b.duration_min) > (new.data ->> 'start')::timestamp
  ) then
    raise exception 'Ten termin jest już zajęty. Wybierz inny.';
  end if;
  return new;
end $$;
drop trigger if exists check_external_busy on public.sessions;
create trigger check_external_busy before insert on public.sessions for each row execute function private.check_external_busy();

-- ---------- uprawnienia ----------
revoke all on function public.my_calendar_feed(text, boolean) from public, anon;
revoke all on function public.drop_calendar_feed(text) from public, anon;
revoke all on function public.set_external_calendar(text) from public, anon;
revoke all on function public.remove_external_calendar() from public, anon;
revoke all on function public.calendar_feed_events(text) from public, anon, authenticated;
revoke all on function public.calendars_to_sync(uuid) from public, anon, authenticated;
revoke all on function public.save_external_busy(uuid, jsonb, text) from public, anon, authenticated;
grant execute on function public.my_calendar_feed(text, boolean) to authenticated;
grant execute on function public.drop_calendar_feed(text) to authenticated;
grant execute on function public.set_external_calendar(text) to authenticated;
grant execute on function public.remove_external_calendar() to authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.calendar_feed_events(text) to service_role;
    grant execute on function public.calendars_to_sync(uuid) to service_role;
    grant execute on function public.save_external_busy(uuid, jsonb, text) to service_role;
  end if;
end $$;

-- ---------- pobieranie co 15 minut (tylko na serwerze Supabase; lokalnie pomijane) ----------
do $$
begin
  begin
    perform cron.schedule('moveyou-kalendarz', '*/15 * * * *',
      $c$ select net.http_post(url := 'https://ivxydmpklovbxsbnfqjc.supabase.co/functions/v1/kalendarz', body := '{}'::jsonb, headers := '{"Content-Type":"application/json"}'::jsonb, timeout_milliseconds := 60000) where exists (select 1 from public.external_calendars) $c$);
  exception when others then
    raise notice 'pg_cron niedostępne: %', sqlerrm;
  end;
end $$;
