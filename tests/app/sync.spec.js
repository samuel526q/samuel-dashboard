// Charakterisierung Sync (ohne Service Worker): Server-Stand gewinnt beim Laden, Offline-Warteschlange, Hinweis.
import { test, expect } from '@playwright/test';
import { openApp, heuteRow, DAY } from '../helpers.mjs';

test('Schreibfehler (HTTP 500) → _pending_sync + Hinweis; nächster Start holt nach, Hinweis weg', async ({ page }) => {
  const app = await openApp(page);
  app.fake.failNext({ method: 'POST', keyLike: 'r_*', status: 500 });
  await heuteRow(page, 'Aufstehen').click();
  await app.quiet();
  expect(await app.ls('_pending_sync')).toEqual([{ key: `r_${DAY}`, value: { 0: true } }]);
  await expect(page.locator('#sync-err-msg')).toHaveText('Sync-Fehler (Supabase HTTP 500) – wird nachgeholt');
  expect(app.fake.get(`r_${DAY}`)).toBeUndefined();

  await app.reload();
  expect(app.fake.get(`r_${DAY}`)).toEqual({ 0: true });
  expect(await app.ls('_pending_sync')).toEqual([]);
  await expect(page.locator('#sync-err-msg')).toBeHidden();
});

test('Netz weg (ohne Service Worker) → Warteschlange; erfolgreiches Schreiben desselben Keys räumt sie auf', async ({ page }) => {
  const app = await openApp(page);
  app.fake.offline = true;
  await heuteRow(page, 'Aufstehen').click();
  await app.quiet();
  expect((await app.ls('_pending_sync')).map(p => p.key)).toEqual([`r_${DAY}`]);
  await expect(page.locator('#sync-err-msg')).toBeVisible();

  app.fake.offline = false;
  await heuteRow(page, 'Kein Handy').click();
  await app.quiet();
  expect(app.fake.get(`r_${DAY}`)).toEqual({ 0: true, 1: true });
  expect(await app.ls('_pending_sync')).toEqual([]);
  await expect(page.locator('#sync-err-msg')).toBeHidden();
});

test('Beim Start gewinnt der Server-Stand über die lokale Kopie', async ({ page }) => {
  const app = await openApp(page, {
    rows: { [`r_${DAY}`]: { 3: true } },
    local: { [`r_${DAY}`]: JSON.stringify({ 0: true }) },
  });
  await expect(heuteRow(page, 'Guten Morgen')).toHaveClass(/done/);
  await expect(heuteRow(page, 'Aufstehen')).not.toHaveClass(/done/);
  expect(await app.ls(`r_${DAY}`)).toEqual({ 3: true });
});

test('Schreiben sendet den ganzen Wert mit updated_at an app_state (merge-duplicates)', async ({ page }) => {
  const app = await openApp(page);
  await heuteRow(page, 'Aufstehen').click();
  await app.quiet();
  const post = app.net.reqs.filter(r => r.method === 'POST').map(r => JSON.parse(r.body)).find(b => b.key === `r_${DAY}`);
  expect(post.value).toEqual({ 0: true });
  expect(new Date(post.updated_at).toISOString()).toBe(post.updated_at);
  const req = app.fake.writes().find(w => w.body && w.body.key === `r_${DAY}`);
  expect(req.table).toBe('app_state');
});
