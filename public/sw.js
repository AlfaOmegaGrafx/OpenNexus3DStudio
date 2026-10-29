/* Minimal fetch handler so Chromium/PICO can treat the site as a Web App.
 * Network-only — do not cache, or Vite HMR on desktop would break.
 */
self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting())
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('fetch', (event) => {
  event.respondWith(fetch(event.request))
})
