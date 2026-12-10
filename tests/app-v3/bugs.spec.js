// Belegtests für bekannte Bugs (Audit „[C] v4 Audit — Features.md“, B1–B30).
// Aufbau jedes Tests: 1) Voraussetzungen normal prüfen (Setup-Fehler → Test rot)
//                     2) bugOpen('Bx') = test.fail(): ab hier MUSS der Test scheitern, solange der Bug existiert
//                        (Diagnose: BUGS_SHOW=1 zeigt die echten Fehlermeldungen)
//                     3) gewünschtes Verhalten prüfen.
// Nach dem Fix meldet Playwright „expected to fail, but passed“ → die bugOpen-Zeile löschen, Test bleibt als Regressionstest.
import { test, expect } from '@playwright/test';
import { openApp, bugOpen, logSet, countSets, heuteRow, makeFake, woSession, rehaTracks, rehaDay, clone,
  DAY, shiftDay, at, WO_PLAN, FAKE_URL } from '../helpers.mjs';

const SESSION = `wo_session_${DAY}`;
const finish = page => page.getByRole('button', { name: 'Workout abschließen' });

// ── Workout ─────────────────────────────────────────────────────────────────────────

test('B1: abgeschlossenes Workout bleibt erhalten', async ({ page }) => {
  const app = await openApp(page);
  await app.tab('workout');
  await logSet(page, { ex: 0, set: 0, reps: 8 });
  await logSet(page, { ex: 0, set: 1, reps: 8 });
  page.once('dialog', d => d.accept()); // Rückfrage „Workout abschließen?“
  await finish(page).click();
  await expect(page.locator('#wo-finish-fb')).toBeVisible();
  await app.quiet();
  expect(app.fake.get(SESSION)).toMatchObject({ split: 'Lower', done: true });
  expect(countSets(app.fake.get(SESSION))).toBe(2);

  await page.clock.runFor(2500); // finishWorkout rendert nach 1,6 s neu
  await app.quiet();
  await app.tab('heute');
  await app.tab('workout'); // später am selben Tag nochmal rein (z. B. für Mobility)
  const s = app.fake.get(SESSION);
  expect(s).toMatchObject({ split: 'Lower', done: true });
  expect(countSets(s)).toBe(2);
});

test('B6: Split-Wechsel löscht keine geloggten Sätze', async ({ page }) => {
  const app = await openApp(page);
  await app.tab('workout');
  await logSet(page, { ex: 0, set: 0, reps: 8 });
  await app.quiet();
  expect(countSets(app.fake.get(SESSION))).toBe(1);

  page.once('dialog', d => d.dismiss()); // Rückfrage „Sätze verwerfen?“ → Nein
  await page.getByRole('button', { name: 'Athletik', exact: true }).click();
  await page.getByRole('button', { name: 'Lower', exact: true }).click();
  await app.quiet();
  const s = app.fake.get(SESSION);
  expect(s.split).toBe('Lower');
  expect(countSets(s)).toBe(1);
});

test('B7: Workout-Tab vor dem Datenladen überschreibt die Session nicht', async ({ page }) => {
  const stored = woSession('Lower', { 0: [{ kg: 16, reps: 8, bw: false, rir: '2' }, { kg: 16, reps: 7, bw: false, rir: '1' }] }, { sessionNote: 'Testnotiz' });
  const app = await openApp(page, { rows: { [SESSION]: stored }, hold: true, ready: false });
  // Alle Supabase-Antworten werden zurückgehalten → der Tab öffnet garantiert vor dem Laden
  expect(app.fake.requests).toEqual([]);
  await page.evaluate(() => openTab('workout'));
  app.release();
  await app.ready();

  const s = app.fake.get(SESSION);
  expect(countSets(s)).toBe(2);
  expect(s.sessionNote).toBe('Testnotiz');
});

test('B17: Abschließen ohne Sätze ist nicht möglich', async ({ page }) => {
  const app = await openApp(page);
  await app.tab('workout');
  expect(countSets(app.fake.get(SESSION))).toBe(0);

  // force + kurzer Timeout: Ein Fix darf den Knopf sperren oder ausblenden, ohne dass der Test hängt
  await finish(page).click({ force: true, timeout: 2000 }).catch(() => {});
  await app.quiet();
  expect(app.writesOf(SESSION).filter(v => v && v.done)).toEqual([]);
  expect(app.fake.get('wo_current')).toBe('Lower');
  expect((app.fake.get('consistency')[DAY] || {}).wo).not.toBe(true);
});

