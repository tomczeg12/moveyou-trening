-- MOVEYOU · formy płatności w ustawieniach trenera i dane do faktury. Uruchom po migracji 25. Można uruchamiać ponownie.
--
-- trainer_settings.data.payMethods: ["cash", "transfer", "invoice"] (Przelewy24 – wkrótce). Brak = gotówka i BLIK / przelew.
-- request_package(…, p_invoice): klient wybiera tylko włączoną formę; przy fakturze podaje dane nabywcy
-- (nazwa, NIP opcjonalnie, adres, e-mail), zapisywane w purchase.invoice zamówionego pakietu.

drop function if exists public.request_package(text, text, text);
create or replace function public.request_package(p_id text, p_offer_id text, p_method text, p_invoice jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  me record;
  offer jsonb;
  methods jsonb;
  inv jsonb := null;
  now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
  today text := to_char(now() at time zone 'Europe/Warsaw', 'YYYY-MM-DD');
begin
  select c.id, c.trainer_id into me from private.current_client() c;
  if me.id is null then
    raise exception 'Konto nie jest połączone z trenerem';
  end if;
  select coalesce(s.data -> 'payMethods', '["cash", "transfer"]'::jsonb) into methods from public.trainer_settings s where s.trainer_id = me.trainer_id;
  methods := coalesce(methods, '["cash", "transfer"]'::jsonb);
  if not (case p_method
            when 'onsite' then methods ? 'cash'
            when 'transfer' then methods ? 'transfer'
            when 'blik' then methods ? 'transfer'
            when 'invoice' then methods ? 'invoice'
            else false end) then
    raise exception 'Ta forma płatności nie jest dostępna';
  end if;
  if p_method = 'invoice' then
    inv := jsonb_build_object(
      'name', left(btrim(coalesce(p_invoice ->> 'name', '')), 200),
      'nip', left(regexp_replace(coalesce(p_invoice ->> 'nip', ''), '[^0-9]', '', 'g'), 10),
      'street', left(btrim(coalesce(p_invoice ->> 'street', '')), 200),
      'postal', left(btrim(coalesce(p_invoice ->> 'postal', '')), 6),
      'city', left(btrim(coalesce(p_invoice ->> 'city', '')), 100),
      'email', left(btrim(coalesce(p_invoice ->> 'email', '')), 200));
    if inv ->> 'name' = '' or inv ->> 'street' = '' or inv ->> 'city' = '' or inv ->> 'postal' !~ '^\d{2}-\d{3}$' then
      raise exception 'Uzupełnij dane do faktury: nazwę, ulicę, kod pocztowy (00-000) i miasto';
    end if;
    if inv ->> 'nip' <> '' and length(inv ->> 'nip') <> 10 then
      raise exception 'Nieprawidłowy NIP (10 cyfr)';
    end if;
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
                  || case when inv is not null then jsonb_build_object('invoice', inv) else '{}'::jsonb end
    )
  );
end $$;
revoke all on function public.request_package(text, text, text, jsonb) from public, anon;
grant execute on function public.request_package(text, text, text, jsonb) to authenticated;
