// B31 „Start wartet auf Netz“: Mit lokalem Stand rendert die App sofort und synct im Hintergrund.
// Supabase hängt (bis zu 15 s, hier bis zur Freigabe). Die Uhr ist pausiert → App-Timeouts greifen nicht, nur das Netz hängt.
import { test, expect } from '@playwright/test';
import { openApp, nd, DAY, FAKE_URL } from '../helpers.mjs';

const LOG = `log_${DAY}`;

/** Ab jetzt hängt jede Supabase-Antwort, bis release() kommt (spätestens nach 15 s). */
async function hangSupabase(page) {
  let release; const gate = new Promise(r => { release = r; });
  const t = setTimeout(release, 15_000);
  await page.route(`${FAKE_URL}/rest/v1/**`, async route => { await gate; await route.fallback(); });
  return () => { clearTimeout(t); release(); };
}
async function reloadHanging(page) {
  const t0 = Date.now();
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!(window.__app && window.__app.ready) && !!document.querySelector('.screen.on')).catch(() => false),
    { intervals: [50], timeout: 5_000, message: 'Start wartet aufs Netz' }).toBe(true);
  return Date.now() - t0;
}
const goNoWait = (page, name) => page.evaluate(n => window.__app.A.go(n), name);

test('B31: Start mit lokalem Stand < 2 s, obwohl Supabase hängt; nach dem Sync aktualisiert', async ({ page }) => {
  const app = await openApp(page, { time: '10:00' });
  await app.go('heute');
  await nd(page, 'aufstehen').locator('.knot').click();
  await app.settle();
  expect(app.val(LOG).items.aufstehen.done).toBe(true);
  // Lokaler Stand veraltet (als wäre der Haken auf einem anderen Gerät gesetzt worden)
  await page.evaluate(k => { const c = JSON.parse(localStorage.getItem('v4_cache')); delete c[k]; localStorage.setItem('v4_cache', JSON.stringify(c)); }, LOG);

  const release = await hangSupabase(page);
  const ms = await reloadHanging(page);
  expect(ms).toBeLessThan(2000);
  await expect(page.locator('#notes')).toContainText(/Sync/);
  await goNoWait(page, 'heute');
  await expect(nd(page, 'aufstehen')).not.toHaveClass(/is-done/);

  release();
  await app.quiet();
  await expect(nd(page, 'aufstehen')).toHaveClass(/is-done/);
  await expect(page.locator('#notes')).not.toContainText(/Sync/);
  expect(app.errors).toEqual([]);
});

test('B31: Abhaken während des Hintergrund-Syncs → Haken bleibt nach dem Sync erhalten', async ({ page }) => {
  const app = await openApp(page, { time: '10:00' });
  const release = await hangSupabase(page);
  await reloadHanging(page);
  await goNoWait(page, 'heute');
  await nd(page, 'wasser_salz').locator('.knot').click();
  await expect(nd(page, 'wasser_salz')).toHaveClass(/is-done/);
  await page.clock.runFor(1000);

  release();
  await app.settle();
  await app.settle();
  await expect(nd(page, 'wasser_salz')).toHaveClass(/is-done/);
  expect(app.val(LOG).items.wasser_salz.done).toBe(true);
  expect(await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('v4_queue') || '{}')))).toEqual([]);
  expect(app.errors).toEqual([]);
});

test('B31: erster Start ohne lokalen Stand wartet weiter auf die Daten (B7)', async ({ page }) => {
  const app = await openApp(page, { time: '10:00', hold: true, ready: false });
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => !!(window.__app && window.__app.ready))).toBe(false);
  app.release();
  await app.ready();
});
