-- MOVEYOU · powiadomienia push (Web Push: iPhone z ekranu początkowego, Android w Chrome, komputer)
-- 1. Urządzenia zapisują subskrypcję (push_subscriptions).
-- 2. Wyzwalacze na sesjach, stałych terminach, pakietach, treningach i wywiadach dopisują powiadomienia do kolejki
--    (notifications). Osoba, która wykonała zmianę, nie dostaje powiadomienia o własnej akcji.
-- 3. Funkcja push-send (supabase/functions/push-send) wysyła kolejkę; budzi ją pg_net po każdym wpisie,
--    a pg_cron co 5 minut (na wypadek zgubionego wywołania) i raz dziennie dopisuje przypomnienia o jutrzejszych sesjach.
-- Bez pg_net / pg_cron (lokalne testy) kolejka działa, tylko nic jej nie wysyła. Można uruchamiać ponownie.

-- ---------- tabele ----------
create table if not exists public.push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
revoke all on table public.push_subscriptions from anon, authenticated;
grant select on table public.push_subscriptions to authenticated;
drop policy if exists "wlasne_urzadzenia" on public.push_subscriptions;
create policy "wlasne_urzadzenia" on public.push_subscriptions for select to authenticated using (user_id = auth.uid());

create table if not exists public.notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  body text not null,
  url text not null default './',
  tag text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists notifications_unsent_idx on public.notifications (id) where sent_at is null;
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);
alter table public.notifications enable row level security;
revoke all on table public.notifications from anon, authenticated;
grant select on table public.notifications to authenticated;
drop policy if exists "wlasne_powiadomienia" on public.notifications;
create policy "wlasne_powiadomienia" on public.notifications for select to authenticated using (user_id = auth.uid());

-- ---------- subskrypcje (z aplikacji i panelu) ----------
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_ua text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Zaloguj się' using errcode = '42501';
  end if;
  if p_endpoint !~ '^https://' or length(p_endpoint) > 1000 or length(p_p256dh) > 200 or length(p_auth) > 100 then
    raise exception 'Nieprawidłowa subskrypcja';
  end if;
  -- to samo urządzenie po zalogowaniu innej osoby: subskrypcja przechodzi na nowe konto
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth, user_agent)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth, left(p_ua, 300))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent, created_at = now();
end $$;
revoke all on function public.save_push_subscription(text, text, text, text) from public;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;

create or replace function public.remove_push_subscription(p_endpoint text)
returns void language sql security definer set search_path = public as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid()
$$;
revoke all on function public.remove_push_subscription(text) from public;
grant execute on function public.remove_push_subscription(text) to authenticated;

-- ---------- lista oczekujących: pusta godzina była przyjmowana (porównanie z null nie zgłaszało błędu) ----------
create or replace function public.join_waitlist(p_id text, p_start text, p_duration int)
returns void language plpgsql security definer set search_path = public as $$
declare
  me record;
begin
  select c.id, c.trainer_id into me from private.current_client() c;
  if me.id is null then
    raise exception 'Konto nie jest połączone z trenerem';
  end if;
  if p_start is null or p_duration is null or p_start::timestamp <= now() at time zone 'Europe/Warsaw' or p_duration < 15 or p_duration > 180 then
    raise exception 'Nieprawidłowy termin';
  end if;
  if (select count(*) from public.waitlist w where w.client_id = me.id and (w.data ->> 'start')::timestamp > now() at time zone 'Europe/Warsaw') >= 10 then
    raise exception 'Możesz czekać najwyżej na 10 terminów naraz';
  end if;
  insert into public.waitlist (id, trainer_id, client_id, data)
  values (p_id, me.trainer_id, me.id, jsonb_build_object('id', p_id, 'clientId', me.id, 'start', p_start, 'durationMin', p_duration, 'createdAt', (extract(epoch from now()) * 1000)::bigint))
  on conflict (id) do nothing;
end $$;

