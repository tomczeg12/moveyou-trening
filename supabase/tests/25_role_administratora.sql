\set ON_ERROR_STOP 1
-- Role w studiu: administrator bez roli trenera, przekazanie uprawnień, wgląd w klientów wszystkich trenerów.
-- Uruchom po 20_administrator.sql (admin@moveyou.test = 9999, trener 1111 z klientem c1).
create or replace function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if not cond then raise exception 'NIE PRZESZŁO: %', msg; end if; raise notice 'OK  %', msg; end $$;
grant execute on function pg_temp.ok(boolean, text) to authenticated;
create or replace function pg_temp.fails(sql text, msg text, pat text) returns void language plpgsql as $$
begin
  begin execute sql;
  exception when others then
    if sqlerrm not like pat then raise exception 'NIE PRZESZŁO: % (inny błąd: %)', msg, sqlerrm; end if;
    raise notice 'OK  %', msg; return;
  end;
  raise exception 'NIE PRZESZŁO: %', msg;
end $$;
grant execute on function pg_temp.fails(text, text, text) to authenticated;
insert into auth.users (id, email) values ('88888888-8888-8888-8888-888888888888', 'szef@moveyou.test') on conflict do nothing;

set role authenticated;
set request.jwt.claims = '{"sub":"99999999-9999-9999-9999-999999999999","email":"admin@moveyou.test"}';
select pg_temp.fails($$select add_trainer('nikt@moveyou.test', 'Nikt', false, false)$$, 'osoba bez żadnej roli odrzucona', '%rolę%');
select add_trainer('szef@moveyou.test', 'Szef studia', false, true);
select pg_temp.ok((select is_admin and not is_trainer from list_trainers() where email = 'szef@moveyou.test'), 'administrator bez roli trenera dodany');

-- szef: administrator, ale nie trener
set request.jwt.claims = '{"sub":"88888888-8888-8888-8888-888888888888","email":"szef@moveyou.test"}';
select pg_temp.ok(is_admin() and not is_trainer(), 'szef jest administratorem, nie trenerem');
select pg_temp.ok((select count(*) from clients) = 0, 'administrator bez roli trenera nie ma własnych klientów w panelu trenera');
select pg_temp.ok(jsonb_array_length(studio_clients()) >= 1 and exists (select 1 from jsonb_array_elements(studio_clients()) x where x ->> 'id' = 'c1' and x ->> 'trainerName' is not null), 'administrator widzi klientów wszystkich trenerów z nazwą trenera');
select pg_temp.ok((studio_clients('c1') -> 'client' ->> 'id') = 'c1' and jsonb_typeof(studio_clients('c1') -> 'logs') = 'array' and jsonb_typeof(studio_clients('c1') -> 'exercises') = 'array', 'administrator widzi szczegóły klienta: plany, treningi, ćwiczenia');
select pg_temp.ok(jsonb_typeof(studio_client_stats() -> 'programs') = 'array' and jsonb_typeof(studio_client_stats() -> 'packages') = 'array'
  and not exists (select 1 from jsonb_array_elements(studio_client_stats() -> 'logs') l where jsonb_array_length(l -> 'sets') > 0),
  'administrator dostaje dane do listy klientów studia (treningi bez serii)');
select pg_temp.fails($$insert into clients (id, client_id, data) values ('szef-x', 'szef-x', '{"name":"x"}')$$, 'administrator bez roli trenera nie dopisze klienta', '%');

-- trener nie widzi studia
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
select pg_temp.fails($$select studio_clients()$$, 'trener nie widzi klientów innych trenerów', '%tylko dla administratora%');
select pg_temp.fails($$select studio_client_stats()$$, 'trener nie dostaje danych całego studia', '%administrator%');

