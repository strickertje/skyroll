const CACHE_PREFIX = 'skyroll-';
const CACHE = CACHE_PREFIX + 'v1';
const NETWORK_TIMEOUT_MS = 4000;

const PRECACHE = [
  './',
  'index.html',
  'css/style.css',
  'manifest.webmanifest',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'vendor/three.module.min.js',
  'js/main.js',
  'js/level.js',
  'js/physics.js',
  'js/render.js',
  'js/input.js',
  'js/audio.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => Promise.all(PRECACHE.map((url) => cache.add(url).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      // Only our own prefix: the origin may host other apps in sibling folders that share this cache storage.
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

function store(request, response) {
  if (response && response.status === 200 && response.type === 'basic') {
    const copy = response.clone();
    caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
  }
  return response;
}

function fromCache(request, isNavigation) {
  return caches.match(request, { ignoreSearch: isNavigation }).then((hit) => {
    if (hit || !isNavigation) return hit;
    return caches.match('index.html').then((page) => page || caches.match('./'));
  });
}

function networkFirst(request, isNavigation) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (response) => {
      if (settled) return;
      settled = true;
      resolve(response);
    };
    const timer = setTimeout(() => {
      fromCache(request, isNavigation).then((hit) => hit && finish(hit));
    }, NETWORK_TIMEOUT_MS);

    fetch(request)
      .then((response) => {
        clearTimeout(timer);
        finish(store(request, response));
      })
      .catch(() => {
        clearTimeout(timer);
        fromCache(request, isNavigation).then((hit) => {
          if (hit) finish(hit);
          else if (!settled) reject(new TypeError('offline and not cached'));
        });
      });
  });
}

function cacheFirst(request) {
  return caches.match(request).then((hit) => hit || fetch(request).then((response) => store(request, response)));
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (/\/(icons|vendor)\//.test(url.pathname)) {
    event.respondWith(cacheFirst(request));
    return;
  }

  event.respondWith(networkFirst(request, request.mode === 'navigate'));
});
