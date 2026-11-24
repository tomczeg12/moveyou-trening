-- MOVEYOU · pakiety sesji
-- Uruchom po migracji 4. Można uruchamiać ponownie.
--
-- packages: pakiety kupione przez klientów (dokument JSON jak typ Package w src/shared/domain/types.ts).
-- Saldo nie jest zapisywane: aplikacja liczy je z odbytych sesji w tabeli sessions,
-- więc poprawka statusu sesji w kalendarzu od razu poprawia saldo.
-- Cennik i zasada liczenia nieobecności są w trainer_settings (pola offers i noShowCounts).

create table if not exists public.packages (
  id text primary key,
  trainer_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client_id text not null references public.clients (id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create index if not exists packages_client_idx on public.packages (client_id);

alter table public.packages enable row level security;

drop policy if exists "trener_wlasne" on public.packages;
create policy "trener_wlasne" on public.packages for all to authenticated
  using (trainer_id = auth.uid()) with check (trainer_id = auth.uid());

-- Podopieczny widzi tylko swoje pakiety (bez zmian).
drop policy if exists "podopieczny_pakiety" on public.packages;
create policy "podopieczny_pakiety" on public.packages for select to authenticated
  using (client_id in (select public.my_client_ids()));
