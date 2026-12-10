// I2 · Inhalte als Daten: Die App liest cfg_* (nur lesen), hält den letzten gültigen Stand vor und zeigt Probleme sichtbar an.
import { test, expect } from '@playwright/test';
import { openApp, makeFake, CONTENT, clone, rehaTracks, rehaDay, shiftDay, DAY, at } from '../helpers.mjs';

const card = page => page.locator('#content-card');
const row = (page, name) => page.locator(`#content-card .ct-row[data-name="${name}"]`);
const warn = page => page.locator('#content-warn');

test('Inhalte kommen in einem Request; Settings zeigt Stand je Inhalt; kein Hinweis', async ({ page }) => {
  const app = await openApp(page);
  const reqs = app.gets(/key=in\.\(cfg_settings/);
  expect(reqs).toHaveLength(1);
  expect(decodeURIComponent(reqs[0].query)).toContain('sync_heartbeat');
  await app.tab('settings');
  await expect(card(page)).toBeVisible();
  for (const n of ['settings', 'supplements', 'exercises', 'workouts', 'plan', 'routines', 'reha']) {
    await expect(row(page, n).locator('.ct-meta')).toContainText('r1 · claude');
  }
  await expect(row(page, 'exercises')).toContainText('8 Übungen');
  await expect(row(page, 'reha')).toContainText('Schmerzbremse ab 4/10');
  await expect(warn(page)).toBeHidden();
  expect(await app.ls('cfg_cache_plan')).toEqual(CONTENT.plan);
});

test('Die App schreibt nie cfg_* oder sync_* (Besitzer: Sync-Dienst)', async ({ page }) => {
  const app = await openApp(page);
  for (const t of ['heute', 'morgen', 'abend', 'reha', 'workout', 'tracking', 'gesundheit', 'settings']) await app.tab(t);
  await page.locator('#ct-reload').click();
  await app.quiet();
  expect(app.fake.writtenKeys().filter(k => /^(cfg|sync)_/.test(k))).toEqual([]);
});

test('Ungültiger Inhalt in Supabase → letzter gültiger Stand aus dem Speicher + sichtbarer Hinweis', async ({ page }) => {
  const kaputt = clone(CONTENT.workouts);
  kaputt.workouts[0].bloecke[0].slots[0].ex = 'gibts_nicht';
  kaputt._rev = 2;
  const app = await openApp(page, { rows: { cfg_workouts: kaputt }, local: { cfg_cache_workouts: JSON.stringify(CONTENT.workouts) } });
  await expect(warn(page)).toHaveText('⚠ Inhalte: 1 Hinweis');
  await app.tab('settings');
  await expect(row(page, 'workouts')).toContainText('aus Speicher');
  await expect(row(page, 'workouts')).toContainText('Übung „gibts_nicht“ gibt es nicht');
  await expect(row(page, 'workouts').locator('.ct-meta')).toContainText('r1');
  await expect(page.locator('#ct-problems')).toContainText('Workouts: ungültig in Supabase – letzter gültiger Stand aktiv');
  expect(await app.ls('cfg_cache_workouts')).toEqual(CONTENT.workouts); // Cache nicht mit Ungültigem überschrieben
});

test('Reha-Inhalt fehlt und kein Speicher → Hinweis; Reha-Tab läuft mit dem alten reha_plan weiter', async ({ page }) => {
  const app = await openApp(page, { rows: { cfg_reha: undefined } });
  await expect(warn(page)).toBeVisible();
  await app.tab('reha');
  await expect(page.locator('#pb-reha')).toContainText('Prone Hang');
  await app.tab('settings');
  await expect(row(page, 'reha')).toContainText('fehlt');
  await expect(page.locator('#ct-problems')).toContainText('Reha: fehlt in Supabase');
  expect(app.fake.writtenKeys()).not.toContain('cfg_reha');
});

test('Offline beim Start → gespeicherter Stand, kein Inhalts-Alarm (Sync-Hinweis reicht)', async ({ page }) => {
  const fake = makeFake();
  fake.offline = true;
  const local = Object.fromEntries(Object.entries(CONTENT).map(([n, v]) => [`cfg_cache_${n}`, JSON.stringify(v)]));
  const app = await openApp(page, { fake, local });
  await expect(page.locator('#sync-err-msg')).toBeVisible();
  await expect(warn(page)).toBeHidden();
  await app.tab('settings');
  await expect(row(page, 'plan')).toContainText('aus Speicher');
  await expect(row(page, 'plan')).toContainText('lower_t → upper_t');
});

// ── Schmerzbremse aus cfg_reha ───────────────────────────────────────────────────────
async function startMitSchmerz(page, pain, bremse) {
  const rows = { reha_tracks: rehaTracks({ level: 3, sessions: 5 }) };
  const log = { quad_pop: 'ja', ext_trend: 'gleich', gait: 'sauber', swelling: 0, pain };
  for (let i = 1; i <= 3; i++) rows[`reha_${shiftDay(DAY, -i)}`] = rehaDay({ log });
  if (bremse != null) rows.cfg_reha = { ...clone(CONTENT.reha), schmerzBremse: bremse };
  const app = await openApp(page, { rows });
  const hist = app.fake.get('reha_tracks').history || [];
  return hist.filter(h => h.reason === 'demotion').length;
}
test('Schmerzbremse: 3 Tage Schmerz 4/10 → Rückstufung (Regel ≤ 3)', async ({ page }) => {
  expect(await startMitSchmerz(page, 4)).toBeGreaterThan(0);
});
test('Schmerzbremse: 3 Tage Schmerz 3/10 → keine Rückstufung', async ({ page }) => {
  expect(await startMitSchmerz(page, 3)).toBe(0);
});
test('Schmerzbremse lässt sich nicht lockern: cfg_reha auf 5 → ungültig, Schmerz 4 bremst trotzdem', async ({ page }) => {
  expect(await startMitSchmerz(page, 4, 5)).toBeGreaterThan(0);
  await expect(warn(page)).toContainText('⚠ Inhalte');
});

// ── Laptop-Sync und Hinweise des Dienstes ────────────────────────────────────────────
test('Laptop-Sync: frisch → „zuletzt vor 2 Min“; 3 Tage alt → Warnung', async ({ page }) => {
  const app = await openApp(page, { rows: { sync_heartbeat: { at: new Date(at(DAY, '09:58').getTime()).toISOString(), dienst: 'app-sync v1', fehler: [] } } });
  await app.tab('settings');
  await expect(page.locator('#laptop-sync')).toHaveText('Laptop-Sync: zuletzt vor 2 Min');
  await expect(page.locator('#laptop-sync')).not.toHaveClass(/ct-warn/);

  app.fake.set('sync_heartbeat', { at: at(shiftDay(DAY, -3), '10:00').toISOString(), dienst: 'app-sync v1', fehler: [] });
  await page.locator('#ct-reload').click();
  await expect(page.locator('#laptop-sync')).toHaveText('Laptop-Sync: zuletzt vor 3 Tagen');
  await expect(page.locator('#laptop-sync')).toHaveClass(/ct-warn/);
});

test('Laptop-Sync ohne Heartbeat → Warnung „noch kein Lebenszeichen“', async ({ page }) => {
  const app = await openApp(page);
  await app.tab('settings');
  await expect(page.locator('#laptop-sync')).toHaveText('Laptop-Sync: noch kein Lebenszeichen');
  await expect(page.locator('#laptop-sync')).toHaveClass(/ct-warn/);
});

test('sync_notice vom Dienst (ungültige Datei am Laptop) → Hinweis in App und Settings', async ({ page }) => {
  const notice = { at: at(DAY, '09:00').toISOString(), eintraege: [{ name: 'workouts', art: 'ungueltig', text: 'Datei ungültig – nicht hochgeladen', at: at(DAY, '09:00').toISOString() }] };
  const app = await openApp(page, { rows: { sync_notice: notice } });
  await expect(warn(page)).toHaveText('⚠ Inhalte: 1 Hinweis');
  await warn(page).click();
  await expect(page.locator('#ct-problems')).toContainText('Laptop: Workouts – Datei ungültig – nicht hochgeladen');
});

test('Claude ändert Inhalte bei offener App → beim Zurückkehren (nach ≥ 30 s) neuer Stand', async ({ page }) => {
  const app = await openApp(page);
  await app.tab('settings');
  await expect(row(page, 'reha').locator('.ct-meta')).toContainText('r1');
  app.fake.set('cfg_reha', { ...clone(CONTENT.reha), _rev: 2, schmerzBremse: 3 });

  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); // zu früh: gedrosselt
  await app.quiet();
  await expect(row(page, 'reha').locator('.ct-meta')).toContainText('r1');

  await page.clock.runFor(31_000);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await app.quiet();
  await expect(row(page, 'reha').locator('.ct-meta')).toContainText('r2');
  await expect(row(page, 'reha')).toContainText('Schmerzbremse ab 3/10');
  expect(await page.evaluate(() => rehaBremse())).toBe(3);
});
