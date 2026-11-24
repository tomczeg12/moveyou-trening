// Łączy migracje z supabase/migrations w jeden plik supabase/setup.sql do wklejenia w SQL Editor.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
const dir = "supabase/migrations";
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const head = `-- MOVEYOU · pełna konfiguracja bazy Supabase (wygenerowane z supabase/migrations: npm run db:bundle)
-- Supabase → SQL Editor → New query → wklej całość → Run. Można uruchamiać ponownie.
-- Na końcu dopisz adresy trenerów (sekcja na dole pliku).
`;
const body = files.map((f) => `\n-- ===================== ${f} =====================\n${readFileSync(`${dir}/${f}`, "utf8")}`).join("\n");
const tail = `
-- ===================== Lista trenerów =====================
-- Zamień adresy na swoje i uruchom (możesz też osobno, w dowolnym momencie):
-- insert into public.trainers (email, name) values
--   ('wlasciciel@example.com', 'Właściciel'),
--   ('trener@example.com', 'Trener')
-- on conflict (email) do nothing;
`;
writeFileSync("supabase/setup.sql", head + body + tail);
console.log(`supabase/setup.sql: ${files.length} migracji`);
