-- MOVEYOU · dane do faktury zapisane na koncie podopiecznego. Uruchom po migracji 35. Można uruchamiać ponownie.
--
-- billing_profiles: jeden wiersz na konto (auth.uid()); podopieczny widzi i zmienia tylko swoje dane. Aplikacja
-- wypełnia nimi formularz faktury przy zakupie pakietu na każdym urządzeniu. Trener widzi dane przy zamówieniu
-- (packages.data.purchase.invoice), tak jak dotąd – ta tabela służy tylko wygodzie klienta.

create table if not exists public.billing_profiles (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and octet_length(data::text) < 4000),
  updated_at timestamptz not null default now()
);
alter table public.billing_profiles enable row level security;

drop policy if exists "wlasne_dane" on public.billing_profiles;
create policy "wlasne_dane" on public.billing_profiles for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on table public.billing_profiles from anon;
grant select, insert, update, delete on table public.billing_profiles to authenticated;
