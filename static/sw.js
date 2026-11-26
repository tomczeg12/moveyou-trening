// Service worker aplikacji MOVEYOU: działanie bez zasięgu i powiadomienia o końcu przerwy.
// Strony: najpierw sieć, przy braku zasięgu kopia z pamięci. Pliki z /assets/ (z hashem w nazwie): z pamięci.
// Zapytania do innych domen (Supabase, czcionki) przechodzą bez zmian.
const CACHE = "moveyou-v1";

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(["./", "./manifest.webmanifest", "./favicon.svg", "./apple-touch-icon.png"]).catch(() => undefined)));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
          return res;
        })
        .catch(() => caches.match(req).then((r) => r || caches.match("./"))),
    );
    return;
  }

  if (url.pathname.includes("/assets/")) {
    e.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
            return res;
          }),
      ),
    );
  }
});

// Powiadomienie push z serwera (supabase/functions/push-send): { title, body, url, tag }
self.addEventListener("push", (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch {
    d = { body: e.data ? e.data.text() : "" };
  }
  e.waitUntil(
    self.registration.showNotification(d.title || "MOVEYOU", {
      body: d.body || "",
      tag: d.tag || undefined,
      renotify: !!d.tag,
      icon: "/apple-touch-icon.png",
      badge: "/favicon.png",
      data: { url: d.url || "/" },
    }),
  );
});

// Dotknięcie powiadomienia: push → wskazana strona (aplikacja albo panel), koniec przerwy → aplikacja
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const target = e.notification.data && e.notification.data.url;
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      if (target) {
        const url = new URL(target, self.location.origin);
        const panel = url.pathname.startsWith("/panel/");
        const win = wins.find((w) => new URL(w.url).pathname.startsWith("/panel/") === panel);
        if (win) return win.focus().then((w) => (panel && url.hash && w.navigate ? w.navigate(url.href) : w));
        return self.clients.openWindow(url.href);
      }
      const win = wins.find((w) => !new URL(w.url).pathname.includes("/panel/"));
      return win ? win.focus() : self.clients.openWindow("./");
    }),
  );
});
