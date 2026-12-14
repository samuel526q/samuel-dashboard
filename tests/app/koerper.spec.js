// I5 Körper: Gesundheit (health_data, Puls), Reha (Tracks abhaken, XP, Sessions, Trends), Supplements, Warm-ups.
import { test, expect } from '@playwright/test';
import { openApp, DAY, shiftDay, rehaDay } from '../helpers.mjs';

const HEALTH = {
  health_data: [{ date: DAY, hrv_ms: 55, rhr_bpm: 58, sleep_minutes: 450, sleep_deep_minutes: 60, sleep_rem_minutes: 90, sleep_light_minutes: 300, steps: 8000 }],
  heart_rate_timeline: [{ date: DAY, hour: 8, avg_bpm: 62 }, { date: DAY, hour: 9, avg_bpm: 70 }, { date: DAY, hour: 10, avg_bpm: 66 }],
};
const K = page => page.locator('#ln-koerper');

const auf = async (page, id) => { await K(page).locator(`[data-act="sek"][data-id="${id}"]`).click(); };
const zr = (page, key) => K(page).locator(`.zr[data-z="${key}"]`);

test('Gesundheit: Belastungs-Siegel mit Score, Messwerte als Strahlen, Puls-Linie (ohne Chart.js)', async ({ page }) => {
  const app = await openApp(page, { tables: HEALTH });
  await app.go('koerper');
  await app.settle();
  await expect(K(page).locator('.siegel .sg-n')).toHaveText(/^\d+$/);
  await expect(K(page).locator('.siegel')).toContainText('7 h 30');
  await expect(K(page).locator('.siegel')).toContainText('55 ms');
  await expect(K(page).locator('.siegel')).toContainText('8.000');
  await expect(K(page).locator('.sg-hr path')).toHaveCount(8); // Grundlinie, 5 Uhrzeit-Striche, Jetzt, Linie
  await expect(K(page).locator('.sg-uhr span')).toHaveCount(5);
  await expect(K(page).locator('.sg-mm')).toContainText('max 70');
  await expect(K(page).locator('.sek[data-sek="gesundheit"]')).toHaveClass(/open/);
  await expect(K(page).locator('.sek[data-sek="reha"] .sek-s')).toContainText('woche');
  expect(app.errors).toEqual([]);
});

test('B22: alte Gesundheitswerte werden als alt markiert statt als „heute“', async ({ page }) => {
  const alt = shiftDay(DAY, -3);
  const app = await openApp(page, { tables: { health_data: [{ ...HEALTH.health_data[0], date: alt }], heart_rate_timeline: [] } });
  await app.go('koerper');
  await app.settle();
  await expect(K(page).locator('.sg-hint')).toContainText('letzte werte vom');
  await expect(K(page).locator('.sg-pl')).not.toContainText('heute');
  expect(app.errors).toEqual([]);
});

test('Reha: Übung abhaken → reha_<tag>, Session für den Track (einmal pro Tag), XP; nochmal = zurück', async ({ page }) => {
  const app = await openApp(page);
  await app.go('koerper');
  await auf(page, 'reha');
  const ex = zr(page, 'rh|quad_1_1');
  await ex.locator('> .zr-k').click();
  await app.settle();
  expect(app.val(`reha_${DAY}`).items.quad_1_1).toBe(true);
  expect(app.val('reha_tracks').tracks.quad).toMatchObject({ sessions: 1, lastDay: DAY });
  expect(app.val('reha_xp').days[DAY]).toBeGreaterThan(0);
  await zr(page, 'rh|quad_1_2').locator('> .zr-k').click();
  await app.settle();
  expect(app.val('reha_tracks').tracks.quad.sessions).toBe(1);
  await ex.locator('> .zr-k').click();
  await app.settle();
  expect(app.val(`reha_${DAY}`).items.quad_1_1).toBeUndefined();
  await expect(ex).not.toHaveClass(/\bdone\b/);
  expect(app.errors).toEqual([]);
});

test('Reha: Zähler über ± in der aufgeklappten Zeile, Schwierigkeit wählbar', async ({ page }) => {
  const app = await openApp(page);
  await app.go('koerper');
  await auf(page, 'reha');
  const ex = zr(page, 'rh|ext_1_3');
  await ex.locator('> .zr-b > .zr-t').click();
  await ex.locator('[data-act="rh-count"][data-d="1"]').click();
  await ex.locator('[data-act="rh-count"][data-d="1"]').click();
  await ex.locator('[data-act="rh-diff"][data-v="schwer"]').click();
  await app.settle();
  const d = app.val(`reha_${DAY}`);
  expect(d.counters.ext_1_3).toBe(2);
  expect(d.difficulty.ext_1_3).toBe('schwer');
  await expect(ex).toHaveClass(/\bdone\b/);
  expect(app.errors).toEqual([]);
});

