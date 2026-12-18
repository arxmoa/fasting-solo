const CACHE_NAME = 'fasting-solo-shell-v1';
const APP_SHELL = [
  './',
  './index.html',
  './styles/main.css',
  './src/app.js',
  './src/lib/fastingLogic.js',
  './src/lib/pidasBridge.js',
  './src/lib/ghSync.js',
  './src/lib/storage.js',
  './src/ui/renderers.js',
  './manifest.webmanifest',
  './icon.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Never cache GitHub API calls or live sync data files in SW
  if (url.hostname === 'api.github.com' || url.pathname.includes('/data/')) {
    return;
  }

  // Only handle same-origin static assets
  if (url.origin !== self.location.origin) return;

  // Network-first with cache fallback so code updates land promptly while keeping offline support
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
        }
        return response;
      })
      .catch(() => caches.match(request).then((hit) => hit || caches.match('./index.html'))),
  );
});
