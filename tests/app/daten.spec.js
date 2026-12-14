// Daten & Sync (v4.1): Versionsprüfung (B8), Warteschlange (S1/B28), Lesefehler, Inhalte, To-Dos, Escaping.
import { test, expect } from '@playwright/test';
import { openApp, nd, todo, DAY, CONTENT, cfgRows, clone } from '../helpers.mjs';

const LOG = `log_${DAY}`;

test('B8: Claude ändert log_<tag>, während die App offen ist → App-Haken und Claude-Änderung bleiben beide', async ({ page }) => {
  const app = await openApp(page, { time: '06:30', rows: { [LOG]: { _rev: 1, items: { aufstehen: { done: true } } } } });
  await app.go('heute');
  app.fake.set(LOG, { _rev: 2, items: { aufstehen: { done: true } }, journal: 'Notiz von Claude' });
  await nd(page, 'wasser_salz').locator('.knot').click();
  await app.settle();
  const v = app.val(LOG);
  expect(v.journal).toBe('Notiz von Claude');
  expect(v.items.wasser_salz.done).toBe(true);
  expect(v._rev).toBe(3);
});

test('S1/B28: Schreibfehler → Hinweis + Warteschlange; nächster Start lädt zuerst hoch, Anzeige bleibt', async ({ page }) => {
  const app = await openApp(page, { time: '06:30' });
  await app.go('heute');
  app.fake.failNext({ method: 'POST', status: 500, times: 1 });
  await nd(page, 'aufstehen').locator('.knot').click();
  await app.settle();
  await expect(page.locator('#notes')).toContainText('nicht gesynct');
  expect(app.val(LOG)).toBeUndefined();
  const q = await app.ls('v4_queue');
  expect(q[LOG].value.items.aufstehen.done).toBe(true);
  await app.reload();
  expect(app.val(LOG).items.aufstehen.done).toBe(true);
  await app.go('heute');
  await expect(nd(page, 'aufstehen')).toHaveClass(/is-done/);
  await expect(page.locator('#notes')).not.toContainText('gesynct');
});

test('Lesefehler (HTTP 500) beim Start: kein einziger Schreibzugriff, sichtbarer Offline-Hinweis', async ({ page }) => {
  const app = await openApp(page, { time: '06:30', ready: false });
  // failNext erst nach dem ersten Laden wirkt nicht – daher neue Seite mit Fehler beim Lesen
  app.fake.failNext({ method: 'GET', status: 500, times: 10 });
  await app.reload({ clearLocal: true });
  await expect(page.locator('#notes')).toContainText('Offline');
  expect(app.fake.writes()).toEqual([]);
});

test('B10: HTTP 401 → sichtbarer Hinweis (keine stillen Fehler)', async ({ page }) => {
  const app = await openApp(page, { time: '06:30' });
  app.fake.failNext({ method: 'GET', status: 401, times: 10 });
  await app.reload();
  await expect(page.locator('#notes button.warn')).toContainText('Zugang prüfen');
});

test('B25: kaputtes JSON in localStorage blockiert den Start nicht', async ({ page }) => {
  const app = await openApp(page, { local: { v4_queue: '{kaputt', v4_cache: '[[', v4_timer: 'x', cfg_cache_routines: '{' } });
  await expect(page.locator('#st-satz')).toBeVisible();
  expect(app.errors).toEqual([]);
});

test('Die App schreibt nie cfg_* oder sync_* (Besitzer: Sync-Dienst)', async ({ page }) => {
  const app = await openApp(page, { time: '06:30' });
  await app.go('heute');
  await nd(page, 'aufstehen').locator('.knot').click();
  await app.settle();
  await app.go('settings');
  expect(app.fake.writtenKeys().filter(k => /^(cfg|sync)_/.test(k))).toEqual([]);
});

