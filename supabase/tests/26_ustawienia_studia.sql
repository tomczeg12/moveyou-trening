\set ON_ERROR_STOP 1
-- Ustawienia studia (właściciel) nadpisują cennik, płatności, zasady i godziny trenerów; wyjątek: własny cennik.
-- Kalendarz studia: właściciel dodaje sesję trenerowi. Uruchom po 25 (admin@ = 9999, trener 1111 z klientem c1).
create or replace function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if not cond then raise exception 'NIE PRZESZŁO: %', msg; end if; raise notice 'OK  %', msg; end $$;
grant execute on function pg_temp.ok(boolean, text) to authenticated;
create or replace function pg_temp.fails(sql text, msg text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then raise notice 'OK  %', msg; return; end;
  raise exception 'NIE PRZESZŁO: %', msg;
end $$;
grant execute on function pg_temp.fails(text, text) to authenticated;
create or replace function pg_temp.day(n int, hhmm text) returns text language plpgsql as $$
declare d date := (now() at time zone 'Europe/Warsaw')::date + n;
begin while extract(isodow from d) > 5 loop d := d + 1; end loop; return to_char(d, 'YYYY-MM-DD') || 'T' || hhmm; end $$;
grant execute on function pg_temp.day(int, text) to authenticated;
reset role;
create temp table t_saved as select trainer_id, data from trainer_settings;
delete from studio_settings;
update trainer_settings set data = data || '{"days":{"1":["06:00","22:00"],"2":["07:00","21:00"]},"cancelHours":24,"offers":[{"id":"own","name":"Mój pakiet","sessions":4,"price":500}]}' where trainer_id = '11111111-1111-1111-1111-111111111111';

set role authenticated;
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
select pg_temp.fails($$insert into studio_settings (id, data) values ('studio', '{"cancelHours":1}')$$, 'trener nie zmienia ustawień studia');
select pg_temp.ok((select data ->> 'cancelHours' from trainer_settings) = '24', 'bez ustawień studia trener ma swoje zasady');

-- właściciel: cennik, płatności, zasady i godziny studia
set request.jwt.claims = '{"sub":"99999999-9999-9999-9999-999999999999","email":"admin@moveyou.test"}';
insert into studio_settings (id, data) values ('studio', '{"cancelHours":12,"minNoticeHours":6,"offers":[{"id":"st8","name":"Pakiet studia 8","sessions":8,"price":1400}],"payMethods":["cash","invoice"],"payment":{"recipient":"Studio","iban":"PL00","blik":"","title":"x","note":""},"openHours":{"1":["08:00","20:00"],"3":["08:00","20:00"]}}');
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
select pg_temp.ok((select (data ->> 'cancelHours')::int from trainer_settings) = 12 and (select (data ->> 'minNoticeHours')::int from trainer_settings) = 6, 'zasady odwołań i rezerwacji ze studia');
select pg_temp.ok((select data -> 'offers' -> 0 ->> 'id' from trainer_settings) = 'st8' and (select data -> 'payMethods' from trainer_settings) = '["cash", "invoice"]', 'cennik i płatności ze studia');
select pg_temp.ok((select data -> 'days' from trainer_settings) = '{"1": ["08:00", "20:00"]}', 'godziny pracy w ramach godzin otwarcia studia (wtorek zamknięte)');
-- trener próbuje wpisać własny cennik: wraca cennik studia
update trainer_settings set data = data || '{"offers":[{"id":"own","name":"Mój","sessions":1,"price":1}],"cancelHours":48}';
select pg_temp.ok((select data -> 'offers' -> 0 ->> 'id' from trainer_settings) = 'st8' and (select (data ->> 'cancelHours')::int from trainer_settings) = 12, 'trener nie nadpisze cennika ani zasad studia');

-- zgoda na własny cennik
set request.jwt.claims = '{"sub":"99999999-9999-9999-9999-999999999999","email":"admin@moveyou.test"}';
update studio_settings set data = data || '{"ownPricing":["11111111-1111-1111-1111-111111111111"]}';
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
update trainer_settings set data = data || '{"offers":[{"id":"own","name":"Mój","sessions":1,"price":1}]}';
select pg_temp.ok((select data -> 'offers' -> 0 ->> 'id' from trainer_settings) = 'own' and (select (data ->> 'cancelHours')::int from trainer_settings) = 12, 'trener z własnym cennikiem: swój cennik, zasady nadal studia');

-- kalendarz studia: właściciel dodaje sesję trenerowi
reset role;
delete from notifications;
set role authenticated;
set request.jwt.claims = '{"sub":"99999999-9999-9999-9999-999999999999","email":"admin@moveyou.test"}';
select pg_temp.ok(jsonb_array_length(studio_people() -> 'trainers') >= 1, 'właściciel widzi trenerów i klientów do formularza sesji');
insert into sessions (id, trainer_id, client_id, data) values ('st-ses', '11111111-1111-1111-1111-111111111111', 'c1', jsonb_build_object('id','st-ses','clientId','c1','start', pg_temp.day(3,'10:00'),'durationMin',60,'kind','1:1','status','confirmed','createdBy','trainer'));
update sessions set data = data || jsonb_build_object('start', pg_temp.day(3,'11:00')) where id = 'st-ses';
select pg_temp.fails($$insert into sessions (id, trainer_id, client_id, data) values ('st-zly', '11111111-1111-1111-1111-111111111111', 'x1', '{"id":"st-zly","start":"2030-01-01T10:00","status":"confirmed"}')$$, 'klient innego trenera nie trafi do kalendarza tego trenera');
reset role;
select pg_temp.ok((select count(*) from notifications where user_id = '11111111-1111-1111-1111-111111111111' and title = 'Nowa sesja od właściciela studia') = 1
  and (select count(*) from notifications where user_id = '11111111-1111-1111-1111-111111111111' and title = 'Właściciel przeniósł sesję') = 1, 'trener dostaje powiadomienia o zmianach właściciela');
set role authenticated;
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
select pg_temp.fails($$select studio_people()$$, 'trener nie widzi formularza studia');
select pg_temp.ok((select count(*) from sessions where id = 'st-ses') = 1, 'trener widzi sesję dodaną przez właściciela');

-- sprzątanie: bez ustawień studia, ustawienia trenera jak przed testem
reset role;
delete from sessions where id = 'st-ses';
delete from notifications;
delete from studio_settings;
update trainer_settings ts set data = s.data from t_saved s where s.trainer_id = ts.trainer_id;