-- administrator archiwizuje i usuwa klienta innego trenera (para u drugiego klienta zostaje bez tej osoby)
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
insert into clients (id, client_id, data) values ('del-1', 'del-1', '{"name":"Do usunięcia","status":"active"}'), ('del-2', 'del-2', '{"name":"Zostaje","status":"active"}');
insert into packages (id, client_id, data) values ('del-pk', 'del-2', '{"name":"Para","sessions":8,"partnerIds":["del-1"]}'), ('del-pk1', 'del-1', '{"name":"Własny","sessions":4}');
select pg_temp.fails($$select admin_delete_client('del-1')$$, 'trener nie użyje funkcji administratora', '%administrator%');
set request.jwt.claims = '{"sub":"88888888-8888-8888-8888-888888888888","email":"szef@moveyou.test"}';
select pg_temp.fails($$select admin_delete_client('del-1')$$, 'aktywnego klienta nie da się usunąć bez archiwum', '%archiwum%');
select admin_set_client_status('del-1', 'archived');
select pg_temp.ok((studio_clients('del-1') -> 'client' ->> 'status') = 'archived', 'administrator przeniósł klienta innego trenera do archiwum');
select admin_delete_client('del-1');
reset role;
select pg_temp.ok(not exists (select 1 from clients where id = 'del-1') and not exists (select 1 from packages where id = 'del-pk1'), 'klient i jego dane usunięte');
select pg_temp.ok((select data -> 'partnerIds' from packages where id = 'del-pk') = '[]'::jsonb, 'wspólny pakiet drugiej osoby zostaje, bez usuniętej osoby');
-- administrator sprzedaje pakiet klientowi innego trenera i potwierdza wpłatę (zapis jak z panelu: bez trainer_id)
set role authenticated;
set request.jwt.claims = '{"sub":"88888888-8888-8888-8888-888888888888","email":"szef@moveyou.test"}';
insert into packages (id, client_id, data) values ('adm-pk', 'del-2', '{"name":"Pakiet od administratora","sessions":4,"paid":false}');
insert into packages (id, client_id, data) values ('adm-pk', 'del-2', '{"name":"Pakiet od administratora","sessions":4,"paid":true}')
  on conflict (id) do update set data = excluded.data;
reset role;
select pg_temp.ok((select trainer_id from packages where id = 'adm-pk') = '11111111-1111-1111-1111-111111111111' and (select (data ->> 'paid')::boolean from packages where id = 'adm-pk'),
  'pakiet zapisany przez administratora należy do trenera klienta (i da się go edytować)');
delete from packages where id = 'adm-pk';
delete from packages where id = 'del-pk'; delete from clients where id = 'del-2';
set role authenticated;
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
select pg_temp.fails($$select set_staff_roles('trener@moveyou.test', true, true)$$, 'trener nie nada sobie uprawnień', '%Tylko administrator%');

-- przekazanie uprawnień: admin oddaje rolę, szef usuwa admina; ostatni administrator zostaje
set request.jwt.claims = '{"sub":"99999999-9999-9999-9999-999999999999","email":"admin@moveyou.test"}';
select set_staff_roles('admin@moveyou.test', true, false);
select pg_temp.ok(not is_admin() and is_trainer(), 'administrator oddał uprawnienia i został trenerem');
set request.jwt.claims = '{"sub":"88888888-8888-8888-8888-888888888888","email":"szef@moveyou.test"}';
select pg_temp.fails($$select set_staff_roles('szef@moveyou.test', true, false)$$, 'ostatni administrator nie odbierze sobie uprawnień', '%musi mieć administratora%');
select pg_temp.fails($$select remove_trainer('szef@moveyou.test')$$, 'ostatniego administratora nie można usunąć', '%musi mieć administratora%');
select pg_temp.fails($$select set_staff_roles('szef@moveyou.test', false, false)$$, 'osoba musi mieć jakąś rolę', '%rolę%');
-- szef oddaje z powrotem i usuwa się z systemu
select set_staff_roles('admin@moveyou.test', true, true);
select remove_trainer('szef@moveyou.test');
reset role;
select pg_temp.ok(not exists (select 1 from trainers where email = 'szef@moveyou.test') and (select is_admin from trainers where email = 'admin@moveyou.test'), 'administrator przekazał uprawnienia i usunął się z listy');
