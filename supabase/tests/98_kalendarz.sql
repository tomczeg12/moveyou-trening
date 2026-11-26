\set ON_ERROR_STOP 1
-- Kalendarz Google: link z sesjami (token), adres kalendarza trenera i zajęte terminy.
-- Uruchom na końcu (po 10, 97; Kasia = c3 / 7777, Anna = c2 / 6666, trener 1111, inny trener 3333).
create or replace function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if not cond then raise exception 'NIE PRZESZŁO: %', msg; end if; raise notice 'OK  %', msg; end $$;
grant execute on function pg_temp.ok(boolean, text) to authenticated;
create or replace function pg_temp.day(n int, hhmm text) returns text language plpgsql as $$
declare d date := (now() at time zone 'Europe/Warsaw')::date + n;
begin while extract(isodow from d) > 5 loop d := d + 1; end loop; return to_char(d, 'YYYY-MM-DD') || 'T' || hhmm; end $$;
grant execute on function pg_temp.day(int, text) to authenticated;
create or replace function pg_temp.fails(sql text, msg text, pat text default '%') returns void language plpgsql as $$
begin
  begin execute sql;
  exception when others then
    if sqlerrm not like pat then raise exception 'NIE PRZESZŁO: % (inny błąd: %)', msg, sqlerrm; end if;
    raise notice 'OK  %', msg; return;
  end;
  raise exception 'NIE PRZESZŁO: %', msg;
end $$;
grant execute on function pg_temp.fails(text, text, text) to authenticated;
reset role;
delete from calendar_feeds; delete from external_busy; delete from external_calendars;

-- ---------- link z sesjami ----------
set role authenticated;
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
insert into sessions (id, client_id, data) values ('kal-1', 'c3', jsonb_build_object('id','kal-1','clientId','c3','start', pg_temp.day(5,'09:00'),'durationMin',60,'kind','1:1','status','confirmed','createdBy','trainer'));
create temp table t_tok as select my_calendar_feed('trainer') as tok;
select pg_temp.ok(length((select tok from t_tok)) = 64 and (select tok from t_tok) ~ '^[a-f0-9]+$', 'trener dostaje link (64 znaki)');
select pg_temp.ok(my_calendar_feed('trainer') = (select tok from t_tok), 'ten sam link przy kolejnym otwarciu');
select pg_temp.ok(my_calendar_feed('trainer', true) <> (select tok from t_tok), 'nowy link na żądanie');
select pg_temp.fails($$select calendar_feed_events('x')$$, 'zalogowany nie odczyta cudzego kalendarza po tokenie');
select pg_temp.fails($$select * from calendar_feeds$$, 'tabela tokenów niedostępna wprost');
reset role;
select pg_temp.ok(not exists (select 1 from calendar_feed_events((select tok from t_tok))), 'stary link przestaje działać');
select pg_temp.ok(exists (select 1 from calendar_feed_events((select token from calendar_feeds where scope = 'trainer')) e where e.id = 'kal-1' and e.people -> 0 ->> 'name' is not null), 'link trenera: sesje z imionami klientów');

set role authenticated;
set request.jwt.claims = '{"sub":"77777777-7777-7777-7777-777777777777","email":"kasia@moveyou.test"}';
select my_calendar_feed('client');
select pg_temp.fails($$select my_calendar_feed('trainer')$$, 'podopieczny nie dostanie linku trenera');
set request.jwt.claims = '{"sub":"44444444-4444-4444-4444-444444444444","email":"obcy@moveyou.test"}';
select pg_temp.fails($$select my_calendar_feed('client')$$, 'konto bez trenera nie dostaje linku');
reset role;
select pg_temp.ok((select count(*) from calendar_feed_events((select token from calendar_feeds where scope = 'client')) e where e.id = 'kal-1' and e.people = '[]'::jsonb) = 1, 'link podopiecznego: jego sesja, bez danych innych osób');
select pg_temp.ok(not exists (select 1 from calendar_feed_events((select token from calendar_feeds where scope = 'client')) e join sessions s on s.id = e.id where s.client_id <> 'c3' and not coalesce(s.data -> 'partnerIds', '[]'::jsonb) ? 'c3'), 'link podopiecznego: tylko jego sesje');

