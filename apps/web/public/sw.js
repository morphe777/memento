// Makes the PWA installable and keeps the app's own files on the device (D-212): they are named by their content, so
// a stored one is never out of date. The page and the API always come from the server (data must stay fresh).
// ASSETS is filled by the build: each version has its own list, and drops the files of the one before.
const ASSETS = [/* ASSETS */];
const CACHE = 'memento-assets';
// Web Push (user request 01/11/2026): shows the notification, a tap opens (or focuses) Mémento on its page.
self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      const have = new Set((await cache.keys()).map((r) => new URL(r.url).pathname));
      await cache.addAll(ASSETS.filter((a) => !have.has(a)));
    }),
  );
});
self.addEventListener('activate', (e) =>
  e.waitUntil(
    caches
      .open(CACHE)
      .then(async (cache) => {
        for (const r of await cache.keys())
          if (!ASSETS.includes(new URL(r.url).pathname)) await cache.delete(r);
      })
      .then(() => self.clients.claim()),
  ),
);
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith('/assets/'))
    return;
  e.respondWith(
    caches.match(e.request, { ignoreVary: true }).then(
      (hit) =>
        hit ||
        fetch(e.request).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy)));
          }
          return res;
        }),
    ),
  );
});

self.addEventListener('push', (e) => {
  let msg = { title: 'Mémento', body: '', url: '/semaine' };
  try {
    msg = { ...msg, ...e.data.json() };
  } catch {
    if (e.data) msg.body = e.data.text();
  }
  e.waitUntil(
    self.registration.showNotification(msg.title, {
      body: msg.body,
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      data: { url: msg.url },
    }),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/semaine', self.location.origin).href;
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      const win = wins.find((w) => w.url.startsWith(self.location.origin));
      if (win) return win.focus().then((w) => (w && 'navigate' in w ? w.navigate(url) : w));
      return self.clients.openWindow(url);
    }),
  );
});
