// Belegtests mit echtem Service Worker (sw.js). Eigener Context mit serviceWorkers: 'allow'.
// Routen liegen auf dem Context: page.route sieht Requests, die der SW selbst macht, nicht.
import { test, expect } from '@playwright/test';
import { openApp, bugOpen, heuteRow, DAY } from '../helpers.mjs';

test.use({ serviceWorkers: 'allow' });

/** App starten und warten, bis der SW aktiv ist und die Seite kontrolliert (clients.claim). */
async function openWithSW(page, context) {
  const app = await openApp(page, { context });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 10_000, message: 'SW übernimmt die Seite nicht' }).toBe(true);
  return app;
}
/** Alle URLs in allen SW-Caches, erst wenn sich die Anzahl nicht mehr ändert (cache.put läuft asynchron nach). */
async function stableCacheUrls(page) {
  const read = () => page.evaluate(async () => {
    const out = [];
    for (const n of await caches.keys()) for (const r of await (await caches.open(n)).keys()) out.push(r.url);
    return out;
  });
  let prev = -1, urls = [];
  await expect.poll(async () => { urls = await read(); const same = urls.length === prev; prev = urls.length; return same; }, { intervals: [300], timeout: 10_000 }).toBe(true);
  return urls;
}

test('B2: offline mit aktivem Service Worker → Schreiben landet in _pending_sync oder scheitert sichtbar', async ({ page, context }) => {
  const app = await openWithSW(page, context);
  // Voraussetzung: online geht ein Schreibzugriff über den SW bis zur Fake-Supabase
  await heuteRow(page, 'Aufstehen').click();
  await app.quiet();
  expect(app.fake.get(`r_${DAY}`)).toEqual({ 0: true });

  app.fake.offline = true;
  await context.setOffline(true); // Gym-Keller ohne Netz
  await heuteRow(page, 'Kein Handy').click();
  await app.quiet(); // wartet, bis der fetch der Seite (vom SW beantwortet) fertig ist

  const pending = (await app.ls('_pending_sync')) || [];
  const queued = pending.some(p => p.key === `r_${DAY}` && p.value && p.value[1] === true);
  const hint = await page.locator('#sync-err-msg').isVisible();
  expect(queued || hint).toBe(true);
});

test('B18: Service Worker cacht keine Supabase-Antworten', async ({ page, context }) => {
  const app = await openWithSW(page, context);
  await app.reload(); // jetzt laufen alle Lesezugriffe beim Start über den SW
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  const urls = await stableCacheUrls(page);
  expect(urls.some(u => u.endsWith('/samuel-dashboard/index.html'))).toBe(true); // App-Shell ist gecacht

  expect(urls.filter(u => u.includes('fake-supabase'))).toEqual([]);
});
