// I5 Körper: Gesundheit (health_data, Puls), Reha (Tracks abhaken, XP, Sessions, Trends), Supplements, Warm-ups.
import { test, expect } from '@playwright/test';
import { openApp, DAY, shiftDay, rehaDay } from '../helpers.mjs';

const HEALTH = {
  health_data: [{ date: DAY, hrv_ms: 55, rhr_bpm: 58, sleep_minutes: 450, sleep_deep_minutes: 60, sleep_rem_minutes: 90, sleep_light_minutes: 300, steps: 8000 }],
  heart_rate_timeline: [{ date: DAY, hour: 8, avg_bpm: 62 }, { date: DAY, hour: 9, avg_bpm: 70 }, { date: DAY, hour: 10, avg_bpm: 66 }],
};
const K = page => page.locator('#ln-koerper');

test('Gesundheit: Bereitschaft, Werte, Schlafphasen, Puls-Kurve (ohne Chart.js)', async ({ page }) => {
  const app = await openApp(page, { tables: HEALTH });
  await app.go('koerper');
  await app.settle();
  await expect(K(page).locator('.ready b')).toHaveText(/^\d+$/);
  await expect(K(page).locator('.vals').first()).toContainText('7 h 30 min');
  await expect(K(page).locator('.vals').first()).toContainText('55 ms');
  await expect(K(page).locator('.vals').first()).toContainText('8.000');
  await expect(K(page).locator('.phasen-l')).toContainText('Tief 60 min');
  await expect(K(page).locator('svg.hr polyline')).toHaveCount(1);
  await expect(K(page).locator('.vals.three')).toContainText('70');
  await expect(K(page).locator('.mark').first()).toContainText('Stand heute');
  expect(app.errors).toEqual([]);
});

test('B22: alte Gesundheitswerte werden als alt markiert statt als „heute“', async ({ page }) => {
  const alt = shiftDay(DAY, -3);
  const app = await openApp(page, { tables: { health_data: [{ ...HEALTH.health_data[0], date: alt }], heart_rate_timeline: [] } });
  await app.go('koerper');
  await app.settle();
  await expect(K(page).locator('.ko-ready')).toContainText('Letzte Werte vom');
  await expect(K(page).locator('.mark').first()).not.toContainText('Stand heute');
  expect(app.errors).toEqual([]);
});

test('Reha: Übung abhaken → reha_<tag>, Session für den Track (einmal pro Tag), XP; nochmal = zurück', async ({ page }) => {
  const app = await openApp(page);
  await app.go('koerper');
  const ex = K(page).locator('.nd[data-id="quad_1_1"]');
  await ex.locator('.knot').click();
  await app.settle();
  expect(app.val(`reha_${DAY}`).items.quad_1_1).toBe(true);
  expect(app.val('reha_tracks').tracks.quad).toMatchObject({ sessions: 1, lastDay: DAY });
  expect(app.val('reha_xp').days[DAY]).toBeGreaterThan(0);
  await K(page).locator('.nd[data-id="quad_1_2"] .knot').click();
  await app.settle();
  expect(app.val('reha_tracks').tracks.quad.sessions).toBe(1);
  await ex.locator('.knot').click();
  await app.settle();
  expect(app.val(`reha_${DAY}`).items.quad_1_1).toBeUndefined();
  await expect(ex).not.toHaveClass(/is-done/);
  expect(app.errors).toEqual([]);
});

test('Reha: Zähler über ± im aufgeklappten Knoten, Schwierigkeit wählbar', async ({ page }) => {
  const app = await openApp(page);
  await app.go('koerper');
  const ex = K(page).locator('.nd[data-id="ext_1_3"]');
  await ex.locator('.nd-t').click();
  await ex.locator('[data-act="rh-count"][data-d="1"]').click();
  await ex.locator('[data-act="rh-count"][data-d="1"]').click();
  await ex.locator('[data-act="rh-diff"][data-v="schwer"]').click();
  await app.settle();
  const d = app.val(`reha_${DAY}`);
  expect(d.counters.ext_1_3).toBe(2);
  expect(d.difficulty.ext_1_3).toBe('schwer');
  await expect(ex).toHaveClass(/is-done/);
  expect(app.errors).toEqual([]);
});