test('B8: Änderung von Claude in Supabase geht beim nächsten Speichern der App nicht verloren', async ({ page }) => {
  const app = await openApp(page);
  await app.tab('workout');
  const plan = app.fake.get('wo_plan');
  plan.Upper[0].name = 'Dips (von Claude geändert)';
  app.fake.set('wo_plan', plan); // App ist offen, Claude ändert den Plan
  await logSet(page, { ex: 0, set: 0, plus: 1, reps: 8, rir: 2 });
  page.once('dialog', d => d.accept()); // Rückfrage „Workout abschließen?“
  await finish(page).click();
  await expect(page.locator('#wo-finish-fb')).toBeVisible();
  await app.quiet();

  bugOpen('B8');
  expect(app.fake.get('wo_plan').Upper[0].name).toBe('Dips (von Claude geändert)');
});

test('B21: PR-Pokal erscheint bei neuem Rekord', async ({ page }) => {
  const app = await openApp(page, { rows: { wo_records: { 'Heels-elevated Goblet Squat': { kg: 16, reps: 8, date: '2026-12-04' } } } });
  await app.tab('workout');
  await logSet(page, { ex: 0, set: 0, plus: 1, reps: 8 });
  await app.quiet();
  expect(app.fake.get('wo_records')['Heels-elevated Goblet Squat'].kg).toBe(18.5); // Rekord erkannt

  bugOpen('B21');
  expect(await page.locator('#pb-workout .ex-card').first().locator('.set-tile').first().innerText()).toContain('🏆');
});

test('B24: Übungsnamen aus dem Plan werden als Text angezeigt (kein HTML)', async ({ page }) => {
  const plan = clone(WO_PLAN);
  plan.Lower[0].name = 'Goblet Squat <b>schwer</b>';
  const app = await openApp(page, { rows: { wo_plan: plan } });
  await app.tab('workout');
  await expect(page.locator('#pb-workout .ex-card').first()).toBeVisible();

  bugOpen('B24');
  expect(await page.locator('#pb-workout .ex-card .exn').first().textContent()).toBe('Goblet Squat <b>schwer</b>');
});

// ── Tag / Uhr ────────────────────────────────────────────────────────────────────────

test('B3: Tageswechsel bei offener App – Haken landet im neuen Tag', async ({ page }) => {
  const app = await openApp(page, { day: '2026-12-09', time: '23:30' });
  await expect(page.locator('#heute-sub')).toHaveText('Mittwoch, 09.12.');
  await page.clock.setSystemTime(at('2026-12-10', '09:30')); // +10 h ohne Timer (iOS friert JS im Hintergrund ein), dann Rückkehr in die App
  await page.evaluate(() => {
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('pageshow'));
  }).catch(() => {}); // die App darf dabei schon neu laden (Kontext weg)
  await app.ready();

  await heuteRow(page, 'Aufstehen').click();
  await app.quiet();
  expect(app.fake.writtenKeys().filter(k => k.startsWith('r_'))).toEqual(['r_2026-12-10']);
  await expect(page.locator('#heute-sub')).toHaveText('Donnerstag, 10.12.');
});

test('B9: Supplement 22:00 + 01:00 → am nächsten Morgen um 09:00 wieder verfügbar', async ({ page }) => {
  const row = n => page.locator('#pb-tracking .habit-toggle', { hasText: n });
  const app = await openApp(page, { day: '2026-12-09', time: '22:00' });
  await app.tab('tracking');
  await row('Kreatin').getByRole('button', { name: 'Nehmen' }).click();
  await page.clock.pauseAt(at('2026-12-10', '01:00'));
  await app.tab('tracking');
  await expect(row('Kreatin').getByRole('button', { name: '✓' })).toBeDisabled(); // 01:00 gehört noch zum 09.12.
  await row('Magnesium').getByRole('button', { name: 'Nehmen' }).click();
  await app.quiet();
  expect(app.fake.get('supp_state').logs).toEqual({ kreatin: ['22:00'], magnesium: ['01:00'] });

  await page.clock.pauseAt(at('2026-12-10', '09:00'));
  await app.reload(); // nächster Morgen, App frisch gestartet
  await app.tab('tracking');
  for (const n of ['Kreatin', 'Magnesium']) {
    expect(await row(n).getByRole('button', { name: 'Nehmen' }).isEnabled({ timeout: 500 }).catch(() => false)).toBe(true);
  }
});

