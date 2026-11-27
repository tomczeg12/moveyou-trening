\set ON_ERROR_STOP 1
-- Formy płatności trenera i faktura. Uruchom po 70_zakup_pakietow.sql (cennik of4, Tomek c1 = 2222).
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
reset role;
delete from packages where data ->> 'status' = 'pending';

-- trener: tylko gotówka
set role authenticated;
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
update trainer_settings set data = data || '{"payMethods":["cash"]}';
set request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","email":"tomek@moveyou.test"}';
select pg_temp.fails($$select request_package('fp-1', 'of4', 'blik')$$, 'wyłączony BLIK / przelew odrzucony', '%nie jest dostępna%');
select pg_temp.fails($$select request_package('fp-2', 'of4', 'invoice', '{"name":"X"}')$$, 'wyłączona faktura odrzucona', '%nie jest dostępna%');
select request_package('fp-3', 'of4', 'onsite');
select pg_temp.ok((select data -> 'purchase' ->> 'method' from packages where id = 'fp-3') = 'onsite', 'gotówka przyjęta');
select cancel_package_request('fp-3');

-- trener: gotówka i faktura
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
update trainer_settings set data = data || '{"payMethods":["cash","invoice"]}';
set request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","email":"tomek@moveyou.test"}';
select pg_temp.fails($$select request_package('fp-4', 'of4', 'invoice')$$, 'faktura bez danych odrzucona', '%dane do faktury%');
select pg_temp.fails($$select request_package('fp-5', 'of4', 'invoice', '{"name":"Firma","street":"Prosta 1","postal":"00000","city":"Warszawa"}')$$, 'zły kod pocztowy odrzucony', '%dane do faktury%');
select pg_temp.fails($$select request_package('fp-6', 'of4', 'invoice', '{"name":"Firma","nip":"123","street":"Prosta 1","postal":"00-001","city":"Warszawa"}')$$, 'zły NIP odrzucony', '%NIP%');
select request_package('fp-7', 'of4', 'invoice', '{"name":" Firma Sp. z o.o. ","nip":"526-104-08-28","street":"Prosta 1","postal":"00-001","city":"Warszawa","email":"faktury@firma.pl","extra":"x"}');
select pg_temp.ok((select data -> 'purchase' -> 'invoice' from packages where id = 'fp-7') = '{"name":"Firma Sp. z o.o.","nip":"5261040828","street":"Prosta 1","postal":"00-001","city":"Warszawa","email":"faktury@firma.pl"}', 'dane do faktury zapisane (oczyszczone, bez obcych pól)');
select request_package('fp-8', 'of4', 'invoice', '{"name":"Tomek Prywatnie","street":"Krótka 2","postal":"30-001","city":"Kraków"}');
select pg_temp.ok((select data -> 'purchase' -> 'invoice' ->> 'nip' from packages where id = 'fp-8') = '', 'faktura dla osoby prywatnej bez NIP');
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
select pg_temp.ok((select count(*) from packages where id in ('fp-7', 'fp-8')) = 2, 'trener widzi zamówienia z danymi do faktury');
update trainer_settings set data = data - 'payMethods';
reset role;
delete from packages where id like 'fp-%';
