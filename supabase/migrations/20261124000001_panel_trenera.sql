-- MOVEYOU · panel trenera · schemat MVP
-- Uruchom w Supabase: SQL Editor → wklej → Run. Projekt załóż w regionie UE (np. Frankfurt).
--
-- Każda tabela przechowuje dokument JSON w kolumnie "data" (taki sam kształt jak typy w panel/src/domain/types.ts).
-- Kolumny trainer_id i client_id służą do reguł dostępu i filtrowania.

create table if not exists public.exercises (
  id text primary key,
  trainer_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client_id text,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.clients (
  id text primary key,
  trainer_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client_id text,
  -- konto podopiecznego (do aplikacji klienta w kolejnym etapie)
  user_id uuid references auth.users (id) on delete set null,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.programs (
  id text primary key,
  trainer_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client_id text references public.clients (id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.workout_logs (
  id text primary key,
  trainer_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  client_id text not null references public.clients (id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

create index if not exists programs_client_idx on public.programs (client_id);
create index if not exists logs_client_idx on public.workout_logs (client_id);

-- Reguły dostępu: trener widzi i zmienia tylko własne wiersze.
alter table public.exercises enable row level security;
alter table public.clients enable row level security;
alter table public.programs enable row level security;
alter table public.workout_logs enable row level security;

do $$
declare t text;
begin
  foreach t in array array['exercises', 'clients', 'programs', 'workout_logs'] loop
    execute format('drop policy if exists "trener_wlasne" on public.%I', t);
    execute format(
      'create policy "trener_wlasne" on public.%I for all to authenticated using (trainer_id = auth.uid()) with check (trainer_id = auth.uid())',
      t
    );
  end loop;
end $$;

-- Dostęp podopiecznych (aplikacja klienta połączona z kontem) dojdzie w osobnej migracji:
-- funkcja security definer sprawdzająca clients.user_id = auth.uid() oraz zapis treningów
-- z trainer_id ustawianym na trenera klienta.
