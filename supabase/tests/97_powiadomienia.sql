\set ON_ERROR_STOP 1
-- Powiadomienia push: kto dostaje co. Uruchom na końcu (po 10, 30, 95; Kasia = c3, Anna = c2, trener 1111).
create or replace function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if not cond then raise exception 'NIE PRZESZŁO: %', msg; end if; raise notice 'OK  %', msg; end $$;
grant execute on function pg_temp.ok(boolean, text) to authenticated;
create or replace function pg_temp.got(p_user uuid, p_title text) returns int language sql as $$
  select count(*)::int from public.notifications where user_id = p_user and title = p_title $$;
grant execute on function pg_temp.got(uuid, text) to authenticated;
create or replace function pg_temp.day(n int, hhmm text) returns text language plpgsql as $$
declare d date := (now() at time zone 'Europe/Warsaw')::date + n;
begin while extract(isodow from d) > 5 loop d := d + 1; end loop; return to_char(d, 'YYYY-MM-DD') || 'T' || hhmm; end $$;
grant execute on function pg_temp.day(int, text) to authenticated;
reset role;
delete from notifications;

-- trener dodaje sesję Kasi
set role authenticated;
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
insert into sessions (id, client_id, data) values ('pn-1', 'c3', jsonb_build_object('id','pn-1','clientId','c3','start', pg_temp.day(4,'18:00'),'durationMin',60,'kind','1:1','status','confirmed','createdBy','trainer'));
reset role;
select pg_temp.ok(pg_temp.got('77777777-7777-7777-7777-777777777777', 'Nowa sesja z trenerem') = 1, 'klient dostaje informację o nowej sesji od trenera');
select pg_temp.ok((select count(*) from notifications where user_id = '11111111-1111-1111-1111-111111111111') = 0, 'trener nie dostaje powiadomienia o własnej zmianie');
select pg_temp.ok((select body from notifications where title = 'Nowa sesja z trenerem') ~ '^(pon|wt|śr|czw|pt)\., \d+ [a-zź]{3}, 18:00$', 'data po polsku jak w aplikacji');

-- Kasia prosi o termin, trener potwierdza
set role authenticated;
set request.jwt.claims = '{"sub":"77777777-7777-7777-7777-777777777777","email":"kasia@moveyou.test"}';
select request_session('pn-2', pg_temp.day(3,'17:00'), 60, '');
reset role;
select pg_temp.ok(pg_temp.got('11111111-1111-1111-1111-111111111111', 'Prośba o termin') = 1, 'trener dostaje prośbę o termin');
set role authenticated;
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
update sessions set data = data || '{"status":"confirmed"}' where id = 'pn-2';
reset role;
select pg_temp.ok(pg_temp.got('77777777-7777-7777-7777-777777777777', 'Termin potwierdzony') = 1, 'klient dostaje potwierdzenie terminu');

-- Anna czeka na tę godzinę; Kasia odwołuje
set role authenticated;
set request.jwt.claims = '{"sub":"66666666-6666-6666-6666-666666666666","email":"anna@moveyou.test"}';
select join_waitlist('pn-w', pg_temp.day(3,'17:00'), 60);
select pg_temp.ok((select data ->> 'start' from waitlist where id = 'pn-w') = pg_temp.day(3,'17:00'), 'zapis na listę oczekujących');
do $$ begin
  begin perform join_waitlist('pn-null', null, 60); raise exception 'pusta godzina przeszła';
  exception when raise_exception then if sqlerrm like '%Nieprawidłowy%' then raise notice 'OK  lista oczekujących odrzuca pustą godzinę'; else raise; end if; end;
end $$;
set request.jwt.claims = '{"sub":"77777777-7777-7777-7777-777777777777","email":"kasia@moveyou.test"}';
select cancel_my_session('pn-2');
reset role;
select pg_temp.ok(pg_temp.got('11111111-1111-1111-1111-111111111111', 'Odwołanie: Kasia') = 1, 'trener dostaje odwołanie od klienta');
select pg_temp.ok(pg_temp.got('66666666-6666-6666-6666-666666666666', 'Zwolnił się termin') = 1, 'osoba z listy oczekujących dostaje wolny termin');
select pg_temp.ok(pg_temp.got('77777777-7777-7777-7777-777777777777', 'Odwołanie: Kasia') = 0 and pg_temp.got('77777777-7777-7777-7777-777777777777', 'Trener odwołał sesję') = 0, 'klient nie dostaje powiadomienia o własnym odwołaniu');

