import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// Panel trenera budowany do dist/panel. Aplikacja podopiecznego (public/) jest kopiowana do dist/ skryptem copy-client.
export default defineConfig({
  root: "panel",
  base: "./",
  envDir: "..",
  plugins: [react()],
  build: { outDir: "../dist/panel", emptyOutDir: true },
  test: { environment: "node" },
});
