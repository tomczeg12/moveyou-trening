\set ON_ERROR_STOP 1
-- Jedno konto, dwa profile (u dwóch trenerów) i prośba o termin w parze.
-- Uruchom po 10_dostep.sql i 30_para.sql (Tomek c1 u trenera, pakiet w parze para1: c1 + c2).
create or replace function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if not cond then raise exception 'NIE PRZESZŁO: %', msg; end if; raise notice 'OK  %', msg; end $$;
grant execute on function pg_temp.ok(boolean, text) to authenticated;

-- Tomek ma też nowszy profil u drugiego trenera (np. zmienił trenera)
reset role;
insert into clients (id, trainer_id, client_id, user_id, data) values
  ('c-inny', '33333333-3333-3333-3333-333333333333', 'c-inny', '22222222-2222-2222-2222-222222222222',
   jsonb_build_object('id', 'c-inny', 'name', 'Tomek', 'email', 'tomek@moveyou.test', 'status', 'active', 'createdAt', (extract(epoch from now()) * 1000)::bigint + 1000));
update trainer_settings set data = data || '{"slotMin":45}' where trainer_id = '33333333-3333-3333-3333-333333333333';

set role authenticated;
set request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","email":"tomek@moveyou.test"}';
select pg_temp.ok((select count(*) from my_profiles()) = 2, 'konto z dwoma profilami widzi oba (z nazwą trenera)');
select pg_temp.ok((select id from my_profiles() where current) = 'c-inny', 'bez wyboru aktywny jest najnowszy profil');
select pg_temp.ok((select trainer_name from my_profiles() where id = 'c-inny') = 'Inny trener', 'profil pokazuje imię trenera');
select pg_temp.ok(trainer_availability() ->> 'slotMin' = '45', 'godziny pracy są trenera z aktywnego profilu');

select choose_profile('c1');
select pg_temp.ok((select id from my_profiles() where current) = 'c1', 'klient przełącza się na drugi profil');
select pg_temp.ok(trainer_availability() ->> 'slotMin' = '60', 'po przełączeniu godziny pracy drugiego trenera');
do $$ begin
  begin perform choose_profile('c2'); raise exception 'wybrano cudzy profil';
  exception when insufficient_privilege then raise notice 'OK  nie można wybrać cudzego profilu'; end;
end $$;

-- prośba o termin idzie do aktywnego profilu i (pakiet w parze) od razu obejmuje drugą osobę
do $$
declare d date := (now() at time zone 'Europe/Warsaw')::date + 3;
begin
  while extract(isodow from d) > 5 loop d := d + 1; end loop;
  perform request_session('prosba-para', to_char(d, 'YYYY-MM-DD') || 'T15:00', 60, '');
end $$;
reset role;
select pg_temp.ok((select client_id from sessions where id = 'prosba-para') = 'c1' and (select trainer_id from sessions where id = 'prosba-para') = '11111111-1111-1111-1111-111111111111', 'prośba trafia do trenera z aktywnego profilu');
select pg_temp.ok((select data -> 'partnerIds' from sessions where id = 'prosba-para') = '["c2"]'::jsonb and (select data ->> 'kind' from sessions where id = 'prosba-para') = 'para', 'prośba z pakietem w parze od razu obejmuje drugą osobę');

-- zarchiwizowany profil nie jest domyślny
update clients set data = data || '{"status":"archived"}' where id = 'c-inny';
delete from client_profile_choice;
set role authenticated;
set request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","email":"tomek@moveyou.test"}';
select pg_temp.ok((select id from my_profiles() where current) = 'c1' and (select count(*) from my_profiles()) = 1, 'zarchiwizowany profil nie jest aktywny ani na liście');
reset role;
\echo TESTY AKTYWNEGO PROFILU ZAKOŃCZONE
