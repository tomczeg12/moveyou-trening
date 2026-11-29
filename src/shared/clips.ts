import { supabase } from "./supabase";

/**
 * Filmy ćwiczeń: krótka pętla ruchu bez dźwięku (zalecane 5 s, MP4 720p, ok. 1–3 MB).
 * Wgrywanie do bucketu „filmy” (migracja 42), odtwarzanie z pamięci telefonu, gdy film był już pobrany
 * (Cache Storage – działa na siłowni bez zasięgu).
 */
export const CLIP_MAX_MB = 30;
export const CLIP_MAX_SEC = 20;
const BUCKET = "filmy";
const CACHE = "moveyou-filmy";

/** Długość filmu w sekundach (z metadanych pliku); null, gdy przeglądarka nie umie go odczytać. */
export function clipDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    const url = URL.createObjectURL(file);
    const done = (d: number | null) => (URL.revokeObjectURL(url), resolve(d));
    v.preload = "metadata";
    v.muted = true;
    v.onloadedmetadata = () => done(Number.isFinite(v.duration) ? v.duration : null);
    v.onerror = () => done(null);
    setTimeout(() => done(null), 8000);
    v.src = url;
  });
}

/** Sprawdza plik przed wysłaniem; zwraca komunikat błędu albo null. */
export async function clipError(file: File): Promise<string | null> {
  if (!/^video\/(mp4|webm|quicktime)$/.test(file.type)) return "Wybierz film MP4 (albo WebM / MOV).";
  if (file.size > CLIP_MAX_MB * 1024 * 1024) return `Film ma ${(file.size / 1048576).toFixed(0)} MB – maksymalnie ${CLIP_MAX_MB} MB. Skróć go albo zmniejsz rozdzielczość.`;
  const d = await clipDuration(file);
  if (d !== null && d > CLIP_MAX_SEC) return `Film trwa ${Math.round(d)} s – to ma być krótka pętla ruchu (zalecane 5 s, maksymalnie ${CLIP_MAX_SEC} s).`;
  return null;
}

/** Wgrywa film ćwiczenia; zwraca publiczny adres. Baza studia → folder „studio”, własne ćwiczenie → folder trenera. */
export async function uploadClip(file: File, exerciseId: string, studio: boolean): Promise<string> {
  const sb = supabase();
  if (!sb) throw new Error("Filmy działają po połączeniu z chmurą.");
  const uid = (await sb.auth.getSession()).data.session?.user.id;
  if (!uid) throw new Error("Zaloguj się ponownie.");
  const ext = file.type === "video/webm" ? "webm" : file.type === "video/quicktime" ? "mov" : "mp4";
  const path = `${studio ? "studio" : uid}/${exerciseId}/${Date.now()}.${ext}`;
  const { error } = await sb.storage.from(BUCKET).upload(path, file, { contentType: file.type, cacheControl: "31536000", upsert: false });
  if (error) throw new Error(/row-level security|unauthorized|403/i.test(error.message) ? "Brak uprawnień: film do bazy studia dodaje administrator." : `Nie udało się wysłać filmu: ${error.message}`);
  return sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

/** Usuwa plik filmu z bucketu (gdy film podmieniono albo usunięto); błędy pomijamy – plik zostaje nieużywany. */
export async function removeClip(url: string | undefined): Promise<void> {
  const sb = supabase();
  const m = url ? /\/storage\/v1\/object\/public\/filmy\/(.+)$/.exec(url) : null;
  if (!sb || !m) return;
  await sb.storage
    .from(BUCKET)
    .remove([decodeURIComponent(m[1])])
    .catch(() => undefined);
}

/** Adres do odtworzenia: z pamięci telefonu (blob), a za pierwszym razem pobrany i zapisany. */
export async function clipSrc(url: string): Promise<string> {
  try {
    if (typeof caches === "undefined") return url;
    const c = await caches.open(CACHE);
    let res = await c.match(url);
    if (!res) {
      const net = await fetch(url, { mode: "cors" });
      if (!net.ok) return url;
      await c.put(url, net.clone());
      res = net;
    }
    return URL.createObjectURL(await res.blob());
  } catch {
    return url;
  }
}

/** Pobiera filmy z wyprzedzeniem (np. na początku treningu), żeby działały bez zasięgu. */
export async function prefetchClips(urls: string[]): Promise<void> {
  if (typeof caches === "undefined") return;
  try {
    const c = await caches.open(CACHE);
    for (const u of [...new Set(urls)]) if (!(await c.match(u))) await c.add(u).catch(() => undefined);
  } catch {
    /* brak miejsca albo tryb prywatny */
  }
}
