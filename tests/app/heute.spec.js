// Heute (v4.1): Orb → Tageslinie, Abhaken, Einnahmen, Timer, Abend (Stimmung, Journal, 3 Punkte, Knie-Check).
import { test, expect } from '@playwright/test';
import { openApp, nd, DAY, shiftDay, at } from '../helpers.mjs';

const LOG = `log_${DAY}`;

test('Start: Orb mit Satz; Tipp auf den Orb öffnet die Tageslinie; Kopf-Orb führt zurück', async ({ page }) => {
  const app = await openApp(page, { time: '06:30' });
  await expect(page.locator('#s-start')).toHaveClass(/on/);
  await expect(page.locator('#st-satz')).toHaveText('Aufstehen ist dran.');
  await expect(page.locator('#s-start .st-date')).toHaveText('Mi 09.12. · Morgen');
  await page.locator('#orb').click();                       // 1. Tipp: Sternbild klappt auf
  await expect(page.locator('#stern')).toHaveClass(/auf/);
  await expect(page.locator('.st-sat')).toHaveCount(3);
  await page.clock.runFor(1500);
  await page.locator('#orb').click();                       // 2. Tipp auf die Sonne: hinein in Heute
  await expect(page.locator('#s-heute')).toHaveClass(/on/);
  await expect(nd(page, 'aufstehen')).toHaveClass(/is-active/);
  await expect(page.locator('#ln-heute .h-sub')).toHaveText('0 / 12');
  await page.locator('#ln-heute .head-orb').click();
  await expect(page.locator('#s-start')).toHaveClass(/on/);
  await expect(page.locator('#stern')).toHaveClass(/auf/);   // zurück ins offene Sternbild
  await page.locator('.st-sat[data-to="workout"]').click();  // Orb → Workout
  await expect(page.locator('#s-workout')).toHaveClass(/on/);
  await page.locator('#ln-workout .head-orb').click();
  await expect(page.locator('#s-start')).toHaveClass(/on/);
  expect(app.errors).toEqual([]);
});

test('Abhaken → log_<tag> mit _rev in Supabase → nach Reload ohne lokale Kopie weiter abgehakt; nochmal tippen = zurück', async ({ page }) => {
  const app = await openApp(page, { time: '06:30' });
  await app.go('heute');
  await nd(page, 'aufstehen').locator('.knot').click();
  await app.settle();
  expect(app.val(LOG).items.aufstehen.done).toBe(true);
  expect(app.val(LOG)._rev).toBe(1);
  await expect(nd(page, 'aufstehen')).toHaveClass(/is-done/);
  await expect(nd(page, 'wasser_salz')).toHaveClass(/is-active/);
  await expect(nd(page, 'wasser_salz')).toHaveClass(/prev-done/);

  await app.reload({ clearLocal: true });
  await app.go('heute');
  await expect(nd(page, 'aufstehen')).toHaveClass(/is-done/);
  await nd(page, 'aufstehen').locator('.knot').click();
  await app.settle();
  expect(app.val(LOG).items.aufstehen.done).toBe(false);
  expect(app.val(LOG)._rev).toBe(2);
  await expect(nd(page, 'aufstehen')).toHaveClass(/is-active/);
  expect(app.errors).toEqual([]);
});

test('Einnahmen: Liste klappt an der Linie auf, einzeln abhaken, mit allen aktiven erledigt', async ({ page }) => {
  const app = await openApp(page, { time: '07:00', rows: { [LOG]: { _rev: 1, items: { aufstehen: { done: true }, wasser_salz: { done: true } } } } });
  await app.go('heute');
  const n = nd(page, 'einnahme_morgen');
  await expect(n).toHaveClass(/is-active/);
  await expect(n).toHaveClass(/open/); // aktiv → offen
  await expect(n.locator('.zr')).toHaveCount(2); // nur aktive Supplements dieser Zeit
  await n.locator('.zr', { hasText: 'Testmittel M' }).locator('.zr-k').click();
  await app.settle();
  expect(app.val(LOG).items.einnahme_morgen.dosen.test_med).toBeTruthy();
  await expect(n).not.toHaveClass(/is-done/);
  await n.locator('.zr', { hasText: 'Testpulver A' }).locator('.zr-k').click();
  await app.settle();
  await expect(n).toHaveClass(/is-done/);
  expect(app.val(LOG).items.einnahme_morgen.done).toBe(true);
  await expect(nd(page, 'licht')).toHaveClass(/is-active/);
});

