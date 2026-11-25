\set ON_ERROR_STOP 1
-- Administrator zarządza trenerami; trener, podopieczny i konto spoza listy nie mogą.
-- Uruchom po 10_dostep.sql (korzysta z trenerów i klienta stamtąd).
create or replace function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if not cond then raise exception 'NIE PRZESZŁO: %', msg; end if; raise notice 'OK  %', msg; end $$;
grant execute on function pg_temp.ok(boolean, text) to authenticated;

insert into public.trainers (email, name, is_admin) values ('admin@moveyou.test', 'Administrator', true)
  on conflict (email) do update set is_admin = true;
insert into auth.users (id, email) values ('99999999-9999-9999-9999-999999999999', 'admin@moveyou.test') on conflict do nothing;

-- === administrator ===
set role authenticated;
set request.jwt.claims = '{"sub":"99999999-9999-9999-9999-999999999999","email":"admin@moveyou.test"}';
select pg_temp.ok(is_admin() and is_trainer(), 'administrator jest też trenerem');
select add_trainer('  Nowy.Trener@MoveYou.test ', 'Nowy trener');
select pg_temp.ok((select count(*) from list_trainers() where email = 'nowy.trener@moveyou.test' and not joined) = 1, 'administrator dodaje trenera (adres małymi literami, jeszcze się nie logował)');
select pg_temp.ok((select joined from list_trainers() where email = 'admin@moveyou.test'), 'lista pokazuje, kto już się zalogował');
select add_trainer('nowy.trener@moveyou.test', 'Nowa nazwa');
select pg_temp.ok((select name from list_trainers() where email = 'nowy.trener@moveyou.test') = 'Nowa nazwa', 'ponowne dodanie zmienia nazwę, bez duplikatu');
do $$ begin
  begin perform add_trainer('to-nie-mail', 'X'); raise exception 'błędny adres przeszedł';
  exception when invalid_parameter_value then raise notice 'OK  błędny adres odrzucony'; end;
  begin perform remove_trainer('admin@moveyou.test'); raise exception 'usunięto administratora';
  exception when insufficient_privilege then raise notice 'OK  administratora nie da się usunąć w panelu'; end;
end $$;

-- === zwykły trener ===
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
select pg_temp.ok(not is_admin(), 'trener nie jest administratorem');
do $$ begin
  begin perform add_trainer('kolega@moveyou.test', 'Kolega'); raise exception 'trener dodał trenera';
  exception when insufficient_privilege then raise notice 'OK  trener nie dodaje trenerów'; end;
  begin perform * from list_trainers(); raise exception 'trener widzi listę trenerów';
  exception when insufficient_privilege then raise notice 'OK  trener nie widzi listy trenerów'; end;
  begin perform remove_trainer('inny.trener@moveyou.test'); raise exception 'trener usunął trenera';
  exception when insufficient_privilege then raise notice 'OK  trener nie usuwa trenerów'; end;
  begin update trainers set is_admin = true where email = 'trener@moveyou.test'; raise exception 'trener nadał sobie administratora';
  exception when insufficient_privilege then raise notice 'OK  trener nie nada sobie administratora'; end;
end $$;
select pg_temp.ok((select count(*) from trainers) = 1, 'trener widzi w tabeli tylko siebie');

-- === podopieczny (klient c1 z 10_dostep.sql) i konto spoza listy ===
set request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","email":"tomek@moveyou.test"}';
select pg_temp.ok(not is_trainer() and not is_admin(), 'podopieczny nie jest trenerem ani administratorem: panel go nie wpuści');
do $$ begin
  begin perform add_trainer('tomek@moveyou.test', 'Ja'); raise exception 'podopieczny dopisał się do trenerów';
  exception when insufficient_privilege then raise notice 'OK  podopieczny nie dopisze się do trenerów'; end;
  begin insert into trainers (email) values ('tomek@moveyou.test'); raise exception 'podopieczny wstawił się do tabeli trenerów';
  exception when insufficient_privilege then raise notice 'OK  bezpośredni zapis do tabeli trenerów zablokowany'; end;
end $$;
set request.jwt.claims = '{"sub":"44444444-4444-4444-4444-444444444444","email":"obcy@example.com"}';
select pg_temp.ok(not is_trainer() and not is_admin(), 'konto spoza listy nie ma dostępu do panelu');

-- === administrator odbiera dostęp ===
set request.jwt.claims = '{"sub":"99999999-9999-9999-9999-999999999999","email":"admin@moveyou.test"}';
select remove_trainer('nowy.trener@moveyou.test');
select pg_temp.ok((select count(*) from list_trainers() where email = 'nowy.trener@moveyou.test') = 0, 'administrator usuwa trenera');
set request.jwt.claims = '{"sub":"55555555-5555-5555-5555-555555555555","email":"nowy.trener@moveyou.test"}';
select pg_temp.ok(not is_trainer(), 'usunięty trener traci dostęp do panelu');
reset role;
\echo TESTY ADMINISTRATORA ZAKOŃCZONE
