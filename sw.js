// Service Worker: App-Dateien cache-first aus einem versionierten Precache (B31).
// - Start braucht kein Netz: alles kommt aus CACHE, auch bei langsamem oder hängendem Netz.
// - Update atomar: Die neue Version lädt beim install KOMPLETT (addAll scheitert ganz oder gar nicht) in ihren
//   eigenen Cache. Aktiv wird sie erst auf Zuruf der App (wenn sie im Hintergrund ist) oder wenn keine Seite
//   mehr offen ist. Dann lädt die Seite neu → nie alte und neue Module gemischt.
// - CACHE hochzählen bei JEDER Änderung an js/, css/ oder index.html (npm run gate prüft das).
// - Supabase und alle POST/PATCH gehen unverändert ans Netz (B2, B18): offline schlagen sie echt fehl
//   und landen in der Warteschlange der App.
const CACHE = 'samuel-v29';
const P = '/samuel-dashboard/';
const ASSETS = ['', 'index.html', 'manifest.json', 'icon.svg', 'css/fonts.css', 'css/app.css', 'css/kanaele.css', 'css/looks.css', 'fonts/MartianMono.woff2', 'fonts/ReenieBeanie.woff2', 'js/app.js',
  'js/core/content.js', 'js/core/validate.js', 'js/core/day.js', 'js/core/merge.js', 'js/core/store.js',
  'js/features/routine.js', 'js/features/reha.js', 'js/features/workout.js', 'js/ui/dom.js', 'js/ui/sigil.js', 'js/ui/rahmen.js', 'js/ui/zeile.js', 'js/ui/atlas.js', 'js/ui/nacht.js', 'js/ui/look.js',
  'js/screens/start.js', 'js/screens/heute.js', 'js/screens/workout.js', 'js/screens/koerper.js', 'js/screens/kanaele.js', 'js/screens/settings.js'].map(a => P + a);

self.addEventListener('install', e => {
  // cache: 'reload' → am HTTP-Cache vorbei, damit wirklich die neue Version im Precache landet
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })))));
});
self.addEventListener('message', e => { if (e.data === 'aktivieren') self.skipWaiting(); });

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req, { ignoreSearch: true })
      || (req.mode === 'navigate' ? await cache.match(P + 'index.html') : null);
    if (hit) return hit;
    // Nicht im Precache (z. B. Icons in anderer Größe): Netz, und für später ablegen
    try {
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone()).catch(() => {});
      return res;
    } catch { return Response.error(); }
  })());
});
