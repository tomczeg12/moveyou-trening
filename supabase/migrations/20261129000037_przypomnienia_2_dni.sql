-- MOVEYOU · przypomnienia o treningu 2 dni i dzień przed (także o terminie, który czeka na potwierdzenie).
-- Uruchom po migracji 36. Można uruchamiać ponownie.
--
-- queue_session_reminders (pg_cron raz dziennie wieczorem, harmonogram z migracji 19 bez zmian):
-- • podopieczny (i druga osoba z pary, poza tą, która nie przyjdzie): „Pojutrze trening” (2 dni przed) i „Jutro trening”
--   (dzień przed) dla sesji potwierdzonych i próśb o termin; przy prośbie – informacja, że czeka na potwierdzenie trenera;
-- • trener: dzień przed – prośba o termin na jutro, której jeszcze nie potwierdził.
-- Znacznik zawiera godzinę sesji, więc po przesunięciu terminu przypomnienie przyjdzie ponownie (z nową godziną).

create or replace function public.queue_session_reminders()
returns int language plpgsql security definer set search_path = public as $$
declare
  s record;
  u uuid;
  d int;
  cnt int := 0;
  today date := (now() at time zone 'Europe/Warsaw')::date;
  v_tag text;
  v_title text;
  v_body text;
begin
  foreach d in array array[2, 1] loop
    for s in
      select x.id, x.client_id, x.trainer_id, x.data from public.sessions x
       where x.data ->> 'status' in ('confirmed', 'requested')
         and (x.data ->> 'start')::date = today + d
         and x.client_id is not null
    loop
      v_tag := 'remind' || d || '-' || s.id || '-' || (s.data ->> 'start');
      v_title := case when d = 1 then 'Jutro trening' else 'Pojutrze trening' end;
      v_body := case
        when s.data ->> 'status' = 'requested'
          then 'Prośba o termin ' || private.fmt_pl(s.data ->> 'start') || ' czeka jeszcze na potwierdzenie trenera – dostaniesz powiadomienie, gdy ją przyjmie.'
        else 'Sesja z trenerem: ' || private.fmt_pl(s.data ->> 'start') || ' (potwierdzona). Nie możesz? Odwołaj w aplikacji.'
      end;
      for u in select private.people_users(s.client_id, s.data) loop
        -- „remind-” to znacznik z migracji 19 (dzień przed) – bez dubli w dniu wdrożenia
        if not exists (select 1 from public.notifications nt where nt.user_id = u and (nt.tag = v_tag or (d = 1 and nt.tag = 'remind-' || s.id))) then
          insert into public.notifications (user_id, title, body, url, tag) values (u, v_title, v_body, '/', v_tag);
          cnt := cnt + 1;
        end if;
      end loop;
      -- trener: niepotwierdzona prośba na jutro
      if d = 1 and s.data ->> 'status' = 'requested'
         and not exists (select 1 from public.notifications nt where nt.user_id = s.trainer_id and nt.tag = 'remindT-' || s.id || '-' || (s.data ->> 'start')) then
        insert into public.notifications (user_id, title, body, url, tag)
        values (s.trainer_id, 'Prośba na jutro czeka', private.client_name(s.client_id) || ': ' || private.fmt_pl(s.data ->> 'start') || ' – potwierdź albo odrzuć.',
                '/panel/#kalendarz', 'remindT-' || s.id || '-' || (s.data ->> 'start'));
        cnt := cnt + 1;
      end if;
    end loop;
  end loop;
  -- porządek: wysłane powiadomienia starsze niż 60 dni
  delete from public.notifications where sent_at is not null and created_at < now() - interval '60 days';
  return cnt;
end $$;
revoke all on function public.queue_session_reminders() from public, anon, authenticated;
