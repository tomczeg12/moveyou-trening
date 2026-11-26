\set ON_ERROR_STOP 1
-- Wywiad z klientem. Uruchom po 10_dostep.sql i 30_para.sql (Kasia = c3 u trenera 1111; Tomek c1).
create or replace function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if not cond then raise exception 'NIE PRZESZŁO: %', msg; end if; raise notice 'OK  %', msg; end $$;
grant execute on function pg_temp.ok(boolean, text) to authenticated;

set role authenticated;
set request.jwt.claims = '{"sub":"77777777-7777-7777-7777-777777777777","email":"kasia@moveyou.test"}';
select claim_client();
select submit_intake('{"goals":["Siła"],"experience":"start","perWeek":"2","health":{"heart":false,"joints":true},"injuries":"kolano","confirmed":true}');
select pg_temp.ok((select data ->> 'experience' from intakes where client_id = 'c3') = 'start', 'klient wysyła wywiad do swojego profilu');
select pg_temp.ok((select (data ->> 'reviewed')::boolean from intakes where client_id = 'c3') = false, 'wywiad czeka na przeczytanie przez trenera');
select submit_intake('{"goals":["Siła"],"experience":"lt1","perWeek":"3","health":{},"confirmed":true}');
select pg_temp.ok((select data ->> 'perWeek' from intakes where client_id = 'c3') = '3' and (select count(*) from intakes where client_id = 'c3') = 1, 'poprawiony wywiad zastępuje poprzedni');
do $$ begin
  begin insert into intakes (client_id, trainer_id, data) values ('c1', '11111111-1111-1111-1111-111111111111', '{}'); raise exception 'zapis wprost przeszedł';
  exception when insufficient_privilege then raise notice 'OK  wywiadu nie da się zapisać z pominięciem funkcji'; end;
end $$;

set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
select pg_temp.ok((select count(*) from intakes where client_id = 'c3') = 1, 'trener widzi wywiad swojego klienta');
update intakes set data = data || '{"reviewed":true}' where client_id = 'c3';
select pg_temp.ok((select (data ->> 'reviewed')::boolean from intakes where client_id = 'c3'), 'trener oznacza wywiad jako przeczytany');
set request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","email":"inny.trener@moveyou.test"}';
select pg_temp.ok((select count(*) from intakes) = 0, 'inny trener nie widzi cudzych wywiadów');
reset role;
\echo TESTY WYWIADU ZAKOŃCZONE
