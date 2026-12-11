const CACHE = 'samuel-v13';
const P = '/samuel-dashboard/';
const ASSETS = ['', 'index.html', 'manifest.json', 'sw.js', 'icon.svg', 'css/app.css', 'js/app.js',
  'js/core/content.js', 'js/core/validate.js', 'js/core/day.js', 'js/core/merge.js', 'js/core/store.js',
  'js/features/routine.js', 'js/features/reha.js', 'js/features/workout.js', 'js/ui/dom.js', 'js/ui/sigil.js', 'js/ui/rahmen.js',
  'js/screens/start.js', 'js/screens/heute.js', 'js/screens/workout.js', 'js/screens/koerper.js', 'js/screens/settings.js'].map(a => P + a);

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

// Nur eigene GET-Requests (App-Dateien) laufen über den Cache. Supabase und alle POST/PATCH gehen
// unverändert ans Netz: offline schlagen sie dann echt fehl und landen in der Warteschlange der App.
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(req)
      .then(response => {
        if (response.ok) {
          const clone = response.clone();
          caches.open(CACHE).then(c => c.put(req, clone)).catch(() => {});
        }
        return response;
      })
      .catch(async () => {
        const hit = await caches.match(req);
        if (hit) return hit;
        if (req.mode === 'navigate') { const idx = await caches.match('/samuel-dashboard/index.html'); if (idx) return idx; }
        return Response.error();
      })
  );
});