-- pakiet i komentarz
set role authenticated;
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
insert into packages (id, client_id, data) values ('pn-pk', 'c3', '{"id":"pn-pk","clientId":"c3","name":"Pakiet 4","sessions":4,"price":760,"status":"pending"}');
update packages set data = data || '{"status":"active","paid":true}' where id = 'pn-pk';
insert into workout_logs (id, client_id, data) values ('pn-log', 'c3', '{"id":"pn-log","clientId":"c3","source":"app","sets":[],"trainerComment":""}');
update workout_logs set data = data || '{"trainerComment":"Świetnie, +2,5 kg"}' where id = 'pn-log';
reset role;
select pg_temp.ok(pg_temp.got('77777777-7777-7777-7777-777777777777', 'Pakiet aktywny') = 1, 'klient dostaje informację o aktywnym pakiecie');
select pg_temp.ok((select body from notifications where title = 'Komentarz trenera') = 'Świetnie, +2,5 kg', 'klient dostaje komentarz trenera');

-- przypomnienie o jutrzejszej sesji (raz)
insert into sessions (id, trainer_id, client_id, data) values ('pn-jutro', '11111111-1111-1111-1111-111111111111', 'c3', jsonb_build_object('id','pn-jutro','clientId','c3','start', to_char((now() at time zone 'Europe/Warsaw')::date + 1, 'YYYY-MM-DD') || 'T21:30','durationMin',60,'status','confirmed','createdBy','trainer','seriesId','s'));
select queue_session_reminders();
select queue_session_reminders();
select pg_temp.ok(pg_temp.got('77777777-7777-7777-7777-777777777777', 'Jutro trening') = 1, 'przypomnienie o jutrzejszej sesji, bez duplikatów');
-- 2 dni przed; prośba o termin: informacja o oczekiwaniu na potwierdzenie, a trener dzień przed – przypomnienie o prośbie
insert into sessions (id, trainer_id, client_id, data) values
  ('pn-pojutrze', '11111111-1111-1111-1111-111111111111', 'c3', jsonb_build_object('id','pn-pojutrze','clientId','c3','start', to_char((now() at time zone 'Europe/Warsaw')::date + 2, 'YYYY-MM-DD') || 'T08:00','durationMin',60,'status','confirmed','createdBy','trainer','seriesId','s')),
  ('pn-prosba', '11111111-1111-1111-1111-111111111111', 'c3', jsonb_build_object('id','pn-prosba','clientId','c3','start', to_char((now() at time zone 'Europe/Warsaw')::date + 1, 'YYYY-MM-DD') || 'T07:00','durationMin',60,'status','requested','createdBy','client','seriesId','s'));
select queue_session_reminders();
select queue_session_reminders();
select pg_temp.ok(pg_temp.got('77777777-7777-7777-7777-777777777777', 'Pojutrze trening') = 1, 'przypomnienie 2 dni przed, bez duplikatów');
select pg_temp.ok(pg_temp.got('77777777-7777-7777-7777-777777777777', 'Jutro trening') = 2, 'dzień przed: sesja potwierdzona i prośba o termin');
select pg_temp.ok(exists (select 1 from notifications where user_id = '77777777-7777-7777-7777-777777777777' and title = 'Jutro trening' and body like '%czeka jeszcze na potwierdzenie%'), 'przy prośbie – informacja, że czeka na potwierdzenie trenera');
select pg_temp.ok(pg_temp.got('11111111-1111-1111-1111-111111111111', 'Prośba na jutro czeka') = 1, 'trener dostaje przypomnienie o niepotwierdzonej prośbie na jutro');