-- ---------- pomocnicze ----------
-- „sob., 28 lis, 10:00” (jak w aplikacji)
create or replace function private.fmt_pl(p text)
returns text language sql immutable as $$
  select (array['pon.','wt.','śr.','czw.','pt.','sob.','niedz.'])[extract(isodow from p::timestamp)::int] || ', '
      || extract(day from p::timestamp)::int || ' '
      || (array['sty','lut','mar','kwi','maj','cze','lip','sie','wrz','paź','lis','gru'])[extract(month from p::timestamp)::int] || ', '
      || to_char(p::timestamp, 'HH24:MI')
$$;

-- „co sobotę, 08:00”
create or replace function private.series_pl(p_weekday int, p_time text)
returns text language sql immutable as $$
  select 'co ' || (array['poniedziałek','wtorek','środę','czwartek','piątek','sobotę','niedzielę'])[p_weekday] || ', ' || p_time
$$;

create or replace function private.client_name(p_client text)
returns text language sql stable security definer set search_path = public as $$
  select coalesce(nullif(c.data ->> 'name', ''), 'Klient') from public.clients c where c.id = p_client
$$;

-- konta osób (klient i druga osoba z pary), pomijając nieobecnych
create or replace function private.people_users(p_client text, p_data jsonb)
returns setof uuid language sql stable security definer set search_path = public as $$
  select distinct c.user_id
    from public.clients c
   where c.user_id is not null
     and (c.id = p_client or coalesce(p_data -> 'partnerIds', '[]'::jsonb) ? c.id)
     and not coalesce(p_data -> 'absentIds', '[]'::jsonb) ? c.id
$$;

