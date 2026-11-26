-- MOVEYOU · sesja w parze: gdy jedna osoba zrezygnuje, trener dostaje jej imię (i czy płatnie),
-- a druga osoba z pary – informację, że trenuje sama. Uruchom po migracji 21. Można uruchamiać ponownie.
create or replace function private.on_session_push()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  n jsonb := new.data;
  o jsonb := case when tg_op = 'UPDATE' then old.data else '{}'::jsonb end;
  who text := private.client_name(new.client_id);
  pair text := case when jsonb_array_length(coalesce(new.data -> 'partnerIds', '[]'::jsonb)) > 0 then ' (w parze)' else '' end;
  w record;
  gone text;
begin
  -- przeszłe sesje (rozliczanie, poprawki) bez powiadomień
  if new.client_id is null or (n ->> 'start')::timestamp < (now() at time zone 'Europe/Warsaw') - interval '2 hours' then
    return null;
  end if;
  if tg_op = 'INSERT' then
    if n ->> 'status' = 'requested' then
      perform private.notify(new.trainer_id, 'Prośba o termin', who || pair || ': ' || private.fmt_pl(n ->> 'start'), '/panel/#kalendarz', 'req-' || new.id);
    elsif n ->> 'status' = 'confirmed' and n ->> 'seriesId' is null then
      perform private.notify_people(new.client_id, n, 'Nowa sesja z trenerem', private.fmt_pl(n ->> 'start'), 'ses-' || new.id);
    end if;
    return null;
  end if;

  -- zmiana statusu
  if o ->> 'status' is distinct from n ->> 'status' then
    if o ->> 'status' = 'requested' and n ->> 'status' = 'confirmed' then
      perform private.notify_people(new.client_id, n, 'Termin potwierdzony', private.fmt_pl(n ->> 'start'), 'ses-' || new.id);
    elsif n ->> 'status' = 'cancelled' then
      if n ->> 'cancelledBy' = 'client' then
        perform private.notify(new.trainer_id, 'Odwołanie: ' || who,
          private.fmt_pl(n ->> 'start') || case when (n ->> 'lateCancel')::boolean then ' · po terminie, płatne' else ' · bezpłatnie' end,
          '/panel/#pulpit', 'ses-' || new.id);
      elsif coalesce((n ->> 'rejected')::boolean, false) then
        perform private.notify_people(new.client_id, n, 'Prośba o termin nieprzyjęta', private.fmt_pl(n ->> 'start') || ' – wybierz inną godzinę w aplikacji', 'ses-' || new.id);
      else
        perform private.notify_people(new.client_id, n, 'Trener odwołał sesję', private.fmt_pl(n ->> 'start'), 'ses-' || new.id);
      end if;
      -- zwolniona godzina: osoby z listy oczekujących u tego trenera
      if o ->> 'status' = 'confirmed' or o ->> 'status' = 'requested' then
        for w in select wl.client_id from public.waitlist wl where wl.trainer_id = new.trainer_id and wl.data ->> 'start' = n ->> 'start' loop
          perform private.notify_people(w.client_id, '{}'::jsonb, 'Zwolnił się termin', private.fmt_pl(n ->> 'start') || ' – zarezerwuj w aplikacji', 'wait-' || (n ->> 'start'));
        end loop;
      end if;
    end if;
    return null;
  end if;

  -- przeniesienie potwierdzonej sesji
  if n ->> 'status' = 'confirmed' and o ->> 'start' is distinct from n ->> 'start' then
    perform private.notify_people(new.client_id, n, 'Zmiana terminu', private.fmt_pl(o ->> 'start') || ' → ' || private.fmt_pl(n ->> 'start'), 'ses-' || new.id);
    return null;
  end if;

  -- sesja w parze: jedna osoba zrezygnowała (zmienia to tylko ona; trener zaznacza nieobecność sam)
  if jsonb_array_length(coalesce(n -> 'absentIds', '[]'::jsonb)) > jsonb_array_length(coalesce(o -> 'absentIds', '[]'::jsonb))
     and auth.uid() is distinct from new.trainer_id then
    for gone in select x from jsonb_array_elements_text(n -> 'absentIds') x where not coalesce(o -> 'absentIds', '[]'::jsonb) ? x loop
      perform private.notify(new.trainer_id, private.client_name(gone) || ' nie przyjdzie',
        'Sesja w parze: ' || private.fmt_pl(n ->> 'start')
          || case when coalesce(n -> 'lateCancelIds', '[]'::jsonb) ? gone then ' · po terminie, płatne' else ' · bezpłatnie' end
          || ' – trening z drugą osobą zostaje',
        '/panel/#pulpit', 'ses-' || new.id);
      -- druga osoba z pary (obecna) wie, że trenuje sama
      perform private.notify_people(new.client_id, n, 'Druga osoba nie przyjdzie',
        private.client_name(gone) || ' nie przyjdzie na wspólną sesję ' || private.fmt_pl(n ->> 'start') || '. Trening odbędzie się z Tobą.',
        'ses-' || new.id);
    end loop;
  end if;
  return null;
exception when others then
  raise warning 'powiadomienie (sesja %): %', new.id, sqlerrm;
  return null;
end $$;
drop trigger if exists zz_push on public.sessions;
drop trigger if exists zz_push on public.sessions;
create trigger zz_push after insert or update on public.sessions for each row execute function private.on_session_push();
