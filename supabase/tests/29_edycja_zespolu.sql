\set ON_ERROR_STOP 1
-- Edycja osoby z zespołu (imię, telefon, e-mail logowania) i wylogowanie ze wszystkich urządzeń.
-- Uruchom po 28 (admin@ = 9999, trener 1111 = trener@moveyou.test z klientami, inny trener 3333).
create or replace function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if not cond then raise exception 'NIE PRZESZŁO: %', msg; end if; raise notice 'OK  %', msg; end $$;
grant execute on function pg_temp.ok(boolean, text) to authenticated;
create or replace function pg_temp.fails(sql text, msg text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then raise notice 'OK  %', msg; return; end;
  raise exception 'NIE PRZESZŁO: %', msg;
end $$;
grant execute on function pg_temp.fails(text, text) to authenticated;
reset role;
create temp table t_n as select count(*) n from clients where trainer_id = '11111111-1111-1111-1111-111111111111';
grant select on t_n to authenticated;
insert into push_subscriptions (endpoint, user_id, p256dh, auth) values ('https://push.test/trener', '11111111-1111-1111-1111-111111111111', 'x', 'y') on conflict do nothing;

set role authenticated;
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
select pg_temp.fails($$select update_staff_member('trener@moveyou.test', 'trener@moveyou.test', 'Ja', '1')$$, 'trener bez roli administratora nie zmienia danych zespołu');
select pg_temp.fails($$select staff_sign_out('inny.trener@moveyou.test')$$, 'trener nie wyloguje innej osoby');

set request.jwt.claims = '{"sub":"99999999-9999-9999-9999-999999999999","email":"admin@moveyou.test"}';
select pg_temp.fails($$select update_staff_member('trener@moveyou.test', 'inny.trener@moveyou.test', 'x', '')$$, 'adres innej osoby z zespołu odrzucony');
select pg_temp.fails($$select update_staff_member('trener@moveyou.test', 'tomek@moveyou.test', 'x', '')$$, 'adres konta podopiecznego odrzucony');
select pg_temp.fails($$select update_staff_member('trener@moveyou.test', 'zly-adres', 'x', '')$$, 'nieprawidłowy e-mail odrzucony');
select update_staff_member('trener@moveyou.test', ' Nowy.Trener@MoveYou.test ', ' Trener Główny ', '600 100 200');
select pg_temp.ok((select name || '|' || phone from list_trainers() where email = 'nowy.trener@moveyou.test') = 'Trener Główny|600 100 200', 'nowe imię, telefon i adres na liście zespołu');
reset role;
select pg_temp.ok((select email from auth.users where id = '11111111-1111-1111-1111-111111111111') = 'nowy.trener@moveyou.test', 'konto trenera ma nowy adres logowania');
set role authenticated;
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"nowy.trener@moveyou.test"}';
select pg_temp.ok(is_trainer() and (select count(*) from clients) = (select n from t_n), 'po zmianie adresu trener ma dostęp i wszystkich swoich klientów');
set request.jwt.claims = '{"sub":"99999999-9999-9999-9999-999999999999","email":"admin@moveyou.test"}';
select staff_sign_out('nowy.trener@moveyou.test');
reset role;
select pg_temp.ok(not exists (select 1 from push_subscriptions where user_id = '11111111-1111-1111-1111-111111111111'), 'wylogowanie odłącza powiadomienia z urządzeń');
select pg_temp.ok((select count(*) from clients where trainer_id = '11111111-1111-1111-1111-111111111111') = (select n from t_n), 'wylogowanie nie rusza danych');
-- przywrócenie adresu dla kolejnych testów
set role authenticated;
set request.jwt.claims = '{"sub":"99999999-9999-9999-9999-999999999999","email":"admin@moveyou.test"}';
select update_staff_member('nowy.trener@moveyou.test', 'trener@moveyou.test', 'Trener', '');
reset role;
select pg_temp.ok((select email from auth.users where id = '11111111-1111-1111-1111-111111111111') = 'trener@moveyou.test', 'adres przywrócony');
