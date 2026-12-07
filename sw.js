/* Offline support, with every page made of files from one deploy.
   - The page itself: network first, revalidated, so a new version shows up at once. The cached copy when
     there is no connection, the server answers with an error, or it takes more than a few seconds.
   - Its files carry the deploy's stamp (?v=…, written by tools/stamp.py) and come from the cache, which
     only an install fills, all at once. A cached page finds its own files there; a newer page asks for
     files of a newer stamp, which the network gives. */
const VERSION = '7e84b91fc124';
const CACHE = 'qlcv-' + VERSION;
const FILES = ['./index.html', './manifest.webmanifest', './assets/icon.svg', './assets/icon-192.png'];
const VERSIONED = ['./assets/style.css', './assets/theme.js', './assets/core.js', './assets/app.js'];
const SHELL = FILES.concat(VERSIONED.map((url) => url + '?v=' + VERSION));
const PAGE = new URL('./index.html', self.location).href;
const HOME = new URL('./', self.location).href;
const SLOW_MS = 4000;

self.addEventListener('install', (event) => {
  // cache: 'reload' skips the HTTP cache, which may still hold the previous deploy for 10 minutes. A cache
  // on the way may still hand out the previous page, though: kept, it would ask for files this version does
  // not have. Such an install fails; the worker in charge stays, and a later visit tries again.
  // Only a cache this install made is thrown away again: one it found already is the cache of a worker
  // with the same stamp, maybe the one in charge, which must keep working offline.
  event.waitUntil(
    caches.has(CACHE).then((found) => caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' })))
        .then(() => cache.match('./index.html'))
        .then((res) => res.text())
        .then((html) => {
          if (html.indexOf('?v=' + VERSION + '"') < 0) throw new Error('the page is not from version ' + VERSION);
        }))
      .catch((err) => (found ? Promise.reject(err) : caches.delete(CACHE).then(() => { throw err; }))))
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
  if (req.mode === 'navigate') {
    const path = url.origin + url.pathname; // ?ns=… boards are all the same page
    if (path === HOME || path === PAGE) event.respondWith(page(req));
    return; // any other page (such as the tests) goes to the network as usual
  }
  event.respondWith(fromCache(req).then((hit) => hit || fetch(req)));
});

/** The cached copy, or undefined: also when Cache Storage cannot be read, so the network still works. */
async function fromCache(req) {
  try {
    return await caches.match(req, { cacheName: CACHE });
  } catch (err) {
    return undefined;
  }
}

async function page(req) {
  // Revalidated: a copy of the last deploy's page in the HTTP cache would ask for files of its own stamp.
  let network;
  try {
    network = fetch(new Request(req, { cache: 'no-cache' }));
  } catch (err) { // a browser that will not copy a page's request: ask as the page did
    network = fetch(req);
  }
  network.catch(() => undefined); // failing after the cache has answered is not an error
  const cached = await fromCache(PAGE);
  if (!cached) return network;
  const slow = new Promise((resolve) => setTimeout(resolve, SLOW_MS, null));
  try {
    const res = await Promise.race([network, slow]);
    // A redirect is followed (the site has moved). Any other answer that is not OK, a server error or
    // a page gone (404), gets the copy that works: it can still show and export the data.
    if (res && (res.ok || res.type === 'opaqueredirect')) return res;
  } catch (err) {
    // no connection
  }
  return cached;
}
