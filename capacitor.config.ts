import type { CapacitorConfig } from "@capacitor/cli";

/**
 * Aplikacja MOVEYOU na iPhone'a: ta sama aplikacja podopiecznego co na trening.moveyou.pl,
 * zbudowana do dist/ i zapakowana w natywny projekt Xcode (ios/).
 * Po każdej zmianie kodu: npm run ios:sync, potem budowa w Xcode.
 */
const config: CapacitorConfig = {
  appId: "pl.moveyou.trening",
  appName: "MOVEYOU",
  webDir: "dist",
  backgroundColor: "#0A0A0B",
  ios: {
    // treść pod paskiem statusu; odstępy robi CSS przez env(safe-area-inset-*)
    contentInset: "never",
    backgroundColor: "#0A0A0B",
    scheme: "MOVEYOU",
  },
  plugins: {
    StatusBar: { style: "DARK", overlaysWebView: true },
    LocalNotifications: { iconColor: "#C8F27C" },
  },
};

export default config;
