/*
 * Hand-rolled service worker for the UCLA Course Planner (no dependencies).
 *
 * Strategy:
 *  - Precache the app shell ("/"), manifest, and icons on install.
 *  - Navigations: network-first, falling back to the cached shell so the
 *    planner (whose data is bundled into the JS and whose plan lives in
 *    localStorage / the URL hash) works fully offline after first load.
 *  - /_next/static/* (content-hashed build assets, incl. the bundled
 *    catalog data): cache-first.
 *  - Other same-origin GETs: stale-while-revalidate.
 * Bump CACHE_VERSION whenever this file's logic changes; old caches are
 * deleted on activate.
 */
const CACHE_VERSION = "v1";
const SHELL_CACHE = `ucla-planner-shell-${CACHE_VERSION}`;
const RUNTIME_CACHE = `ucla-planner-runtime-${CACHE_VERSION}`;
const PRECACHE_URLS = [
  "/",
  "/manifest.webmanifest",
  "/icons/icon.svg",
  "/icons/icon-maskable.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== SHELL_CACHE && key !== RUNTIME_CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // never cache Bruinwalk/SOC/etc.

  // Page loads: fresh HTML when online, cached shell when offline.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(SHELL_CACHE).then((cache) => cache.put("/", copy));
          return response;
        })
        .catch(() => caches.match("/", { ignoreSearch: true })),
    );
    return;
  }

  // Content-hashed build assets: cache-first (they never change in place).
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.match(request).then(
        (cached) =>
          cached ??
          fetch(request).then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(RUNTIME_CACHE).then((cache) => cache.put(request, copy));
            }
            return response;
          }),
      ),
    );
    return;
  }

  // Everything else same-origin: stale-while-revalidate.
  event.respondWith(
    caches.open(RUNTIME_CACHE).then(async (cache) => {
      const cached = await cache.match(request);
      const network = fetch(request)
        .then((response) => {
          if (response.ok) cache.put(request, response.clone());
          return response;
        })
        .catch(() => cached);
      return cached ?? network;
    }),
  );
});
