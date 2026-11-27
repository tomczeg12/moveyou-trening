\set ON_ERROR_STOP 1
-- Sesja w parze: odwołanie „tylko ja” i „dla obojga”. Uruchom po 30 i 97 (para c1 Tomek / c2 Anna, trener 1111).
create or replace function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if not cond then raise exception 'NIE PRZESZŁO: %', msg; end if; raise notice 'OK  %', msg; end $$;
grant execute on function pg_temp.ok(boolean, text) to authenticated;
create or replace function pg_temp.got(p_user uuid, p_title text) returns int language sql as $$
  select count(*)::int from public.notifications where user_id = p_user and title = p_title $$;
create or replace function pg_temp.day(n int, hhmm text) returns text language plpgsql as $$
declare d date := (now() at time zone 'Europe/Warsaw')::date + n;
begin while extract(isodow from d) > 5 loop d := d + 1; end loop; return to_char(d, 'YYYY-MM-DD') || 'T' || hhmm; end $$;
grant execute on function pg_temp.day(int, text) to authenticated;
reset role;
delete from notifications;
-- Tomek (c1) z kontem w aplikacji, żeby mógł dostać powiadomienie
create temp table t_c1 as select user_id from clients where id = 'c1';
insert into auth.users (id, email) values ('22222222-2222-2222-2222-222222222222', 'tomek@moveyou.test') on conflict do nothing;
update clients set user_id = '22222222-2222-2222-2222-222222222222' where id = 'c1';

set role authenticated;
set request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","email":"trener@moveyou.test"}';
insert into sessions (id, client_id, data) values
  ('po-1', 'c1', jsonb_build_object('id','po-1','clientId','c1','partnerIds',jsonb_build_array('c2'),'start', pg_temp.day(4,'08:00'),'durationMin',60,'kind','para','status','confirmed','createdBy','trainer')),
  ('po-2', 'c1', jsonb_build_object('id','po-2','clientId','c1','partnerIds',jsonb_build_array('c2'),'start', pg_temp.day(5,'08:00'),'durationMin',60,'kind','para','status','confirmed','createdBy','trainer'));
reset role;
delete from notifications;

-- Anna (druga osoba z pary): „tylko ja” – sesja zostaje dla Tomka
set role authenticated;
set request.jwt.claims = '{"sub":"66666666-6666-6666-6666-666666666666","email":"anna@moveyou.test"}';
select cancel_my_session('po-1');
-- Anna: „dla obojga”
select cancel_my_session('po-2', true);
reset role;
select pg_temp.ok((select data ->> 'status' from sessions where id = 'po-1') = 'confirmed' and (select data -> 'absentIds' from sessions where id = 'po-1') = '["c2"]', 'tylko ja: sesja zostaje, Anna nieobecna');
select pg_temp.ok((select data ->> 'status' from sessions where id = 'po-2') = 'cancelled' and (select data ->> 'cancelledById' from sessions where id = 'po-2') = 'c2', 'dla obojga: sesja odwołana, wiadomo kto odwołał');
select pg_temp.ok((select (data ->> 'lateCancel')::boolean from sessions where id = 'po-2') = false, 'odwołanie z wyprzedzeniem bezpłatne');
select pg_temp.ok(pg_temp.got('11111111-1111-1111-1111-111111111111', 'Odwołanie: Anna (w parze)') = 1, 'trener dostaje odwołanie z imieniem osoby, która odwołała');
select pg_temp.ok(pg_temp.got('22222222-2222-2222-2222-222222222222', 'Sesja w parze odwołana') = 1, 'druga osoba z pary dostaje informację o odwołaniu');
select pg_temp.ok((select count(*) from notifications where user_id = '66666666-6666-6666-6666-666666666666' and title = 'Sesja w parze odwołana') = 0, 'osoba odwołująca nie dostaje powiadomienia o własnej akcji');
delete from sessions where id like 'po-%';
update clients set user_id = (select user_id from t_c1) where id = 'c1';