test('B15: Reha-Timer läuft weiter, während JS pausiert (gesperrtes iPhone)', async ({ page }) => {
  const app = await openApp(page);
  await app.tab('reha');
  await page.locator('#pb-reha .rex', { hasText: 'Prone Hang' }).locator('.rtbtn').click();
  await expect(page.locator('#tmr-ext_1_2')).toHaveText('10:00');

  bugOpen('B15');
  await page.clock.fastForward('10:05'); // Sprung: Timer-Callbacks feuern höchstens einmal (wie nach dem Entsperren)
  await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')); });
  await app.quiet();
  expect(app.fake.get(`reha_${DAY}`)?.items?.ext_1_2).toBe(true);
});

// ── Reha ─────────────────────────────────────────────────────────────────────────────

test('B4: Reha-Rückstufung – zwei App-Starts mit gleicher Symptomlage kosten höchstens 1 Stufe', async ({ page }) => {
  const log = { quad_pop: 'ja', ext_trend: 'gleich', gait: 'sauber', swelling: 2, pain: 2 };
  const rows = { reha_tracks: rehaTracks({ level: 3, sessions: 5 }) };
  for (let i = 1; i <= 3; i++) rows[`reha_${shiftDay(DAY, -i)}`] = rehaDay({ log });
  const app = await openApp(page, { rows }); // Start 1
  const levels = () => Object.values(app.fake.get('reha_tracks').tracks).map(t => t.level);
  expect(levels()).toHaveLength(6);
  for (const l of levels()) expect(l).toBeGreaterThanOrEqual(2);

  await app.reload(); // Start 2, gleicher Tag
  expect(Math.min(...levels())).toBeGreaterThanOrEqual(2);
});

test('B19: Knie-Check-Tipp lädt die 13 Vortage nicht neu', async ({ page }) => {
  const app = await openApp(page);
  await app.tab('reha');
  const before = app.gets(/key=eq\.reha_\d{4}-/).length;
  await page.locator('#pb-reha .rlog-l', { hasText: 'Quad-Pop' }).locator('xpath=following-sibling::div[1]').getByText('ja', { exact: true }).click();
  await app.quiet();
  expect(app.fake.get(`reha_${DAY}`).log.quad_pop).toBe('ja');

  bugOpen('B19');
  expect(app.gets(/key=eq\.reha_\d{4}-/).length - before).toBeLessThanOrEqual(1);
});

// ── Sync / Laden ─────────────────────────────────────────────────────────────────────

const PROTECTED = ['wo_plan', 'reha_plan', 'reha_tracks', 'reha_xp', 'sprint'];

test('B5: Lesefehler (HTTP 500) + leerer Speicher → keine Default-Seeds nach Supabase', async ({ page }) => {
  const fake = makeFake();
  const before = Object.fromEntries(PROTECTED.map(k => [k, fake.get(k)]));
  fake.failNext({ method: 'GET', status: 500, times: 10_000 });
  const app = await openApp(page, { fake });
  expect(app.gets().length).toBeGreaterThan(10); // App hat gelesen und 500 bekommen

  expect(app.fake.writtenKeys().filter(k => PROTECTED.includes(k))).toEqual([]);
  for (const k of PROTECTED) expect(app.fake.get(k)).toEqual(before[k]);
});

test('B5: ohne Netz + leerer Speicher → keine Default-Seeds in der Warteschlange', async ({ page }) => {
  const fake = makeFake();
  fake.offline = true;
  const app = await openApp(page, { fake });
  expect(app.fake.requests).toEqual([]); // nichts kam an
  expect(app.net.reqs.length).toBeGreaterThan(10); // aber die App hat es versucht

  const pending = (await app.ls('_pending_sync')) || [];
  expect(pending.map(p => p.key).filter(k => PROTECTED.includes(k))).toEqual([]);
});

