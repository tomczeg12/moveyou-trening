// Kopiuje aplikację podopiecznego (public/) do katalogu wdrożenia dist/.
import { cpSync } from "node:fs";
cpSync("public", "dist", { recursive: true });
console.log("Skopiowano public/ -> dist/");
