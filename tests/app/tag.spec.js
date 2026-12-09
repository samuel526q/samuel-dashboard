// Charakterisierung logischer Tag: 00:00–04:59 zählt zum Vortag, ab 05:00 neuer Tag (Europe/Berlin).
import { test, expect } from '@playwright/test';
import { openApp, heuteRow } from '../helpers.mjs';

test('04:59 zählt zum Vortag: liest und schreibt die Keys des 09.12.', async ({ page }) => {
  const app = await openApp(page, { day: '2026-12-10', time: '04:59' });
  await expect(page.locator('#heute-sub')).toHaveText('Mittwoch, 09.12.');
  expect(app.gets(/key=eq\.r_2026-12-09/).length).toBeGreaterThan(0);
  expect(app.gets(/key=eq\.r_2026-12-10/)).toEqual([]);

  await heuteRow(page, 'Aufstehen').click();
  await page.getByPlaceholder('Morgen 1').fill('x');
  await page.clock.runFor(700);
  await app.quiet();
  const keys = app.fake.writtenKeys();
  expect(keys).toContain('r_2026-12-09');
  expect(keys).toContain('top3_2026-12-10'); // „morgen“ = 10.12.
  expect(keys).not.toContain('r_2026-12-10');
});

test('05:00 ist der neue Tag: Keys des 10.12.', async ({ page }) => {
  const app = await openApp(page, { day: '2026-12-10', time: '05:00' });
  await expect(page.locator('#heute-sub')).toHaveText('Donnerstag, 10.12.');
  await heuteRow(page, 'Aufstehen').click();
  await app.tab('workout');
  await app.quiet();
  const keys = app.fake.writtenKeys();
  expect(keys).toContain('r_2026-12-10');
  expect(keys).toContain('wo_session_2026-12-10');
  expect(keys).not.toContain('r_2026-12-09');
});

test('00:30 nach Mitternacht zählt noch zum Vortag', async ({ page }) => {
  const app = await openApp(page, { day: '2026-12-10', time: '00:30' });
  await expect(page.locator('#heute-sub')).toHaveText('Mittwoch, 09.12.');
  await app.tab('abend');
  await page.locator('#mood-slider').fill('6');
  await app.quiet();
  expect(app.fake.writtenKeys()).toContain('mood_2026-12-09');
});