test('Trends 14 Tage: Einträge der Vortage erscheinen; Warnung bei 10 Tagen ohne bessere Streckung', async ({ page }) => {
  const rows = {};
  for (let i = 1; i <= 11; i++) rows[`reha_${shiftDay(DAY, -i)}`] = rehaDay({ log: { quad_pop: 'ja', ext_trend: 'gleich', pain: 2 } });
  const app = await openApp(page, { rows });
  await app.go('koerper');
  await app.settle();
  await auf(page, 'reha');
  await expect(K(page).locator('.tr').first().locator('.tr-hoch')).toHaveCount(11);
  await expect(K(page).locator('.trends .warn-l')).toContainText('Cyclops');
  expect(app.errors).toEqual([]);
});

test('Supplements-Übersicht zeigt heute Genommenes; Warm-up-Bibliothek: aufklappen, Schritt + alle, im log_<tag>', async ({ page }) => {
  const app = await openApp(page, { time: '08:00', rows: { [`log_${DAY}`]: { _rev: 1, items: { einnahme_morgen: { done: false, dosen: { pulver_a: '07:10' } } } } } });
  await app.go('koerper');
  await auf(page, 'rest');
  await expect(K(page).locator('.supp-r').filter({ hasText: 'Testpulver A' })).toHaveAttribute('data-genommen', '1');
  await expect(K(page).locator('.supp-r').filter({ hasText: 'Testmittel M' })).toHaveAttribute('data-genommen', '0');
  await expect(K(page).locator('.pause-l')).toContainText('Testkapsel B');
  const wu = zr(page, 'rt|lower_gym');
  await expect(wu).toContainText('entwurf');
  await wu.locator('> .zr-b > .zr-t').click();
  await wu.locator('.zr-p [data-act="wu-step"]').first().click();
  await app.settle();
  expect(Object.keys(app.val(`log_${DAY}`).warmups.lower_gym.done)).toHaveLength(1);
  await wu.locator('> [data-act="wu-all"]').click();
  await app.settle();
  await expect(wu).toHaveClass(/\bdone\b/);
  expect(app.val(`log_${DAY}`).items.einnahme_morgen.dosen.pulver_a).toBe('07:10'); // Log-Rest bleibt unberührt
  expect(app.errors).toEqual([]);
});

test('Einstellungen → Reha: Physio-Freigabe setzen, Level manuell runter (mit Rückfrage), Verlauf', async ({ page }) => {
  const app = await openApp(page, { rows: { reha_tracks: { _v: 1, tracks: { extension: { level: 2, sessions: 4 }, quad: { level: 1, sessions: 0 }, feet: { level: 1 }, flexion: { level: 1 }, hip: { level: 1 }, gait: { level: 1 } }, gates: { physio: false, arzt: false }, history: [] } } });
  await app.go('settings');
  const s = page.locator('#ln-settings');
  await s.locator('[data-act="sek"][data-id="reha"]').click();
  await s.locator('.zr-k[data-act="rh-gate"][data-g="physio"]').click();
  await s.locator('[data-act="rh-gate-ja"][data-g="physio"]').click();
  await app.settle();
  expect(app.val('reha_tracks').gates.physio).toBe(true);
  await s.locator('[data-act="rh-demote"][data-t="extension"]').click();
  await s.locator('[data-act="rh-demote-ja"][data-t="extension"]').click();
  await app.settle();
  const tr = app.val('reha_tracks');
  expect(tr.tracks.extension).toMatchObject({ level: 1, sessions: 0, demotedAt: DAY });
  expect(tr.history.at(-1)).toMatchObject({ track: 'extension', from: 2, to: 1, reason: 'manuell' });
  await expect(s).toContainText('2 → 1');
  expect(app.errors).toEqual([]);
});

test('Review I5: Titel zum Aufklappen sind 44 px hoch; Freigabe erst nach Rückfrage; Warm-up-Schritte als Linie', async ({ page }) => {
  const app = await openApp(page, { tables: HEALTH });
  await app.go('koerper');
  await app.settle();
  await auf(page, 'rest');
  const titel = K(page).locator('button.zr-t');
  expect(await titel.count()).toBeGreaterThan(1);
  for (const b of (await titel.all()).slice(0, 6)) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await K(page).locator('.zr-t[data-act="wu-open"]').first().click();
  await expect(K(page).locator('.zr-p .zr').first()).toBeVisible();

  await app.go('settings');
  const s = page.locator('#ln-settings');
  await s.locator('[data-act="sek"][data-id="reha"]').click();
  await expect(s).toContainText('noch keine level-wechsel');
  await s.locator('.zr-k[data-act="rh-gate"][data-g="arzt"]').click();
  await app.settle();
  expect(app.val('reha_tracks')?.gates?.arzt ?? false).toBe(false); // Rückfrage, noch nichts gespeichert
  await s.locator('[data-act="rh-gate-nein"]').click();
  await expect(s.locator('.zr-k[data-act="rh-gate"][data-g="arzt"]')).toHaveAttribute('aria-pressed', 'false');
  expect(app.errors).toEqual([]);
});
