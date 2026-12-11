// Belegtests mit echtem Service Worker (sw.js) für die v4.1-App. Eigener Context mit serviceWorkers: 'allow'.
// Routen liegen auf dem Context: page.route sieht Requests, die der SW selbst macht, nicht.
import { test, expect } from '@playwright/test';
import { openApp, nd, DAY } from '../helpers.mjs';

test.use({ serviceWorkers: 'allow' });
const LOG = `log_${DAY}`;

async function openWithSW(page, context) {
  const app = await openApp(page, { context, time: '06:30' });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), { timeout: 10_000, message: 'SW übernimmt die Seite nicht' }).toBe(true);
  return app;
}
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

test('B2: offline mit aktivem Service Worker → Haken bleibt in der Warteschlange (v4_queue) und ist sichtbar', async ({ page, context }) => {
  const app = await openWithSW(page, context);
  await app.go('heute');
  await nd(page, 'aufstehen').locator('.knot').click();
  await app.settle();
  expect(app.val(LOG).items.aufstehen.done).toBe(true);

  app.fake.offline = true;
  await context.setOffline(true);
  await nd(page, 'wasser_salz').locator('.knot').click();
  await app.settle(2000);
  const q = await page.evaluate(() => JSON.parse(localStorage.getItem('v4_queue') || '{}'));
  expect(JSON.stringify(q)).toContain('wasser_salz');
  await expect(page.locator('#notes')).toContainText(/gesynct|Nicht verbunden|Sync-Fehler|Offline/);
  expect(app.val(LOG).items.wasser_salz).toBeUndefined();
});

test('B31: zweiter Start lädt die App-Dateien aus dem Cache, auch wenn das Netz hängt', async ({ page, context }) => {
  const app = await openWithSW(page, context);
  await stableCacheUrls(page);
  // Ab jetzt hängt jeder Request an den App-Server (Supabase-Fake bleibt erreichbar)
  await context.route(/127\.0\.0\.1:\d+\/samuel-dashboard\//, () => new Promise(() => {}));
  const t0 = Date.now();
  await page.reload({ timeout: 8_000 });
  await app.ready();
  expect(Date.now() - t0).toBeLessThan(5_000);
  await expect(page.locator('#s-start')).toHaveClass(/on/);
});

test('B18: Service Worker cacht die App-Module, aber keine Supabase-Antworten', async ({ page, context }) => {
  const app = await openWithSW(page, context);
  await app.reload();
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  const urls = await stableCacheUrls(page);
  expect(urls.some(u => u.endsWith('/samuel-dashboard/js/app.js'))).toBe(true);
  expect(urls.some(u => u.endsWith('/samuel-dashboard/js/features/workout.js'))).toBe(true);
  expect(urls.filter(u => u.includes('fake-supabase') || u.includes('/rest/v1/'))).toEqual([]);
});
