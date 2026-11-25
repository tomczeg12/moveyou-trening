\set ON_ERROR_STOP 1
-- Pakiety i sesje w parze. Uruchom po 10_dostep.sql (trener, klient c1 = tomek@moveyou.test).
create or replace function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if not cond then raise exception 'NIE PRZESZŁO: %', msg; end if; raise notice 'OK  %', msg; end $$;
grant execute on function pg_temp.ok(boolean, text) to authenticated;

insert into auth.users (id, email) values ('66666666-6666-6666-6666-666666666666', 'anna@moveyou.test'), ('77777777-7777-7777-7777-777777777777', 'kasia@moveyou.test') on conflict do nothing;

-- === trener: druga osoba, pakiet i sesja w parze ===
set role authenticated;
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
insert into clients (id, client_id, data) values ('c2', 'c2', '{"id":"c2","name":"Anna","email":"anna@moveyou.test","status":"active"}');
insert into clients (id, client_id, data) values ('c3', 'c3', '{"id":"c3","name":"Kasia","email":"kasia@moveyou.test","status":"active"}');
insert into packages (id, client_id, data) values ('para1', 'c1', '{"id":"para1","clientId":"c1","partnerIds":["c2"],"name":"Pakiet 8 w parze","sessions":8,"kind":"para"}');
insert into sessions (id, client_id, data) values ('sp1', 'c1', jsonb_build_object('id','sp1','clientId','c1','partnerIds',jsonb_build_array('c2'),'start', to_char((now() at time zone 'Europe/Warsaw')::date + 2, 'YYYY-MM-DD') || 'T09:00','durationMin',60,'kind','para','status','confirmed'));
select pg_temp.ok(true, 'trener zapisuje pakiet i sesję w parze ze swoim klientem');

-- === drugi trener nie dopisze cudzego klienta do pary ===
set request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","email":"inny.trener@moveyou.test"}';
insert into clients (id, client_id, data) values ('x1', 'x1', '{"id":"x1","name":"Klient innego","status":"active"}');
do $$ begin
  begin
    insert into packages (id, client_id, data) values ('evil-para', 'x1', '{"id":"evil-para","clientId":"x1","partnerIds":["c2"],"sessions":8}');
    raise exception 'cudzy klient dopisany do pary';
  exception when insufficient_privilege then raise notice 'OK  trener nie dopisze cudzego klienta jako partnera (pakiet)'; end;
  begin
    insert into sessions (id, client_id, data) values ('evil-ses', 'x1', '{"id":"evil-ses","clientId":"x1","partnerIds":["c2"],"start":"2030-01-01T10:00","durationMin":60,"status":"confirmed"}');
    raise exception 'cudzy klient dopisany do sesji';
  exception when insufficient_privilege then raise notice 'OK  trener nie dopisze cudzego klienta jako partnera (sesja)'; end;
end $$;

-- === Anna (druga osoba): widzi wspólny pakiet i sesję, nie może ich zmienić ===
set request.jwt.claims = '{"sub":"66666666-6666-6666-6666-666666666666","email":"anna@moveyou.test"}';
select pg_temp.ok((select count(*) from claim_client()) = 1, 'Anna łączy konto ze swoim profilem');
select pg_temp.ok((select count(*) from packages where id = 'para1') = 1, 'Anna widzi wspólny pakiet');
select pg_temp.ok((select count(*) from sessions where id = 'sp1') = 1, 'Anna widzi wspólną sesję');
update packages set data = jsonb_set(data, '{sessions}', '100') where id = 'para1';
update sessions set data = jsonb_set(data, '{status}', '"cancelled"') where id = 'sp1';
reset role;
select pg_temp.ok((select (data ->> 'sessions')::int from packages where id = 'para1') = 8, 'Anna nie zmieni salda pakietu');
select pg_temp.ok((select data ->> 'status' from sessions where id = 'sp1') = 'confirmed', 'Anna nie zmieni sesji bezpośrednio');

-- === Kasia (spoza pary) nie widzi pakietu ani sesji ===
set role authenticated;
set request.jwt.claims = '{"sub":"77777777-7777-7777-7777-777777777777","email":"kasia@moveyou.test"}';
select pg_temp.ok((select count(*) from claim_client()) = 1, 'Kasia łączy konto');
select pg_temp.ok((select count(*) from packages) = 0 and (select count(*) from sessions) = 0, 'osoba spoza pary nie widzi wspólnego pakietu ani sesji');
reset role;
\echo TESTY PARY ZAKOŃCZONE
