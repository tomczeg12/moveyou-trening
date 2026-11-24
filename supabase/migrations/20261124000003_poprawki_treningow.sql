-- MOVEYOU · poprawianie zakończonych treningów przez podopiecznego
-- Uruchom po migracji 2. Można uruchamiać ponownie.
--
-- Podopieczny nie dostaje zwykłego prawa UPDATE/DELETE na workout_logs (mógłby nadpisać komentarz trenera).
-- Zamiast tego dwie funkcje: poprawka zachowuje komentarz trenera i oznacza trening do ponownego przejrzenia,
-- a usunięcie działa tylko na własne treningi.

create or replace function public.update_my_log(p_id text, p_data jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  cur jsonb;
begin
  select l.data into cur
    from public.workout_logs l
   where l.id = p_id and l.client_id in (select public.my_client_ids())
   for update;
  if cur is null then
    raise exception 'Nie znaleziono treningu %', p_id;
  end if;
  update public.workout_logs
     set data = p_data || jsonb_build_object(
           'id', p_id,
           'clientId', cur -> 'clientId',
           'programId', cur -> 'programId',
           'trainerComment', coalesce(cur -> 'trainerComment', to_jsonb(''::text)),
           'reviewed', false,
           'editedAt', (extract(epoch from now()) * 1000)::bigint
         ),
         updated_at = now()
   where id = p_id;
end $$;

create or replace function public.delete_my_log(p_id text)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from public.workout_logs
   where id = p_id and client_id in (select public.my_client_ids());
end $$;

revoke all on function public.update_my_log(text, jsonb) from public;
revoke all on function public.delete_my_log(text) from public;
grant execute on function public.update_my_log(text, jsonb) to authenticated;
grant execute on function public.delete_my_log(text) to authenticated;
