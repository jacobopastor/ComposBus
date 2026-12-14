const CACHE_NAME = 'composbus-shell-v16';
const APP_SHELL = [
  './', './index.html', './manifest.webmanifest',
  './css/tokens.css', './css/styles.css', './css/map.css', './css/mobile.css',
  './js/app.js', './js/trip.js', './js/config.js', './js/map.js', './js/i18n.js', './js/stops.js',
  './js/state.js', './js/pool.js', './js/location.js', './js/arrivals.js',
  './js/places.js', './assets/santiago.json', './js/routes.js', './js/api/cache.js', './js/api/network.js', './js/planning.js',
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

const resources = new Set(APP_SHELL.map(path => new URL(path, self.registration.scope).href));

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !resources.has(request.url)) return;
  event.respondWith(loadResource(request));
});

async function loadResource(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  try {
    const response = await fetch(request, {cache:'no-cache'});
    if (!response.ok) return cached || response;
    const tag = response.headers.get('etag');
    if (!cached || !tag || tag !== cached.headers.get('etag')) {
      await cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  } catch {
    return cached || Response.error();
  }
}