-- ---------- kalendarz Google trenera ----------
set role authenticated;
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
select pg_temp.fails($$select set_external_calendar('https://evil.example.com/a.ics')$$, 'obcy adres odrzucony', '%Google%');
select pg_temp.fails($$select set_external_calendar('http://calendar.google.com/calendar/ical/a/basic.ics')$$, 'adres bez https odrzucony', '%https%');
select set_external_calendar('webcal://calendar.google.com/calendar/ical/trener%40gmail.com/private-abc/basic.ics');
select pg_temp.ok((select url from external_calendars) = 'https://calendar.google.com/calendar/ical/trener%40gmail.com/private-abc/basic.ics', 'webcal:// zapisany jako https://');
select pg_temp.fails($$insert into external_busy (trainer_id, start, duration_min) values ('11111111-1111-1111-1111-111111111111', '2030-01-01T10:00', 60)$$, 'trener nie wpisuje zajętych terminów wprost');
reset role;
select pg_temp.ok((select count(*) from calendars_to_sync()) = 1, 'nowy kalendarz czeka na pobranie');
select save_external_busy('11111111-1111-1111-1111-111111111111', jsonb_build_array(
  jsonb_build_object('start', pg_temp.day(3,'12:00'), 'durationMin', 90, 'title', 'Basen', 'allDay', false),
  jsonb_build_object('start', pg_temp.day(8,'00:00'), 'durationMin', 1440, 'title', 'Urlop', 'allDay', true)));
select pg_temp.ok((select events from external_calendars) = 2 and (select last_error from external_calendars) is null, 'pobrane: 2 wydarzenia');
select pg_temp.ok((select count(*) from calendars_to_sync()) = 0 and (select count(*) from calendars_to_sync('11111111-1111-1111-1111-111111111111')) = 1, 'harmonogram pomija świeże, przycisk pobiera zawsze');
select save_external_busy('11111111-1111-1111-1111-111111111111', null, 'Kalendarz odpowiedział błędem 500');
select pg_temp.ok((select events from external_calendars) = 2 and (select count(*) from external_busy) = 2 and (select last_error from external_calendars) like '%500', 'błąd pobrania: zostają poprzednie terminy');

set role authenticated;
set request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","email":"inny.trener@moveyou.test"}';
select pg_temp.ok((select count(*) from external_busy) = 0 and (select count(*) from external_calendars) = 0, 'inny trener nie widzi cudzego kalendarza');
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
select pg_temp.ok((select count(*) from external_busy where title = 'Basen') = 1, 'trener widzi swoje wydarzenia z tytułem');

-- podopieczny: zajęte godziny bez tytułów; prośba o zajęty termin odrzucona
set request.jwt.claims = '{"sub":"77777777-7777-7777-7777-777777777777","email":"kasia@moveyou.test"}';
select pg_temp.ok((select count(*) from external_busy) = 0, 'podopieczny nie widzi wydarzeń trenera');
select pg_temp.ok(exists (select 1 from trainer_busy() b where b.start = pg_temp.day(3,'12:00') and b.duration_min = 90), 'zajęta godzina z Google w terminach trenera');
select pg_temp.fails(format($$select request_session('kal-r1', %L, 60, '')$$, pg_temp.day(3,'13:00')), 'prośba w czasie wydarzenia z Google odrzucona', '%zajęty%');
select pg_temp.fails(format($$select request_session('kal-r2', %L, 60, '')$$, pg_temp.day(8,'10:00')), 'prośba w dniu urlopu odrzucona', '%zajęty%');
select request_session('kal-r3', pg_temp.day(3,'14:00'), 60, '');
select pg_temp.ok(exists (select 1 from sessions where id = 'kal-r3'), 'prośba tuż po wydarzeniu przechodzi');
reset role;

-- trener może sam wpisać sesję w zajętym czasie (to jego decyzja); odłączenie czyści wszystko
set role authenticated;
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
insert into sessions (id, client_id, data) values ('kal-t', 'c3', jsonb_build_object('id','kal-t','clientId','c3','start', pg_temp.day(3,'12:30'),'durationMin',60,'kind','1:1','status','confirmed','createdBy','trainer'));
select remove_external_calendar();
reset role;
select pg_temp.ok((select count(*) from external_busy) = 0 and (select count(*) from external_calendars) = 0, 'odłączenie usuwa adres i zajęte terminy');
delete from sessions where id like 'kal-%';
