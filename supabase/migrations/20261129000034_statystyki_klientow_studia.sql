-- MOVEYOU · dane do listy klientów studia (administrator). Uruchom po migracji 33. Można uruchamiać ponownie.
--
-- studio_client_stats: plany, treningi (bez serii), pakiety i sesje klientów WSZYSTKICH trenerów – tyle, ile potrzeba,
-- żeby lista „Klienci” administratora liczyła wykonanie planu i saldo pakietu tymi samymi funkcjami co u trenera
-- (src/shared/domain: compliance, packageUsage). Tylko do odczytu, tylko administrator.

create or replace function public.studio_client_stats()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not private.is_admin() then
    raise exception 'Tylko administrator widzi dane całego studia' using errcode = '42501';
  end if;
  return jsonb_build_object(
    -- plany: bez treści treningów (wystarczy ich liczba do „wykonania”)
    'programs', coalesce((select jsonb_agg((p.data - 'trainings') || jsonb_build_object(
                    'id', p.id,
                    'trainings', coalesce((select jsonb_agg(jsonb_build_object('id', t ->> 'id', 'items', '[]'::jsonb))
                                             from jsonb_array_elements(case when jsonb_typeof(p.data -> 'trainings') = 'array' then p.data -> 'trainings' else '[]'::jsonb end) t), '[]'::jsonb)))
                  from public.programs p where p.client_id is not null), '[]'::jsonb),
    -- treningi: bez serii
    'logs', coalesce((select jsonb_agg((l.data - 'sets') || jsonb_build_object('id', l.id, 'sets', '[]'::jsonb))
              from public.workout_logs l), '[]'::jsonb),
    'packages', coalesce((select jsonb_agg(p.data || jsonb_build_object('id', p.id, 'trainerId', p.trainer_id)) from public.packages p), '[]'::jsonb),
    'sessions', coalesce((select jsonb_agg(s.data || jsonb_build_object('id', s.id, 'trainerId', s.trainer_id)) from public.sessions s where s.client_id is not null), '[]'::jsonb),
    -- czy nieobecność schodzi z pakietu (ustawienie trenera; domyślnie tak)
    'noShowCounts', coalesce((select jsonb_object_agg(ts.trainer_id, coalesce((ts.data ->> 'noShowCounts')::boolean, true))
                     from public.trainer_settings ts where ts.id = 'availability'), '{}'::jsonb)
  );
end $$;

revoke all on function public.studio_client_stats() from public, anon;
grant execute on function public.studio_client_stats() to authenticated;
