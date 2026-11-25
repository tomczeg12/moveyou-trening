-- MOVEYOU · zakup pakietu w aplikacji podopiecznego
-- Uruchom po migracji 14. Można uruchamiać ponownie.
--
-- Klient wybiera pakiet z cennika trenera i formę płatności. Powstaje pakiet ze statusem „pending”:
-- nie zużywa się na sesje, dopóki trener nie potwierdzi wpłaty (przelew, BLIK, na miejscu).
-- Przelewy24 (docelowo): potwierdzenie przyjdzie automatycznie z serwera płatności, bez udziału trenera.

create or replace function public.request_package(p_id text, p_offer_id text, p_method text)
returns void language plpgsql security definer set search_path = public as $$
declare
  me record;
  offer jsonb;
  now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
  today text := to_char(now() at time zone 'Europe/Warsaw', 'YYYY-MM-DD');
begin
  select c.id, c.trainer_id into me from public.clients c where c.user_id = auth.uid() limit 1;
  if me.id is null then
    raise exception 'Konto nie jest połączone z trenerem';
  end if;
  if p_method not in ('transfer', 'blik', 'onsite') then
    raise exception 'Ta forma płatności nie jest jeszcze dostępna';
  end if;
  select o into offer
    from public.trainer_settings s, jsonb_array_elements(coalesce(s.data -> 'offers', '[]'::jsonb)) o
   where s.trainer_id = me.trainer_id and o ->> 'id' = p_offer_id
   limit 1;
  if offer is null then
    raise exception 'Tego pakietu nie ma już w cenniku';
  end if;
  if (select count(*) from public.packages p where p.client_id = me.id and p.data ->> 'status' = 'pending') >= 3 then
    raise exception 'Masz już zamówienia czekające na potwierdzenie. Poczekaj na trenera albo anuluj jedno z nich.';
  end if;
  insert into public.packages (id, trainer_id, client_id, data)
  values (
    p_id, me.trainer_id, me.id,
    jsonb_build_object(
      'id', p_id, 'clientId', me.id,
      'name', offer ->> 'name', 'sessions', (offer ->> 'sessions')::int, 'kind', coalesce(offer ->> 'kind', '1:1'),
      'price', (offer ->> 'price')::numeric, 'validDays', offer -> 'validDays',
      'purchasedAt', today, 'validUntil', null, 'paid', false, 'paidAt', null, 'note', '',
      'status', 'pending', 'createdAt', now_ms,
      'purchase', jsonb_build_object('method', p_method, 'requestedAt', now_ms, 'by', 'client', 'offerId', p_offer_id)
    )
  );
end $$;
revoke all on function public.request_package(text, text, text) from public;
grant execute on function public.request_package(text, text, text) to authenticated;

-- Klient anuluje swoje zamówienie, dopóki trener go nie potwierdził.
create or replace function public.cancel_package_request(p_id text)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.packages p
   where p.id = p_id and p.client_id in (select private.my_client_ids()) and p.data ->> 'status' = 'pending';
  if not found then
    raise exception 'Nie można anulować – zamówienie zostało już potwierdzone albo nie istnieje';
  end if;
end $$;
revoke all on function public.cancel_package_request(text) from public;
grant execute on function public.cancel_package_request(text) to authenticated;
