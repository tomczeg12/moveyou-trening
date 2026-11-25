-- MOVEYOU · pakiety i sesje w parze
-- Uruchom po migracji 10. Można uruchamiać ponownie.
--
-- Pakiet w parze należy do osoby, która go kupiła (client_id), a druga osoba jest w data.partnerIds.
-- Saldo jest wspólne. Sesja w parze to jedna sesja z data.partnerIds. Druga osoba widzi w aplikacji
-- wspólny pakiet i wspólne sesje (tylko do odczytu). Trener może dopisać do pary wyłącznie własnego klienta.

-- Spójność właściciela: klient i wszyscy partnerzy należą do tego samego trenera.
create or replace function public.check_client_owner()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  partner text;
begin
  if new.client_id is not null and not exists (
    select 1 from public.clients c where c.id = new.client_id and c.trainer_id = new.trainer_id
  ) then
    raise exception 'Klient % nie należy do tego trenera', new.client_id using errcode = '42501';
  end if;
  if jsonb_typeof(new.data -> 'partnerIds') = 'array' then
    for partner in select jsonb_array_elements_text(new.data -> 'partnerIds') loop
      if not exists (select 1 from public.clients c where c.id = partner and c.trainer_id = new.trainer_id) then
        raise exception 'Klient % nie należy do tego trenera', partner using errcode = '42501';
      end if;
    end loop;
  end if;
  return new;
end $$;

-- Druga osoba z pary: odczyt wspólnego pakietu i wspólnych sesji.
drop policy if exists "podopieczny_pakiety_para" on public.packages;
create policy "podopieczny_pakiety_para" on public.packages for select to authenticated
  using ((data -> 'partnerIds') ?| array(select private.my_client_ids()));

drop policy if exists "podopieczny_sesje_para" on public.sessions;
create policy "podopieczny_sesje_para" on public.sessions for select to authenticated
  using ((data -> 'partnerIds') ?| array(select private.my_client_ids()));
