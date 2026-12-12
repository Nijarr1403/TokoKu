// Service worker TokoKu: cache-first untuk seluruh aset lokal agar bekerja offline.

const CACHE_NAME = 'tokoku-v12';

const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './css/theme.css',
  './css/layout.css',
  './css/components.css',
  './css/nota-print.css',
  './js/app.js',
  './js/core/db.js',
  './js/core/store.js',
  './js/core/router.js',
  './js/core/tabs.js',
  './js/core/auth.js',
  './js/core/id.js',
  './js/core/ui.js',
  './js/core/format.js',
  './js/core/backup.js',
  './js/core/audit.js',
  './js/core/rawbt.js',
  './js/core/note.js',
  './js/modul/dashboard/index.js',
  './js/modul/dashboard/view.js',
  './js/modul/dashboard/service.js',
  './js/modul/kasir/index.js',
  './js/modul/kasir/view.js',
  './js/modul/kasir/service.js',
  './js/modul/kasir/logic.js',
  './js/modul/stok/index.js',
  './js/modul/stok/view.js',
  './js/modul/stok/service.js',
  './js/modul/stok/csv.js',
  './js/modul/pembelian/index.js',
  './js/modul/pembelian/view.js',
  './js/modul/pembelian/service.js',
  './js/modul/pembelian/logic.js',
  './js/modul/nota/index.js',
  './js/modul/nota/view.js',
  './js/modul/nota/service.js',
  './js/modul/nota/receipt.js',
  './js/modul/emoney/index.js',
  './js/modul/emoney/view.js',
  './js/modul/emoney/service.js',
  './js/modul/emoney/logic.js',
  './js/modul/emoney/defaults.js',
  './js/modul/kontak/index.js',
  './js/modul/kontak/view.js',
  './js/modul/kontak/service.js',
  './js/modul/utang/index.js',
  './js/modul/utang/view.js',
  './js/modul/utang/service.js',
  './js/modul/utang/logic.js',
  './js/modul/laporan/index.js',
  './js/modul/laporan/view.js',
  './js/modul/laporan/service.js',
  './js/modul/laporan/logic.js',
  './js/modul/pengaturan/index.js',
  './js/modul/pengaturan/view.js',
  './js/modul/pengaturan/service.js',
  './assets/logo.svg',
  './assets/apple-touch-icon.png',
  './assets/ikon/icon-192.png',
  './assets/ikon/icon-512.png',
  './assets/ikon/icon-maskable-192.png',
  './assets/ikon/icon-maskable-512.png'
];

function offlineResponse() {
  return new Response('Aset tidak tersedia saat offline.', {
    status: 503,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' }
  });
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => {
          if (request.mode === 'navigate') {
            return caches.match('./index.html').then((page) => page || offlineResponse());
          }
          return offlineResponse();
        });
    })
  );
});
