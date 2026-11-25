\set ON_ERROR_STOP 1
-- Zakup pakietu w aplikacji. Uruchom po 10_dostep.sql (trener z ustawieniami, Tomek c1, Kasia c3 z 30_para.sql).
create or replace function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if not cond then raise exception 'NIE PRZESZŁO: %', msg; end if; raise notice 'OK  %', msg; end $$;
grant execute on function pg_temp.ok(boolean, text) to authenticated;

-- cennik trenera
set role authenticated;
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
update trainer_settings set data = data || '{"offers":[{"id":"of4","name":"Pakiet 4 sesji","sessions":4,"kind":"1:1","price":760,"validDays":45}]}';

-- === Tomek zamawia pakiet ===
set request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","email":"tomek@moveyou.test"}';
select request_package('zam1', 'of4', 'blik');
select pg_temp.ok((select data ->> 'status' from packages where id = 'zam1') = 'pending' and (select (data ->> 'price')::int from packages where id = 'zam1') = 760, 'zamówienie z cennika: cena i liczba sesji z oferty trenera, status „czeka”');
select pg_temp.ok((select (data ->> 'paid')::boolean from packages where id = 'zam1') = false, 'zamówienie nie jest opłacone, dopóki trener nie potwierdzi');
do $$ begin
  begin perform request_package('zam-x', 'nie-ma', 'blik'); raise exception 'oferta spoza cennika przeszła';
  exception when raise_exception then if sqlerrm like '%cenniku%' then raise notice 'OK  oferta spoza cennika odrzucona'; else raise; end if; end;
  begin perform request_package('zam-p24', 'of4', 'p24'); raise exception 'p24 przeszło';
  exception when raise_exception then raise notice 'OK  niedostępna forma płatności odrzucona'; end;
  begin update packages set data = data || '{"paid":true,"status":"active"}' where id = 'zam1';
    if (select data ->> 'status' from packages where id = 'zam1') = 'active' then raise exception 'klient sam potwierdził'; end if;
    raise notice 'OK  klient nie potwierdzi sam swojej wpłaty';
  end;
end $$;

-- === Kasia nie anuluje cudzego zamówienia ===
set request.jwt.claims = '{"sub":"77777777-7777-7777-7777-777777777777","email":"kasia@moveyou.test"}';
do $$ begin
  begin perform cancel_package_request('zam1'); raise exception 'Kasia anulowała cudze';
  exception when raise_exception then if sqlerrm like '%Nie można%' then raise notice 'OK  obca osoba nie anuluje cudzego zamówienia'; else raise; end if; end;
end $$;

-- === trener potwierdza; potwierdzonego klient nie anuluje ===
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
update packages set data = data || '{"status":"active","paid":true}' where id = 'zam1';
set request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","email":"tomek@moveyou.test"}';
do $$ begin
  begin perform cancel_package_request('zam1'); raise exception 'anulowano potwierdzone';
  exception when raise_exception then if sqlerrm like '%Nie można%' then raise notice 'OK  potwierdzonego zamówienia klient nie anuluje'; else raise; end if; end;
end $$;
select request_package('zam2', 'of4', 'transfer');
select cancel_package_request('zam2');
reset role;
select pg_temp.ok((select count(*) from packages where id = 'zam2') = 0, 'klient anuluje swoje niepotwierdzone zamówienie');
\echo TESTY ZAKUPU PAKIETÓW ZAKOŃCZONE
