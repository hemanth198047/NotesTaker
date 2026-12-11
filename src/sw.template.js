// Marginalia service worker. Build-time version and precache list are substituted below.
const VERSION = '__VERSION__';
const CACHE = `marginalia-${VERSION}`;
const PRECACHE = __PRECACHE__;

self.addEventListener('install', (event) => {
  // Do not skipWaiting automatically: the page offers "Update ready" so we never reload mid-edit.
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE.map((p) => new Request(p, { cache: 'reload' })))));
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('marginalia-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/api/')) return; // sync calls always go to the network and are never cached

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() => caches.match('./').then((r) => r || caches.match('offline.html'))),
    );
    return;
  }
  // Hashed build assets and static files: cache first, fall back to network and remember it.
  event.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    })),
  );
});

// Reminders while the app is closed (Web Push). The message is end-to-end encrypted to this browser; the server only sends it at the due time.
self.addEventListener('push', (event) => {
  let d = {}; try { d = event.data ? event.data.json() : {}; } catch { /* not JSON: show a plain reminder */ }
  const title = typeof d.title === 'string' && d.title ? d.title : 'Reminder';
  event.waitUntil(self.registration.showNotification('Reminder', { body: title, tag: typeof d.id === 'string' ? `remind-${d.id}` : 'remind', data: { id: typeof d.noteId === 'string' ? d.noteId : '' }, icon: './icon-192.png', badge: './icon-192.png' }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const id = event.notification.data && event.notification.data.id;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    const open = list[0];
    if (open) { if (id) open.postMessage({ type: 'open-note', id }); return open.focus(); }
    return self.clients.openWindow(id ? `./#/all/n/${encodeURIComponent(id)}` : './');
  }));
});
