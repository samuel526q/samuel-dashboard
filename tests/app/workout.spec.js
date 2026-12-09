// Charakterisierung Workout-Tab: Session, Satz-Sheet, Rekorde, Abschließen (+ Progression), Mobility, Consistency.
import { test, expect } from '@playwright/test';
import { openApp, logSet, countSets, DAY, WO_PLAN, shiftDay } from '../helpers.mjs';

test('Workout-Tab legt die heutige Session aus dem Plan an (Split aus wo_current)', async ({ page }) => {
  const app = await openApp(page);
  await app.tab('workout');
  const s = app.fake.get(`wo_session_${DAY}`);
  expect(s.split).toBe('Lower');
  expect(s.exercises.map(e => e.planId)).toEqual(WO_PLAN.Lower.map(e => e.id));
  expect(s.exercises[0]).toMatchObject({ name: 'Heels-elevated Goblet Squat', targetKg: 16, targetSets: 4, targetReps: '6–8', setCount: 4, sets: [] });
  await expect(page.locator('#pb-workout .ex-card')).toHaveCount(WO_PLAN.Lower.length);
  await expect(page.locator('#wo-rotation-sub')).toContainText('Lower');
});

test('Satz über das Satz-Sheet loggen (kg/Reps/RIR) → wo_session_<tag>, Kachel, wo_records', async ({ page }) => {
  const app = await openApp(page);
  await app.tab('workout');
  await page.locator('#pb-workout .ex-card').first().locator('.set-tile').first().click();
  await expect(page.locator('#sm-title')).toHaveText('Heels-elevated Goblet Squat · Satz 1');
  await expect(page.locator('#sm-weight')).toContainText('16');
  await expect(page.locator('#sm-reps')).toHaveText('6'); // untere Grenze von „6–8“
  await page.locator('#set-modal').getByRole('button', { name: 'Abbrechen' }).click();

  await logSet(page, { ex: 0, set: 0, plus: 1, reps: 8, rir: 2 });
  await app.quiet();
  const s = app.fake.get(`wo_session_${DAY}`);
  expect(s.exercises[0].sets).toEqual([{ kg: 18.5, reps: 8, bw: false, rir: '2' }]);
  expect(app.fake.get('wo_records')).toEqual({ 'Heels-elevated Goblet Squat': { kg: 18.5, reps: 8, date: DAY } });

  const tile = page.locator('#pb-workout .ex-card').first().locator('.set-tile').first();
  await expect(tile).toHaveClass(/logged/);
  await expect(tile).toContainText('18.5');
  await expect(tile).toContainText('×8 · RIR2');
  await expect(page.locator('#pb-workout .ex-card').first().locator('.ex-ring')).toContainText('1/4');

  // Satz 2 übernimmt das Gewicht von Satz 1; Bodyweight-Übung loggt BW
  await logSet(page, { ex: 0, set: 1, reps: 'F' });
  await logSet(page, { ex: 3, set: 0, reps: 10 }); // Step-Down rechts (bw)
  await app.quiet();
  const s2 = app.fake.get(`wo_session_${DAY}`);
  expect(s2.exercises[0].sets[1]).toEqual({ kg: 18.5, reps: 'F', bw: false, rir: null });
  expect(s2.exercises[3].sets[0]).toEqual({ kg: 0, reps: 10, bw: true, rir: null });

  // Satz löschen über das Sheet
  await page.locator('#pb-workout .ex-card').first().locator('.set-tile').nth(1).click();
  await page.locator('#sm-del').click();
  await app.quiet();
  expect(app.fake.get(`wo_session_${DAY}`).exercises[0].sets).toEqual([{ kg: 18.5, reps: 8, bw: false, rir: '2' }, null]);
  expect(app.errors).toEqual([]);
});

