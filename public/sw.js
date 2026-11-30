// Minimal service worker: only receives files shared to the installed app (Web Share Target).
// It caches nothing else, so it can never serve a stale version of the site.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'POST' || url.pathname !== '/share-target') return
  e.respondWith((async () => {
    const form = await e.request.formData()
    const files = form.getAll('files').filter((f) => typeof f !== 'string')
    const cache = await caches.open('shared-files')
    for (const key of await cache.keys()) await cache.delete(key)
    await Promise.all(files.map((f, i) => cache.put(`/shared/${i}`, new Response(f, {
      headers: { 'content-type': f.type || 'application/octet-stream', 'x-name': encodeURIComponent(f.name || `shared-${i}`) },
    }))))
    return Response.redirect(`/share?n=${files.length}`, 303)
  })())
})
