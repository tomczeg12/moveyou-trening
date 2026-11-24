\set ON_ERROR_STOP 1
-- pomocnicze: asercje
create or replace function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if not cond then raise exception 'NIE PRZESZŁO: %', msg; end if; raise notice 'OK  %', msg; end $$;
grant execute on function pg_temp.ok(boolean, text) to authenticated;

insert into public.trainers (email, name) values ('trener@moveyou.test', 'Trener'), ('inny.trener@moveyou.test', 'Inny trener') on conflict do nothing;

-- === trener 1 ===
set role authenticated;
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
insert into clients (id, client_id, data) values ('c1', 'c1', '{"id":"c1","name":"Tomek","email":"Tomek@MoveYou.test","status":"active","notes":"prywatna notatka trenera"}');
insert into exercises (id, data) values ('e1', '{"id":"e1","name":"Leg press"}');
insert into programs (id, client_id, data) values ('p1', 'c1', '{"id":"p1","kind":"client","clientId":"c1","name":"Plan"}');
-- upsert ustawień tak, jak robi to PostgREST (konflikt na kluczu głównym trainer_id, którego nie ma w danych)
insert into trainer_settings (id, client_id, data) values ('availability', null, '{"id":"availability","selfBooking":true,"slotMin":60,"bookingDays":30,"minNoticeHours":1,"cancelHours":24,"days":{"1":["07:00","21:00"],"2":["07:00","21:00"],"3":["07:00","21:00"],"4":["07:00","21:00"],"5":["07:00","21:00"],"6":["08:00","14:00"]}}')
  on conflict (trainer_id) do update set data = excluded.data;
insert into trainer_settings (id, client_id, data) values ('availability', null, '{"id":"availability","selfBooking":true,"slotMin":60,"bookingDays":30,"minNoticeHours":1,"cancelHours":24,"days":{"1":["07:00","21:00"],"2":["07:00","21:00"],"3":["07:00","21:00"],"4":["07:00","21:00"],"5":["07:00","21:00"],"6":["08:00","14:00"]}}')
  on conflict (trainer_id) do update set data = excluded.data;
select pg_temp.ok((select count(*) from trainer_settings) = 1, 'trener: ponowny zapis ustawień nadpisuje jeden wiersz');
insert into sessions (id, client_id, data) values ('s-jutro', 'c1', jsonb_build_object('id','s-jutro','clientId','c1','start', to_char((now() at time zone 'Europe/Warsaw')::date + 1, 'YYYY-MM-DD') || 'T10:00','durationMin',60,'kind','1:1','status','confirmed'));
insert into sessions (id, client_id, data) values ('s-zaraz', 'c1', jsonb_build_object('id','s-zaraz','clientId','c1','start', to_char((now() at time zone 'Europe/Warsaw') + interval '3 hours', 'YYYY-MM-DD"T"HH24:MI'),'durationMin',60,'kind','1:1','status','confirmed'));
insert into packages (id, client_id, data) values ('pk1', 'c1', '{"id":"pk1","clientId":"c1","name":"Pakiet 10","sessions":10,"price":1600}');
select pg_temp.ok((select count(*) from clients) = 1, 'trener widzi swojego klienta');

-- === trener 2: nie widzi i nie zmienia cudzych danych ===
set request.jwt.claims = '{"sub":"33333333-3333-3333-3333-333333333333","email":"inny.trener@moveyou.test"}';
select pg_temp.ok((select count(*) from clients) = 0 and (select count(*) from programs) = 0 and (select count(*) from sessions) = 0 and (select count(*) from packages) = 0 and (select count(*) from trainer_settings) = 0, 'drugi trener nie widzi danych pierwszego');
update clients set data = '{}' where id = 'c1';
delete from programs where id = 'p1';
do $$ begin
  begin
    insert into workout_logs (id, client_id, data) values ('hack', 'c1', '{}');
    raise exception 'drugi trener dopisał trening cudzemu klientowi';
  exception when insufficient_privilege or check_violation then raise notice 'OK  drugi trener nie dopisze treningu cudzemu klientowi'; end;
end $$;
select pg_temp.ok((select count(*) from claim_client()) = 0, 'drugi trener nie przejmuje cudzego klienta przez claim_client');
do $$ begin
  begin
    insert into programs (id, client_id, data) values ('evil', 'c1', '{"kind":"client","clientId":"c1"}');
    raise exception 'drugi trener podrzucił plan cudzemu klientowi';
  exception when insufficient_privilege then raise notice 'OK  drugi trener nie podrzuci planu cudzemu klientowi: %', sqlerrm; end;
  begin
    insert into sessions (id, client_id, data) values ('evil-s', 'c1', '{}');
    raise exception 'drugi trener dopisał sesję cudzemu klientowi';
  exception when insufficient_privilege then raise notice 'OK  drugi trener nie dopisze sesji cudzemu klientowi'; end;
end $$;

-- === obcy użytkownik (inny e-mail) ===
set request.jwt.claims = '{"sub":"44444444-4444-4444-4444-444444444444","email":"obcy@moveyou.test"}';
select pg_temp.ok((select count(*) from claim_client()) = 0, 'obcy: brak połączenia z klientem');
select pg_temp.ok((select count(*) from programs) = 0 and trainer_availability() is null and (select count(*) from trainer_busy()) = 0, 'obcy: nic nie widzi');
select pg_temp.ok(not is_trainer(), 'obcy nie jest trenerem');
do $$ begin
  begin
    insert into clients (id, client_id, data) values ('fake', 'fake', '{"email":"tomek@moveyou.test","name":"Podróbka"}');
    raise exception 'konto spoza listy trenerów założyło klienta';
  exception when insufficient_privilege then raise notice 'OK  konto spoza listy trenerów nie założy klienta'; end;
