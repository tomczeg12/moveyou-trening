-- MOVEYOU · zgłoszenia i błędy, lista oczekujących, widok właściciela studia
-- Uruchom po migracji 13. Można uruchamiać ponownie.

-- 1. Zgłoszenia („Zgłoś problem / pomysł”) i automatycznie zebrane błędy aplikacji.
--    Każdy zalogowany może dodać zgłoszenie (tylko jako on sam), czyta je i oznacza tylko administrator.
create table if not exists public.feedback (
  id text primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  data jsonb not null check (octet_length(data::text) < 20000),
  created_at timestamptz not null default now()
);
alter table public.feedback enable row level security;
revoke all on table public.feedback from anon;
grant select, insert, update on table public.feedback to authenticated;
revoke truncate, trigger, references on table public.feedback from anon, authenticated;

drop policy if exists "zgloszenie_dodaj" on public.feedback;
create policy "zgloszenie_dodaj" on public.feedback for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "zgloszenia_admin" on public.feedback;
create policy "zgloszenia_admin" on public.feedback for select to authenticated using (private.is_admin());
drop policy if exists "zgloszenia_admin_zmiana" on public.feedback;
create policy "zgloszenia_admin_zmiana" on public.feedback for update to authenticated using (private.is_admin()) with check (private.is_admin());

-- 2. Lista oczekujących: klient zapisuje się na zajętą godzinę; gdy termin się zwolni, aplikacja mu to pokazuje.
create table if not exists public.waitlist (
  id text primary key,
  trainer_id uuid not null references auth.users (id) on delete cascade,
  client_id text not null references public.clients (id) on delete cascade,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists waitlist_trainer_idx on public.waitlist (trainer_id);
alter table public.waitlist enable row level security;
revoke all on table public.waitlist from anon;
grant select, insert, update, delete on table public.waitlist to authenticated;
revoke truncate, trigger, references on table public.waitlist from anon, authenticated;

drop policy if exists "trener_wlasne" on public.waitlist;
create policy "trener_wlasne" on public.waitlist for all to authenticated
  using (trainer_id = auth.uid() and public.is_trainer())
  with check (trainer_id = auth.uid() and public.is_trainer());
drop policy if exists "podopieczny_lista_odczyt" on public.waitlist;
create policy "podopieczny_lista_odczyt" on public.waitlist for select to authenticated
  using (client_id in (select private.my_client_ids()));
drop policy if exists "podopieczny_lista_usun" on public.waitlist;
create policy "podopieczny_lista_usun" on public.waitlist for delete to authenticated
  using (client_id in (select private.my_client_ids()));

drop trigger if exists zz_check_client_owner on public.waitlist;
create trigger zz_check_client_owner before insert or update on public.waitlist
  for each row execute function public.check_client_owner();

create or replace function public.join_waitlist(p_id text, p_start text, p_duration int)
returns void language plpgsql security definer set search_path = public as $$
declare
  me record;
begin
  select c.id, c.trainer_id into me from public.clients c where c.user_id = auth.uid() limit 1;
  if me.id is null then
    raise exception 'Konto nie jest połączone z trenerem';
  end if;
  if p_start::timestamp <= now() at time zone 'Europe/Warsaw' or p_duration < 15 or p_duration > 180 then
    raise exception 'Nieprawidłowy termin';
  end if;
  if (select count(*) from public.waitlist w where w.client_id = me.id and (w.data ->> 'start')::timestamp > now() at time zone 'Europe/Warsaw') >= 10 then
    raise exception 'Możesz czekać najwyżej na 10 terminów naraz';
  end if;
  insert into public.waitlist (id, trainer_id, client_id, data)
  values (p_id, me.trainer_id, me.id, jsonb_build_object('id', p_id, 'clientId', me.id, 'start', p_start, 'durationMin', p_duration, 'createdAt', (extract(epoch from now()) * 1000)::bigint))
  on conflict (id) do nothing;
end $$;
revoke all on function public.join_waitlist(text, text, int) from public;
grant execute on function public.join_waitlist(text, text, int) to authenticated;

-- 3. Widok właściciela studia (tylko administrator): sesje i sprzedane pakiety wszystkich trenerów w zakresie dat.
create or replace function public.studio_overview(p_from text, p_to text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not private.is_admin() then
    raise exception 'Widok studia jest tylko dla administratora' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'trainers', coalesce((
      select jsonb_agg(jsonb_build_object('id', u.id, 'name', coalesce(nullif(t.name, ''), t.email), 'email', t.email) order by t.is_admin desc, t.name)
        from public.trainers t join auth.users u on lower(u.email) = t.email
    ), '[]'::jsonb),
    'sessions', coalesce((
      select jsonb_agg(s.data || jsonb_build_object('trainerId', s.trainer_id, 'clientName', c.data ->> 'name') order by s.data ->> 'start')
        from public.sessions s
        left join public.clients c on c.id = s.client_id
       where (s.data ->> 'start') >= p_from and (s.data ->> 'start') < p_to
    ), '[]'::jsonb),
    'packages', coalesce((
      select jsonb_agg(p.data || jsonb_build_object('trainerId', p.trainer_id, 'clientName', c.data ->> 'name'))
        from public.packages p
        left join public.clients c on c.id = p.client_id
       where (p.data ->> 'purchasedAt') >= left(p_from, 10) and (p.data ->> 'purchasedAt') < left(p_to, 10)
    ), '[]'::jsonb)
  );
end $$;
revoke all on function public.studio_overview(text, text) from public;
grant execute on function public.studio_overview(text, text) to authenticated;
