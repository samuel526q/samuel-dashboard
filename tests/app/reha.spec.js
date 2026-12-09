// Charakterisierung Reha-Tab: Übungen abhaken/zählen, XP, Knie-Check, Track-Sessions.
import { test, expect } from '@playwright/test';
import { openApp, DAY, shiftDay } from '../helpers.mjs';

const exRow = (page, name) => page.locator('#pb-reha .rex', { hasText: name });
const chipsAfter = (page, label) => page.locator('#pb-reha .rlog-l', { hasText: label }).locator('xpath=following-sibling::div[1]');
const xpLine = page => page.locator('#pb-reha .rhead-sub');

test('Übung abhaken und Zähler erhöhen → reha_<tag>, XP steigt, Track-Session zählt', async ({ page }) => {
  const app = await openApp(page);
  await app.tab('reha');
  await expect(xpLine(page)).toContainText('0 XP');

  // Prio-Übung (Quad Set) = 20 XP
  await exRow(page, 'Quad Set mit Biofeedback').locator('.rbox').click();
  await app.quiet();
  let day = app.fake.get(`reha_${DAY}`);
  expect(day.items).toEqual({ quad_1_1: true });
  expect(app.fake.get('reha_xp')).toMatchObject({ xp: 20, days: { [DAY]: 20 } });
  expect(app.fake.get('reha_tracks').tracks.quad).toMatchObject({ sessions: 1, lastDay: DAY });
  await expect(xpLine(page)).toContainText('20 XP');
  await expect(exRow(page, 'Quad Set mit Biofeedback')).toHaveClass(/done/);

  // Zähler (Streck-Runden, Ziel 2) = 15 XP pro Runde
  await exRow(page, 'Streck-Runden').locator('.rcount b').last().click();
  await app.quiet();
  day = app.fake.get(`reha_${DAY}`);
  expect(day.counters).toEqual({ ext_1_3: 1 });
  expect(app.fake.get('reha_xp').xp).toBe(35);
  await expect(exRow(page, 'Streck-Runden')).toContainText('1/2');

  // Schwierigkeit
  await exRow(page, 'Quad Set mit Biofeedback').locator('.rdiff', { hasText: 'schwer' }).click();
  await app.quiet();
  expect(app.fake.get(`reha_${DAY}`).difficulty).toEqual({ quad_1_1: 'schwer' });

  // Abhaken rückgängig → XP sinkt wieder
  await exRow(page, 'Quad Set mit Biofeedback').locator('.rbox').click();
  await app.quiet();
  expect(app.fake.get(`reha_${DAY}`).items).toEqual({});
  expect(app.fake.get('reha_xp').xp).toBe(15);
  expect(app.errors).toEqual([]);
});

test('Knie-Check eintragen → log/logged in reha_<tag>, +25 XP, Häkchen; bleibt nach Reload', async ({ page }) => {
  const app = await openApp(page);
  await app.tab('reha');
  await chipsAfter(page, 'Quad-Pop').getByText('ja', { exact: true }).click();
  await chipsAfter(page, 'Streckung').getByText('gleich', { exact: true }).click();
  await chipsAfter(page, 'Gangbild').getByText('sauber', { exact: true }).click();
  await chipsAfter(page, 'Schwellung').getByText('1', { exact: true }).click();
  await chipsAfter(page, 'Schmerz').getByText('2', { exact: true }).click();
  await page.locator('#pb-reha textarea.note').fill('Synthetische Notiz');
  await page.locator('#pb-reha textarea.note').blur(); // onchange
  await app.quiet();
  expect(app.fake.get(`reha_${DAY}`).logged).toBe(false);

  await page.getByRole('button', { name: 'Knie-Check eintragen' }).click();
  await app.quiet();
  const day = app.fake.get(`reha_${DAY}`);
  expect(day.logged).toBe(true);
  expect(day.log).toEqual({ quad_pop: 'ja', ext_trend: 'gleich', gait: 'sauber', swelling: 1, pain: 2, note: 'Synthetische Notiz' });
  expect(typeof day.ts).toBe('string');
  const xp = app.fake.get('reha_xp');
  expect(xp.xp).toBe(25);
  expect(xp.badges).toContain('quadpop');
  await expect(page.locator('#pb-reha h3', { hasText: 'Knie-Check' })).toHaveText('Knie-Check · ✓');
  await expect(page.getByRole('button', { name: 'Knie-Check aktualisieren ✓' })).toBeVisible();

  await app.reload({ clearLocal: true });
  await app.tab('reha');
  await expect(page.locator('#pb-reha h3', { hasText: 'Knie-Check' })).toHaveText('Knie-Check · ✓');
  await expect(chipsAfter(page, 'Quad-Pop').getByText('ja', { exact: true })).toHaveClass(/on/);
  await expect(xpLine(page)).toContainText('25 XP');
});

test('Warnzeichen „Wade“ → roter Hinweis; Trends zeigen 14 Tage', async ({ page }) => {
  const app = await openApp(page);
  await app.tab('reha');
  await page.locator('#pb-reha .rchip.flag', { hasText: 'Wade' }).click();
  await app.quiet();
  expect(app.fake.get(`reha_${DAY}`).flags).toEqual({ wade: true });
  await expect(page.locator('#pb-reha .reha-red')).toContainText('ärztlich abklären');
  await expect(page.locator('#reha-trends .rtrend').first().locator('i')).toHaveCount(14);
});

test('XP-Streak: 2 Vortage mit ≥ 60 XP + heute 60 → Streak 3, Badge', async ({ page }) => {
  const days = { [shiftDay(DAY, -2)]: 80, [shiftDay(DAY, -1)]: 60 };
  const app = await openApp(page, { rows: { reha_xp: { xp: 140, streak: 2, lastDay: shiftDay(DAY, -1), badges: [], days } } });
  await app.tab('reha');
  await expect(page.locator('#pb-reha .rstreak')).toHaveText('🔥 0'); // heute noch < 60 XP
  // 3 normale Übungen (30) + Prio (20) + Knie-Check (25) = 75 ≥ 60
  for (const n of ['Waden-/Hamstring-Dehnung', 'Short Arc Quads', 'Heel Slides', 'Quad Set mit Biofeedback']) {
    await exRow(page, n).locator('.rbox').click();
  }
  await page.getByRole('button', { name: 'Knie-Check eintragen' }).click();
  await app.quiet();
  const xp = app.fake.get('reha_xp');
  expect(xp.days[DAY]).toBe(75);
  expect(xp.streak).toBe(3);
  expect(xp.badges).toContain('streak3');
  await expect(page.locator('#pb-reha .rstreak')).toHaveText('🔥 3');
});
