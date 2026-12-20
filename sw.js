// Service worker: cache tylko statycznych plików gry.
// Dane postaci zawsze pobierane są z Supabase (gra online) — nigdy z cache.
const CACHE = 'radiation-v1';
const PLIKI = [
  '.', 'index.html', 'style.css', 'app.js', 'data.js', 'config.js',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png',
  'img/01_mapa_swiata_radiation.jpg', 'img/07_ruiny_miasta.jpg',
  'img/08_droga_przez_ruiny.jpg', 'img/09_miasto_po_zagladzie.jpg',
  'img/11_postac_w_masce.jpg'
];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(PLIKI)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(klucze =>
    Promise.all(klucze.filter(k => k !== CACHE).map(k => caches.delete(k)))
  ).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  // Zapytania do Supabase i CDN zawsze z sieci (dane postaci, auth).
  if (url.origin !== self.location.origin) return;
  e.respondWith(
    fetch(e.request).then(resp => {
      const kopia = resp.clone();
      caches.open(CACHE).then(c => c.put(e.request, kopia));
      return resp;
    }).catch(() => caches.match(e.request))
  );
});
