\set ON_ERROR_STOP 1
-- Dane do faktury na koncie: każdy widzi i zmienia tylko swoje.
create or replace function pg_temp.ok(cond boolean, msg text) returns void language plpgsql as $$
begin if not cond then raise exception 'NIE PRZESZŁO: %', msg; end if; raise notice 'OK  %', msg; end $$;
grant execute on function pg_temp.ok(boolean, text) to authenticated;
reset role;
delete from billing_profiles;

set role authenticated;
set request.jwt.claims = '{"sub":"77777777-7777-7777-7777-777777777777","email":"kasia@moveyou.test"}';
insert into billing_profiles (user_id, data) values ('77777777-7777-7777-7777-777777777777', '{"name":"Kasia Nowak","nip":"","street":"Prosta 1","postal":"00-001","city":"Warszawa","email":"kasia@moveyou.test"}');
update billing_profiles set data = data || '{"city":"Kraków"}' where user_id = '77777777-7777-7777-7777-777777777777';
select pg_temp.ok((select data ->> 'city' from billing_profiles) = 'Kraków', 'podopieczna zapisuje i poprawia swoje dane do faktury');
set request.jwt.claims = '{"sub":"66666666-6666-6666-6666-666666666666","email":"anna@moveyou.test"}';
select pg_temp.ok((select count(*) from billing_profiles) = 0, 'inna osoba nie widzi cudzych danych do faktury');
do $$ begin
  begin
    insert into billing_profiles (user_id, data) values ('77777777-7777-7777-7777-777777777777', '{"name":"x"}');
    raise exception 'NIE PRZESZŁO: zapis cudzych danych';
  exception when insufficient_privilege or unique_violation then null;
  end;
  if (select count(*) from billing_profiles) <> 0 then raise exception 'NIE PRZESZŁO: widać cudze dane'; end if;
  raise notice 'OK  nie da się zapisać danych na cudze konto';
end $$;
reset role;
delete from billing_profiles;
