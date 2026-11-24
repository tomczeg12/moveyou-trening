-- MOVEYOU · jawne uprawnienia dla Data API
-- Uruchom po migracji 6. Można uruchamiać ponownie.
--
-- Nowe projekty Supabase mogą nie nadawać automatycznie dostępu do nowych tabel
-- (opcja „Grant API access to new tables automatically”). Nadajemy go tu jawnie:
-- tylko zalogowani (authenticated), a o tym, które wiersze widzą, decydują reguły RLS.
-- Niezalogowani (anon) nie mają dostępu do żadnej tabeli.

grant usage on schema public to anon, authenticated;

revoke all on table
  public.exercises, public.clients, public.programs, public.workout_logs,
  public.sessions, public.trainer_settings, public.packages, public.trainers
from anon;

grant select, insert, update, delete on table
  public.exercises, public.clients, public.programs, public.workout_logs,
  public.sessions, public.trainer_settings, public.packages
to authenticated;

-- lista trenerów: tylko odczyt własnego wpisu (reguła RLS), zmiany wyłącznie w SQL Editor
grant select on table public.trainers to authenticated;

-- RLS włączone na wszystkich tabelach (gdyby któraś migracja została pominięta)
alter table public.exercises enable row level security;
alter table public.clients enable row level security;
alter table public.programs enable row level security;
alter table public.workout_logs enable row level security;
alter table public.sessions enable row level security;
alter table public.trainer_settings enable row level security;
alter table public.packages enable row level security;
alter table public.trainers enable row level security;
