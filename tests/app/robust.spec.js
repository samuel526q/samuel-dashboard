// Regressionstests zu den Review-Auflagen nach I0 (S1–S3, „[C] v4 Review — I0 Sofort-Fixes.md“).
import { test, expect } from '@playwright/test';
import { openApp, makeFake, heuteRow, DAY, REHA_PLAN, clone } from '../helpers.mjs';

test('S1: Offline Geschriebenes wird vor dem Laden hochgeladen und bleibt sichtbar', async ({ page }) => {
  // Server hat noch den alten Stand, lokal wartet eine neuere Änderung in der Warteschlange
  const app = await openApp(page, {
    rows: { [`r_${DAY}`]: {} },
    local: { [`r_${DAY}`]: JSON.stringify({ 0: true }), _pending_sync: JSON.stringify([{ key: `r_${DAY}`, value: { 0: true } }]) },
  });
  expect(app.fake.get(`r_${DAY}`)).toEqual({ 0: true });
  expect(await app.ls('_pending_sync')).toEqual([]);
  await expect(heuteRow(page, 'Aufstehen')).toHaveClass(/done/);
});

test('S2: Fehlerhafter reha_plan blockiert den Start nicht – andere Tabs funktionieren', async ({ page }) => {
  const plan = clone(REHA_PLAN);
  plan.tracks.forEach(t => t.levels.forEach(l => { delete l.ex; })); // z. B. von Hand kaputt gespeichert
  const app = await openApp(page, { rows: { reha_plan: plan, cfg_reha: undefined } }); // ohne cfg_reha liest die App noch reha_plan
  await expect(page.locator('#sync-err-msg')).toBeVisible();
  await app.tab('workout');
  await expect(page.locator('#pb-workout .ex-card').first()).toBeVisible();
  expect(app.fake.get('reha_plan')).toEqual(plan); // nichts überschrieben
});

test('S3: Lesefehler ohne lokale Kopie → Nutzeraktion schreibt nichts nach Supabase und nichts in die Warteschlange', async ({ page }) => {
  const fake = makeFake();
  fake.failNext({ method: 'GET', status: 401, times: 10_000 }); // z. B. Key mit Tippfehler auf neuem Gerät
  const app = await openApp(page, { fake });
  await heuteRow(page, 'Aufstehen').click();
  await app.quiet();
  expect(app.fake.writtenKeys()).toEqual([]);
  expect((await app.ls('_pending_sync')) || []).toEqual([]);
  await expect(page.locator('#sync-err-msg')).toBeVisible();
});
