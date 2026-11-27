import { useEffect, useState } from "react";
import { supabase } from "./supabase";
import type { Availability, PackageOffer, PaymentInfo, PayOption } from "./domain/types";

/**
 * Ustawienia studia (właściciel): cennik, płatności, zasady rezerwacji i odwołań, godziny otwarcia.
 * Baza nakłada je na ustawienia każdego trenera (migracja 0030); trener z „własnym cennikiem” (ownPricing)
 * zachowuje swój cennik i płatności, ale zasady i godziny otwarcia są wspólne.
 */
export interface StudioSettings {
  offers?: PackageOffer[];
  payment?: PaymentInfo;
  payMethods?: PayOption[];
  noShowCounts?: boolean;
  cancelHours?: number;
  minNoticeHours?: number;
  bookingDays?: number;
  openHours?: Availability["days"];
  /** Trenerzy (id) z własnym cennikiem i płatnościami. */
  ownPricing?: string[];
}

const DEMO = "moveyou-studio-demo";

export async function loadStudioSettings(): Promise<StudioSettings | null> {
  const sb = supabase();
  if (!sb) {
    try {
      return JSON.parse(localStorage.getItem(DEMO) ?? "null") as StudioSettings | null;
    } catch {
      return null;
    }
  }
  const { data, error } = await sb.from("studio_settings").select("data").eq("id", "studio").maybeSingle();
  if (error) throw new Error(error.message);
  const d = (data as { data?: StudioSettings } | null)?.data;
  return d && Object.keys(d).length ? d : null;
}

export async function saveStudioSettings(s: StudioSettings): Promise<void> {
  const sb = supabase();
  if (!sb) {
    localStorage.setItem(DEMO, JSON.stringify(s));
    return;
  }
  const { error } = await sb.from("studio_settings").upsert({ id: "studio", data: s, updated_at: new Date().toISOString() });
  if (error) throw new Error(error.message);
}

/** Co z ustawień trenera ustala studio (dla zalogowanego trenera). */
export interface StudioRules {
  /** Cennik i płatności ustala studio (trener bez zgody na własne). */
  centralPricing: boolean;
  /** Zasady odwołań i rezerwacji ustala studio. */
  centralRules: boolean;
  openHours: Availability["days"] | null;
  settings: StudioSettings | null;
}

export function useStudioRules(): StudioRules {
  const [r, setR] = useState<StudioRules>({ centralPricing: false, centralRules: false, openHours: null, settings: null });
  useEffect(() => {
    let stop = false;
    void (async () => {
      const s = await loadStudioSettings().catch(() => null);
      if (!s || stop) return;
      const uid = (await supabase()?.auth.getSession())?.data.session?.user.id ?? "demo";
      const own = (s.ownPricing ?? []).includes(uid);
      setR({
        centralPricing: !own && (!!s.offers || !!s.payment || !!s.payMethods),
        centralRules: s.cancelHours != null || s.minNoticeHours != null || s.bookingDays != null,
        openHours: s.openHours ?? null,
        settings: s,
      });
    })();
    return () => {
      stop = true;
    };
  }, []);
  return r;
}
