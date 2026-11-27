-- MOVEYOU · sesja w parze: odwołanie „tylko ja” albo „dla obojga”. Uruchom po migracji 24. Można uruchamiać ponownie.
--
-- cancel_my_session(p_id, p_both): w sesji w parze domyślnie osoba odwołuje tylko siebie (absentIds, sesja zostaje
-- dla drugiej osoby); p_both = true odwołuje całą sesję (cancelledById = kto odwołał). Druga osoba dostaje powiadomienie.

drop function if exists public.cancel_my_session(text);
create or replace function public.cancel_my_session(p_id text, p_both boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare
  s_row record;
  hours int;
  me text;
  people jsonb;
  absent jsonb;
  late boolean;
  now_ms bigint := (extract(epoch from now()) * 1000)::bigint;
begin
  select s.* into s_row from public.sessions s
   where s.id = p_id
     and (s.client_id in (select private.my_client_ids()) or (s.data -> 'partnerIds') ?| array(select private.my_client_ids()))
   for update;
  if s_row.id is null then
    raise exception 'Nie znaleziono sesji';
  end if;
  if s_row.data ->> 'status' in ('cancelled', 'done', 'no-show') then
    raise exception 'Tej sesji nie można już odwołać';
  end if;
  if (s_row.data ->> 'start')::timestamp <= (now() at time zone 'Europe/Warsaw') then
    raise exception 'Sesja już się zaczęła. Napisz do trenera.';
  end if;
  select coalesce((t.data ->> 'cancelHours')::int, 24) into hours from public.trainer_settings t where t.trainer_id = s_row.trainer_id;
  hours := coalesce(hours, 24);
  late := s_row.data ->> 'status' <> 'requested'
          and (s_row.data ->> 'start')::timestamp - (now() at time zone 'Europe/Warsaw') < make_interval(hours => hours);

  -- która z osób odwołuje (klient sesji albo druga osoba z pary)
  select c.id into me from public.clients c
   where c.user_id = auth.uid()
     and (c.id = s_row.client_id or (s_row.data -> 'partnerIds') ? c.id)
   limit 1;

  people := jsonb_build_array(s_row.client_id) || coalesce(s_row.data -> 'partnerIds', '[]'::jsonb);
  if jsonb_array_length(people) > 1 and s_row.data ->> 'status' <> 'requested' and not coalesce(p_both, false) then
    absent := coalesce(s_row.data -> 'absentIds', '[]'::jsonb);
    if not absent ? me then
      absent := absent || to_jsonb(me);
    end if;
    update public.sessions
       set data = data || jsonb_build_object('absentIds', absent, 'updatedAt', now_ms)
                       || case when late then jsonb_build_object('lateCancelIds', coalesce(data -> 'lateCancelIds', '[]'::jsonb) || to_jsonb(me)) else '{}'::jsonb end
                       || case when (select bool_and(absent ? x) from jsonb_array_elements_text(people) x)
                               then jsonb_build_object('status', 'cancelled', 'cancelledBy', 'client', 'cancelledAt', now_ms, 'lateCancel', late or coalesce((data ->> 'lateCancel')::boolean, false) or jsonb_array_length(coalesce(data -> 'lateCancelIds', '[]'::jsonb)) > 0)
                               else '{}'::jsonb end,
           updated_at = now()
     where id = p_id;
    return;
  end if;

  update public.sessions
     set data = data || jsonb_build_object('status', 'cancelled', 'cancelledBy', 'client', 'cancelledAt', now_ms, 'lateCancel', late, 'updatedAt', now_ms)
                     || case when jsonb_array_length(people) > 1 then jsonb_build_object('cancelledById', me) else '{}'::jsonb end,
         updated_at = now()
   where id = p_id;
end $$;
revoke all on function public.cancel_my_session(text, boolean) from public;
grant execute on function public.cancel_my_session(text, boolean) to authenticated;

-- powiadomienia: odwołanie dla obojga (imię osoby, która odwołała; druga osoba z pary też dostaje informację)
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
        -- kto odwołał (sesja w parze odwołana przez drugą osobę dla obojga)
        if n ->> 'cancelledById' is not null then
          who := coalesce(private.client_name(n ->> 'cancelledById'), who);
        end if;
        perform private.notify(new.trainer_id, 'Odwołanie: ' || who || pair,
          private.fmt_pl(n ->> 'start') || case when (n ->> 'lateCancel')::boolean then ' · po terminie, płatne' else ' · bezpłatnie' end,
          '/panel/#pulpit', 'ses-' || new.id);
        if pair <> '' then
          -- druga osoba z pary (ta, która nie odwoływała) wie, że sesji nie będzie
          perform private.notify_people(new.client_id, n, 'Sesja w parze odwołana',
            who || ' odwołał(a) wspólną sesję ' || private.fmt_pl(n ->> 'start') || '.', 'ses-' || new.id);
        end if;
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
create trigger zz_push after insert or update on public.sessions for each row execute function private.on_session_push();
