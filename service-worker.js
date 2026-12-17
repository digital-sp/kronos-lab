const CACHE_NAME = 'kronos-lab-cache-v18';
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './styles.css?v=16',
  './supabase-config.js?v=6',
  './app.js?v=21',
  './data/exercises.js?v=11',
  './assets/body-front.svg',
  './assets/body-back.svg',
  './assets/body-anatomy/LICENSE',
  './assets/body-anatomy/CREDITS.md',
  './manifest.json',
  './kronos-lab-preview.png',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS_TO_CACHE))
  );
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
      ),
      self.clients.claim()
    ])
  );
});

function cacheResponse(request, response) {
  if (!response ||
    !response.ok ||
    response.bodyUsed ||
    (response.type !== 'basic' && response.type !== 'cors')) {
    return;
  }

  let copy;
  try {
    copy = response.clone();
  } catch {
    return;
  }

  caches.open(CACHE_NAME)
    .then((cache) => cache.put(request, copy))
    .catch(() => {});
}

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const requestUrl = new URL(event.request.url);

  // Bypass cache completely for Supabase API & Auth requests
  if (requestUrl.hostname.includes('supabase.co')) {
    event.respondWith(fetch(event.request));
    return;
  }

  // CDN exercise artwork: stale-while-revalidate with an offline fallback.
  if (requestUrl.origin !== self.location.origin) {
    if (requestUrl.hostname === 'cdn.jsdelivr.net' &&
      requestUrl.pathname.includes('@bryllim/workout-guide') &&
      requestUrl.pathname.includes('/assets/')) {
      event.respondWith(
        caches.match(event.request).then((cachedResponse) => {
          const networkResponse = fetch(event.request).then((response) => {
            cacheResponse(event.request, response);
            return response;
          }).catch(() => null);
          return cachedResponse || networkResponse;
        })
      );
      return;
    }
    event.respondWith(fetch(event.request).catch(() => caches.match(event.request)));
    return;
  }

  const isCoreAsset = requestUrl.pathname.endsWith('/index.html') ||
    requestUrl.pathname.endsWith('/styles.css') ||
    requestUrl.pathname.endsWith('/app.js') ||
    requestUrl.pathname.endsWith('/data/exercises.js');

  if (event.request.mode === 'navigate' || isCoreAsset) {
    event.respondWith(
      fetch(event.request)
        .then((networkResponse) => {
          cacheResponse(event.request, networkResponse);
          return networkResponse;
        })
        .catch(() =>
          caches.match(event.request).then((cachedResponse) =>
            cachedResponse || caches.match('./index.html')))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      const networkResponse = fetch(event.request).then((response) => {
        cacheResponse(event.request, response);
        return response;
      }).catch(() => null);
      return cachedResponse || networkResponse;
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow('./index.html');
      return null;
    })
  );
});
