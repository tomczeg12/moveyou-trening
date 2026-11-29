import { useEffect, useState } from "react";
import { clipSrc } from "./clips";

/**
 * Film ćwiczenia: pętla bez dźwięku, odtwarzana od razu (jak GIF), z pamięci telefonu, gdy była już pobrana.
 * Stuknięcie powiększa film na cały ekran (zoom); drugie – zamyka.
 */
export function ClipPlayer({ url, label, className = "" }: { url: string; label: string; className?: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [big, setBig] = useState(false);
  useEffect(() => {
    let alive = true;
    let made: string | null = null;
    void clipSrc(url).then((s) => {
      if (!alive) return s.startsWith("blob:") && URL.revokeObjectURL(s);
      if (s.startsWith("blob:")) made = s;
      setSrc(s);
    });
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [url]);
  useEffect(() => {
    if (!big) return;
    const on = (e: KeyboardEvent) => e.key === "Escape" && setBig(false);
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [big]);
  if (!src) return <div className={`clip clip-loading ${className}`} aria-hidden="true" />;
  const video = <video src={src} autoPlay loop muted playsInline preload="auto" aria-label={label} disablePictureInPicture />;
  return (
    <>
      <button type="button" className={`clip ${className}`} onClick={() => setBig(true)} aria-label={`${label} – powiększ`}>
        {video}
      </button>
      {big && (
        <div className="clip-full" role="dialog" aria-modal="true" aria-label={label} onClick={() => setBig(false)}>
          {video}
          <span className="clip-x" aria-hidden="true">
            ×
          </span>
        </div>
      )}
    </>
  );
}
