/* Offline support: always try the network first (so updates show up at once),
   fall back to the last cached copy when there is no connection. */
const CACHE = 'qlcv-v1';
const SHELL = [
  './', './index.html', './manifest.webmanifest',
  './assets/style.css', './assets/theme.js', './assets/core.js', './assets/app.js',
  './assets/icon.svg', './assets/icon-192.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('qlcv-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Pages are cached without their query string (?ns=… boards share one copy).
  const key = req.mode === 'navigate' ? url.origin + url.pathname : req;
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(key, copy));
        }
        return res;
      })
      .catch(() =>
        caches.match(key, { ignoreSearch: true }).then((hit) =>
          hit || (req.mode === 'navigate' ? caches.match('./index.html') : Response.error())
        )
      )
  );
});
