import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

// Dwie strony z jednego projektu:
//   /        – aplikacja podopiecznego (index.html → src/app)
//   /panel/  – panel trenera (panel/index.html → src/panel)
// Wspólna logika i dostęp do danych: src/shared. Pliki statyczne (ikony, manifest, service worker): static/.
export default defineConfig({
  base: "./",
  publicDir: "static",
  plugins: [react()],
  // znaki spoza ASCII zapisane jako \u…, bo biblioteka ExcelJS zawiera w kodzie znaki U+FFFD
  esbuild: { charset: "ascii" },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    rollupOptions: { input: { app: resolve(__dirname, "index.html"), panel: resolve(__dirname, "panel/index.html") } },
  },
  test: { environment: "node", include: ["src/**/*.test.ts"] },
});
