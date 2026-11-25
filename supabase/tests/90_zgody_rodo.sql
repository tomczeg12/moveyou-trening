\set ON_ERROR_STOP 1
-- RODO: zgoda podopiecznego i usunięcie własnego konta. Uruchom po 10_dostep.sql (trener 1111, Tomek 2222 = c1).
create or replace function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if not cond then raise exception 'NIE PRZESZŁO: %', msg; end if; raise notice 'OK  %', msg; end $$;
grant execute on function pg_temp.ok(boolean, text) to authenticated;

set role authenticated;
set request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","email":"tomek@moveyou.test"}';
select pg_temp.ok((select count(*) from consents) = 0, 'bez zgody na start');
select give_consent('2026-11');
select pg_temp.ok((select version from consents) = '2026-11', 'podopieczny zapisuje zgodę');
do $$ begin
  begin insert into consents (user_id, version) values ('22222222-2222-2222-2222-222222222222', 'x'); raise exception 'zapis wprost przeszedł';
  exception when insufficient_privilege then raise notice 'OK  zgody nie da się zapisać z pominięciem funkcji'; end;
end $$;

set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
select pg_temp.ok((select version from client_consents() where client_id = 'c1') = '2026-11', 'trener widzi zgodę swojego klienta');
do $$ begin
  begin perform delete_my_account(); raise exception 'trener usunął swoje konto';
  exception when insufficient_privilege then raise notice 'OK  konta trenera nie da się usunąć z aplikacji'; end;
end $$;
set request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","email":"inny.trener@moveyou.test"}';
select pg_temp.ok((select count(*) from client_consents() where client_id = 'c1') = 0, 'inny trener nie widzi zgody cudzego klienta');

set request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","email":"tomek@moveyou.test"}';
select delete_my_account();
reset role;
select pg_temp.ok(not exists (select 1 from auth.users where id = '22222222-2222-2222-2222-222222222222'), 'podopieczny usuwa swoje konto logowania');
select pg_temp.ok((select data ? 'deletionRequestedAt' from clients where id = 'c1') and (select user_id from clients where id = 'c1') is null, 'profil u trenera dostaje prośbę o usunięcie danych');
select pg_temp.ok(not exists (select 1 from consents where user_id = '22222222-2222-2222-2222-222222222222'), 'zgoda znika razem z kontem');
\echo TESTY RODO ZAKOŃCZONE
