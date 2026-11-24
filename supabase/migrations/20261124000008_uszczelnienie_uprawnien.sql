-- MOVEYOU · uszczelnienie uprawnień
-- Uruchom po migracji 7. Można uruchamiać ponownie.
--
-- Supabase domyślnie nadaje rolom API także TRUNCATE, TRIGGER i REFERENCES. TRUNCATE omija reguły RLS,
-- a aplikacja żadnego z nich nie potrzebuje, więc je odbieramy. Zostaje tylko SELECT/INSERT/UPDATE/DELETE
-- (a na liście trenerów tylko SELECT), pod kontrolą reguł RLS.
-- Funkcje wyzwalaczy nie są przeznaczone do wywoływania przez API: odbieramy im EXECUTE dla ról API.

revoke truncate, trigger, references on table
  public.exercises, public.clients, public.programs, public.workout_logs,
  public.sessions, public.trainer_settings, public.packages, public.trainers
from anon, authenticated;

revoke insert, update, delete on table public.trainers from anon, authenticated;

revoke all on function public.check_client_owner() from public, anon, authenticated;
revoke all on function public.set_log_trainer() from public, anon, authenticated;
