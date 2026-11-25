import type { CapacitorConfig } from "@capacitor/cli";

/**
 * Aplikacja MOVEYOU na telefon: ta sama aplikacja podopiecznego (i panel trenera) co na trening.moveyou.pl,
 * zbudowana do dist/ i zapakowana w natywny projekt (android/, później ios/). Pliki są w aplikacji,
 * więc działa bez internetu; dane synchronizuje z Supabase, gdy jest zasięg.
 * Po każdej zmianie kodu: npm run android:sync (APK buduje GitHub Actions: .github/workflows/android.yml).
 */
const config: CapacitorConfig = {
  appId: "pl.moveyou.trening",
  appName: "MOVEYOU",
  webDir: "dist",
  backgroundColor: "#0A0A0B",
  android: {
    backgroundColor: "#0A0A0B",
    // linki zewnętrzne (filmy z techniką, WhatsApp) otwierają się poza aplikacją
    allowMixedContent: false,
  },
  ios: {
    contentInset: "never",
    backgroundColor: "#0A0A0B",
    scheme: "MOVEYOU",
  },
  plugins: {
    // Android 15+: aplikacja od krawędzi do krawędzi, odstępy robi CSS przez env(safe-area-inset-*)
    SystemBars: { insetsHandling: "css", style: "DARK", initialViewportFitValueHint: "cover" },
    StatusBar: { style: "DARK", overlaysWebView: true },
    LocalNotifications: { iconColor: "#C8F27C" },
  },
};

export default config;
