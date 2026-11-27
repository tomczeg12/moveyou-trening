-- MOVEYOU · trening z ćwiczeniem spoza bazy trenera (np. aplikacja miała jeszcze plan sprzed przeniesienia klienta
-- do innego trenera): seria dostaje ćwiczenie z planu po pozycji (itemId). Uruchom po migracji 27. Można uruchamiać ponownie.

create or replace function private.fix_log_exercises()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  items jsonb;
begin
  if jsonb_typeof(new.data -> 'sets') <> 'array' then
    return new;
  end if;
  -- czy jest choć jedna seria z ćwiczeniem, którego trener nie ma
  if not exists (
    select 1 from jsonb_array_elements(new.data -> 'sets') st
     where not exists (select 1 from public.exercises e where e.id = st ->> 'exerciseId' and e.trainer_id = new.trainer_id)
  ) then
    return new;
  end if;
  select coalesce(jsonb_agg(i), '[]'::jsonb) into items
    from public.programs p, jsonb_array_elements(p.data -> 'trainings') t, jsonb_array_elements(t -> 'items') i
   where p.id = new.data ->> 'programId' and p.trainer_id = new.trainer_id;
  new.data := jsonb_set(new.data, '{sets}', (
    select coalesce(jsonb_agg(
             case
               when exists (select 1 from public.exercises e where e.id = st ->> 'exerciseId' and e.trainer_id = new.trainer_id) then st
               else st || coalesce((select jsonb_build_object('exerciseId', i ->> 'exerciseId') from jsonb_array_elements(items) i where i ->> 'id' = st ->> 'itemId' limit 1), '{}'::jsonb)
             end order by ord), '[]'::jsonb)
      from jsonb_array_elements(new.data -> 'sets') with ordinality as x (st, ord)));
  return new;
end $$;
drop trigger if exists fix_log_exercises on public.workout_logs;
create trigger fix_log_exercises before insert or update on public.workout_logs for each row execute function private.fix_log_exercises();

-- istniejące treningi z takimi seriami (przeliczenie przez wyzwalacz)
update public.workout_logs l set data = l.data
 where exists (
   select 1 from jsonb_array_elements(case when jsonb_typeof(l.data -> 'sets') = 'array' then l.data -> 'sets' else '[]'::jsonb end) st
    where not exists (select 1 from public.exercises e where e.id = st ->> 'exerciseId' and e.trainer_id = l.trainer_id));
