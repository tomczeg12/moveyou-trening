\set ON_ERROR_STOP 1
-- Administrator przypisuje nowych podopiecznych trenerowi; trener nie widzi cudzych; lista klientów studia z planem.
-- Uruchom po 27 (admin@ = 9999 – administrator i trener, trener 1111, inny trener 3333, obcy 4444).
create or replace function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if not cond then raise exception 'NIE PRZESZŁO: %', msg; end if; raise notice 'OK  %', msg; end $$;
grant execute on function pg_temp.ok(boolean, text) to authenticated;
create or replace function pg_temp.fails(sql text, msg text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then raise notice 'OK  %', msg; return; end;
  raise exception 'NIE PRZESZŁO: %', msg;
end $$;
grant execute on function pg_temp.fails(text, text) to authenticated;

set role authenticated;
set request.jwt.claims = '{"sub":"99999999-9999-9999-9999-999999999999","email":"admin@moveyou.test"}';
select pg_temp.ok(admin_create_clients('11111111-1111-1111-1111-111111111111', '[{"id":"org-1","name":" Nowa Klientka ","email":"Nowa@Test.pl"},{"name":""}]') = 1, 'administrator dodaje podopieczną trenerowi (puste pozycje pominięte)');
select pg_temp.fails($$select admin_create_clients('44444444-4444-4444-4444-444444444444', '[{"name":"x"}]')$$, 'nie można przypisać klienta osobie, która nie jest trenerem');
select pg_temp.ok(exists (select 1 from jsonb_array_elements(studio_clients()) x where x ->> 'id' = 'org-1' and x ? 'plan' and x ? 'toReview'), 'lista klientów studia z planem i treningami do przejrzenia');
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
select pg_temp.ok((select data ->> 'name' from clients where id = 'org-1') = 'Nowa Klientka' and (select data ->> 'email' from clients where id = 'org-1') = 'nowa@test.pl', 'trener widzi nowego podopiecznego u siebie');
select pg_temp.fails($$select admin_create_clients('11111111-1111-1111-1111-111111111111', '[{"name":"x"}]')$$, 'trener bez roli administratora nie przypisuje klientów');
set request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","email":"inny.trener@moveyou.test"}';
select pg_temp.ok((select count(*) from clients where id = 'org-1') = 0, 'inny trener nie widzi cudzego podopiecznego');
reset role;
delete from clients where id = 'org-1';
