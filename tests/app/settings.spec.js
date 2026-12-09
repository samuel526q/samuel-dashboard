// Charakterisierung Settings: Verbindung, Verbinden-Flow, Aufstehzeit, Reha-Freigaben.
import { test, expect } from '@playwright/test';
import { openApp, FAKE_URL, DAY, rehaTracks } from '../helpers.mjs';

test('Settings zeigen die Verbindung; kein Sync-Hinweis', async ({ page }) => {
  const app = await openApp(page);
  await app.tab('settings');
  await expect(page.locator('#settings-status')).toHaveText('✓ Verbunden');
  await expect(page.locator('#sb-url')).toHaveValue(FAKE_URL);
  await expect(page.locator('#sb-key')).toHaveValue('test-key');
  await expect(page.locator('#sync-err-msg')).toBeHidden();
});

test('Ohne Zugangsdaten: Hinweis „Nicht verbunden“; Verbinden in Settings lädt neu und liest Supabase', async ({ page }) => {
  const app = await openApp(page, { connect: false, rows: { [`r_${DAY}`]: { 1: true } } });
  await expect(page.locator('#sync-err-msg')).toHaveText('Nicht verbunden – Einstellungen öffnen');
  expect(app.fake.requests).toEqual([]); // ohne Zugangsdaten kein einziger Request

  await page.locator('#sync-err-msg').click(); // Hinweis führt zu Settings
  await expect(page.locator('#tab-settings')).toHaveClass(/open/);
  await expect(page.locator('#settings-status')).toHaveText('Nicht verbunden');
  await page.locator('#sb-url').fill(FAKE_URL + '/');
  await page.locator('#sb-key').fill('test-key');
  await page.getByRole('button', { name: 'Verbinden & neu laden' }).click();
  await expect(page.locator('#settings-status')).toContainText('Gespeichert');
  await page.clock.runFor(700); // Reload nach 600 ms
  await app.ready();
  expect(await page.evaluate(() => localStorage.getItem('sb_url'))).toBe(FAKE_URL); // Slash am Ende entfernt
  await expect(page.locator('#pb-heute .chk', { hasText: 'Kein Handy' })).toHaveClass(/done/);
  await expect(page.locator('#sync-err-msg')).toBeHidden();
});

test('Aufstehzeit ändern → wake_time, Heute zeigt „Ziel 07:30“', async ({ page }) => {
  const app = await openApp(page);
  await app.tab('settings');
  await page.locator('#wake-in').fill('07:30');
  await app.quiet();
  expect(app.fake.get('wake_time')).toBe('07:30');
  await app.tab('heute');
  await expect(page.locator('#pb-heute .chk', { hasText: 'Aufstehen' })).toContainText('Ziel 07:30');
});

test('Reha-Freigabe Physio umschalten → reha_tracks.gates; Level − senkt einen Track', async ({ page }) => {
  const app = await openApp(page, { rows: { reha_tracks: rehaTracks({ level: 2 }) } });
  await app.tab('settings');
  await page.locator('#pb-settings .habit-toggle', { hasText: 'Physio-Freigabe' }).locator('.tog').click();
  await app.quiet();
  expect(app.fake.get('reha_tracks').gates).toEqual({ physio: true, arzt: false });

  await page.locator('#pb-settings .habit-toggle', { hasText: 'Streckung' }).getByRole('button', { name: 'Level −' }).click();
  await app.quiet();
  const rt = app.fake.get('reha_tracks');
  expect(rt.tracks.extension.level).toBe(1);
  expect(rt.history.at(-1)).toMatchObject({ track: 'extension', from: 2, to: 1, reason: 'manuell', date: DAY });
  await expect(page.locator('#pb-settings')).toContainText('Streckung · Lv 1');
});