test('Ungültige Routinen in Supabase → letzter gültiger Stand + Hinweis; neueres Schema → „App-Update nötig“', async ({ page }) => {
  const app = await openApp(page, { time: '06:30' });
  const kaputt = clone(CONTENT.routines); kaputt.blocks[0].items[0].type = 'quatsch';
  app.fake.set('cfg_routines', kaputt);
  await app.reload();
  await expect(page.locator('#notes')).toContainText('Inhalt prüfen');
  await expect(page.locator('#st-satz')).toHaveText('Aufstehen ist dran.'); // Cache greift
  app.fake.set('cfg_routines', { ...clone(CONTENT.routines), _schema: 99 });
  await app.reload();
  await expect(page.locator('#notes')).toContainText('App-Update nötig');
  await app.go('settings');
  await page.locator('#ln-settings [data-act="sek"][data-id="inhalte"]').click();
  await expect(page.locator('#ln-settings')).toContainText('App-Update nötig');
});

test('Einstellungen: Stand je Inhalt, Laptop-Sync ohne Heartbeat → Warnung; Verbinden speichert Zugang', async ({ page }) => {
  const app = await openApp(page, { connect: false });
  await expect(page.locator('#notes')).toContainText('Nicht verbunden');
  await app.go('settings');
  await page.locator('#set-url').fill('https://fake-supabase.test');
  await page.locator('#set-key').fill('test-key');
  await page.locator('[data-act="set-save"]').click();
  await app.ready();
  await app.go('settings');
  await page.locator('#ln-settings [data-act="sek"][data-id="inhalte"]').click();
  await expect(page.locator('#ln-settings')).toContainText('Routinen');
  await expect(page.locator('#ln-settings')).toContainText('3 Blöcke');
  await expect(page.locator('#ln-settings')).toContainText('noch kein Lebenszeichen');
  await expect(page.locator('#notes')).not.toContainText('Nicht verbunden');
});

test('To-Dos: Gruppen, HTML als Text (B24); Haken → todo_haken; nochmal = zurück; von Claude abgehakt → verschwindet', async ({ page }) => {
  const app = await openApp(page, { time: '10:00' });
  await app.go('heute');
  await page.locator('[data-act="to-todos"]').click();
  const ln = page.locator('#ln-todos');
  await expect(ln.locator('.sek-t').first()).toHaveText('heute');
  await ln.locator('[data-act="sek"][data-id="youtube"]').click();
  await expect(ln).toContainText('Video-Skript <b>fett</b> & "zitiert"');
  await ln.locator('[data-act="sek"][data-id="heute"]').click();
  await expect(ln.locator('b')).toHaveCount(0);
  await expect(ln.locator('.h-sub')).toHaveText('4 offen');
  await todo(page, 't_aaaaaaaaaa').locator('.zr-k').click();
  await app.settle();
  expect(app.val('todo_haken').items.t_aaaaaaaaaa).toMatchObject({ tag: DAY, text: 'Testaufgabe heute eins' });
  await expect(todo(page, 't_aaaaaaaaaa')).toHaveClass(/\bdone\b/);
  await expect(ln.locator('.h-sub')).toHaveText('3 offen');
  await todo(page, 't_aaaaaaaaaa').locator('.zr-k').click();
  await app.settle();
  expect(app.val('todo_haken').items.t_aaaaaaaaaa.rueckgaengig).toBe(true);
  // Claude hat „Bewerbung abschicken“ in der Liste abgehakt → nicht mehr in cfg_todos
  const td = clone(CONTENT.todos); td.items = td.items.filter(x => x.id !== 't_dddddddddd');
  app.fake.set('cfg_todos', td);
  await app.reload();
  await app.go('heute');
  await expect(todo(page, 't_dddddddddd')).toHaveCount(0);
  expect(app.errors).toEqual([]);
});

test('B20: Schnell in zwei Felder tippen (3 Punkte für morgen) verliert nichts, auch bei sofortigem Reload', async ({ page }) => {
  const app = await openApp(page, { time: '21:00' });
  await app.go('heute');
  await nd(page, 'morgen3').locator('.nd-t').click();
  const ins = nd(page, 'morgen3').locator('input');
  await ins.nth(0).fill('Eins');
  await ins.nth(1).fill('Zwei');
  // kein Warten auf den Debounce: die Warteschlange liegt schon im Speicher
  await app.reload();
  await app.settle();
  expect(app.val('top3_2026-12-10').map(x => x.t)).toEqual(['Eins', 'Zwei', '']);
});
