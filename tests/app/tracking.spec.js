// Charakterisierung Tracking: Supplements (bleiben in v4; Wasser und 75 Hard fallen weg → nur Render-Test in tabs.spec).
import { test, expect } from '@playwright/test';
import { openApp } from '../helpers.mjs';

const suppRow = (page, name) => page.locator('#pb-tracking .habit-toggle', { hasText: name });

test('Supplement nehmen → supp_state.logs mit Uhrzeit, Button gesperrt; „nicht vorrätig“ sperrt', async ({ page }) => {
  const app = await openApp(page, { time: '08:12' });
  await app.tab('tracking');
  await suppRow(page, 'Kreatin').getByRole('button', { name: 'Nehmen' }).click();
  await app.quiet();
  const s = app.fake.get('supp_state');
  expect(s.logs).toEqual({ kreatin: ['08:12'] });
  await expect(suppRow(page, 'Kreatin')).toContainText('✓ 08:12');
  await expect(suppRow(page, 'Kreatin').getByRole('button', { name: '✓' })).toBeDisabled();

  // Vitamin C: max. 2 pro Tag
  const vc = suppRow(page, 'Vitamin C');
  await vc.getByRole('button', { name: 'Nehmen' }).click();
  await expect(vc).toContainText('1x übrig');
  await vc.getByRole('button', { name: 'Nehmen' }).click();
  await expect(vc.getByRole('button', { name: '✓' })).toBeDisabled();

  await suppRow(page, 'Magnesium').getByRole('button', { name: '✕' }).click();
  await expect(suppRow(page, 'Magnesium')).toContainText('Nicht vorrätig');
  await app.quiet();
  const s2 = app.fake.get('supp_state');
  expect(s2.logs.vitaminc).toEqual(['08:12', '08:12']);
  expect(s2.outOfStock).toEqual({ magnesium: true });
});
