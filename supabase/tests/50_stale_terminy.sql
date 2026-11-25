\set ON_ERROR_STOP 1
-- Stałe terminy i odwoływanie. Uruchom po 10_dostep.sql i 30_para.sql (trener, Tomek c1, Anna c2, Kasia c3).
create or replace function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if not cond then raise exception 'NIE PRZESZŁO: %', msg; end if; raise notice 'OK  %', msg; end $$;
grant execute on function pg_temp.ok(boolean, text) to authenticated;
create or replace function pg_temp.at(days int, hhmm text) returns text language sql as $$
  select to_char((now() at time zone 'Europe/Warsaw')::date + days, 'YYYY-MM-DD') || 'T' || hhmm $$;
create or replace function pg_temp.in_hours(h int) returns text language sql as $$
  select to_char((now() at time zone 'Europe/Warsaw') + make_interval(hours => h), 'YYYY-MM-DD"T"HH24:MI') $$;
grant execute on function pg_temp.at(int, text) to authenticated;
grant execute on function pg_temp.in_hours(int) to authenticated;

-- === trener: stały termin Tomka i wygenerowane sesje ===
set role authenticated;
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
insert into session_series (id, client_id, data) values ('ser1', 'c1', '{"id":"ser1","clientId":"c1","weekday":2,"time":"18:00","durationMin":60,"kind":"1:1","status":"active"}');
insert into sessions (id, client_id, data) values
  ('ser1-a', 'c1', jsonb_build_object('id','ser1-a','clientId','c1','seriesId','ser1','start', pg_temp.at(5,'18:00'),'durationMin',60,'kind','1:1','status','confirmed')),
  ('ser1-b', 'c1', jsonb_build_object('id','ser1-b','clientId','c1','seriesId','ser1','start', pg_temp.in_hours(5),'durationMin',60,'kind','1:1','status','confirmed')),
  ('ser1-c', 'c1', jsonb_build_object('id','ser1-c','clientId','c1','seriesId','ser1','start', pg_temp.at(12,'18:00'),'durationMin',60,'kind','1:1','status','confirmed')),
  ('para-x', 'c1', jsonb_build_object('id','para-x','clientId','c1','partnerIds',jsonb_build_array('c2'),'start', pg_temp.at(6,'09:00'),'durationMin',60,'kind','para','status','confirmed'));
-- drugi trener nie dopisze stałego terminu cudzemu klientowi
set request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","email":"inny.trener@moveyou.test"}';
do $$ begin
  begin insert into session_series (id, client_id, data) values ('evil-ser', 'c1', '{}'); raise exception 'cudzy klient w stałym terminie';
  exception when insufficient_privilege or check_violation then raise notice 'OK  drugi trener nie utworzy stałego terminu cudzemu klientowi'; end;
end $$;
select pg_temp.ok((select count(*) from session_series) = 0, 'drugi trener nie widzi cudzych stałych terminów');

-- === Tomek: widzi stały termin, odwołuje za darmo i po terminie ===
set request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","email":"tomek@moveyou.test"}';
select pg_temp.ok((select count(*) from session_series where id = 'ser1') = 1, 'klient widzi swój stały termin');
select cancel_my_session('ser1-a');
select cancel_my_session('ser1-b');
reset role;
select pg_temp.ok((select data ->> 'status' from sessions where id = 'ser1-a') = 'cancelled' and (select (data ->> 'lateCancel')::boolean from sessions where id = 'ser1-a') = false, 'odwołanie ponad 24 h przed: za darmo');
select pg_temp.ok((select (data ->> 'lateCancel')::boolean from sessions where id = 'ser1-b') = true and (select data ->> 'cancelledBy' from sessions where id = 'ser1-b') = 'client', 'odwołanie później niż 24 h przed: dozwolone, oznaczone jako płatne');

-- === sesja w parze: Anna odwołuje tylko siebie, potem Tomek – sesja odwołana ===
set role authenticated;
set request.jwt.claims = '{"sub":"66666666-6666-6666-6666-666666666666","email":"anna@moveyou.test"}';
select cancel_my_session('para-x');
reset role;
select pg_temp.ok((select data ->> 'status' from sessions where id = 'para-x') = 'confirmed' and (select data -> 'absentIds' from sessions where id = 'para-x') = '["c2"]', 'druga osoba z pary odwołuje tylko siebie');
set role authenticated;
set request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","email":"tomek@moveyou.test"}';
select cancel_my_session('para-x');
reset role;
select pg_temp.ok((select data ->> 'status' from sessions where id = 'para-x') = 'cancelled', 'gdy odwołają obie osoby, sesja w parze jest odwołana');

-- === Kasia nie odwoła cudzej sesji ===
set role authenticated;
set request.jwt.claims = '{"sub":"77777777-7777-7777-7777-777777777777","email":"kasia@moveyou.test"}';
do $$ begin
  begin perform cancel_my_session('ser1-c'); raise exception 'Kasia odwołała cudzą sesję';
  exception when raise_exception then if sqlerrm like '%Nie znaleziono%' then raise notice 'OK  obca osoba nie odwoła cudzej sesji'; else raise; end if; end;
end $$;

-- === Tomek prosi o stały termin i kończy swój stały termin ===
set request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","email":"tomek@moveyou.test"}';
select request_series('ser-req', 3, '12:00', 60, 'Środy w południe?');
select pg_temp.ok((select data ->> 'status' from session_series where id = 'ser-req') = 'requested', 'prośba o stały termin zapisana jako requested');
do $$ begin
  begin perform request_series('ser-bad', 3, '23:00', 60, ''); raise exception 'termin poza godzinami przeszedł';
  exception when raise_exception then if sqlerrm like '%poza godzinami%' then raise notice 'OK  stały termin poza godzinami pracy odrzucony'; else raise; end if; end;
end $$;
select end_my_series('ser1');
reset role;
select pg_temp.ok((select data ->> 'status' from session_series where id = 'ser1') = 'ended', 'klient kończy stały termin');
select pg_temp.ok((select data ->> 'status' from sessions where id = 'ser1-c') = 'cancelled', 'przyszłe terminy zakończonego stałego terminu są odwołane');
\echo TESTY STAŁYCH TERMINÓW ZAKOŃCZONE
