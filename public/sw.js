/*
 * Offline shell for Wall Frames. The app is client-only — all project data
 * lives in IndexedDB — so caching the shell is enough to make it work with no
 * network at all once it has been opened once.
 *
 * Strategy: navigations go network-first (so a new deploy is picked up as soon
 * as the user is online), everything else cache-first (build assets are
 * content-hashed, so a cache hit is never stale).
 *
 * Bump CACHE to force every client to re-fetch on the next activation.
 */
const CACHE = 'wall-frames-v1'

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key !== CACHE) await caches.delete(key)
      }
      await self.clients.claim()
    })(),
  )
})

async function networkFirst(request) {
  const cache = await caches.open(CACHE)
  try {
    const response = await fetch(request)
    if (response.ok) cache.put(request, response.clone())
    return response
  } catch (err) {
    const cached = (await cache.match(request)) ?? (await cache.match('./index.html'))
    if (cached) return cached
    throw err
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE)
  const cached = await cache.match(request)
  if (cached) return cached
  const response = await fetch(request)
  if (response.ok) cache.put(request, response.clone())
  return response
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  if (new URL(request.url).origin !== self.location.origin) return
  event.respondWith(request.mode === 'navigate' ? networkFirst(request) : cacheFirst(request))
})
