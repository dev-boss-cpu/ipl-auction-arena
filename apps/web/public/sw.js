// Offline support: caches the app shell and the player database API response (stale-while-revalidate).
const CACHE = 'arena-v1';
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(['/', '/players', '/manifest.webmanifest', '/icon.svg']).catch(() => {}))); });
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.pathname.startsWith('/socket.io')) return;
  const cacheable = url.pathname.endsWith('/api/players') || url.pathname.startsWith('/_next/static') || e.request.mode === 'navigate';
  if (!cacheable) return;
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(e.request);
    const net = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => hit);
    if (hit && e.request.mode !== 'navigate') return hit; // stale-while-revalidate for assets & player data
    return (await net) || hit;
  }));
});