-- dostęp
set role authenticated;
set request.jwt.claims = '{"sub":"77777777-7777-7777-7777-777777777777","email":"kasia@moveyou.test"}';
select pg_temp.ok((select count(*) from notifications where user_id <> '77777777-7777-7777-7777-777777777777') = 0, 'klient widzi tylko swoje powiadomienia');
do $$ begin
  begin perform claim_notifications(10); raise exception 'klient pobrał kolejkę';
  exception when insufficient_privilege then raise notice 'OK  kolejkę wysyła tylko serwer'; end;
  begin insert into notifications (user_id, title, body) values ('11111111-1111-1111-1111-111111111111', 'x', 'y'); raise exception 'wpis wprost przeszedł';
  exception when insufficient_privilege then raise notice 'OK  powiadomienia nie da się dopisać wprost'; end;
end $$;
select save_push_subscription('https://push.example/abc', 'klucz', 'sekret', 'test');
set request.jwt.claims = '{"sub":"66666666-6666-6666-6666-666666666666","email":"anna@moveyou.test"}';
select save_push_subscription('https://push.example/abc', 'klucz2', 'sekret2', 'test');
reset role;
select pg_temp.ok((select user_id from push_subscriptions where endpoint = 'https://push.example/abc') = '66666666-6666-6666-6666-666666666666', 'urządzenie po zalogowaniu innej osoby przechodzi na nowe konto');
select pg_temp.ok((select count(*) from claim_notifications(500)) > 0, 'serwer pobiera kolejkę');
select pg_temp.ok((select count(*) from notifications where sent_at is null) = 0 and (select count(*) from claim_notifications(500)) = 0, 'pobrana kolejka jest oznaczona jako wysłana (bez podwójnej wysyłki)');
-- sesja w parze: Anna (c2) rezygnuje, Kasia (c3) trenuje sama
reset role;
insert into sessions (id, trainer_id, client_id, data) values ('pn-para', '11111111-1111-1111-1111-111111111111', 'c3', jsonb_build_object('id','pn-para','clientId','c3','partnerIds',jsonb_build_array('c2'),'start', pg_temp.day(5,'12:00'),'durationMin',60,'kind','para','status','confirmed','createdBy','trainer'));
set role authenticated;
set request.jwt.claims = '{"sub":"66666666-6666-6666-6666-666666666666","email":"anna@moveyou.test"}';
select cancel_my_session('pn-para');
reset role;
select pg_temp.ok(pg_temp.got('11111111-1111-1111-1111-111111111111', 'Anna nie przyjdzie') = 1, 'trener dostaje imię osoby z pary, która zrezygnowała');
select pg_temp.ok((select body from notifications where title = 'Anna nie przyjdzie') like '%bezpłatnie%', 'trener wie, że rezygnacja jest bezpłatna');
select pg_temp.ok(pg_temp.got('77777777-7777-7777-7777-777777777777', 'Druga osoba nie przyjdzie') = 1, 'druga osoba z pary wie, że trenuje sama');
select pg_temp.ok(pg_temp.got('66666666-6666-6666-6666-666666666666', 'Druga osoba nie przyjdzie') = 0, 'osoba, która zrezygnowała, nie dostaje powiadomienia o sobie');

-- Android (Firebase): token urządzenia
set role authenticated;
set request.jwt.claims = '{"sub":"77777777-7777-7777-7777-777777777777","email":"kasia@moveyou.test"}';
select save_fcm_token('dGVzdC10b2tlbi1maXJlYmFzZQ:APA91bH-test_token', 'Android');
do $$ begin
  begin perform save_fcm_token('zły token ze spacją', 'x'); raise exception 'zły token przeszedł';
  exception when raise_exception then if sqlerrm like '%token%' then raise notice 'OK  nieprawidłowy token odrzucony'; else raise; end if; end;
end $$;
select remove_push_subscription('fcm:dGVzdC10b2tlbi1maXJlYmFzZQ:APA91bH-test_token');
select save_fcm_token('dGVzdC10b2tlbi1maXJlYmFzZQ:APA91bH-test_token', 'Android');
reset role;
select pg_temp.ok((select kind from push_subscriptions where endpoint = 'fcm:dGVzdC10b2tlbi1maXJlYmFzZQ:APA91bH-test_token') = 'fcm', 'telefon z Androidem zapisuje token Firebase (i może go usunąć)');

