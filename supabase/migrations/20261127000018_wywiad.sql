-- MOVEYOU · wywiad z nowym klientem (cel, doświadczenie, dostępność, ankieta zdrowotna)
-- Klient wypełnia go w aplikacji, trener czyta w profilu klienta. Uruchom po migracji 17. Można uruchamiać ponownie.
-- Osobna tabela (a nie pole w profilu klienta): zapis profilu przez trenera nie nadpisze odpowiedzi klienta.

create table if not exists public.intakes (
  client_id text primary key references public.clients (id) on delete cascade,
  trainer_id uuid not null references auth.users (id) on delete cascade,
  data jsonb not null check (octet_length(data::text) < 20000),
  updated_at timestamptz not null default now()
);
create index if not exists intakes_trainer_idx on public.intakes (trainer_id);
alter table public.intakes enable row level security;
revoke all on table public.intakes from anon;
grant select, update on table public.intakes to authenticated;
revoke insert, delete, truncate, trigger, references on table public.intakes from authenticated;

-- trener: wywiady swoich klientów (czyta i oznacza jako przeczytane)
drop policy if exists "trener_wlasne" on public.intakes;
create policy "trener_wlasne" on public.intakes for select to authenticated
  using (trainer_id = auth.uid() and public.is_trainer());
drop policy if exists "trener_wlasne_zmiana" on public.intakes;
create policy "trener_wlasne_zmiana" on public.intakes for update to authenticated
  using (trainer_id = auth.uid() and public.is_trainer())
  with check (trainer_id = auth.uid() and public.is_trainer());
-- podopieczny: własny wywiad (zapis tylko przez submit_intake)
drop policy if exists "podopieczny_wlasny" on public.intakes;
create policy "podopieczny_wlasny" on public.intakes for select to authenticated
  using (client_id in (select private.my_client_ids()));

create or replace function public.submit_intake(p_data jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  me record;
  ms bigint := (extract(epoch from now()) * 1000)::bigint;
begin
  select c.id, c.trainer_id into me from private.current_client() c;
  if me.id is null then
    raise exception 'Konto nie jest połączone z trenerem';
  end if;
  if jsonb_typeof(p_data) <> 'object' then
    raise exception 'Nieprawidłowy wywiad';
  end if;
  insert into public.intakes (client_id, trainer_id, data)
  values (me.id, me.trainer_id, p_data || jsonb_build_object('submittedAt', ms, 'reviewed', false))
  on conflict (client_id) do update
    set data = excluded.data, trainer_id = excluded.trainer_id, updated_at = now();
end $$;
revoke all on function public.submit_intake(jsonb) from public;
grant execute on function public.submit_intake(jsonb) to authenticated;
