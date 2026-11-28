-- MOVEYOU · administrator archiwizuje i usuwa klienta dowolnego trenera. Uruchom po migracji 34. Można uruchamiać ponownie.
--
-- • admin_set_client_status: aktywny / pauza / archiwum (jak „Przenieś do archiwum” u trenera).
-- • admin_delete_client: usuwa klienta na stałe (RODO) – tylko z archiwum, tak jak u trenera. Plany, treningi, sesje,
--   pakiety, stałe terminy, lista oczekujących, wywiad i trening na żywo usuwa baza (on delete cascade). Wcześniej
--   klient znika z par u innych klientów (partnerIds, absentIds, lateCancelIds), żeby wspólne pakiety i sesje zostały.

create or replace function public.admin_set_client_status(p_client text, p_status text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not private.is_admin() then
    raise exception 'Tylko administrator zmienia status klientów studia' using errcode = '42501';
  end if;
  if p_status not in ('active', 'paused', 'archived') then
    raise exception 'Nieznany status klienta' using errcode = '22023';
  end if;
  update public.clients set data = jsonb_set(data, '{status}', to_jsonb(p_status)) where id = p_client;
  if not found then
    raise exception 'Nie ma takiego klienta' using errcode = '22023';
  end if;
end $$;

-- usuwa identyfikator osoby z listy w jsonb (np. partnerIds)
create or replace function private.without_person(d jsonb, k text, p text)
returns jsonb language sql immutable as $$
  select case when jsonb_typeof(d -> k) = 'array'
              then jsonb_set(d, array[k], coalesce((select jsonb_agg(x) from jsonb_array_elements(d -> k) x where x #>> '{}' <> p), '[]'::jsonb))
              else d end
$$;

create or replace function public.admin_delete_client(p_client text)
returns void language plpgsql security definer set search_path = public as $$
declare
  st text;
begin
  if not private.is_admin() then
    raise exception 'Tylko administrator usuwa klientów studia' using errcode = '42501';
  end if;
  select coalesce(data ->> 'status', 'active') into st from public.clients where id = p_client;
  if st is null then
    raise exception 'Nie ma takiego klienta' using errcode = '22023';
  end if;
  if st <> 'archived' then
    raise exception 'Najpierw przenieś klienta do archiwum' using errcode = '22023';
  end if;
  -- para u innych klientów: zostaje bez tej osoby
  update public.packages set data = private.without_person(data, 'partnerIds', p_client)
   where client_id <> p_client and coalesce(data -> 'partnerIds', '[]'::jsonb) ? p_client;
  update public.sessions set data = private.without_person(private.without_person(private.without_person(data, 'partnerIds', p_client), 'absentIds', p_client), 'lateCancelIds', p_client)
   where client_id is distinct from p_client
     and (coalesce(data -> 'partnerIds', '[]'::jsonb) ? p_client or coalesce(data -> 'absentIds', '[]'::jsonb) ? p_client or coalesce(data -> 'lateCancelIds', '[]'::jsonb) ? p_client);
  update public.session_series set data = private.without_person(data, 'partnerIds', p_client)
   where client_id <> p_client and coalesce(data -> 'partnerIds', '[]'::jsonb) ? p_client;
  delete from public.clients where id = p_client;
end $$;

revoke all on function public.admin_set_client_status(text, text) from public, anon;
revoke all on function public.admin_delete_client(text) from public, anon;
revoke all on function private.without_person(jsonb, text, text) from public;
grant execute on function public.admin_set_client_status(text, text) to authenticated;
grant execute on function public.admin_delete_client(text) to authenticated;