-- koniec przerwy: push zamówiony na serwerze, wysyłany dopiero po czasie, odwoływany przez aplikację
reset role;
insert into push_subscriptions (endpoint, user_id, p256dh, auth) values ('https://push.example/przerwa', '77777777-7777-7777-7777-777777777777', 'k', 'a') on conflict (endpoint) do update set user_id = excluded.user_id;
set role authenticated;
set request.jwt.claims = '{"sub":"77777777-7777-7777-7777-777777777777","email":"kasia@moveyou.test"}';
select pg_temp.ok(schedule_rest_push(90, 'Przysiad · seria 2') and schedule_rest_push(120, 'Przysiad · seria 2'), 'aplikacja zamawia (i przesuwa) powiadomienie o końcu przerwy');
reset role;
select pg_temp.ok((select count(*) from notifications where tag = 'rest' and sent_at is null) = 1, 'przesunięta przerwa: jedno powiadomienie, nie dwa');
select pg_temp.ok(not exists (select 1 from claim_notifications(500) where tag = 'rest'), 'przed końcem przerwy serwer go nie wysyła');
update notifications set send_after = now() - interval '1 second' where tag = 'rest' and sent_at is null;
select pg_temp.ok(exists (select 1 from claim_notifications(500) where tag = 'rest' and title = 'Czas na serię'), 'po końcu przerwy powiadomienie idzie do wysłania');
set role authenticated;
select schedule_rest_push(60, 'x');
select cancel_rest_push();
select pg_temp.ok(not schedule_rest_push(2, 'x'), 'za krótka przerwa: bez powiadomienia');
reset role;
select pg_temp.ok((select count(*) from notifications where tag = 'rest' and sent_at is null) = 0, 'pominięta przerwa: powiadomienie odwołane');
delete from push_subscriptions where endpoint = 'https://push.example/przerwa';
delete from notifications where tag = 'rest';
\echo TESTY POWIADOMIEŃ ZAKOŃCZONE

-- wybór powiadomień: push i e-mail według rodzaju (notification_prefs), domyślnie e-mail bez treningów
reset role;
delete from notifications;
delete from notification_prefs;
insert into notifications (user_id, title, body, url, tag) values
  ('77777777-7777-7777-7777-777777777777', 'Termin potwierdzony', 'pt.', '/', 'ses-x1'),
  ('77777777-7777-7777-7777-777777777777', 'Komentarz trenera', 'Super', '/', 'log-x1'),
  ('77777777-7777-7777-7777-777777777777', 'Jutro trening', 'sob.', '/', 'remind1-x1');
select pg_temp.ok((select string_agg(category, ',' order by id) from notifications) = 'sessions,trainings,reminders', 'rodzaj powiadomienia ze znacznika');
select pg_temp.ok((select count(*) from claim_emails(50)) = 2, 'e-mail domyślnie: terminy i przypomnienia, bez komentarzy do treningów');
select pg_temp.ok((select count(*) from claim_emails(50)) = 0, 'e-mail wysyłany raz');
set role authenticated;
set request.jwt.claims = '{"sub":"77777777-7777-7777-7777-777777777777","email":"kasia@moveyou.test"}';
insert into notification_prefs (user_id, prefs) values ('77777777-7777-7777-7777-777777777777', '{"push":{"sessions":false},"email":{"trainings":true,"reminders":false}}');
select pg_temp.ok((select count(*) from notification_prefs) = 1, 'podopieczna zapisuje swój wybór powiadomień');
set request.jwt.claims = '{"sub":"66666666-6666-6666-6666-666666666666","email":"anna@moveyou.test"}';
select pg_temp.ok((select count(*) from notification_prefs) = 0, 'cudzy wybór powiadomień niewidoczny');
reset role;
select pg_temp.ok((select string_agg(tag, ',' order by id) from claim_notifications(50)) = 'log-x1,remind1-x1', 'push bez rodzajów wyłączonych przez odbiorcę');
insert into notifications (user_id, title, body, url, tag) values
  ('77777777-7777-7777-7777-777777777777', 'Komentarz trenera', 'Dobrze', '/', 'log-x2'),
  ('77777777-7777-7777-7777-777777777777', 'Jutro trening', 'niedz.', '/', 'remind1-x2');
select pg_temp.ok((select string_agg(title, ',') from claim_emails(50)) = 'Komentarz trenera', 'e-mail według wyboru odbiorcy');
delete from notifications;
delete from notification_prefs;
\echo TESTY WYBORU POWIADOMIEŃ ZAKOŃCZONE
