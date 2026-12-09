// Charakterisierung Abend-Tab: Stimmung, Abend-Habits, Journal.
import { test, expect } from '@playwright/test';
import { openApp, DAY } from '../helpers.mjs';

test('Stimmung + Journal + Abend-Habit speichern → mood_/journal_/evening_<tag>, nach Reload sichtbar', async ({ page }) => {
  const app = await openApp(page, { time: '21:30' });
  await app.tab('abend');

  await page.locator('#mood-slider').fill('8');
  await expect(page.locator('#mood-val')).toHaveText('Stark');
  await page.locator('#pb-abend .chk', { hasText: 'Meditation' }).click();
  await page.locator('#journal-input').fill('Synthetischer Testeintrag');
  await page.clock.runFor(700); // Journal-Debounce
  await app.quiet();

  expect(app.fake.get(`mood_${DAY}`)).toEqual({ energy: 8, mood: 8 });
  expect(app.fake.get(`evening_${DAY}`)).toEqual({ 0: true });
  expect(app.fake.get(`journal_${DAY}`)).toBe('Synthetischer Testeintrag');

  await app.reload({ clearLocal: true });
  await app.tab('abend');
  await expect(page.locator('#mood-slider')).toHaveValue('8');
  await expect(page.locator('#mood-val')).toHaveText('Stark');
  await expect(page.locator('#journal-input')).toHaveValue('Synthetischer Testeintrag');
  await expect(page.locator('#pb-abend .chk', { hasText: 'Meditation' })).toHaveClass(/done/);
  await expect(page.locator('#pb-abend .chk', { hasText: 'Knie-Streckung' })).not.toHaveClass(/done/);
  expect(app.errors).toEqual([]);
});

test('Journal: HTML wird als Text angezeigt', async ({ page }) => {
  const app = await openApp(page, { rows: { [`journal_${DAY}`]: '<b>kein fett</b>' } });
  await app.tab('abend');
  await expect(page.locator('#journal-input')).toHaveValue('<b>kein fett</b>');
});
