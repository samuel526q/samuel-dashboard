// Charakterisierung: Jeder Tab rendert ohne Fehler; Navigation (Radial-Menü, Nachbar-Chips, Zurück).
import { test, expect } from '@playwright/test';
import { openApp, openTab, DAY } from '../helpers.mjs';

// Synthetische Apple-Watch-Werte für den Gesundheit-Tab.
const HEALTH = {
  health_data: [{ date: DAY, hrv_ms: 55, rhr_bpm: 58, sleep_minutes: 450, sleep_deep_minutes: 60, sleep_rem_minutes: 90, sleep_light_minutes: 300, steps: 8000 }],
  heart_rate_timeline: [{ date: DAY, hour: 8, avg_bpm: 62 }, { date: DAY, hour: 9, avg_bpm: 70 }, { date: DAY, hour: 10, avg_bpm: 66 }],
};

// Pro Tab: ein Text, der nach dem Rendern sichtbar sein muss.
const TABS = {
  heute: 'Morgenroutine',
  gesundheit: 'Readiness',
  morgen: 'Deep Work Block',
  reha: 'Knie-Check',
  workout: 'Workout abschließen',
  plan: 'Diese Woche',
  tracking: 'Supplements',
  abend: 'Wie war dein Tag?',
  settings: 'Supabase',
};

for (const [tab, text] of Object.entries(TABS)) {
  test(`Tab „${tab}“ rendert ohne Fehler`, async ({ page }) => {
    const app = await openApp(page, { tables: HEALTH });
    await app.tab(tab);
    const body = page.locator(`#pb-${tab}`);
    await expect(body).toContainText(text);
    await expect(body).not.toContainText('Lädt…');
    expect(app.errors).toEqual([]);
  });
}

test('Gesundheit: Readiness, Ringe, Schlafphasen und Puls-Chart aus den Tabellen', async ({ page }) => {
  const app = await openApp(page, { tables: HEALTH });
  await app.tab('gesundheit');
  const body = page.locator('#pb-gesundheit');
  // HRV 55 / Ruhe-HF 58 / Schlaf 7,5 h → Score 63 „Akzeptabel“
  await expect(body).toContainText('63');
  await expect(body).toContainText('Akzeptabel');
  await expect(body).toContainText('7h 30m');
  await expect(body).toContainText('Schlafphasen');
  await expect(page.locator('#health-tab-date')).toHaveText('Heute');
  await expect(page.locator('#hr-stats')).toContainText('62');
  expect(await page.evaluate(() => window.__charts.length)).toBe(1);
});

test('Navigation: Orb halten → Radial-Menü → Workout; Nachbar-Chip; Zurück schließt', async ({ page }) => {
  const app = await openApp(page);
  await page.locator('#tab-heute [data-back]').click(); // Heute-Panel schließen (Start öffnet Heute)
  await expect(page.locator('#jw-app')).not.toHaveClass(/paneled/);

  const orb = page.locator('#jarvis-orb');
  const box = await orb.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.clock.runFor(400); // Halte-Schwelle 320 ms
  await expect(page.locator('#jw-app')).toHaveClass(/radial/);
  await page.locator('.jw-taborb[data-tab="workout"]').hover();
  await page.mouse.up();
  await expect(page.locator('#tab-workout')).toHaveClass(/open/);
  await app.quiet();

  // Nachbar-Chip „weiter“ → Plan (Reihenfolge TAB_ORDER)
  await expect(page.locator('#tn-next')).toContainText('Plan');
  await page.locator('#tn-next').click();
  await expect(page.locator('#tab-plan')).toHaveClass(/open/);
  await expect(page.locator('#tab-workout')).not.toHaveClass(/open/);

  await page.locator('#tab-plan [data-back]').click();
  await expect(page.locator('#jw-app')).not.toHaveClass(/paneled/);

  // Kurzer Tipp auf den Orb = Heute
  await orb.click();
  await expect(page.locator('#tab-heute')).toHaveClass(/open/);
  expect(app.errors).toEqual([]);
});

test('openTab-Helfer: alle 9 Tabs nacheinander, kein Fehler', async ({ page }) => {
  const app = await openApp(page, { tables: HEALTH });
  for (const tab of Object.keys(TABS)) await openTab(page, tab);
  await app.quiet();
  expect(app.errors).toEqual([]);
});
