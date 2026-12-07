/* Offline support. Network first, so a new version shows up at once. The last copy from the cache
   when there is no connection, the server fails (5xx) or it takes more than a few seconds. */
const CACHE = 'qlcv-v2';
const SHELL = [
  './', './index.html', './manifest.webmanifest',
  './assets/style.css', './assets/theme.js', './assets/core.js', './assets/app.js',
  './assets/icon.svg', './assets/icon-192.png'
];
const SLOW_MS = 4000;
// After the network failed or was slow, answer from the cache at once for a while, so the rest of the
// page does not wait again and comes from the same (cached) version as the page itself.
const PREFER_CACHE_MS = 10000;
let preferCacheUntil = 0;

self.addEventListener('install', (event) => {
  // cache: 'reload' skips the HTTP cache, so the copy kept for offline use is the one just deployed.
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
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
  const isPage = req.mode === 'navigate';
  // Pages are kept without their query string (?ns=… boards share one copy).
  const key = isPage ? url.origin + url.pathname : req;
  const network = fetch(req);
  // Keep a copy of every good answer, even one that arrives after the cache has already answered.
  event.waitUntil(network.then((res) => {
    if (res.status < 500) preferCacheUntil = 0;
    if (!res.ok || res.type !== 'basic') return undefined;
    const copy = res.clone();
    return caches.open(CACHE).then((cache) => cache.put(key, copy));
  }).catch(() => undefined));
  event.respondWith(respond(network, key, isPage));
});

async function respond(network, key, isPage) {
  const cached = await caches.match(key, { ignoreSearch: isPage });
  if (!cached) {
    try {
      return await network;
    } catch (err) {
      const shell = isPage ? await caches.match('./index.html') : null;
      return shell || Response.error();
    }
  }
  if (Date.now() < preferCacheUntil) return cached;
  const slow = new Promise((resolve) => setTimeout(resolve, SLOW_MS, null));
  try {
    const res = await Promise.race([network, slow]);
    if (res && res.status < 500) return res;
  } catch (err) {
    // offline
  }
  preferCacheUntil = Date.now() + PREFER_CACHE_MS;
  return cached;
}
