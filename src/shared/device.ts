import { useSyncExternalStore } from "react";

/**
 * Rozpoznanie urządzenia: telefon, tablet czy komputer.
 * Liczy się nie tylko szerokość okna, ale też rodzaj wskaźnika (palec czy mysz) i krótszy bok ekranu,
 * więc telefon obrócony poziomo dalej jest telefonem, a wąskie okno na komputerze dostaje układ telefonu.
 *
 * Wynik trafia do <html data-device="…" data-layout="phone|wide">, żeby CSS mógł się dopasować,
 * a komponenty czytają go przez useDevice(), gdy zmienia się sam układ (np. tabela → karty).
 */
export type Device = "phone" | "tablet" | "desktop";
export type Layout = "phone" | "wide";
export interface DeviceInfo {
  device: Device;
  layout: Layout;
  touch: boolean;
}

const mq = (q: string) => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(q).matches;

export function detect(): DeviceInfo {
  if (typeof window === "undefined") return { device: "desktop", layout: "wide", touch: false };
  const w = window.innerWidth;
  const touch = mq("(pointer: coarse)") && !mq("(any-pointer: fine)");
  const shortSide = Math.min(window.screen?.width ?? w, window.screen?.height ?? w);
  const device: Device = touch ? (shortSide < 600 ? "phone" : "tablet") : w < 640 ? "phone" : "desktop";
  // układ: telefon zawsze wąski; tablet i komputer szeroki, gdy okno ma miejsce
  const layout: Layout = device === "phone" || w < 900 ? "phone" : "wide";
  return { device, layout, touch };
}

let current = detect();
const listeners = new Set<() => void>();

function apply(info: DeviceInfo) {
  const el = document.documentElement;
  el.dataset.device = info.device;
  el.dataset.layout = info.layout;
  el.classList.toggle("touch", info.touch);
}

function refresh() {
  const next = detect();
  if (next.device === current.device && next.layout === current.layout && next.touch === current.touch) return;
  current = next;
  apply(current);
  listeners.forEach((l) => l());
}

let started = false;
/** Uruchamia rozpoznawanie raz na stronę (wywołaj przed pierwszym renderem). */
export function startDeviceDetection() {
  if (started || typeof window === "undefined") return;
  started = true;
  apply(current);
  window.addEventListener("resize", refresh);
  window.addEventListener("orientationchange", refresh);
  window.matchMedia?.("(pointer: coarse)").addEventListener?.("change", refresh);
}

export function useDevice(): DeviceInfo {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
    () => current,
  );
}
