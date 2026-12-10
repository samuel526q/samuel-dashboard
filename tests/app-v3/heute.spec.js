// Charakterisierung Heute-Tab (+ Morgen-Tab, der dieselbe Routine zeigt).
import { test, expect } from '@playwright/test';
import { openApp, heuteRow, DAY, shiftDay } from '../helpers.mjs';

test('Morgenroutine abhaken → r_<tag> in Supabase → nach Reload (ohne lokale Kopie) weiter abgehakt', async ({ page }) => {
  const app = await openApp(page);
  const row = heuteRow(page, 'Aufstehen zur festen Zeit');
  await expect(row).not.toHaveClass(/done/);
  await row.click();
  await expect(row).toHaveClass(/done/);
  await expect(page.locator('#pb-heute h3', { hasText: 'Morgenroutine' })).toHaveText('Morgenroutine · 1/5');
  await app.quiet();
  expect(app.fake.get(`r_${DAY}`)).toEqual({ 0: true });

  await app.reload({ clearLocal: true });
  await expect(heuteRow(page, 'Aufstehen zur festen Zeit')).toHaveClass(/done/);
  await expect(heuteRow(page, 'Kein Handy')).not.toHaveClass(/done/);

  // Morgen-Tab zeigt dieselben Daten
  await app.tab('morgen');
  await expect(page.locator('#pb-morgen .chk', { hasText: 'Aufstehen' })).toHaveClass(/done/);
  await expect(page.locator('#pb-morgen h3').first()).toHaveText('Morgenroutine · 1/5');
  expect(app.errors).toEqual([]);
});

test('Morgenroutine im Morgen-Tab abhaken → gleicher Key, Heute zeigt es', async ({ page }) => {
  const app = await openApp(page);
  await app.tab('morgen');
  await page.locator('#pb-morgen .chk', { hasText: 'Wasser · Duschen' }).click();
  await app.quiet();
  expect(app.fake.get(`r_${DAY}`)).toEqual({ 2: true });
  await app.tab('heute');
  await expect(heuteRow(page, 'Wasser · Duschen')).toHaveClass(/done/);
});

test('Top 3 eintragen (Debounce 600 ms) und abhaken → top3_<tag>, bleibt nach Reload', async ({ page }) => {
  const app = await openApp(page);
  await page.getByPlaceholder('Punkt 1').fill('Testpunkt eins');
  await page.getByPlaceholder('Punkt 2').fill('Testpunkt zwei');
  await page.clock.runFor(700);
  await app.quiet();
  expect(app.fake.get(`top3_${DAY}`)).toEqual([
    { t: 'Testpunkt eins', done: false }, { t: 'Testpunkt zwei', done: false }, { t: '', done: false }]);

  await heuteRow(page, '').filter({ has: page.getByPlaceholder('Punkt 1') }).locator('.box').click();
  await app.quiet();
  expect(app.fake.get(`top3_${DAY}`)[0]).toEqual({ t: 'Testpunkt eins', done: true });
  await expect(page.locator('#pb-heute h3', { hasText: /^Heute ·/ })).toHaveText('Heute · 1/3');

  await app.reload({ clearLocal: true });
  await expect(page.getByPlaceholder('Punkt 1')).toHaveValue('Testpunkt eins');
  await expect(page.getByPlaceholder('Punkt 2')).toHaveValue('Testpunkt zwei');
  await expect(page.locator('#pb-heute h3', { hasText: /^Heute ·/ })).toHaveText('Heute · 1/3');
});

test('Leerer Top-3-Punkt lässt sich nicht abhaken', async ({ page }) => {
  const app = await openApp(page);
  await heuteRow(page, '').filter({ has: page.getByPlaceholder('Punkt 3') }).locator('.box').click();
  await app.quiet();
  expect(app.writesOf(`top3_${DAY}`)).toEqual([]);
});

test('3 Punkte für morgen → top3_<morgen>', async ({ page }) => {
  const app = await openApp(page);
  await page.getByPlaceholder('Morgen 1').fill('Plan für morgen');
  await page.clock.runFor(700);
  await app.quiet();
  expect(app.fake.get(`top3_${shiftDay(DAY, 1)}`)[0]).toEqual({ t: 'Plan für morgen', done: false });
});

test('Sprint-Meilenstein abhaken → sprint.done; Anzeige „Als Nächstes“', async ({ page }) => {
  const app = await openApp(page);
  await expect(page.locator('#pb-heute')).toContainText('Als Nächstes: Meilenstein B');
  await heuteRow(page, 'Meilenstein B').click();
  await app.quiet();
  expect(app.fake.get('sprint').done).toEqual({ m1: true, m2: true });
  await expect(page.locator('#pb-heute')).toContainText('Als Nächstes: Review');
});

test('Schlechter-Tag-Modus: heute_<tag>.bad, Mini-Aufgabe, Körper-Ding, Krisendienst sichtbar', async ({ page }) => {
  const app = await openApp(page);
  await page.getByRole('button', { name: /Schlechter Tag/ }).click();
  await expect(page.locator('#pb-heute')).toContainText('Heute zählt nur das hier');
  await expect(page.locator('#pb-heute a[href="tel:08006553000"]')).toBeVisible();
  await page.getByPlaceholder('z. B. eine Mail beantworten').fill('Kleine Aufgabe');
  await page.clock.runFor(700);
  await heuteRow(page, 'Duschen').click();
  await app.quiet();
  expect(app.fake.get(`heute_${DAY}`)).toEqual({ bad: true, mini: { t: 'Kleine Aufgabe', done: false }, body: { 1: true } });

  await app.reload({ clearLocal: true });
  await expect(page.locator('#pb-heute')).toContainText('Heute zählt nur das hier');
  await page.getByRole('button', { name: /Zurück zur normalen Ansicht/ }).click();
  await app.quiet();
  expect(app.fake.get(`heute_${DAY}`).bad).toBe(false);
});

test('Null-Tag-Banner: gestern benutzt, nichts erledigt → Hinweis', async ({ page }) => {
  const y = shiftDay(DAY, -1);
  await openApp(page, { rows: { [`top3_${y}`]: [{ t: 'Etwas', done: false }, { t: '', done: false }, { t: '', done: false }] } });
  await expect(page.locator('#pb-heute')).toContainText('Gestern war ein Null-Tag');
});

test('Kein Null-Tag-Banner, wenn gestern ein Top-3-Punkt erledigt war', async ({ page }) => {
  const y = shiftDay(DAY, -1);
  await openApp(page, { rows: { [`top3_${y}`]: [{ t: 'Etwas', done: true }, { t: '', done: false }, { t: '', done: false }] } });
  await expect(page.locator('#pb-heute h3').first()).toBeVisible();
  await expect(page.locator('#pb-heute')).not.toContainText('Null-Tag');
});