test('Trends 14 Tage: Einträge der Vortage erscheinen; Warnung bei 10 Tagen ohne bessere Streckung', async ({ page }) => {
  const rows = {};
  for (let i = 1; i <= 11; i++) rows[`reha_${shiftDay(DAY, -i)}`] = rehaDay({ log: { quad_pop: 'ja', ext_trend: 'gleich', pain: 2 } });
  const app = await openApp(page, { rows });
  await app.go('koerper');
  await app.settle();
  await expect(K(page).locator('.tr').first().locator('.tr-hoch')).toHaveCount(11);
  await expect(K(page).locator('.trends .warn-l')).toContainText('Cyclops');
  expect(app.errors).toEqual([]);
});

test('Supplements-Übersicht zeigt heute Genommenes; Warm-up-Bibliothek: aufklappen, Schritt + alle, im log_<tag>', async ({ page }) => {
  const app = await openApp(page, { time: '08:00', rows: { [`log_${DAY}`]: { _rev: 1, items: { einnahme_morgen: { done: false, dosen: { pulver_a: '07:10' } } } } } });
  await app.go('koerper');
  await expect(K(page).locator('.supp-r').filter({ hasText: 'Testpulver A' })).toHaveAttribute('data-genommen', '1');
  await expect(K(page).locator('.supp-r').filter({ hasText: 'Testmittel M' })).toHaveAttribute('data-genommen', '0');
  await expect(K(page).locator('.pause-l')).toContainText('Testkapsel B');
  const wu = K(page).locator('.nd[data-id="wu-lower_gym"]');
  await expect(wu).toContainText('Entwurf');
  await wu.locator('.nd-t').click();
  await wu.locator('[data-act="wu-step"]').first().click();
  await app.settle();
  expect(Object.keys(app.val(`log_${DAY}`).warmups.lower_gym.done)).toHaveLength(1);
  await wu.locator('[data-act="wu-all"]').click();
  await app.settle();
  await expect(wu).toHaveClass(/is-done/);
  expect(app.val(`log_${DAY}`).items.einnahme_morgen.dosen.pulver_a).toBe('07:10'); // Log-Rest bleibt unberührt
  expect(app.errors).toEqual([]);
});

test('Einstellungen → Reha: Physio-Freigabe setzen, Level manuell runter (mit Rückfrage), Verlauf', async ({ page }) => {
  const app = await openApp(page, { rows: { reha_tracks: { _v: 1, tracks: { extension: { level: 2, sessions: 4 }, quad: { level: 1, sessions: 0 }, feet: { level: 1 }, flexion: { level: 1 }, hip: { level: 1 }, gait: { level: 1 } }, gates: { physio: false, arzt: false }, history: [] } } });
  await app.go('settings');
  const s = page.locator('#ln-settings');
  await s.locator('[data-act="rh-gate"][data-g="physio"]').click();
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
  const titel = K(page).locator('button.nd-t');
  expect(await titel.count()).toBeGreaterThan(5);
  for (const b of (await titel.all()).slice(0, 6)) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await K(page).locator('[data-act="wu-open"]').first().click();
  await expect(K(page).locator('.steps > .wo-step').first()).toBeVisible();

  await app.go('settings');
  const s = page.locator('#ln-settings');
  await expect(s).toContainText('Noch keine Level-Wechsel');
  await s.locator('[data-act="rh-gate"][data-g="arzt"]').click();
  await app.settle();
  expect(app.val('reha_tracks')?.gates?.arzt ?? false).toBe(false); // Rückfrage, noch nichts gespeichert
  await s.locator('[data-act="rh-gate-nein"]').click();
  await expect(s.locator('[data-act="rh-gate"][data-g="arzt"]')).toContainText('tippen = erteilen');
  expect(app.errors).toEqual([]);
});
