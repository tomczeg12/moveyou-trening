\set ON_ERROR_STOP 1
-- Trening na żywo: podopieczna (Kasia c3 / 7777) zaczyna w aplikacji, trener (1111) dołącza w panelu.
create or replace function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if not cond then raise exception 'NIE PRZESZŁO: %', msg; end if; raise notice 'OK  %', msg; end $$;
grant execute on function pg_temp.ok(boolean, text) to authenticated;
create or replace function pg_temp.fails(sql text, msg text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then raise notice 'OK  %', msg; return; end;
  raise exception 'NIE PRZESZŁO: %', msg;
end $$;
grant execute on function pg_temp.fails(text, text) to authenticated;
create or replace function pg_temp.set(item text, n int, kg numeric, at bigint) returns jsonb language sql as $$
  select jsonb_build_object('itemId', item, 'exerciseId', 'ex', 'n', n, 'kg', kg, 'reps', 10, 'rir', null, 'at', at) $$;
grant execute on function pg_temp.set(text, int, numeric, bigint) to authenticated;
create temp table r (k text primary key, v jsonb);
grant all on r to authenticated;
reset role;
delete from live_workouts;

set role authenticated;
-- Kasia zaczyna
set request.jwt.claims = '{"sub":"77777777-7777-7777-7777-777777777777","email":"kasia@moveyou.test"}';
select live_put('c3', jsonb_build_object('logId','L1','programId','p','trainingId','t1','week',2,'startedAt',1,'sets',jsonb_build_array(pg_temp.set('A1',1,40,100))), 'client');
-- trener otwiera tryb sesji ze swoim szkicem: dołącza do treningu Kasi
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
insert into r values ('join', live_put('c3', jsonb_build_object('logId','L2','programId','p','trainingId','t2','week',2,'startedAt',5,'sets','[]'::jsonb), 'trainer'));
select pg_temp.ok((select v ->> 'logId' from r where k = 'join') = 'L1' and (select v ->> 'trainingId' from r where k = 'join') = 't1', 'trener dołącza do treningu zaczętego przez podopieczną');
-- trener poprawia serię 1 i zapisuje serię 2
insert into r values ('t', live_put('c3', jsonb_build_object('logId','L1','programId','p','trainingId','t1','week',2,'startedAt',1,'sets',jsonb_build_array(pg_temp.set('A1',1,42.5,200), pg_temp.set('A1',2,42.5,210))), 'trainer'));
select pg_temp.ok(jsonb_array_length((select v -> 'sets' from r where k = 't')) = 2 and (select v -> 'trainerJoinedAt' from r where k = 't') is not null, 'serie trenera dopisane, widać że trener dołączył');
-- Kasia wysyła swoją starszą wersję serii 1: zostaje poprawka trenera
set request.jwt.claims = '{"sub":"77777777-7777-7777-7777-777777777777","email":"kasia@moveyou.test"}';
insert into r values ('k', live_put('c3', jsonb_build_object('logId','L1','programId','p','trainingId','t1','week',2,'startedAt',1,'sets',jsonb_build_array(pg_temp.set('A1',1,40,100), pg_temp.set('B1',1,20,300))), 'client'));
select pg_temp.ok((select (s ->> 'kg')::numeric from r, jsonb_array_elements(v -> 'sets') s where k = 'k' and s ->> 'itemId' = 'A1' and (s ->> 'n')::int = 1) = 42.5, 'przy tej samej serii wygrywa nowsza zmiana');
select pg_temp.ok(jsonb_array_length((select v -> 'sets' from r where k = 'k')) = 3, 'serie obu stron razem (3)');
-- cofnięta seria zostaje znacznikiem i nie wraca ze starszej kopii
select live_put('c3', jsonb_build_object('logId','L1','trainingId','t1','week',2,'sets',jsonb_build_array(pg_temp.set('B1',1,20,400) || '{"removed":true}')), 'client');
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
insert into r values ('rm', live_put('c3', jsonb_build_object('logId','L1','trainingId','t1','week',2,'sets',jsonb_build_array(pg_temp.set('B1',1,20,300))), 'trainer'));
select pg_temp.ok((select (s ->> 'removed')::boolean from r, jsonb_array_elements(v -> 'sets') s where k = 'rm' and s ->> 'itemId' = 'B1') = true, 'cofnięta seria nie wraca ze starszej kopii');

-- obcy nie widzą treningu
set request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","email":"inny.trener@moveyou.test"}';
select pg_temp.fails($$select live_get('c3')$$, 'inny trener nie widzi treningu cudzego klienta');
set request.jwt.claims = '{"sub":"66666666-6666-6666-6666-666666666666","email":"anna@moveyou.test"}';
select pg_temp.fails($$select live_get('c3')$$, 'inny podopieczny nie widzi treningu Kasi');
select pg_temp.fails($$select * from live_workouts$$, 'tabela niedostępna wprost');

-- trener kończy: Kasia widzi koniec i nie wskrzesi treningu; następny trening zaczyna się od nowa
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
select live_end('c3', 'L1', 'trainer');
set request.jwt.claims = '{"sub":"77777777-7777-7777-7777-777777777777","email":"kasia@moveyou.test"}';
select pg_temp.ok((select live_get('c3') -> 'finished' ->> 'by') = 'trainer', 'podopieczna widzi, że trener zakończył i zapisał trening');
insert into r values ('after', live_put('c3', jsonb_build_object('logId','L1','trainingId','t1','week',2,'sets',jsonb_build_array(pg_temp.set('C1',1,10,500))), 'client'));
select pg_temp.ok((select v -> 'finished' from r where k = 'after') is not null and jsonb_array_length((select v -> 'sets' from r where k = 'after')) = 3, 'zakończony trening nie przyjmuje serii');
insert into r values ('new', live_put('c3', jsonb_build_object('logId','L3','programId','p','trainingId','t2','week',3,'startedAt',9,'sets','[]'::jsonb), 'client'));
select pg_temp.ok((select v ->> 'logId' from r where k = 'new') = 'L3' and (select v -> 'finished' from r where k = 'new') is null, 'kolejny trening zaczyna się od nowa');
reset role;
delete from live_workouts;

-- trening z ćwiczeniem spoza bazy trenera (plan sprzed przeniesienia klienta): ćwiczenie z planu po pozycji
reset role;
insert into exercises (id, trainer_id, data) values ('fx-ex', '11111111-1111-1111-1111-111111111111', '{"id":"fx-ex","name":"Ćwiczenie trenera"}') on conflict do nothing;
insert into programs (id, trainer_id, client_id, data) values ('fx-p', '11111111-1111-1111-1111-111111111111', 'c3', '{"id":"fx-p","kind":"client","clientId":"c3","trainings":[{"id":"t","items":[{"id":"it1","exerciseId":"fx-ex"}]}]}') on conflict do nothing;
insert into workout_logs (id, trainer_id, client_id, data) values ('fx-log', '11111111-1111-1111-1111-111111111111', 'c3', '{"id":"fx-log","programId":"fx-p","sets":[{"itemId":"it1","exerciseId":"stare-id","n":1,"kg":10,"reps":8},{"itemId":"brak","exerciseId":"inne","n":1,"kg":5,"reps":5}]}');
select pg_temp.ok((select data -> 'sets' -> 0 ->> 'exerciseId' from workout_logs where id = 'fx-log') = 'fx-ex', 'seria ze starym ćwiczeniem dostaje ćwiczenie z planu');
select pg_temp.ok((select data -> 'sets' -> 1 ->> 'exerciseId' from workout_logs where id = 'fx-log') = 'inne' and jsonb_array_length((select data -> 'sets' from workout_logs where id = 'fx-log')) = 2, 'seria spoza planu bez zmian, żadna nie ginie');
delete from workout_logs where id = 'fx-log'; delete from programs where id = 'fx-p'; delete from exercises where id = 'fx-ex';