test('Satz hinzufügen (+), Session-Notiz und Übungs-Notiz werden gespeichert', async ({ page }) => {
  const app = await openApp(page);
  await app.tab('workout');
  await page.locator('#pb-workout .ex-card').first().locator('.set-tile.add').click();
  await expect(page.locator('#pb-workout .ex-card').first().locator('.set-tile:not(.add)')).toHaveCount(5);
  page.once('dialog', d => d.accept('Knie ruhig'));
  await page.locator('#pb-workout .ex-card').first().locator('.ex-note-btn').click();
  await page.locator('#wo-session-note').fill('Gute Energie');
  await page.clock.runFor(700);
  await app.quiet();
  const s = app.fake.get(`wo_session_${DAY}`);
  expect(s.exercises[0].setCount).toBe(5);
  expect(s.exercises[0].note).toBe('Knie ruhig');
  expect(s.sessionNote).toBe('Gute Energie');
});

test('Workout abschließen: fertige Session (done) + Progression in wo_plan + Consistency', async ({ page }) => {
  const app = await openApp(page);
  await app.tab('workout');
  await logSet(page, { ex: 0, set: 0, plus: 1, reps: 8, rir: 2 });
  await logSet(page, { ex: 1, set: 0, reps: 5, rir: 0 });
  page.once('dialog', d => d.accept()); // Rückfrage „Workout abschließen?“
  await page.getByRole('button', { name: 'Workout abschließen' }).click();
  await expect(page.locator('#wo-finish-fb')).toBeVisible();
  await app.quiet();

  // Direkt nach dem Abschließen (vor dem 1,6-s-Timer, siehe B1): fertige Session mit beiden Sätzen geschrieben
  const done = app.writesOf(`wo_session_${DAY}`).filter(v => v.done);
  expect(done).toHaveLength(1);
  expect(done[0]).toMatchObject({ split: 'Lower', done: true });
  expect(countSets(done[0])).toBe(2);
  expect(typeof done[0].ts).toBe('string');

  // Progression: oben im Wdh.-Bereich mit RIR 2 → +2,5 kg; Trap Bar mit RIR 0 → Ziel an genutztes Gewicht angleichen
  const plan = app.fake.get('wo_plan');
  expect(plan.Lower[0].kg).toBe(21);
  expect(plan.Lower[1].kg).toBe(60);
  expect(app.fake.get('consistency')[DAY]).toMatchObject({ wo: true });
  await expect(page.locator('#wo-finish-fb')).toContainText('1× hochgestuft');
});

test('Mobility abhaken → mob_<tag>; „Alles erledigt“ → consistency.mob + Streak; bleibt nach Reload', async ({ page }) => {
  const app = await openApp(page);
  await app.tab('workout');
  await page.locator('#pb-workout button', { hasText: 'Cat-Cow' }).click();
  await app.quiet();
  expect(app.fake.get(`mob_${DAY}`)).toEqual({ m1: true });
  await expect(page.locator('#pb-workout details summary')).toContainText('1/16');

  await page.getByRole('button', { name: 'Alles erledigt' }).click();
  await app.quiet();
  const mob = app.fake.get(`mob_${DAY}`);
  expect(Object.keys(mob)).toHaveLength(16);
  expect(Object.values(mob).every(Boolean)).toBe(true);
  expect(app.fake.get('consistency')[DAY]).toEqual({ mob: true });
  await expect(page.locator('#pb-workout')).toContainText('🔥 1 Tag am Stück');

  await app.reload({ clearLocal: true });
  await app.tab('workout');
  await expect(page.locator('#pb-workout details summary')).toContainText('16/16');
  await expect(page.locator('#pb-workout')).toContainText('🔥 1 Tag am Stück');
});

test('Consistency-Streak zählt Vortage mit Mobility', async ({ page }) => {
  const consistency = { [shiftDay(DAY, -3)]: { mob: true }, [shiftDay(DAY, -2)]: { mob: true }, [shiftDay(DAY, -1)]: { mob: true, wo: true } };
  const app = await openApp(page, { rows: { consistency } });
  await app.tab('workout');
  await expect(page.locator('#pb-workout')).toContainText('🔥 3 Tage am Stück');
});
