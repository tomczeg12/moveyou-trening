-- Namiastka środowiska Supabase do testów (role, schemat auth, auth.uid(), auth.jwt()).
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;
create schema if not exists auth;
create table if not exists auth.users (id uuid primary key, email text);
create or replace function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(auth.jwt() ->> 'sub', '')::uuid $$;
grant usage on schema auth to anon, authenticated;
grant execute on all functions in schema auth to anon, authenticated;
grant usage on schema public to anon, authenticated;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
insert into auth.users values
  ('11111111-1111-1111-1111-111111111111', 'trener@moveyou.test'),
  ('22222222-2222-2222-2222-222222222222', 'tomek@moveyou.test'),
  ('33333333-3333-3333-3333-333333333333', 'inny.trener@moveyou.test'),
  ('44444444-4444-4444-4444-444444444444', 'obcy@moveyou.test')
on conflict do nothing;
