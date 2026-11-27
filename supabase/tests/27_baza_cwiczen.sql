\set ON_ERROR_STOP 1
-- Wspólna baza ćwiczeń studia: właściciel tworzy bazę i łączy duplikaty trenerów; trener widzi bazę studia
-- (bez zmian), dodaje własne; podopieczny widzi ćwiczenia studia. Uruchom po 26 (admin@ = 9999, trener 1111, c1, c3).
create or replace function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if not cond then raise exception 'NIE PRZESZŁO: %', msg; end if; raise notice 'OK  %', msg; end $$;
grant execute on function pg_temp.ok(boolean, text) to authenticated;
create or replace function pg_temp.fails(sql text, msg text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then raise notice 'OK  %', msg; return; end;
  raise exception 'NIE PRZESZŁO: %', msg;
end $$;
grant execute on function pg_temp.fails(text, text) to authenticated;
create temp table r (k text primary key, v jsonb);
grant all on r to authenticated;

set role authenticated;
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
insert into exercises (id, data) values ('bx-przysiad-t1', '{"id":"bx-przysiad-t1","name":" przysiad ze sztangą"}'), ('bx-wlasne', '{"id":"bx-wlasne","name":"Moje ćwiczenie"}');
insert into programs (id, client_id, data) values ('bx-plan', 'c1', '{"id":"bx-plan","kind":"client","clientId":"c1","trainings":[{"id":"t","items":[{"id":"i1","exerciseId":"bx-przysiad-t1"},{"id":"i2","exerciseId":"bx-wlasne"}]}]}');
insert into workout_logs (id, client_id, data) values ('bx-log', 'c1', '{"id":"bx-log","programId":"bx-plan","sets":[{"itemId":"i1","exerciseId":"bx-przysiad-t1","n":1,"kg":60,"reps":5}]}');
select pg_temp.fails($$insert into exercises (id, data, studio) values ('bx-zly', '{"name":"x"}', true)$$, 'trener nie doda ćwiczenia do bazy studia');
select pg_temp.fails($$select studio_build_exercise_base('[]')$$, 'trener nie tworzy bazy studia');

-- właściciel: baza studia z ćwiczeń startowych + połączenie duplikatów
set request.jwt.claims = '{"sub":"99999999-9999-9999-9999-999999999999","email":"admin@moveyou.test"}';
insert into r values ('b', studio_build_exercise_base('[{"id":"bx-przysiad","name":"Przysiad ze sztangą"},{"id":"bx-rdl","name":"RDL"}]'));
select pg_temp.ok((select (v ->> 'merged')::int from r where k = 'b') = 1, 'duplikat trenera połączony z ćwiczeniem studia (ta sama nazwa)');
reset role;
select pg_temp.ok((select data -> 'trainings' -> 0 -> 'items' -> 0 ->> 'exerciseId' from programs where id = 'bx-plan') = 'bx-przysiad'
  and (select data -> 'trainings' -> 0 -> 'items' -> 1 ->> 'exerciseId' from programs where id = 'bx-plan') = 'bx-wlasne', 'plan przepięty na ćwiczenie studia, własne ćwiczenie bez zmian');
select pg_temp.ok((select data -> 'sets' -> 0 ->> 'exerciseId' from workout_logs where id = 'bx-log') = 'bx-przysiad', 'trening przepięty na ćwiczenie studia');
select pg_temp.ok(not exists (select 1 from exercises where id = 'bx-przysiad-t1') and exists (select 1 from exercises where id = 'bx-wlasne' and not studio), 'kopia usunięta, własne ćwiczenie zostaje');
select pg_temp.ok((select count(*) from private.exercise_merge_backup where row_id in ('bx-przysiad-t1', 'bx-plan', 'bx-log')) = 3, 'kopia zapasowa zmienionych danych');

-- trener: widzi bazę studia, nie zmienia jej
set role authenticated;
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
select pg_temp.ok((select count(*) from exercises where id in ('bx-przysiad', 'bx-rdl')) = 2, 'trener widzi bazę studia');
update exercises set data = '{"name":"zmienione"}' where id = 'bx-przysiad';
set request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","email":"inny.trener@moveyou.test"}';
select pg_temp.ok((select count(*) from exercises where id = 'bx-rdl') = 1, 'inny trener też widzi bazę studia');
set request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","email":"tomek@moveyou.test"}';
select pg_temp.ok((select count(*) from exercises where id = 'bx-rdl') = 1, 'podopieczny widzi ćwiczenia studia (plan z bazy studia)');
set request.jwt.claims = '{"sub":"44444444-4444-4444-4444-444444444444","email":"obcy@moveyou.test"}';
select pg_temp.ok((select count(*) from exercises where studio) = 0, 'konto spoza studia nie widzi bazy');
set request.jwt.claims = '{"sub":"99999999-9999-9999-9999-999999999999","email":"admin@moveyou.test"}';
update exercises set data = data || '{"cues":"plecy proste"}' where id = 'bx-rdl';
reset role;
select pg_temp.ok((select data ->> 'name' from exercises where id = 'bx-przysiad') = 'Przysiad ze sztangą' and (select data ->> 'cues' from exercises where id = 'bx-rdl') = 'plecy proste', 'trener nie zmienił ćwiczenia studia, właściciel tak');
delete from workout_logs where id = 'bx-log'; delete from programs where id = 'bx-plan'; delete from exercises where id like 'bx-%';
