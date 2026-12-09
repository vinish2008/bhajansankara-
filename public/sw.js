const CACHE_NAME = 'bhajan-sankara-v4';
const ASSETS_TO_CACHE = [
  './media/bgm.mp3',
  './assets/app-icon.svg',
  './assets/bgm.mp3',
  './assets/about-us.jpg',
  './assets/kanchi-temple.png',
  './assets/mahaperiyava-blessing.png',
  './assets/kamakshi-mahaperiyava.png',
  './assets/mahaperiyava-kamakshi.png',
  './assets/kanchi-tank-acharyas.jpg',
  './assets/adi-shankara.avif',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS_TO_CACHE)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/@') ||
    event.request.mode === 'navigate'
  ) {
    return;
  }
  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request))
  );
});
