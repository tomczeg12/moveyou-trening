-- MOVEYOU · wspólna biblioteka planów
-- Uruchom po migracji 11. Można uruchamiać ponownie.
--
-- Trener decyduje, czy udostępnia swój szablon (data.shared = true). Udostępnione szablony widzą wszyscy
-- trenerzy z listy – tylko do odczytu, z nazwą autora i opisem użytych ćwiczeń, żeby mogli skopiować plan
-- do siebie. Plany klientów (kind = client) nigdy nie trafiają do biblioteki.

create or replace function public.shared_templates()
returns table (id text, data jsonb, author text, mine boolean, exercises jsonb, updated_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_trainer() then
    raise exception 'Biblioteka planów jest tylko dla trenerów' using errcode = '42501';
  end if;
  return query
    select p.id,
           p.data,
           coalesce(nullif(t.name, ''), 'Trener MOVEYOU'),
           p.trainer_id = auth.uid(),
           coalesce((
             select jsonb_agg(e.data || jsonb_build_object('id', e.id))
               from public.exercises e
              where e.trainer_id = p.trainer_id
                and e.id in (select jsonb_path_query(p.data, '$.trainings[*].items[*].exerciseId') #>> '{}')
           ), '[]'::jsonb),
           p.updated_at
      from public.programs p
      left join auth.users u on u.id = p.trainer_id
      left join public.trainers t on t.email = lower(u.email)
     where p.data ->> 'kind' = 'template'
       and p.client_id is null
       and coalesce((p.data ->> 'shared')::boolean, false)
     order by p.updated_at desc;
end
$$;
revoke all on function public.shared_templates() from public;
grant execute on function public.shared_templates() to authenticated;
