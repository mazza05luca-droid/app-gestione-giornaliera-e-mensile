// Wild – service worker: funziona offline, si aggiorna da solo, mostra le notifiche.
const CACHE = 'wild-v17';
const SHELL = ['/', '/index.html', '/styles.css', '/leaflet.css', '/app.js', '/manifest.webmanifest', '/icons/icon-192.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && !k.startsWith('wild-img')).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// Prende sempre la versione più nuova dal sito; se la rete non risponde entro pochi secondi
// (o non c'è internet) usa la copia salvata.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  // Le foto non cambiano mai: se ce l'ho salvata la uso e basta.
  if (url.pathname.startsWith('/img/')) {
    e.respondWith(caches.open('wild-img').then(async (c) => {
      const hit = await c.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) c.put(req, res.clone());
      return res;
    }));
    return;
  }
  const key = req.mode === 'navigate' ? '/' : req;
  e.respondWith(caches.open(CACHE).then(async (c) => {
    const fresh = fetch(req, { cache: 'no-cache' }).then((res) => { if (res.ok) c.put(key, res.clone()); return res; });
    const slow = new Promise((r) => setTimeout(r, 3500));
    try {
      const res = await Promise.race([fresh, slow]);
      if (res) return res;
    } catch (_) { /* senza rete */ }
    e.waitUntil(fresh.catch(() => {}));
    const cached = await c.match(key, { ignoreSearch: req.mode === 'navigate' });
    return cached || fresh;
  }));
});

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Wild', {
    body: d.body || '',
    tag: d.tag,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    data: { url: d.url || '/' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', location.origin).href;
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (new URL(c.url).origin === location.origin) {
        await c.focus();
        c.postMessage({ type: 'open', url });
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});
