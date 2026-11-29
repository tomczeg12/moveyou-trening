-- MOVEYOU · powiadomienia e-mail i wybór powiadomień (push / e-mail) w ustawieniach. Uruchom po migracji 40.
-- Można uruchamiać ponownie.
--
-- • notifications.category: rodzaj powiadomienia (z prefiksu znacznika), notifications.emailed_at: obsłużone dla e-maila.
-- • notification_prefs: wybór użytkownika {"push": {"<rodzaj>": bool}, "email": {"<rodzaj>": bool}}; brak wpisu =
--   ustawienie domyślne (push: wszystko; e-mail: wszystko poza treningami i końcem przerwy).
-- • claim_notifications (push-send): oznacza partię jako wysłaną, ale zwraca tylko te, które odbiorca chce dostać push.
-- • claim_emails (push-send, ten sam przebieg): partia do wysłania e-mailem (Resend) z adresem i imieniem odbiorcy.
-- Rodzaje: reminders (przypomnienia), sessions (terminy: prośby, potwierdzenia, odwołania, zmiany), waitlist (zwolnione
-- terminy), packages (pakiety i płatności), trainings (treningi i komentarze), intake (wywiady), rest (koniec przerwy –
-- tylko push).

alter table public.notifications add column if not exists category text;
alter table public.notifications add column if not exists emailed_at timestamptz;
-- dotychczasowe powiadomienia nie idą e-mailem (bez zaległej wysyłki po wdrożeniu)
update public.notifications set emailed_at = coalesce(emailed_at, now()) where emailed_at is null and created_at < now() - interval '5 minutes';

create or replace function private.notif_category(p_tag text)
returns text language sql immutable as $$
  select case
    when p_tag = 'rest' then 'rest'
    when p_tag like 'remind%' then 'reminders'
    when p_tag ~ '^(ses|ser|own|req)-' then 'sessions'
    when p_tag like 'wait-%' then 'waitlist'
    when p_tag like 'pkg-%' then 'packages'
    when p_tag like 'log-%' then 'trainings'
    when p_tag like 'intake-%' then 'intake'
    else 'other'
  end
$$;

create or replace function private.notif_set_category()
returns trigger language plpgsql as $$
begin
  new.category := coalesce(new.category, private.notif_category(new.tag));
  return new;
end $$;
drop trigger if exists aa_category on public.notifications;
create trigger aa_category before insert on public.notifications for each row execute function private.notif_set_category();
update public.notifications set category = private.notif_category(tag) where category is null;

create table if not exists public.notification_prefs (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  prefs jsonb not null default '{}'::jsonb check (jsonb_typeof(prefs) = 'object' and octet_length(prefs::text) < 4000),
  updated_at timestamptz not null default now()
);
alter table public.notification_prefs enable row level security;
drop policy if exists "wlasne" on public.notification_prefs;
create policy "wlasne" on public.notification_prefs for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on table public.notification_prefs from anon;
grant select, insert, update, delete on table public.notification_prefs to authenticated;

-- czy odbiorca chce ten rodzaj powiadomienia tym kanałem (bez wyboru: ustawienie domyślne)
create or replace function private.notif_wanted(p_user uuid, p_channel text, p_cat text)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when p_channel = 'email' and p_cat = 'rest' then false
    else coalesce(
      (select (np.prefs -> p_channel ->> p_cat)::boolean from public.notification_prefs np where np.user_id = p_user),
      case when p_channel = 'push' then true else p_cat not in ('trainings', 'rest', 'other') end)
  end
$$;

-- push: partia do wysłania (oznaczona jako wysłana), bez rodzajów wyłączonych przez odbiorcę
create or replace function public.claim_notifications(p_limit int)
returns setof public.notifications language sql security definer set search_path = public as $$
  with c as (
    update public.notifications n set sent_at = now()
     where n.id in (select id from public.notifications
                     where sent_at is null and (send_after is null or send_after <= now())
                     order by id limit greatest(1, least(p_limit, 500)) for update skip locked)
    returning n.*
  )
  select * from c where private.notif_wanted(c.user_id, 'push', coalesce(c.category, 'other'))
$$;

-- e-mail: partia do wysłania (oznaczona jako obsłużona) z adresem i imieniem odbiorcy
create or replace function public.claim_emails(p_limit int)
returns table (id bigint, email text, name text, title text, body text, url text, category text)
language sql security definer set search_path = public as $$
  with c as (
    update public.notifications n set emailed_at = now()
     where n.id in (select x.id from public.notifications x
                     where x.emailed_at is null and (x.send_after is null or x.send_after <= now())
                       and x.created_at > now() - interval '2 days'
                     order by x.id limit greatest(1, least(p_limit, 200)) for update skip locked)
    returning n.*
  )
  select c.id, u.email::text,
         coalesce((select t.name from public.trainers t where t.email = lower(u.email)),
                  (select cl.data ->> 'name' from public.clients cl where cl.user_id = u.id limit 1), ''),
         c.title, c.body, c.url, c.category
    from c join auth.users u on u.id = c.user_id
   where u.email is not null and private.notif_wanted(c.user_id, 'email', coalesce(c.category, 'other'))
$$;

revoke all on function public.claim_notifications(int) from public, anon, authenticated;
revoke all on function public.claim_emails(int) from public, anon, authenticated;
revoke all on function private.notif_wanted(uuid, text, text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.claim_notifications(int) to service_role;
    grant execute on function public.claim_emails(int) to service_role;
  end if;
end $$;
