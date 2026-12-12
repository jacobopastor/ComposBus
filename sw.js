const CACHE_NAME = 'composbus-shell-v8';
const APP_SHELL = [
  './', './index.html', './manifest.webmanifest',
  './css/tokens.css', './css/styles.css', './css/map.css', './css/mobile.css',
  './js/app.js', './js/trip.js', './js/config.js', './js/map.js', './js/i18n.js', './js/stops.js',
  './js/api/provider.js', './js/api/registry.js', './js/api/santiago.js',
  './locales/es.json', './locales/gl.json', './locales/en.json',
  './assets/icons/apple-touch-icon.png', './assets/icons/app-icon.svg', './assets/icons/favicon.svg'
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(key => key.startsWith('composbus-shell-') && key !== CACHE_NAME).map(key => caches.delete(key))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.includes('/api/')) return;
  event.respondWith(caches.match(request).then(cached => {
    if (cached) return cached;
    return fetch(request).then(response => {
      if (response.ok && response.type === 'basic') {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
      }
      return response;
    }).catch(() => request.mode === 'navigate' ? caches.match('./index.html') : Response.error());
  }));
});