test('B10: HTTP 401 beim Lesen → sichtbarer Hinweis', async ({ page }) => {
  const fake = makeFake();
  fake.failNext({ method: 'GET', status: 401, times: 10_000 });
  const app = await openApp(page, { fake });
  expect(app.gets().length).toBeGreaterThan(10);

  expect(await page.locator('#sync-err-msg').isVisible()).toBe(true);
  expect((await page.locator('#sync-err-msg').textContent()).trim()).not.toBe('');
});

test('B28: Vor dem Verbinden Geschriebenes erreicht Supabase nach dem Verbinden', async ({ page }) => {
  const app = await openApp(page, { connect: false });
  await heuteRow(page, 'Aufstehen').click();
  await expect(heuteRow(page, 'Aufstehen')).toHaveClass(/done/);
  await page.evaluate(([u, k]) => { localStorage.setItem('sb_url', u); localStorage.setItem('sb_key', k); }, [FAKE_URL, 'test-key']);
  await app.reload();
  expect(app.gets().length).toBeGreaterThan(10); // jetzt verbunden

  bugOpen('B28');
  expect(app.fake.get(`r_${DAY}`)).toEqual({ 0: true });
});

test('B25: kaputtes JSON in localStorage blockiert den Start nicht', async ({ page }) => {
  const app = await openApp(page, { ready: false, local: { consistency: '{kaputt' } });
  bugOpen('B25');
  await app.quiet();
  expect(app.errors).toEqual([]);
  expect(await page.locator('#tab-heute').getAttribute('class')).toMatch(/(^|\s)open(\s|$)/);
});

// ── Heute / Plan ─────────────────────────────────────────────────────────────────────

test('B20: Schnelle Eingabe in zwei Top-3-Felder verliert nichts', async ({ page }) => {
  const app = await openApp(page);
  await page.getByPlaceholder('Punkt 1').fill('Heute A');
  await page.getByPlaceholder('Morgen 1').fill('Morgen B'); // < 600 ms später
  await page.clock.runFor(700);
  await app.quiet();
  expect(app.fake.get(`top3_${shiftDay(DAY, 1)}`)[0].t).toBe('Morgen B');

  bugOpen('B20');
  expect(app.fake.get(`top3_${DAY}`)?.[0]?.t).toBe('Heute A');
});

test('B13: Kein Null-Tag-Banner, wenn gestern Workout, Mobility und Reha erledigt wurden', async ({ page }) => {
  const y = shiftDay(DAY, -1);
  const rows = {
    [`top3_${y}`]: [{ t: 'Etwas', done: false }, { t: '', done: false }, { t: '', done: false }],
    consistency: { [y]: { mob: true, wo: true } },
    [`wo_session_${y}`]: { ...woSession('Lower', { 0: [{ kg: 16, reps: 8, bw: false, rir: '2' }] }), done: true },
    [`reha_${y}`]: rehaDay({ items: { quad_1_1: true }, log: { quad_pop: 'ja', ext_trend: 'gleich', gait: 'sauber', swelling: 0, pain: 1 } }),
  };
  const app = await openApp(page, { rows });
  await expect(page.locator('#pb-heute h3').first()).toBeVisible();

  bugOpen('B13');
  expect(await page.locator('#pb-heute').innerText()).not.toContain('Null-Tag');
  expect(app.errors).toEqual([]);
});

test('B11: Plan-Wochenleiste zeigt ein To-do am richtigen Wochentag', async ({ page }) => {
  const app = await openApp(page, { rows: { all_todos: [{ id: 'todo_1', text: 'Test-To-do', date: DAY, status: 'pending', source: 'app' }] } });
  await app.tab('plan');
  await expect(page.locator('#pb-plan')).toContainText('Test-To-do');

  bugOpen('B11');
  expect(await page.locator('#pb-plan .week .d b').allTextContents()).toEqual(['0', '0', '1', '0', '0', '0', '0']); // Mi 09.12.
});
