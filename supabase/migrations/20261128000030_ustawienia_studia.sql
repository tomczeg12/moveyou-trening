-- MOVEYOU · ustawienia studia (właściciel) i kalendarz studia z edycją. Uruchom po migracji 29. Można uruchamiać ponownie.
--
-- Ustalenia (matryca uprawnień, 27 listopada):
-- • cennik i płatności: domyślnie centralnie (studio), wybrany trener może mieć własne (ownPricing);
-- • zasady odwołań i rezerwacji oraz godziny otwarcia: wspólne dla studia; trener ustawia swoje godziny
--   pracy w ramach godzin studia;
-- • kalendarz studia: właściciel widzi i zmienia sesje wszystkich trenerów (trener dostaje powiadomienie).
--
-- studio_settings.data: { offers, payment, payMethods, noShowCounts, cancelHours, minNoticeHours, bookingDays,
--                         openHours: {"1":["07:00","21:00"], …}, ownPricing: [trainer uuid, …] }
-- Ustawienia trenera (trainer_settings) dostają pola studia automatycznie (wyzwalacz), więc rezerwacje, odwołania
-- i zakup pakietów w bazie i w aplikacji działają bez zmian.

create table if not exists public.studio_settings (
  id text primary key default 'studio' check (id = 'studio'),
  data jsonb not null default '{}'::jsonb check (octet_length(data::text) < 100000),
  updated_at timestamptz not null default now()
);
alter table public.studio_settings enable row level security;
drop policy if exists "odczyt" on public.studio_settings;
create policy "odczyt" on public.studio_settings for select to authenticated using (true);
drop policy if exists "wlasciciel" on public.studio_settings;
create policy "wlasciciel" on public.studio_settings for all to authenticated using (private.is_admin()) with check (private.is_admin());
revoke all on table public.studio_settings from anon;
grant select, insert, update on table public.studio_settings to authenticated;

/** Ustawienia trenera po nałożeniu ustawień studia. */
create or replace function private.studio_apply(p_trainer uuid, d jsonb)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  s jsonb;
  k text;
  w jsonb;
  o jsonb;
  days jsonb := '{}'::jsonb;
  f text;
  t text;
begin
  select st.data into s from public.studio_settings st where st.id = 'studio';
  if s is null or s = '{}'::jsonb then
    return d;
  end if;
  -- zasady wspólne dla studia
  foreach k in array array['cancelHours', 'minNoticeHours', 'bookingDays', 'noShowCounts'] loop
    if s ? k then
      d := d || jsonb_build_object(k, s -> k);
    end if;
  end loop;
  -- cennik i płatności: studio, chyba że trener ma zgodę na własne
  if not coalesce(s -> 'ownPricing', '[]'::jsonb) ? p_trainer::text then
    foreach k in array array['offers', 'payment', 'payMethods'] loop
      if s ? k then
        d := d || jsonb_build_object(k, s -> k);
      end if;
    end loop;
  end if;
  -- godziny pracy w ramach godzin otwarcia studia
  if jsonb_typeof(s -> 'openHours') = 'object' and jsonb_typeof(d -> 'days') = 'object' then
    for k, w in select * from jsonb_each(d -> 'days') loop
      o := s -> 'openHours' -> k;
      if o is null or jsonb_typeof(w) <> 'array' then
        continue;
      end if;
      f := greatest(w ->> 0, o ->> 0);
      t := least(w ->> 1, o ->> 1);
      if f < t then
        days := days || jsonb_build_object(k, jsonb_build_array(f, t));
      end if;
    end loop;
    d := jsonb_set(d, '{days}', days);
  end if;
  return d;
end $$;
revoke all on function private.studio_apply(uuid, jsonb) from public;

create or replace function private.trainer_settings_studio()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.data := private.studio_apply(new.trainer_id, new.data);
  return new;
end $$;
drop trigger if exists studio_apply on public.trainer_settings;
create trigger studio_apply before insert or update on public.trainer_settings for each row execute function private.trainer_settings_studio();

-- zmiana ustawień studia: od razu u wszystkich trenerów
create or replace function private.studio_settings_changed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.trainer_settings set data = data, updated_at = now();
  return null;
end $$;
drop trigger if exists studio_changed on public.studio_settings;
create trigger studio_changed after insert or update on public.studio_settings for each statement execute function private.studio_settings_changed();

-- ---------- kalendarz studia: właściciel widzi i zmienia sesje wszystkich trenerów ----------
drop policy if exists "wlasciciel_sesje" on public.sessions;
create policy "wlasciciel_sesje" on public.sessions for all to authenticated using (private.is_admin()) with check (private.is_admin());

/** Trenerzy i ich klienci do formularza sesji właściciela (id, nazwy, pary z pakietów). */
create or replace function public.studio_people()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not private.is_admin() then
    raise exception 'Kalendarz studia jest tylko dla administratora' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'trainers', coalesce((
      select jsonb_agg(jsonb_build_object('id', u.id, 'name', coalesce(nullif(t.name, ''), t.email)) order by t.name)
        from public.trainers t join auth.users u on lower(u.email) = t.email where t.is_trainer
    ), '[]'::jsonb),
    'clients', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.data ->> 'name', 'trainerId', c.trainer_id) order by c.data ->> 'name')
        from public.clients c where coalesce(c.data ->> 'status', 'active') <> 'archived'
    ), '[]'::jsonb)
  );
end $$;
revoke all on function public.studio_people() from public, anon;
grant execute on function public.studio_people() to authenticated;

-- powiadomienie dla trenera, gdy jego sesję zmienia ktoś inny (właściciel studia)
create or replace function private.on_session_by_owner()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  n jsonb := new.data;
  o jsonb := case when tg_op = 'UPDATE' then old.data else '{}'::jsonb end;
  who text := coalesce(private.client_name(new.client_id), 'blokada');
begin
  if auth.uid() is null or auth.uid() = new.trainer_id or not private.is_admin()
     or (n ->> 'start')::timestamp < (now() at time zone 'Europe/Warsaw') - interval '2 hours' then
    return null;
  end if;
  if tg_op = 'INSERT' then
    perform private.notify(new.trainer_id, 'Nowa sesja od właściciela studia', who || ': ' || private.fmt_pl(n ->> 'start'), '/panel/#kalendarz', 'own-' || new.id);
  elsif o ->> 'status' is distinct from n ->> 'status' and n ->> 'status' = 'cancelled' then
    perform private.notify(new.trainer_id, 'Właściciel odwołał sesję', who || ': ' || private.fmt_pl(n ->> 'start'), '/panel/#kalendarz', 'own-' || new.id);
  elsif o ->> 'start' is distinct from n ->> 'start' then
    perform private.notify(new.trainer_id, 'Właściciel przeniósł sesję', who || ': ' || private.fmt_pl(o ->> 'start') || ' → ' || private.fmt_pl(n ->> 'start'), '/panel/#kalendarz', 'own-' || new.id);
  end if;
  return null;
exception when others then
  raise warning 'powiadomienie trenera (sesja %): %', new.id, sqlerrm;
  return null;
end $$;
drop trigger if exists zz_owner_push on public.sessions;
create trigger zz_owner_push after insert or update on public.sessions for each row execute function private.on_session_by_owner();
