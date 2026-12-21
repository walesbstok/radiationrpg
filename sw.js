// Service worker: cache tylko statycznych plików gry.
// Dane postaci zawsze pobierane są z Supabase (gra online) — nigdy z cache.
const CACHE = 'radiation-v11';
const PLIKI = [
  '.', 'index.html', 'style.css', 'app.js', 'data.js', 'config.js',
  'manifest.webmanifest', 'images.js', 'biblioteka.js', 'pwa.js', 'karczma-format.js',
  'icons/icon.svg', 'icons/icon.svg'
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
