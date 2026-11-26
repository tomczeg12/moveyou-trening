-- MOVEYOU · adres funkcji serwera (Edge Functions) w ustawieniach bazy zamiast na stałe w kodzie
-- Uruchom po migracji 23. Można uruchamiać ponownie.
--
-- Ta sama baza działa jako produkcja i środowisko testowe (staging, osobny projekt Supabase). Budzik powiadomień
-- i harmonogram kalendarza muszą wywoływać funkcje SWOJEGO projektu, więc adres jest w private.settings:
-- domyślnie produkcja, a środowisko testowe nadpisuje go w supabase/staging/demo.sql.

create table if not exists private.settings (
  key text primary key,
  value text not null
);
revoke all on table private.settings from public;
insert into private.settings (key, value) values ('functions_url', 'https://ivxydmpklovbxsbnfqjc.supabase.co/functions/v1')
on conflict (key) do nothing;

/** Pełny adres funkcji, np. private.fn_url('push-send'). */
create or replace function private.fn_url(p_name text)
returns text language sql stable security definer set search_path = private as $$
  select rtrim(s.value, '/') || '/' || p_name from private.settings s where s.key = 'functions_url'
$$;
revoke all on function private.fn_url(text) from public;

create or replace function private.kick_push()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is not null then
    execute 'select net.http_post(url := $1, body := ''{}''::jsonb, headers := ''{"Content-Type":"application/json"}''::jsonb)'
      using private.fn_url('push-send');
  end if;
  return null;
exception when others then
  raise warning 'push-send: %', sqlerrm;
  return null;
end $$;

-- harmonogram z adresem z ustawień (nadpisuje zadania z migracji 19 i 23)
do $$
begin
  begin
    perform cron.schedule('moveyou-push', '*/5 * * * *',
      $c$ select net.http_post(url := private.fn_url('push-send'), body := '{}'::jsonb, headers := '{"Content-Type":"application/json"}'::jsonb) where exists (select 1 from public.notifications where sent_at is null) $c$);
    perform cron.schedule('moveyou-kalendarz', '*/15 * * * *',
      $c$ select net.http_post(url := private.fn_url('kalendarz'), body := '{}'::jsonb, headers := '{"Content-Type":"application/json"}'::jsonb, timeout_milliseconds := 60000) where exists (select 1 from public.external_calendars) $c$);
  exception when others then
    raise notice 'pg_cron niedostępne: %', sqlerrm;
  end;
end $$;
