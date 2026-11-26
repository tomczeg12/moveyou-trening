// Pozwala uruchomić funkcję Supabase (Deno, importy „npm:pakiet@wersja”) w Node: npm:x@1.2.3 → x z node_modules.
export async function resolve(spec, ctx, next) {
  if (spec.startsWith("npm:")) return next(spec.slice(4).replace(/@[\d.]+$/, ""), { ...ctx, parentURL: import.meta.url });
  return next(spec, ctx);
}
