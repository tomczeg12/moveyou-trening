-- MOVEYOU · powiadomienia push w aplikacji na Androida (Firebase Cloud Messaging)
-- Token urządzenia z Firebase trafia do tej samej tabeli co subskrypcje Web Push:
-- endpoint = 'fcm:<token>', kind = 'fcm'. Funkcja push-send wysyła je przez FCM HTTP v1. Można uruchamiać ponownie.

alter table public.push_subscriptions add column if not exists kind text not null default 'web';
alter table public.push_subscriptions drop constraint if exists push_subscriptions_kind_check;
alter table public.push_subscriptions add constraint push_subscriptions_kind_check check (kind in ('web', 'fcm'));

create or replace function public.save_fcm_token(p_token text, p_ua text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Zaloguj się' using errcode = '42501';
  end if;
  if p_token is null or length(p_token) not between 20 and 4096 or p_token !~ '^[A-Za-z0-9:_-]+$' then
    raise exception 'Nieprawidłowy token urządzenia';
  end if;
  -- ten sam telefon po zalogowaniu innej osoby: token przechodzi na nowe konto
  insert into public.push_subscriptions (endpoint, user_id, p256dh, auth, user_agent, kind)
  values ('fcm:' || p_token, auth.uid(), '', '', left(p_ua, 300), 'fcm')
  on conflict (endpoint) do update set user_id = excluded.user_id, user_agent = excluded.user_agent, kind = 'fcm', created_at = now();
end $$;
revoke all on function public.save_fcm_token(text, text) from public;
grant execute on function public.save_fcm_token(text, text) to authenticated;