end $$;

-- === podopieczny (e-mail jak w profilu, inna wielkość liter) ===
set request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","email":"tomek@moveyou.test"}';
select pg_temp.ok((select count(*) from claim_client() where id = 'c1' and name = 'Tomek') = 1, 'podopieczny: claim_client łączy konto po e-mailu');
select pg_temp.ok((select count(*) from clients) = 0, 'podopieczny nie czyta tabeli clients (notatki trenera)');
select pg_temp.ok((select count(*) from programs) = 1 and (select count(*) from exercises) = 1 and (select count(*) from sessions) = 2 and (select count(*) from packages) = 1, 'podopieczny widzi swój plan, ćwiczenia trenera, sesje i pakiet');
select pg_temp.ok(trainer_availability() ->> 'selfBooking' = 'true' and (select count(*) from trainer_busy()) = 2, 'podopieczny widzi godziny pracy i zajęte terminy');
insert into workout_logs (id, client_id, data) values ('l1', 'c1', '{"id":"l1","clientId":"c1","programId":"p1","trainerComment":"","reviewed":false,"sets":[]}');
select pg_temp.ok((select count(*) from workout_logs) = 1, 'podopieczny zapisuje trening');
update workout_logs set data = data || '{"reviewed":true}' where id = 'l1';
select pg_temp.ok((select (data ->> 'reviewed')::boolean from workout_logs where id = 'l1') = false, 'podopieczny nie zmienia treningu bezpośrednio (brak UPDATE)');
do $$ begin
  begin
    insert into sessions (id, client_id, data) values ('x', 'c1', '{}');
    raise exception 'podopieczny dopisał sesję z pominięciem funkcji';
  exception when insufficient_privilege or check_violation then raise notice 'OK  podopieczny nie dopisze sesji bezpośrednio'; end;
end $$;

-- trener komentuje trening
reset role; set role authenticated;
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
select pg_temp.ok((select trainer_id from workout_logs where id = 'l1') = '11111111-1111-1111-1111-111111111111', 'trening podopiecznego należy do jego trenera (trigger)');
update workout_logs set data = data || '{"trainerComment":"Dobra robota","reviewed":true}' where id = 'l1';

-- podopieczny poprawia trening: komentarz trenera zostaje, trening wraca do przejrzenia
set request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","email":"tomek@moveyou.test"}';
select update_my_log('l1', '{"id":"l1","clientId":"INNY","programId":"INNY","trainerComment":"podmiana","reviewed":true,"sets":[{"kg":50}]}');
select pg_temp.ok((select data ->> 'trainerComment' from workout_logs where id = 'l1') = 'Dobra robota'
  and (select data ->> 'clientId' from workout_logs where id = 'l1') = 'c1'
  and (select (data ->> 'reviewed')::boolean from workout_logs where id = 'l1') = false
  and (select data -> 'sets' -> 0 ->> 'kg' from workout_logs where id = 'l1') = '50', 'update_my_log: komentarz i klient zostają, wraca do przejrzenia');

-- rezerwacje
do $$ declare d text := to_char((now() at time zone 'Europe/Warsaw')::date + 2, 'YYYY-MM-DD'); dow int := extract(isodow from (now() at time zone 'Europe/Warsaw')::date + 2); begin
  if dow = 7 then d := to_char((now() at time zone 'Europe/Warsaw')::date + 3, 'YYYY-MM-DD'); end if;
  perform request_session('r1', d || 'T12:00', 60, 'Może być?');
  raise notice 'OK  prośba o wolny termin';
  begin perform request_session('r2', d || 'T12:30', 60, ''); raise exception 'kolizja przeszła';
  exception when raise_exception then if sqlerrm like '%zajęty%' then raise notice 'OK  kolizja odrzucona: %', sqlerrm; else raise; end if; end;
  begin perform request_session('r3', d || 'T22:00', 60, ''); raise exception 'termin poza godzinami przeszedł';
  exception when raise_exception then if sqlerrm like '%poza godzinami%' then raise notice 'OK  poza godzinami odrzucone'; else raise; end if; end;
end $$;
select pg_temp.ok((select data ->> 'status' from sessions where id = 'r1') = 'requested', 'prośba zapisana jako requested');
select cancel_my_session('r1');
select pg_temp.ok((select data ->> 'status' from sessions where id = 'r1') = 'cancelled', 'podopieczny wycofuje prośbę');
select cancel_my_session('s-jutro');
select pg_temp.ok((select data ->> 'status' from sessions where id = 's-jutro') = 'cancelled', 'odwołanie sesji ponad 24 h przed (jutro 10:00, jeśli teraz przed 10:00) albo błąd poniżej');
do $$ begin
  begin perform cancel_my_session('s-zaraz'); raise exception 'odwołanie 3 h przed przeszło';
  exception when raise_exception then if sqlerrm like '%najpóźniej%' then raise notice 'OK  odwołanie 3 h przed odrzucone'; else raise; end if; end;
end $$;
select delete_my_log('l1');
select pg_temp.ok((select count(*) from workout_logs) = 0, 'podopieczny usuwa swój trening');
reset role;
\echo WSZYSTKIE TESTY ZAKOŃCZONE