-- dopisanie powiadomienia (nigdy osobie, która wykonała zmianę)
create or replace function private.notify(p_user uuid, p_title text, p_body text, p_url text, p_tag text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_user is null or p_user is not distinct from auth.uid() then
    return;
  end if;
  insert into public.notifications (user_id, title, body, url, tag) values (p_user, p_title, left(p_body, 300), p_url, p_tag);
end $$;

create or replace function private.notify_people(p_client text, p_data jsonb, p_title text, p_body text, p_tag text)
returns void language plpgsql security definer set search_path = public as $$
declare u uuid;
begin
  for u in select private.people_users(p_client, p_data) loop
    perform private.notify(u, p_title, p_body, '/', p_tag);
  end loop;
end $$;

-- ---------- sesje ----------
create or replace function private.on_session_push()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  n jsonb := new.data;
  o jsonb := case when tg_op = 'UPDATE' then old.data else '{}'::jsonb end;
  who text := private.client_name(new.client_id);
  pair text := case when jsonb_array_length(coalesce(new.data -> 'partnerIds', '[]'::jsonb)) > 0 then ' (w parze)' else '' end;
  w record;
begin
  -- przeszłe sesje (rozliczanie, poprawki) bez powiadomień
  if new.client_id is null or (n ->> 'start')::timestamp < (now() at time zone 'Europe/Warsaw') - interval '2 hours' then
    return null;
  end if;
  if tg_op = 'INSERT' then
    if n ->> 'status' = 'requested' then
      perform private.notify(new.trainer_id, 'Prośba o termin', who || pair || ': ' || private.fmt_pl(n ->> 'start'), '/panel/#kalendarz', 'req-' || new.id);
    elsif n ->> 'status' = 'confirmed' and n ->> 'seriesId' is null then
      perform private.notify_people(new.client_id, n, 'Nowa sesja z trenerem', private.fmt_pl(n ->> 'start'), 'ses-' || new.id);
    end if;
    return null;
  end if;

  -- zmiana statusu
  if o ->> 'status' is distinct from n ->> 'status' then
    if o ->> 'status' = 'requested' and n ->> 'status' = 'confirmed' then
      perform private.notify_people(new.client_id, n, 'Termin potwierdzony', private.fmt_pl(n ->> 'start'), 'ses-' || new.id);
    elsif n ->> 'status' = 'cancelled' then
      if n ->> 'cancelledBy' = 'client' then
        perform private.notify(new.trainer_id, 'Odwołanie: ' || who,
          private.fmt_pl(n ->> 'start') || case when (n ->> 'lateCancel')::boolean then ' · po terminie, płatne' else ' · bezpłatnie' end,
          '/panel/#pulpit', 'ses-' || new.id);
      elsif coalesce((n ->> 'rejected')::boolean, false) then
        perform private.notify_people(new.client_id, n, 'Prośba o termin nieprzyjęta', private.fmt_pl(n ->> 'start') || ' – wybierz inną godzinę w aplikacji', 'ses-' || new.id);
      else
        perform private.notify_people(new.client_id, n, 'Trener odwołał sesję', private.fmt_pl(n ->> 'start'), 'ses-' || new.id);
      end if;
      -- zwolniona godzina: osoby z listy oczekujących u tego trenera
      if o ->> 'status' = 'confirmed' or o ->> 'status' = 'requested' then
        for w in select wl.client_id from public.waitlist wl where wl.trainer_id = new.trainer_id and wl.data ->> 'start' = n ->> 'start' loop
          perform private.notify_people(w.client_id, '{}'::jsonb, 'Zwolnił się termin', private.fmt_pl(n ->> 'start') || ' – zarezerwuj w aplikacji', 'wait-' || (n ->> 'start'));
        end loop;
      end if;
    end if;
    return null;
  end if;

  -- przeniesienie potwierdzonej sesji
  if n ->> 'status' = 'confirmed' and o ->> 'start' is distinct from n ->> 'start' then
    perform private.notify_people(new.client_id, n, 'Zmiana terminu', private.fmt_pl(o ->> 'start') || ' → ' || private.fmt_pl(n ->> 'start'), 'ses-' || new.id);
    return null;
  end if;

  -- sesja w parze: jedna osoba odwołała swój udział (zmienia to tylko ona; trener zaznacza nieobecność sam)
  if jsonb_array_length(coalesce(n -> 'absentIds', '[]'::jsonb)) > jsonb_array_length(coalesce(o -> 'absentIds', '[]'::jsonb))
     and auth.uid() is distinct from new.trainer_id then
    perform private.notify(new.trainer_id, 'Odwołanie w parze', who || pair || ': ' || private.fmt_pl(n ->> 'start') || ' – jedna osoba nie przyjdzie', '/panel/#pulpit', 'ses-' || new.id);
  end if;
  return null;
exception when others then
  raise warning 'powiadomienie (sesja %): %', new.id, sqlerrm;
  return null;
end $$;
drop trigger if exists zz_push on public.sessions;
create trigger zz_push after insert or update on public.sessions for each row execute function private.on_session_push();

-- ---------- stałe terminy ----------
create or replace function private.on_series_push()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  n jsonb := new.data;
  o jsonb := case when tg_op = 'UPDATE' then old.data else '{}'::jsonb end;
  label text := private.series_pl((new.data ->> 'weekday')::int, new.data ->> 'time');
begin
  if new.client_id is null then
    return null;
  end if;
  if tg_op = 'INSERT' and n ->> 'status' = 'requested' then
    perform private.notify(new.trainer_id, 'Prośba o stały termin', private.client_name(new.client_id) || ': ' || label, '/panel/#kalendarz', 'ser-' || new.id);
  elsif tg_op = 'UPDATE' and o ->> 'status' is distinct from n ->> 'status' then
    if o ->> 'status' = 'requested' and n ->> 'status' = 'active' then
      perform private.notify_people(new.client_id, n, 'Stały termin potwierdzony', label, 'ser-' || new.id);
    elsif o ->> 'status' = 'requested' and n ->> 'status' = 'rejected' then
      perform private.notify_people(new.client_id, n, 'Stały termin nieprzyjęty', label || ' – napisz do trenera', 'ser-' || new.id);
    elsif n ->> 'status' = 'ended' and n ->> 'endedBy' = 'client' then
      perform private.notify(new.trainer_id, 'Koniec stałego terminu', private.client_name(new.client_id) || ': ' || label, '/panel/#kalendarz', 'ser-' || new.id);
    elsif n ->> 'status' = 'ended' then
      perform private.notify_people(new.client_id, n, 'Trener zakończył stały termin', label, 'ser-' || new.id);
    end if;
  end if;
  return null;
exception when others then
  raise warning 'powiadomienie (stały termin %): %', new.id, sqlerrm;
  return null;
end $$;
drop trigger if exists zz_push on public.session_series;
create trigger zz_push after insert or update on public.session_series for each row execute function private.on_series_push();

-- ---------- pakiety ----------
create or replace function private.on_package_push()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  n jsonb := new.data;
  o jsonb := case when tg_op = 'UPDATE' then old.data else '{}'::jsonb end;
begin
  if tg_op = 'INSERT' and n ->> 'status' = 'pending' then
    perform private.notify(new.trainer_id, 'Zamówienie pakietu',
      private.client_name(new.client_id) || ': ' || coalesce(n ->> 'name', 'pakiet') || ' · ' || coalesce(n ->> 'price', '?') || ' zł · '
        || case n -> 'purchase' ->> 'method' when 'transfer' then 'przelew' when 'blik' then 'BLIK' when 'onsite' then 'na miejscu' else 'płatność' end,
      '/panel/#pakiety', 'pkg-' || new.id);
  elsif tg_op = 'UPDATE' and o ->> 'status' = 'pending' and n ->> 'status' = 'active' then
    perform private.notify_people(new.client_id, n, 'Pakiet aktywny', coalesce(n ->> 'name', 'Pakiet') || ' – wpłata potwierdzona', 'pkg-' || new.id);
  end if;
  return null;
exception when others then
  raise warning 'powiadomienie (pakiet %): %', new.id, sqlerrm;
  return null;
end $$;
drop trigger if exists zz_push on public.packages;
create trigger zz_push after insert or update on public.packages for each row execute function private.on_package_push();

-- ---------- treningi ----------
create or replace function private.on_log_push()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  n jsonb := new.data;
  o jsonb := case when tg_op = 'UPDATE' then old.data else '{}'::jsonb end;
  comment text := nullif(trim(coalesce(n ->> 'trainerComment', '')), '');
begin
  if tg_op = 'INSERT' and coalesce(n ->> 'source', 'app') <> 'trainer' then
    perform private.notify(new.trainer_id, 'Nowy trening do przejrzenia', private.client_name(new.client_id) || ' – ' || jsonb_array_length(coalesce(n -> 'sets', '[]'::jsonb)) || ' serii', '/panel/#pulpit', 'log-' || new.id);
  elsif tg_op = 'INSERT' then
    perform private.notify_people(new.client_id, '{}'::jsonb, 'Trening zapisany', coalesce(comment, 'Trener zapisał trening z sesji – zobacz go w Historii.'), 'log-' || new.id);
  elsif comment is not null and comment is distinct from nullif(trim(coalesce(o ->> 'trainerComment', '')), '') then
    perform private.notify_people(new.client_id, '{}'::jsonb, 'Komentarz trenera', comment, 'log-' || new.id);
  end if;
  return null;
exception when others then
  raise warning 'powiadomienie (trening %): %', new.id, sqlerrm;
  return null;
end $$;
drop trigger if exists zz_push on public.workout_logs;
create trigger zz_push after insert or update on public.workout_logs for each row execute function private.on_log_push();

-- ---------- wywiady ----------
create or replace function private.on_intake_push()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  flags int := (select count(*) from jsonb_each(coalesce(new.data -> 'health', '{}'::jsonb)) h where h.value = 'true'::jsonb);
begin
  if tg_op = 'UPDATE' and old.data ->> 'submittedAt' is not distinct from new.data ->> 'submittedAt' then
    return null;
  end if;
  perform private.notify(new.trainer_id, 'Nowy wywiad', private.client_name(new.client_id) || case when flags > 0 then ' – „tak” w ankiecie zdrowotnej' else '' end, '/panel/#pulpit', 'intake-' || new.client_id);
  return null;
exception when others then
  raise warning 'powiadomienie (wywiad %): %', new.client_id, sqlerrm;
  return null;
end $$;
drop trigger if exists zz_push on public.intakes;
create trigger zz_push after insert or update on public.intakes for each row execute function private.on_intake_push();

-- ---------- przypomnienia o jutrzejszych sesjach (raz dziennie, wieczorem) ----------
create or replace function public.queue_session_reminders()
returns int language plpgsql security definer set search_path = public as $$
declare
  s record;
  u uuid;
  cnt int := 0;
  tomorrow date := (now() at time zone 'Europe/Warsaw')::date + 1;
begin
  for s in
    select x.id, x.client_id, x.data from public.sessions x
     where x.data ->> 'status' = 'confirmed' and (x.data ->> 'start')::date = tomorrow and x.client_id is not null
  loop
    for u in select private.people_users(s.client_id, s.data) loop
      if not exists (select 1 from public.notifications nt where nt.user_id = u and nt.tag = 'remind-' || s.id) then
        insert into public.notifications (user_id, title, body, url, tag)
        values (u, 'Jutro trening', 'Sesja z trenerem: ' || private.fmt_pl(s.data ->> 'start') || '. Nie możesz? Odwołaj w aplikacji.', '/', 'remind-' || s.id);
        cnt := cnt + 1;
      end if;
    end loop;
  end loop;
  -- porządek: wysłane powiadomienia starsze niż 60 dni
  delete from public.notifications where sent_at is not null and created_at < now() - interval '60 days';
  return cnt;
end $$;
revoke all on function public.queue_session_reminders() from public, anon, authenticated;

-- ---------- wysyłka ----------
-- partia do wysłania (tylko funkcja push-send z kluczem serwisowym): oznacza jako wysłane przy pobraniu,
-- więc dwa równoległe wywołania nie wyślą tego samego dwa razy
create or replace function public.claim_notifications(p_limit int)
returns setof public.notifications language sql security definer set search_path = public as $$
  update public.notifications n set sent_at = now()
   where n.id in (select id from public.notifications where sent_at is null order by id limit greatest(1, least(p_limit, 500)) for update skip locked)
  returning n.*
$$;
revoke all on function public.claim_notifications(int) from public, anon, authenticated;

-- budzik: po każdym wpisie do kolejki wywołuje funkcję push-send (pg_net, asynchronicznie)
create or replace function private.kick_push()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is not null then
    execute 'select net.http_post(url := $1, body := ''{}''::jsonb, headers := ''{"Content-Type":"application/json"}''::jsonb)'
      using 'https://ivxydmpklovbxsbnfqjc.supabase.co/functions/v1/push-send';
  end if;
  return null;
exception when others then
  raise warning 'push-send: %', sqlerrm;
  return null;
end $$;
drop trigger if exists zz_kick on public.notifications;
create trigger zz_kick after insert on public.notifications for each statement execute function private.kick_push();

-- rozszerzenia i harmonogram (tylko na serwerze Supabase; lokalnie pomijane)
do $$
begin
  begin
    create extension if not exists pg_net;
  exception when others then
    raise notice 'pg_net niedostępne: %', sqlerrm;
  end;
  begin
    create extension if not exists pg_cron;
    perform cron.unschedule(j.jobid) from cron.job j where j.jobname in ('moveyou-push', 'moveyou-przypomnienia');
    perform cron.schedule('moveyou-push', '*/5 * * * *',
      $c$ select net.http_post(url := 'https://ivxydmpklovbxsbnfqjc.supabase.co/functions/v1/push-send', body := '{}'::jsonb, headers := '{"Content-Type":"application/json"}'::jsonb) where exists (select 1 from public.notifications where sent_at is null) $c$);
    -- 18:30 UTC = 19:30 zimą / 20:30 latem w Polsce
    perform cron.schedule('moveyou-przypomnienia', '30 18 * * *', $c$ select public.queue_session_reminders() $c$);
  exception when others then
    raise notice 'pg_cron niedostępne: %', sqlerrm;
  end;
end $$;
