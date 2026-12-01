const CACHE = "stride-web-v5";
const FILES = [
  "/",
  "/index.html",
  "/style.css",
  "/exercises.js",
  "/training.js",
  "/illustrations.js",
  "/core.js",
  "/store.js",
  "/sync.js",
  "/recipes.js",
  "/vault.js",
  "/app.js",
  "/manifest.webmanifest",
  "/icon.svg",
];
self.addEventListener("install", (e) =>
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES))),
);
self.addEventListener("activate", (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k.startsWith("stride-web-") && k !== CACHE)
            .map((k) => caches.delete(k)),
        ),
      )
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (
    e.request.method !== "GET" ||
    u.origin !== self.location.origin ||
    u.pathname.startsWith("/api/") ||
    !FILES.includes(u.pathname)
  )
    return;
  e.respondWith(
    fetch(e.request).catch(() =>
      caches.match(e.request.mode === "navigate" ? "/" : u.pathname),
    ),
  );
});
