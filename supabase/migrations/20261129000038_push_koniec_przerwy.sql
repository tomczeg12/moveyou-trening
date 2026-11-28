-- MOVEYOU · powiadomienie o końcu przerwy wysyłane przez serwer (push). Uruchom po migracji 37. Można uruchamiać ponownie.
--
-- iPhone (aplikacja z ekranu początkowego) usypia stronę w tle, więc odliczanie przerwy nie może samo pokazać
-- powiadomienia. Aplikacja zamawia je więc na serwerze: wpis w kolejce `notifications` z `send_after` (koniec przerwy),
-- a pg_cron co 10 sekund budzi funkcję push-send, gdy coś jest już do wysłania. Po powrocie do aplikacji, pominięciu
-- albo przedłużeniu przerwy aplikacja odwołuje albo przesuwa zamówione powiadomienie.

alter table public.notifications add column if not exists send_after timestamptz;
create index if not exists notifications_due on public.notifications (send_after) where sent_at is null and send_after is not null;

-- partia do wysłania: tylko wpisy, których czas już minął
create or replace function public.claim_notifications(p_limit int)
returns setof public.notifications language sql security definer set search_path = public as $$
  update public.notifications n set sent_at = now()
   where n.id in (select id from public.notifications
                   where sent_at is null and (send_after is null or send_after <= now())
                   order by id limit greatest(1, least(p_limit, 500)) for update skip locked)
  returning n.*
$$;
revoke all on function public.claim_notifications(int) from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.claim_notifications(int) to service_role;
  end if;
end $$;

-- zamówienie powiadomienia o końcu przerwy (zastępuje poprzednie niewysłane); tylko gdy konto ma subskrypcję push
create or replace function public.schedule_rest_push(p_seconds int, p_body text)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Zaloguj się' using errcode = '42501';
  end if;
  delete from public.notifications where user_id = uid and tag = 'rest' and sent_at is null;
  if p_seconds is null or p_seconds < 5 or p_seconds > 1800
     or not exists (select 1 from public.push_subscriptions where user_id = uid) then
    return false;
  end if;
  insert into public.notifications (user_id, title, body, url, tag, send_after)
  values (uid, 'Czas na serię', left(coalesce(nullif(btrim(p_body), ''), 'Przerwa minęła – wracaj do treningu.'), 200), '/', 'rest',
          now() + make_interval(secs => p_seconds));
  return true;
end $$;

-- odwołanie (przerwa pominięta albo aplikacja znów na ekranie)
create or replace function public.cancel_rest_push()
returns void language sql security definer set search_path = public as $$
  delete from public.notifications where user_id = auth.uid() and tag = 'rest' and sent_at is null
$$;

revoke all on function public.schedule_rest_push(int, text) from public, anon;
revoke all on function public.cancel_rest_push() from public, anon;
grant execute on function public.schedule_rest_push(int, text) to authenticated;
grant execute on function public.cancel_rest_push() to authenticated;

-- budzik co 10 sekund (tylko gdy jest zaległe powiadomienie z czasem) i porządek w historii zadań pg_cron
do $$
begin
  begin
    begin
      perform cron.schedule('moveyou-push-czas', '10 seconds',
        $c$ select net.http_post(url := private.fn_url('push-send'), body := '{}'::jsonb, headers := '{"Content-Type":"application/json"}'::jsonb)
             where exists (select 1 from public.notifications where sent_at is null and send_after is not null and send_after <= now()) $c$);
    exception when others then
      -- starszy pg_cron bez harmonogramu w sekundach: co minutę
      perform cron.schedule('moveyou-push-czas', '* * * * *',
        $c$ select net.http_post(url := private.fn_url('push-send'), body := '{}'::jsonb, headers := '{"Content-Type":"application/json"}'::jsonb)
             where exists (select 1 from public.notifications where sent_at is null and send_after is not null and send_after <= now()) $c$);
    end;
    perform cron.schedule('moveyou-cron-porzadek', '17 3 * * *',
      $c$ delete from cron.job_run_details where end_time < now() - interval '3 days' $c$);
  exception when others then
    raise notice 'pg_cron niedostępne: %', sqlerrm;
  end;
end $$;
