-- MOVEYOU · filmy ćwiczeń (krótka pętla ruchu, bez dźwięku). Uruchom po migracji 41. Można uruchamiać ponownie.
--
-- Bucket „filmy” (publiczny odczyt, MP4/WebM/MOV do 30 MB). Ścieżki:
--   studio/<id ćwiczenia>/<czas>.mp4   – baza ćwiczeń studia: wgrywa i usuwa administrator,
--   <id trenera>/<id ćwiczenia>/<czas>.mp4 – własne ćwiczenia trenera: wgrywa i usuwa ten trener.
-- Adres filmu zapisuje się w ćwiczeniu (exercises.data.clipUrl); aplikacja odtwarza go w pętli bez dźwięku.

do $$
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'Brak Supabase Storage (lokalna baza testowa) – pomijam bucket filmy';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('filmy', 'filmy', true, 31457280, array['video/mp4', 'video/webm', 'video/quicktime'])
  on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

  execute 'drop policy if exists "filmy_zapis" on storage.objects';
  execute 'drop policy if exists "filmy_zmiana" on storage.objects';
  execute 'drop policy if exists "filmy_usuwanie" on storage.objects';
  execute 'drop policy if exists "filmy_odczyt" on storage.objects';
  execute $p$create policy "filmy_zapis" on storage.objects for insert to authenticated with check (
    bucket_id = 'filmy' and (
      ((storage.foldername(name))[1] = (select auth.uid())::text and public.is_trainer())
      or ((storage.foldername(name))[1] = 'studio' and private.is_admin())))$p$;
  execute $p$create policy "filmy_zmiana" on storage.objects for update to authenticated using (
    bucket_id = 'filmy' and (
      ((storage.foldername(name))[1] = (select auth.uid())::text and public.is_trainer())
      or ((storage.foldername(name))[1] = 'studio' and private.is_admin())))$p$;
  execute $p$create policy "filmy_usuwanie" on storage.objects for delete to authenticated using (
    bucket_id = 'filmy' and (
      ((storage.foldername(name))[1] = (select auth.uid())::text and public.is_trainer())
      or ((storage.foldername(name))[1] = 'studio' and private.is_admin())))$p$;
  -- lista własnych plików (potrzebna przy usuwaniu); sam film każdy otwiera publicznym adresem
  execute $p$create policy "filmy_odczyt" on storage.objects for select to authenticated using (
    bucket_id = 'filmy' and (
      ((storage.foldername(name))[1] = (select auth.uid())::text and public.is_trainer())
      or ((storage.foldername(name))[1] = 'studio' and private.is_admin())))$p$;
end $$;
