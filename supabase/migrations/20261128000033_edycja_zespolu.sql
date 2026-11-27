-- MOVEYOU · edycja osoby z zespołu (dane kontaktowe) i wylogowanie ze wszystkich urządzeń. Uruchom po migracji 32.
-- Można uruchamiać ponownie.
--
-- • trainers.phone: telefon kontaktowy.
-- • update_staff_member: administrator zmienia imię i nazwisko, telefon i e-mail. E-mail to też adres logowania:
--   konto (auth.users) dostaje nowy adres, więc klienci, plany i treningi zostają przy tej osobie.
-- • staff_sign_out: wylogowanie osoby ze wszystkich urządzeń (sesje i tokeny odświeżania) i odłączenie powiadomień
--   push z jej urządzeń. Dane zostają; przy następnym wejściu osoba loguje się od nowa. Bieżący token wygasa sam
--   (najpóźniej po godzinie).

alter table public.trainers add column if not exists phone text;

drop function if exists public.list_trainers();
create or replace function public.list_trainers()
returns table (email text, name text, phone text, is_admin boolean, is_trainer boolean, created_at timestamptz, joined boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not private.is_admin() then
    raise exception 'Tylko administrator zarządza zespołem' using errcode = '42501';
  end if;
  return query
    select t.email, t.name, t.phone, t.is_admin, t.is_trainer, t.created_at,
           exists (select 1 from auth.users u where lower(u.email) = t.email)
      from public.trainers t
     order by t.is_admin desc, t.created_at;
end
$$;
revoke all on function public.list_trainers() from public;
grant execute on function public.list_trainers() to authenticated;

create or replace function public.update_staff_member(p_email text, p_new_email text, p_name text, p_phone text)
returns void language plpgsql security definer set search_path = public as $$
declare
  old_mail text := lower(btrim(coalesce(p_email, '')));
  new_mail text := lower(btrim(coalesce(p_new_email, '')));
  uid uuid;
begin
  if not private.is_admin() then
    raise exception 'Tylko administrator zmienia dane zespołu' using errcode = '42501';
  end if;
  if not exists (select 1 from public.trainers where email = old_mail) then
    raise exception 'Nie ma takiej osoby w zespole' using errcode = '22023';
  end if;
  if new_mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Nieprawidłowy adres e-mail' using errcode = '22023';
  end if;
  if new_mail <> old_mail then
    if exists (select 1 from public.trainers where email = new_mail) then
      raise exception 'Ten adres ma już inna osoba z zespołu' using errcode = '22023';
    end if;
    if exists (select 1 from auth.users where lower(email) = new_mail) then
      raise exception 'Z tego adresu korzysta już inne konto (np. podopieczny). Wybierz inny adres.' using errcode = '22023';
    end if;
    select id into uid from auth.users where lower(email) = old_mail;
    -- konto tej osoby dostaje nowy adres logowania (dane zostają przy tym samym koncie)
    if uid is not null then
      update auth.users set email = new_mail where id = uid;
      if to_regclass('auth.identities') is not null then
        execute 'update auth.identities set identity_data = jsonb_set(identity_data, ''{email}'', to_jsonb($1::text)) where user_id = $2 and provider = ''email'''
          using new_mail, uid;
      end if;
    end if;
    update public.trainers set email = new_mail where email = old_mail;
  end if;
  update public.trainers
     set name = nullif(left(btrim(coalesce(p_name, '')), 120), ''),
         phone = nullif(left(btrim(coalesce(p_phone, '')), 40), '')
   where email = new_mail;
end $$;

create or replace function public.staff_sign_out(p_email text)
returns void language plpgsql security definer set search_path = public as $$
declare
  uid uuid;
begin
  if not private.is_admin() then
    raise exception 'Tylko administrator wylogowuje osoby z zespołu' using errcode = '42501';
  end if;
  if not exists (select 1 from public.trainers where email = lower(btrim(coalesce(p_email, '')))) then
    raise exception 'Nie ma takiej osoby w zespole' using errcode = '22023';
  end if;
  select id into uid from auth.users where lower(email) = lower(btrim(p_email));
  if uid is null then
    return; -- jeszcze się nie logowała
  end if;
  if to_regclass('auth.sessions') is not null then
    execute 'delete from auth.sessions where user_id = $1' using uid;
  end if;
  if to_regclass('auth.refresh_tokens') is not null then
    execute 'delete from auth.refresh_tokens where user_id = $1::text' using uid;
  end if;
  delete from public.push_subscriptions where user_id = uid;
end $$;

revoke all on function public.update_staff_member(text, text, text, text) from public, anon;
revoke all on function public.staff_sign_out(text) from public, anon;
grant execute on function public.update_staff_member(text, text, text, text) to authenticated;
grant execute on function public.staff_sign_out(text) to authenticated;
