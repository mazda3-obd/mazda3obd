// Mazda3 OBD — service worker: офлайн-запуск оболочки PWA.
// Навигация: сеть, при отсутствии сети — кэш. Статика с хэшем в имени (_expo/static/...): кэш, затем сеть.
// Пути относительные: приложение может жить в подпапке (GitHub Pages: /<repo>/).
const CACHE = 'mazda3obd-v2';
const ROOT = new URL('./', self.location).href;
const SHELL = ['./', './manifest.json', './icons/icon-192.png', './icons/icon-512.png', './apple-touch-icon.png'].map((p) => new URL(p, self.location).href);

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(ROOT, copy));
          return res;
        })
        .catch(() => caches.match(ROOT)),
    );
    return;
  }

  event.respondWith(
    caches.match(req).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});