test('B15: Meditation-Timer läuft nach Wanduhr – auch wenn JS pausiert war, ist er danach erledigt', async ({ page }) => {
  const items = Object.fromEntries(['aufstehen', 'wasser_salz', 'licht', 'stretching'].map(i => [i, { done: true }]));
  items.einnahme_morgen = { done: true };
  const app = await openApp(page, { time: '07:00', rows: { [LOG]: { _rev: 1, items } } });
  await app.go('heute');
  const n = nd(page, 'meditation');
  await expect(n).toHaveClass(/is-active/);
  await n.locator('[data-act="t-start"]').click();
  await expect(n.locator('.big-t')).toHaveText('10:00');
  await page.clock.fastForward('03:00');
  await expect(n.locator('.big-t')).toHaveText('7:00');
  await page.clock.fastForward('08:00'); // Handy gesperrt, dann wieder auf
  await app.settle();
  await expect(n).toHaveClass(/is-done/);
  expect(app.val(LOG).items.meditation.done).toBe(true);
});

test('Workout ist „Als Nächstes“, sobald der Morgen durch ist; Tipp öffnet den Workout-Screen', async ({ page }) => {
  const items = Object.fromEntries(['aufstehen', 'wasser_salz', 'licht', 'stretching', 'meditation', 'einnahme_morgen'].map(i => [i, { done: true }]));
  const app = await openApp(page, { time: '07:30', rows: { [LOG]: { _rev: 1, items } } });
  await expect(page.locator('#st-satz')).toHaveText('Workout · Test Lower ist dran.');
  await app.go('heute');
  await expect(nd(page, 'training')).toHaveClass(/is-active/);
  await expect(nd(page, 'training').locator('.nd-s').first()).toContainText('Übungen');
  await expect(nd(page, 'med_mittag')).not.toHaveClass(/is-active/);
  await nd(page, 'training').locator('.nd-t').click();
  await expect(page.locator('#s-workout')).toHaveClass(/on/);
});

test('Abend: Stimmung per Regler, Journal, 3 Punkte für morgen → log_/top3_<morgen>; bleibt nach Reload', async ({ page }) => {
  const app = await openApp(page, { time: '21:00' });
  await app.go('heute');
  const s = nd(page, 'stimmung');
  await expect(s).toHaveClass(/is-active/);
  const slide = s.locator('.slide[data-slide="stimmung"]');
  const box = await slide.boundingBox();
  await page.mouse.click(box.x + box.width * (6 / 9), box.y + box.height / 2); // Wert 7
  await app.settle();
  expect(app.val(LOG).mood.stimmung).toBe(7);
  await expect(s).toHaveClass(/is-done/);

  await nd(page, 'journal').locator('.nd-t').click();
  await nd(page, 'journal').locator('textarea').fill('Guter Tag <b>fett</b>');
  await app.settle(1500);
  expect(app.val(LOG).journal).toBe('Guter Tag <b>fett</b>');

  await nd(page, 'morgen3').locator('.nd-t').click();
  const ins = nd(page, 'morgen3').locator('input');
  await ins.nth(0).fill('Video schneiden');
  await ins.nth(1).fill('Bewerbung');
  await app.settle(1500);
  expect(app.val(`top3_${shiftDay(DAY, 1)}`).map(x => x.t)).toEqual(['Video schneiden', 'Bewerbung', '']);

  await app.reload({ clearLocal: true });
  await app.go('heute');
  await expect(nd(page, 'journal')).toHaveClass(/is-done/);
  await expect(nd(page, 'morgen3')).toHaveClass(/is-done/);
  await nd(page, 'journal').locator('.nd-t').click();
  await expect(nd(page, 'journal').locator('textarea')).toHaveValue('Guter Tag <b>fett</b>');
  expect(app.errors).toEqual([]);
});

test('Knie-Check an der Linie → reha_<tag> (logged, log), +25 XP; Warnzeichen zeigt Hinweis', async ({ page }) => {
  const app = await openApp(page, { time: '21:00', rows: { [LOG]: { _rev: 1, items: {}, mood: { stimmung: 6 } } } });
  await app.go('heute');
  const k = nd(page, 'knie');
  await expect(k).toHaveClass(/is-active/);
  await k.locator('[data-f="quad_pop"][data-v="ja"]').click();
  await k.locator('[data-f="ext_trend"][data-v="gleich"]').click();
  await k.locator('[data-act="knie-flag"][data-f="wade"]').click();
  await expect(k.locator('.warn-l')).toContainText('ärztlich abklären');
  await k.locator('[data-act="knie-save"]').click();
  await app.settle();
  const r = app.val(`reha_${DAY}`);
  expect(r.logged).toBe(true);
  expect(r.log.quad_pop).toBe('ja');
  expect(r.flags.wade).toBe(true);
  expect(app.val('reha_xp').days[DAY]).toBe(25);
  await expect(k).toHaveClass(/is-done/);
  await expect(nd(page, 'journal')).toHaveClass(/is-active/);
});

