-- MOVEYOU · połączenie aplikacji podopiecznego z panelem trenera
-- Uruchom po migracji 1 (panel_trenera) (SQL Editor → wklej → Run). Można uruchamiać ponownie.
--
-- Jak to działa:
-- 1. Trener zakłada klienta w panelu i wpisuje jego e-mail.
-- 2. Podopieczny loguje się w aplikacji linkiem wysłanym na ten e-mail.
-- 3. Aplikacja wywołuje claim_client(): konto zostaje połączone z profilem (clients.user_id).
-- 4. Podopieczny czyta tylko swój plan, ćwiczenia swojego trenera i swoje treningi, i dopisuje nowe treningi.
--    Nie ma dostępu do tabeli clients, więc nie widzi notatek trenera ani danych innych osób.

create or replace function public.my_client_ids()
returns setof text language sql stable security definer set search_path = public as $$
  select id from public.clients where user_id = auth.uid()
$$;

create or replace function public.my_trainer_ids()
returns setof uuid language sql stable security definer set search_path = public as $$
  select trainer_id from public.clients where user_id = auth.uid()
$$;

-- Łączy zalogowane konto z profilem klienta o tym samym adresie e-mail (potwierdzonym linkiem logowania).
-- Zwraca tylko id i imię klienta, bez notatek trenera.
create or replace function public.claim_client()
returns table (id text, name text) language plpgsql security definer set search_path = public as $$
declare
  mail text := lower(coalesce(auth.jwt() ->> 'email', ''));
begin
  if auth.uid() is null or mail = '' then
    return;
  end if;
  update public.clients c
     set user_id = auth.uid()
   where c.user_id is null
     and lower(c.data ->> 'email') = mail
     and coalesce(c.data ->> 'status', 'active') <> 'archived';
  return query
    select c.id, c.data ->> 'name' from public.clients c where c.user_id = auth.uid() order by c.updated_at desc;
end $$;

revoke all on function public.my_client_ids() from public;
revoke all on function public.my_trainer_ids() from public;
revoke all on function public.claim_client() from public;
grant execute on function public.my_client_ids() to authenticated;
grant execute on function public.my_trainer_ids() to authenticated;
grant execute on function public.claim_client() to authenticated;

-- Trening dopisany przez podopiecznego należy do trenera tego klienta.
create or replace function public.set_log_trainer()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  select c.trainer_id into new.trainer_id from public.clients c where c.id = new.client_id;
  if new.trainer_id is null then
    raise exception 'Nieznany klient %', new.client_id;
  end if;
  return new;
end $$;

drop trigger if exists workout_logs_set_trainer on public.workout_logs;
create trigger workout_logs_set_trainer before insert on public.workout_logs
  for each row execute function public.set_log_trainer();

-- Reguły dla podopiecznych (łączą się z regułą "trener_wlasne" przez OR).
drop policy if exists "podopieczny_plan" on public.programs;
create policy "podopieczny_plan" on public.programs for select to authenticated
  using (client_id in (select public.my_client_ids()));

drop policy if exists "podopieczny_cwiczenia" on public.exercises;
create policy "podopieczny_cwiczenia" on public.exercises for select to authenticated
  using (trainer_id in (select public.my_trainer_ids()));

drop policy if exists "podopieczny_treningi_odczyt" on public.workout_logs;
create policy "podopieczny_treningi_odczyt" on public.workout_logs for select to authenticated
  using (client_id in (select public.my_client_ids()));

drop policy if exists "podopieczny_treningi_zapis" on public.workout_logs;
create policy "podopieczny_treningi_zapis" on public.workout_logs for insert to authenticated
  with check (client_id in (select public.my_client_ids()));
