// I4 Workout-Linie: Warm-up-Knoten, Übungen als Knoten, Sätze, Tausch/Einfügen/Weglassen nur heute, Rekord, Abschluss.
import { test, expect } from '@playwright/test';
import { openApp, nd, DAY, CONTENT, clone } from '../helpers.mjs';

const WKT = `wkt_${DAY}`;
const ex = (page, i) => page.locator(`#ln-workout .zr.ex:has(> .zr-k[data-i="${i}"])`);
const wuRow = page => page.locator('#ln-workout .zr[data-z="wu"]');
const W = page => page.locator('#ln-workout');

/** Warm-up per Kreis erledigen → erste Übung ist dran */
async function start(app, page) {
  await app.go('workout');
  await wuRow(page).locator('> [data-act="wo-warm-all"]').click();
  await app.settle();
}
async function logSets(app, page, i, n) {
  for (let k = 0; k < n; k++) { await ex(page, i).locator('.main-act').click(); await app.quiet(); }
  await app.settle();
}

test('Heute → Workout: Linie mit Warm-up zuerst, aktive Übung offen; nichts gespeichert, bevor etwas eingetragen ist (B7)', async ({ page }) => {
  const app = await openApp(page, { time: '10:00' });
  await app.go('heute');
  await page.locator('#ln-heute [data-act="blk"][data-id="tag"]').click(); // Tag-Abschnitt ist um 10 Uhr eingeklappt
  await nd(page, 'training').locator('.nd-t').click();
  await expect(page.locator('#s-workout')).toHaveClass(/on/);
  await expect(W(page).locator('h1')).toHaveText('Test Lower');
  await expect(W(page).locator('.zr').first()).toHaveAttribute('data-z', 'wu');
  await expect(wuRow(page)).toContainText('Warm-up');
  await expect(W(page).locator('.zr.ex')).toHaveCount(3);
  await expect(wuRow(page)).toHaveClass(/now/);
  await expect(W(page).locator('.zr.now')).toHaveCount(1);
  await expect(ex(page, 0).locator('.stepper')).toHaveCount(0);
  await app.settle();
  expect(app.val(WKT)).toBeUndefined();
  await wuRow(page).locator('> [data-act="wo-warm-all"]').click();
  await expect(ex(page, 0)).toHaveClass(/now/);
  await expect(ex(page, 0).locator('.stepper')).toHaveCount(2);
  await expect(ex(page, 0).locator('.stepper b').first()).toHaveText('40');
  expect(app.errors).toEqual([]);
});

test('Sätze eintragen → wkt_<tag> mit _rev; Ziel erreicht → nächste Übung aktiv; Reload ohne lokale Kopie behält alles', async ({ page }) => {
  const app = await openApp(page, { time: '10:00' });
  await start(app, page);
  await ex(page, 0).locator('[data-act="wo-val"][data-f="kg"][data-d="1"]').click();
  await expect(ex(page, 0).locator('.stepper b').first()).toHaveText('42,5');
  await logSets(app, page, 0, 1);
  let v = app.val(WKT);
  expect(v._rev).toBeGreaterThanOrEqual(1);
  expect(v.workout).toBe('lower_t');
  expect(v.uebungen[0].saetze).toHaveLength(1);
  expect(v.uebungen[0].saetze[0]).toMatchObject({ kg: 42.5, reps: 8 });
  await ex(page, 0).locator('[data-act="wo-rir"][data-r="2"]').click();
  await app.settle();
  expect(app.val(WKT).uebungen[0].saetze[0].rir).toBe('2');
  await logSets(app, page, 0, 3);
  await expect(ex(page, 0)).toHaveClass(/ done/);
  await expect(ex(page, 1)).toHaveClass(/now/);
  await app.reload({ clearLocal: true });
  await app.go('workout');
  await expect(ex(page, 0)).toHaveClass(/ done/);
  await expect(ex(page, 0).locator('> .zr-b > .zr-d')).toContainText('4 × 6–8');
  await expect(ex(page, 1)).toHaveClass(/now/);
  expect(app.errors).toEqual([]);
});

