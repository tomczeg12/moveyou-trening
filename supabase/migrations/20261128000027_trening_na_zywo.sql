-- MOVEYOU · trening na żywo: podopieczny i trener prowadzą ten sam trening jednocześnie. Uruchom po migracji 26.
-- Można uruchamiać ponownie.
--
-- Scenariusz: podopieczny zaczyna trening w aplikacji, trener przychodzi, otwiera tryb sesji w panelu i kontynuuje.
-- Serie zapisują obie strony; każda strona co kilka sekund pobiera stan i widzi serie drugiej.
-- live_workouts: jeden trening w toku na klienta (data: logId, programId, trainingId, week, startedAt, sets, finished).
-- live_put scala serie po (itemId, n): przy tej samej serii wygrywa nowsza zmiana (pole „at”, ms).
-- live_end oznacza koniec (kto i id zapisanego treningu); druga strona dowiaduje się o tym przy następnym odczycie.

create table if not exists public.live_workouts (
  client_id text primary key references public.clients (id) on delete cascade,
  trainer_id uuid not null references auth.users (id) on delete cascade,
  data jsonb not null check (octet_length(data::text) < 200000),
  updated_at timestamptz not null default now()
);
alter table public.live_workouts enable row level security;
-- bez reguł: tylko przez funkcje poniżej
revoke all on table public.live_workouts from anon, authenticated;

/** Czy zalogowana osoba może prowadzić trening tego klienta (jego trener albo on sam). */
create or replace function private.live_allowed(p_client text)
returns uuid language sql stable security definer set search_path = public as $$
  select c.trainer_id from public.clients c
   where c.id = p_client
     and ((c.trainer_id = auth.uid() and public.is_trainer()) or c.id in (select private.my_client_ids()))
$$;
revoke all on function private.live_allowed(text) from public;

/**
 * Scalenie serii: unia po (itemId, n); przy tej samej serii nowsza zmiana („at”).
 * Cofnięta seria to wpis z removed = true (zostaje w stanie, żeby starsza kopia z drugiej strony jej nie przywróciła).
 */
create or replace function private.live_merge(a jsonb, b jsonb)
returns jsonb language sql immutable as $$
  select coalesce(jsonb_agg(x.s order by x.s ->> 'itemId', (x.s ->> 'n')::int), '[]'::jsonb)
    from (
      select distinct on (s ->> 'itemId', (s ->> 'n')::int) s
        from (select jsonb_array_elements(coalesce(a, '[]'::jsonb)) s union all select jsonb_array_elements(coalesce(b, '[]'::jsonb))) all_sets
       order by s ->> 'itemId', (s ->> 'n')::int, coalesce((s ->> 'at')::bigint, 0) desc
    ) x
$$;

create or replace function public.live_get(p_client text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  r record;
begin
  if private.live_allowed(p_client) is null then
    raise exception 'Brak dostępu do tego treningu';
  end if;
  select l.data, l.updated_at into r from public.live_workouts l where l.client_id = p_client;
  -- stary, nieskończony trening (ponad 12 h) nie jest już „na żywo”
  if r.data is null or r.updated_at < now() - interval '12 hours' then
    return null;
  end if;
  return r.data;
end $$;

/**
 * Zapis stanu (serie, plan, tydzień). Nowy trening (inne logId, poprzedni zakończony albo przeterminowany) zastępuje stary;
 * ten sam trening – serie scalane z zapisanymi. Zwraca stan po scaleniu.
 */
create or replace function public.live_put(p_client text, p_data jsonb, p_by text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  t uuid := private.live_allowed(p_client);
  cur record;
  now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
  merged jsonb;
begin
  if t is null then
    raise exception 'Brak dostępu do tego treningu';
  end if;
  if p_by not in ('client', 'trainer') or coalesce(p_data ->> 'logId', '') = '' or jsonb_typeof(p_data -> 'sets') <> 'array' then
    raise exception 'Nieprawidłowe dane treningu';
  end if;
  select l.data, l.updated_at into cur from public.live_workouts l where l.client_id = p_client for update;
  if cur.data is null or cur.data ->> 'logId' is distinct from p_data ->> 'logId' then
    -- trwa inny trening tego klienta (zaczęty przez drugą stronę): nie nadpisujemy go, wywołujący do niego dołącza
    if cur.data is not null and cur.data -> 'finished' is null and cur.updated_at > now() - interval '12 hours' then
      return cur.data;
    end if;
    merged := jsonb_build_object(
      'logId', p_data ->> 'logId', 'clientId', p_client, 'programId', p_data ->> 'programId', 'trainingId', p_data ->> 'trainingId',
      'week', coalesce((p_data ->> 'week')::int, 1), 'startedAt', coalesce((p_data ->> 'startedAt')::bigint, now_ms),
      'startedBy', p_by, 'sets', private.live_merge('[]'::jsonb, p_data -> 'sets'), 'updatedAt', now_ms, 'updatedBy', p_by);
    insert into public.live_workouts (client_id, trainer_id, data, updated_at) values (p_client, t, merged, now())
    on conflict (client_id) do update set trainer_id = excluded.trainer_id, data = excluded.data, updated_at = now();
    return merged;
  end if;
  if cur.data -> 'finished' is not null then
    return cur.data;
  end if;
  merged := cur.data || jsonb_build_object(
    'trainingId', coalesce(p_data ->> 'trainingId', cur.data ->> 'trainingId'),
    'week', coalesce((p_data ->> 'week')::int, (cur.data ->> 'week')::int),
    'sets', private.live_merge(cur.data -> 'sets', p_data -> 'sets'),
    'updatedAt', now_ms, 'updatedBy', p_by)
    || case when p_by = 'trainer' then jsonb_build_object('trainerJoinedAt', coalesce(cur.data -> 'trainerJoinedAt', to_jsonb(now_ms))) else '{}'::jsonb end;
  update public.live_workouts set data = merged, updated_at = now() where client_id = p_client;
  return merged;
end $$;

/** Koniec treningu: kto zakończył, id treningu i czy został zapisany (saved = false: przerwany bez zapisu). */
create or replace function public.live_end(p_client text, p_log_id text, p_by text, p_saved boolean default true)
returns void language plpgsql security definer set search_path = public as $$
begin
  if private.live_allowed(p_client) is null then
    raise exception 'Brak dostępu do tego treningu';
  end if;
  update public.live_workouts
     set data = data || jsonb_build_object('finished', jsonb_build_object('by', p_by, 'at', (extract(epoch from now()) * 1000)::bigint, 'logId', p_log_id, 'saved', coalesce(p_saved, true))),
         updated_at = now()
   where client_id = p_client and data ->> 'logId' = p_log_id and data -> 'finished' is null;
end $$;

revoke all on function public.live_get(text) from public, anon;
revoke all on function public.live_put(text, jsonb, text) from public, anon;
revoke all on function public.live_end(text, text, text, boolean) from public, anon;
grant execute on function public.live_get(text) to authenticated;
grant execute on function public.live_put(text, jsonb, text) to authenticated;
grant execute on function public.live_end(text, text, text, boolean) to authenticated;
