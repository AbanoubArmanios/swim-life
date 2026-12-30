/* =============================================================================
 * service-worker.js — Offline caching for the Fitness Life PWA
 * -----------------------------------------------------------------------------
 * Cache-first strategy for the app shell so the app loads instantly and works
 * offline. Bump CACHE_VERSION when you change any cached asset to force clients
 * to pick up the update.
 * ========================================================================== */

const CACHE_VERSION = "fitlife-v15";

// Asset URLs carry ?v=9 so they match exactly what index.html requests
// (and so old cached copies from the previous build are bypassed).
const APP_SHELL = [
  "./",
  "./index.html",
  "./manifest.json",
  "./styles.css?v=12",
  "./firebase-app-compat.js?v=12",
  "./firebase-auth-compat.js?v=12",
  "./firebase-database-compat.js?v=12",
  "./firebase-config.js?v=12",
  "./data.js?v=12",
  "./db.js?v=12",
  "./cloud-store.js?v=12",
  "./ui.js?v=12",
  "./auth.js?v=12",
  "./chat.js?v=12",
  "./trainee.js?v=12",
  "./trainer.js?v=12",
  "./app.js?v=12",
  "./hero.jpg",
  "./coach.jpg",
  "./pillar0.jpg?v=9",
  "./pillar1.jpg?v=9",
  "./pillar2.jpg?v=9",
  "./pillar3.jpg?v=9",
  "./pillar4.jpg?v=9",
  "./pillar5.jpg?v=9",
  "./g1.jpg?v=9",
  "./g2.jpg?v=9",
  "./g4.jpg?v=9",
  "./g5.jpg?v=9",
  "./promo_poster.jpg?v=9",
  "./avatar0.jpg?v=9",
  "./avatar1.jpg?v=9",
  "./avatar2.jpg?v=9",
  "./avatar3.jpg?v=9",
  "./avatar4.jpg?v=9",
  "./avatar5.jpg?v=9",
  "./avatar6.jpg?v=9",
  "./avatar7.jpg?v=9",
  "./avatar8.jpg?v=9",
  "./avatar9.jpg?v=9",
  "./icon-192.png",
  "./icon-512.png",
];

// Install: pre-cache the app shell.
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => cache.addAll(APP_SHELL))
  );
  self.skipWaiting();
});

// Activate: clean up old caches (this also evicts the old swim-app cache).
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// Fetch: cache-first, falling back to the network (and caching new GETs).
self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  // Database and sign-in traffic goes straight to the network.
  if (!request.url.startsWith(self.location.origin)) return;

  // The page itself: network first, so an update shows on the next open.
  // Offline, fall back to the cached copy.
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request, { cache: "no-cache" }).catch(() => caches.match("./index.html"))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request)
        .then((response) => {
          if (
            response &&
            response.status === 200 &&
            request.url.startsWith(self.location.origin)
          ) {
            const clone = response.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(request, clone));
          }
          return response;
        })
        .catch(() => cached);
    })
  );
});