test('Nur heute: tauschen (Alternative oben), einfügen, weglassen, ± Satz, Reihenfolge – der Plan cfg_workouts bleibt gleich', async ({ page }) => {
  const app = await openApp(page, { time: '10:00' });
  const planVorher = JSON.stringify(app.val('cfg_workouts'));
  await start(app, page);
  await ex(page, 0).locator('[data-act="wo-mehr"]').click();
  await ex(page, 0).locator('[data-act="wo-swap-open"]').click(); // ändern … → tauschen
  await expect(ex(page, 0).locator('[data-act="wo-swap"]').first()).toContainText('Test-Kniebeuge zu Hause');
  await ex(page, 0).locator('[data-act="wo-swap"][data-ex="squat_home"]').click();
  await app.settle();
  expect(app.val(WKT).uebungen[0]).toMatchObject({ ex: 'squat_home', getauscht: 'squat_a' });
  await expect(ex(page, 0).locator('> .zr-b > .zr-d')).toContainText('statt Test-Kniebeuge');

  await ex(page, 0).locator('[data-act="wo-plus"]').click(); await app.quiet();
  await ex(page, 0).locator('[data-act="wo-minus"]').click(); await app.quiet();
  await ex(page, 0).locator('[data-act="wo-minus"]').click(); await app.settle();
  expect(app.val(WKT).uebungen[0].zielSaetze).toBe(3);

  await ex(page, 0).locator('[data-act="wo-ins-open"]').click(); // „ändern …“ ist vom Tauschen noch offen
  await ex(page, 0).locator('[data-act="wo-ins"][data-ex="pull_a"]').click();
  await app.settle();
  expect(app.val(WKT).uebungen.map(u => u.ex)).toEqual(['squat_home', 'pull_a', 'hinge_a', 'iso_a']);
  expect(app.val(WKT).uebungen[1].eingefuegt).toBe(true);

  await ex(page, 2).locator('> .zr-b > .zr-t').click(); // öffnen
  await ex(page, 2).locator('[data-act="wo-mehr"]').click();
  await ex(page, 2).locator('[data-act="wo-del"]').click();
  await app.settle();
  expect(app.val(WKT).uebungen.map(u => u.ex)).toEqual(['squat_home', 'pull_a', 'iso_a']);
  expect(app.val(WKT).entfernt).toEqual(['s2']);

  await ex(page, 2).locator('> .zr-b > .zr-t').click();
  await ex(page, 2).locator('[data-act="wo-mehr"]').click();
  await ex(page, 2).locator('[data-act="wo-move"][data-d="-1"]').click();
  await app.settle();
  expect(app.val(WKT).uebungen.map(u => u.ex)).toEqual(['squat_home', 'iso_a', 'pull_a']);
  expect(JSON.stringify(app.val('cfg_workouts'))).toBe(planVorher);
  expect(app.errors).toEqual([]);
});

test('B21: Rekord erscheint beim Satz über dem bisherigen Bestwert (nicht bei Gleichstand)', async ({ page }) => {
  const app = await openApp(page, { time: '10:00', rows: { wo_state: { _rev: 3, ziele: {}, records: { squat_a: { kg: 40, reps: 8, tag: '2026-12-01' } }, verlauf: {} } } });
  await start(app, page);
  await logSets(app, page, 0, 1); // 40 × 8 = gleich
  await expect(ex(page, 0).locator('.pr')).toHaveCount(0);
  await ex(page, 0).locator('[data-act="wo-val"][data-f="kg"][data-d="1"]').click();
  await logSets(app, page, 0, 1); // 42,5 × 8
  await expect(ex(page, 0).locator('.set-l .pr')).toHaveCount(1);
  expect(app.val(WKT).uebungen[0].saetze[1].pr).toBe(true);
  expect(app.errors).toEqual([]);
});

test('Abschließen: Rückfrage an der Linie, dann fertig; Ziele für nächstes Mal in wo_state; Heute zeigt das Workout erledigt', async ({ page }) => {
  const app = await openApp(page, { time: '10:00', rows: { wo_records: { 'Alte Test-Kniebeuge': { kg: 30, reps: 5, date: '2026-08-20' } } } });
  await start(app, page);
  await logSets(app, page, 0, 4); // 4 × 40 × 8 = oben im Bereich → +2,5 kg
  await W(page).locator('.zr.fin [data-act="wo-finish"]').first().click();
  await expect(W(page).locator('[data-act="wo-finish-ja"]')).toBeVisible();
  await W(page).locator('[data-act="wo-finish-ja"]').click();
  await app.settle();
  const v = app.val(WKT);
  expect(v.fertig).toBe(true);
  const st = app.val('wo_state');
  expect(st.ziele.squat_a.kg).toBe(42.5);
  expect(st.records.squat_a).toMatchObject({ kg: 40, reps: 8 });
  expect(st._migriert).toBe('v4-1');
  expect(app.val('wo_records')).toEqual({ 'Alte Test-Kniebeuge': { kg: 30, reps: 5, date: '2026-08-20' } }); // alt bleibt unverändert
  await expect(W(page).locator('.zr.fin')).toContainText('Abgeschlossen');
  await expect(W(page).locator('[data-act="wo-log"]')).toHaveCount(0);
  await app.go('heute');
  await page.locator('#ln-heute [data-act="blk"][data-id="tag"]').click(); // Tag-Abschnitt ist um 10 Uhr eingeklappt
  await expect(nd(page, 'training')).toHaveClass(/is-done/);
  expect(app.errors).toEqual([]);
});