test('Alles erledigt → Linie zieht sich in den Orb zurück, Ring voll, „Alles durch.“', async ({ page }) => {
  const ids = ['aufstehen', 'wasser_salz', 'einnahme_morgen', 'licht', 'stretching', 'meditation', 'med_mittag'];
  const items = Object.fromEntries(ids.map(i => [i, { done: true }]));
  const app = await openApp(page, { time: '22:00', rows: {
    [LOG]: { _rev: 1, items, mood: { stimmung: 6 }, journal: 'ok' }, [`reha_${DAY}`]: { logged: true, log: {}, items: {} },
    [`wkt_${DAY}`]: { _rev: 1, workout: 'lower_t', fertig: true } } });
  await app.go('heute');
  await expect(nd(page, 'morgen3')).toHaveClass(/is-active/);
  await nd(page, 'morgen3').locator('input').first().fill('Ein Punkt');
  await nd(page, 'morgen3').locator('input').first().blur();
  await app.settle(4500); // erst zeichnen sich Linie + Knoten fertig, dann zieht sich alles in den Orb zurück
  await expect(page.locator('#s-start')).toHaveClass(/on/);
  await expect(page.locator('#st-satz')).toHaveText('Alles durch.');
  const off = await page.locator('.orb-ring .prg').getAttribute('stroke-dashoffset');
  expect(Number(off)).toBe(0);
});

test('Schlechter Tag: Orb lang drücken → nur Mini-Aufgabe + Körper-Ding + Krisendienst; zählt für die Serie', async ({ page }) => {
  const app = await openApp(page, { time: '10:00' });
  const orb = page.locator('#orb');
  const b = await orb.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.clock.runFor(800);
  await page.mouse.up();
  await app.settle();
  expect(app.val(LOG).schlechterTag).toBe(true);
  await expect(page.locator('#st-satz')).toHaveText('Heute zählt nur das hier.');
  await expect(page.locator('a[href="tel:08006553000"]')).toBeVisible();
  await page.locator('[data-in="bd-mini"]').fill('Eine Mail');
  await page.locator('[data-act="bd-mini"]').click();
  await page.locator('[data-act="bd-body"]').first().click();
  await app.settle(1500);
  const l = app.val(LOG);
  expect(l.mini).toEqual({ t: 'Eine Mail', done: true });
  expect(Object.values(l.koerper)).toContain(true);
  await expect(page.locator('#s-start')).toBeVisible();
  await page.locator('[data-act="bd-off"]').click();
  await app.settle();
  expect(app.val(LOG).schlechterTag).toBe(false);
});

test('Tag-Grenze: 04:59 zählt zum Vortag (liest/schreibt log_ des 08.12.), 05:00 ist der neue Tag', async ({ page }) => {
  const prev = shiftDay(DAY, -1);
  const app = await openApp(page, { now: at(DAY, '04:59') });
  await app.go('heute');
  await nd(page, 'stimmung').locator('.nd-t').click();
  await nd(page, 'journal').locator('.nd-t').click();
  await nd(page, 'journal').locator('textarea').fill('spät');
  await app.settle(1500);
  expect(app.val(`log_${prev}`).journal).toBe('spät');
  expect(app.val(LOG)).toBeUndefined();
  // B3: App bleibt offen über die Tagesgrenze → neuer Tag
  await page.clock.runFor('02:00');
  await app.ready();
  await expect.poll(() => page.evaluate(() => window.__app.A.tag)).toBe(DAY);
});

test('Verfeinerung: keine Hinweistexte; nur der aktuelle Tagesabschnitt ist offen, der Rest eine Statuszeile', async ({ page }) => {
  const app = await openApp(page, { time: '06:40' });
  await app.go('heute');
  const aktiv = page.locator('#ln-heute .nd.is-active');
  await expect(aktiv).toHaveCount(1);
  await expect(page.locator('#ln-heute .tipp')).toHaveCount(0);
  await expect(nd(page, 'training')).toHaveCount(0);
  await expect(page.locator('#ln-heute [data-act="blk"][data-id="tag"]')).toHaveAttribute('aria-expanded', 'false');
  await page.locator('#ln-heute [data-act="blk"][data-id="tag"]').click();
  await expect(nd(page, 'training')).not.toHaveClass(/\bnx\b/);
});

test('B19: zweiter Knie-Check-Tipp lädt die Vortage nicht noch einmal', async ({ page }) => {
  const app = await openApp(page, { time: '21:30', rows: { [LOG]: { _rev: 1, items: {}, mood: { stimmung: 6 } } } });
  await app.go('heute');
  const k = nd(page, 'knie');
  await expect(k).toHaveClass(/is-active/);
  await k.locator('[data-act="knie-save"]').click();
  await app.settle();
  const vorher = app.gets(/reha_/).length;
  await expect(k).toHaveClass(/is-done/);
  if (!/\bopen\b/.test(await k.getAttribute('class'))) await k.locator('.nd-t').click();
  await k.locator('[data-act="knie"][data-f="quad_pop"][data-v="ja"]').click();
  await k.locator('[data-act="knie-save"]').click();
  await app.settle();
  expect(app.gets(/reha_/).length).toBe(vorher);
  expect(app.errors).toEqual([]);
});
