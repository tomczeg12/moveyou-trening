\set ON_ERROR_STOP 1
-- Zgłoszenia, lista oczekujących, widok studia. Uruchom po 10–50 (trener, inny trener, admin, Tomek c1, Kasia c3).
create or replace function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if not cond then raise exception 'NIE PRZESZŁO: %', msg; end if; raise notice 'OK  %', msg; end $$;
grant execute on function pg_temp.ok(boolean, text) to authenticated;
insert into auth.users (id, email) values ('11111111-1111-1111-1111-111111111111', 'trener@moveyou.test'), ('33333333-3333-3333-3333-333333333333', 'inny.trener@moveyou.test') on conflict do nothing;

-- === zgłoszenia ===
set role authenticated;
set request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","email":"tomek@moveyou.test"}';
insert into feedback (id, data) values ('f1', '{"kind":"problem","text":"Nie wczytuje planu"}');
select pg_temp.ok((select count(*) from feedback) = 0, 'podopieczny dodaje zgłoszenie, ale nie czyta zgłoszeń');
do $$ begin
  begin insert into feedback (id, user_id, data) values ('f-fake', '11111111-1111-1111-1111-111111111111', '{}'); raise exception 'podszył się pod innego';
  exception when insufficient_privilege or check_violation then raise notice 'OK  nie można dodać zgłoszenia jako ktoś inny'; end;
end $$;
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
select pg_temp.ok((select count(*) from feedback) = 0, 'zwykły trener nie czyta zgłoszeń');
set request.jwt.claims = '{"sub":"99999999-9999-9999-9999-999999999999","email":"admin@moveyou.test"}';
select pg_temp.ok((select count(*) from feedback) = 1, 'administrator czyta zgłoszenia');
update feedback set data = data || '{"done":true}' where id = 'f1';
select pg_temp.ok((select (data ->> 'done')::boolean from feedback where id = 'f1'), 'administrator oznacza zgłoszenie jako załatwione');

-- === lista oczekujących ===
set request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","email":"tomek@moveyou.test"}';
select join_waitlist('w1', to_char((now() at time zone 'Europe/Warsaw')::date + 3, 'YYYY-MM-DD') || 'T10:00', 60);
select pg_temp.ok((select count(*) from waitlist) = 1, 'podopieczny zapisuje się na listę oczekujących i widzi swój wpis');
do $$ begin
  begin insert into waitlist (id, trainer_id, client_id, data) values ('w-hack', '11111111-1111-1111-1111-111111111111', 'c3', '{}'); raise exception 'wpis za kogoś innego';
  exception when insufficient_privilege or check_violation then raise notice 'OK  podopieczny nie dopisze innej osoby'; end;
  begin perform join_waitlist('w-old', '2020-01-01T10:00', 60); raise exception 'przeszły termin przeszedł';
  exception when raise_exception then raise notice 'OK  przeszły termin odrzucony'; end;
end $$;
set request.jwt.claims = '{"sub":"77777777-7777-7777-7777-777777777777","email":"kasia@moveyou.test"}';
select pg_temp.ok((select count(*) from waitlist) = 0, 'inny podopieczny nie widzi cudzych wpisów');
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
select pg_temp.ok((select count(*) from waitlist) = 1, 'trener widzi listę oczekujących swoich klientów');
set request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","email":"inny.trener@moveyou.test"}';
select pg_temp.ok((select count(*) from waitlist) = 0, 'inny trener nie widzi cudzej listy');
set request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","email":"tomek@moveyou.test"}';
delete from waitlist where id = 'w1';
select pg_temp.ok((select count(*) from waitlist) = 0, 'podopieczny wypisuje się z listy');

-- === widok studia ===
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
do $$ begin
  begin perform studio_overview('2000-01-01', '2100-01-01'); raise exception 'trener widzi studio';
  exception when insufficient_privilege then raise notice 'OK  zwykły trener nie widzi widoku studia'; end;
end $$;
set request.jwt.claims = '{"sub":"99999999-9999-9999-9999-999999999999","email":"admin@moveyou.test"}';
select pg_temp.ok(jsonb_array_length(studio_overview('2000-01-01', '2100-01-01') -> 'sessions') > 0 and jsonb_array_length(studio_overview('2000-01-01', '2100-01-01') -> 'trainers') >= 2, 'administrator widzi sesje i trenerów całego studia');
select pg_temp.ok((select bool_and(x ? 'trainerId') from jsonb_array_elements(studio_overview('2000-01-01', '2100-01-01') -> 'sessions') x), 'każda sesja ma trenera');
reset role;
\echo TESTY ZGŁOSZEŃ I STUDIA ZAKOŃCZONE