test('Warm-up: Schritte einzeln abhaken, Kreis = alle; Notiz zur Übung wird gespeichert', async ({ page }) => {
  const app = await openApp(page, { time: '10:00' });
  await app.go('workout');
  const wu = wuRow(page);
  const steps = wu.locator('.zr-k[data-act="wo-step"]');
  const n = await steps.count();
  expect(n).toBeGreaterThan(0);
  await steps.first().click(); // Zeit-Schritt: Timer läuft ab, dann abgehakt
  await page.clock.runFor(61_000);
  await app.settle();
  expect(Object.values(app.val(WKT).warmup.done).filter(Boolean)).toHaveLength(1);
  await wu.locator('> [data-act="wo-warm-all"]').click();
  await app.settle();
  expect(Object.values(app.val(WKT).warmup.done).filter(Boolean)).toHaveLength(n);
  await expect(wu).toHaveClass(/ done/);
  await ex(page, 0).locator('[data-act="wo-mehr"]').click();
  await ex(page, 0).locator('textarea[data-in="wo-note"]').fill('Knie ruhig');
  await app.settle(1500);
  expect(app.val(WKT).uebungen[0].notiz).toBe('Knie ruhig');
  expect(app.errors).toEqual([]);
  void CONTENT;
});

test('Langes Drücken auf eine Übung trägt sofort einen Satz ein', async ({ page }) => {
  const app = await openApp(page, { time: '10:00' });
  await start(app, page);
  const b = await ex(page, 1).locator('> .zr-b > .zr-t').boundingBox();
  await page.mouse.move(b.x + 20, b.y + 10);
  await page.mouse.down();
  await page.clock.runFor(600);
  await page.mouse.up();
  await app.settle();
  expect(app.val(WKT).uebungen[1].saetze).toHaveLength(1);
  expect(app.errors).toEqual([]);
});

test('Review I4: nächster Satz-Punkt trägt ein; Übungszahl auf Heute und im Workout gleich (Warm-up-Block zählt nicht)', async ({ page }) => {
  const plan = { ...clone(CONTENT.plan), reihenfolge: ['upper_t', 'lower_t'] };
  const app = await openApp(page, { time: '10:00', rows: { cfg_plan: plan } });
  await app.go('heute');
  await page.locator('#ln-heute [data-act="blk"][data-id="tag"]').click(); // Tag-Abschnitt ist um 10 Uhr eingeklappt
  await expect(nd(page, 'training').locator('.nd-s').first()).toContainText('2 Übungen');
  await app.go('workout');
  await expect(W(page).locator('.h-sub')).toContainText('2 übungen');
  await start(app, page);
  await ex(page, 0).locator('.dot.next').click();
  await app.settle();
  expect(app.val(WKT).uebungen[0].saetze).toHaveLength(1);
  await expect(ex(page, 0).locator('.dot.on')).toHaveCount(1);
  expect(app.errors).toEqual([]);
});

test('Zeit-Übung: Knoten startet den Timer, er zählt runter und trägt danach den Satz ein', async ({ page }) => {
  const app = await openApp(page, { time: '10:00' });
  await start(app, page);
  await ex(page, 2).locator('> .zr-k').click();
  const t = ex(page, 2).locator('[data-zt]').first();
  await expect(t).toHaveText('0:45');
  await page.clock.runFor(20_000);
  await expect(t).toHaveText('0:25');
  await page.clock.runFor(26_000);
  await app.settle();
  expect(app.val(WKT).uebungen[2].saetze[0]).toMatchObject({ reps: 45 });
  await expect(ex(page, 2).locator('.dot.on')).toHaveCount(1);
  expect(app.errors).toEqual([]);
});
