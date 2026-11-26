-- MOVEYOU · funkcja push-send działa jako service_role: tylko ona pobiera kolejkę powiadomień.
-- (W migracji 0019 uprawnienie odebrano wszystkim, także tej roli.) Lokalnie, bez roli service_role, pomijane.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.claim_notifications(int) to service_role;
    grant select, delete on table public.push_subscriptions to service_role;
    grant select, update on table public.notifications to service_role;
  end if;
end $$;
