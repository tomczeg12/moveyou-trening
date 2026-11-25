\set ON_ERROR_STOP 1
-- Wspólna biblioteka planów. Uruchom po 10_dostep.sql (trener, inny trener, klient c1 = tomek@moveyou.test).
create or replace function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if not cond then raise exception 'NIE PRZESZŁO: %', msg; end if; raise notice 'OK  %', msg; end $$;
grant execute on function pg_temp.ok(boolean, text) to authenticated;
update public.trainers set name = 'Ania Trenerka' where email = 'trener@moveyou.test';

-- === trener 1: szablon udostępniony, prywatny i plan klienta oznaczony jako shared (nie może wyciec) ===
set role authenticated;
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
insert into exercises (id, data) values ('ex-lib', '{"id":"ex-lib","name":"Martwy ciąg","muscles":["plecy"]}') on conflict do nothing;
insert into programs (id, client_id, data) values
  ('t-pub', null, '{"id":"t-pub","kind":"template","shared":true,"name":"Siła 8 tyg.","trainings":[{"id":"tr","name":"T1","items":[{"id":"i1","exerciseId":"ex-lib"},{"id":"i2","exerciseId":"e1"}]}]}'),
  ('t-priv', null, '{"id":"t-priv","kind":"template","name":"Mój prywatny","trainings":[]}'),
  ('p-cli', 'c1', '{"id":"p-cli","kind":"client","clientId":"c1","shared":true,"name":"Plan Tomka","trainings":[]}');
select pg_temp.ok((select count(*) from shared_templates() where mine) = 1, 'autor widzi swój udostępniony szablon jako własny');

-- === inny trener: widzi tylko udostępniony szablon, z autorem i ćwiczeniami, nie może go zmienić ===
set request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","email":"inny.trener@moveyou.test"}';
select pg_temp.ok((select array_agg(id order by id) from shared_templates()) = array['t-pub'], 'inny trener widzi tylko udostępniony szablon (bez prywatnego i planu klienta)');
select pg_temp.ok((select author from shared_templates() where id = 't-pub') = 'Ania Trenerka', 'biblioteka podaje autora');
select pg_temp.ok((select jsonb_array_length(exercises) from shared_templates() where id = 't-pub') = 2, 'biblioteka podaje opisy użytych ćwiczeń');
select pg_temp.ok(not (select mine from shared_templates() where id = 't-pub'), 'cudzy szablon nie jest oznaczony jako własny');
update programs set data = '{}' where id = 't-pub';
delete from programs where id = 't-pub';
reset role;
select pg_temp.ok((select data ->> 'name' from programs where id = 't-pub') = 'Siła 8 tyg.', 'inny trener nie zmieni ani nie usunie cudzego szablonu');

-- === podopieczny i konto spoza listy: brak dostępu do biblioteki ===
set role authenticated;
set request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","email":"tomek@moveyou.test"}';
do $$ begin
  begin perform * from shared_templates(); raise exception 'podopieczny widzi bibliotekę';
  exception when insufficient_privilege then raise notice 'OK  podopieczny nie ma dostępu do biblioteki'; end;
end $$;

-- === autor wyłącza udostępnianie ===
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
update programs set data = data - 'shared' where id = 't-pub';
set request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","email":"inny.trener@moveyou.test"}';
select pg_temp.ok((select count(*) from shared_templates()) = 0, 'po wyłączeniu udostępniania szablon znika z biblioteki');
reset role;
\echo TESTY BIBLIOTEKI ZAKOŃCZONE
