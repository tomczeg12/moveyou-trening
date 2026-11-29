-- MOVEYOU · administrator sprzedaje i edytuje pakiety wszystkich klientów studia. Uruchom po migracji 39.
-- Można uruchamiać ponownie.
--
-- • Reguła „wlasciciel_pakiety”: administrator widzi i zmienia pakiety wszystkich trenerów (jak sesje – migracja 30).
-- • Wyzwalacz „zy_trener_z_klienta” (pakiety i sesje): gdy zapisuje administrator, wiersz dostaje trenera klienta,
--   a nie konto administratora. Bez tego zapis z panelu (trener_id = zalogowany) kończył się błędem
--   „Klient … nie należy do tego trenera”. Nazwa „zy_…” = przed sprawdzeniem „zz_check_client_owner”.

drop policy if exists "wlasciciel_pakiety" on public.packages;
create policy "wlasciciel_pakiety" on public.packages for all to authenticated
  using (private.is_admin()) with check (private.is_admin());

create or replace function private.admin_row_trainer()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  t uuid;
begin
  if new.client_id is null or not private.is_admin() then
    return new;
  end if;
  select c.trainer_id into t from public.clients c where c.id = new.client_id;
  if t is not null and t is distinct from new.trainer_id then
    new.trainer_id := t;
  end if;
  return new;
end $$;
revoke all on function private.admin_row_trainer() from public;

do $$
declare tb text;
begin
  foreach tb in array array['packages', 'sessions'] loop
    execute format('drop trigger if exists zy_trener_z_klienta on public.%I', tb);
    execute format('create trigger zy_trener_z_klienta before insert or update on public.%I for each row execute function private.admin_row_trainer()', tb);
  end loop;
end $$;
