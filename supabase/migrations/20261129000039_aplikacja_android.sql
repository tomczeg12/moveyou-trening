-- MOVEYOU · publiczny magazyn plików na aplikację na Androida. Uruchom po migracji 38. Można uruchamiać ponownie.
--
-- Bucket „aplikacja” (publiczny odczyt): moveyou.apk wgrywa budowa APK na GitHubie (sekret SUPABASE_SERVICE_KEY),
-- a pobiera się go przez https://trening.moveyou.pl/moveyou.apk (przekierowanie w static/_redirects).
-- Dzięki temu pobieranie nie zależy od wydań na GitHubie. Zapis tylko kluczem serwisowym (brak reguł zapisu).

do $$
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'Brak Supabase Storage (lokalna baza testowa) – pomijam bucket aplikacja';
    return;
  end if;
  insert into storage.buckets (id, name, public, file_size_limit)
  values ('aplikacja', 'aplikacja', true, 104857600)
  on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit;
end $$;
