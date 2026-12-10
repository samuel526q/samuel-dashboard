// Unit-Tests für die App-Module v4.1 (ohne Browser): Tag, Zusammenführen, Speicher, Routine-Engine, Reha-Regeln.
// Speicher läuft gegen die Fake-Supabase (nie die echte).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { logicalDay, phaseOf, shift, mondayOf } from '../../js/core/day.js';
import { merge3 } from '../../js/core/merge.js';
import { createStore, QUEUE_KEY } from '../../js/core/store.js';
import * as R from '../../js/features/routine.js';
import * as Reha from '../../js/features/reha.js';
import { FakeSupabase } from '../fake-supabase.mjs';

const fx = n => JSON.parse(readFileSync(new URL(`../fixtures/content/${n}.json`, import.meta.url), 'utf8'));
const C = { routines: fx('routines'), supplements: fx('supplements'), settings: fx('settings'), plan: fx('plan'), workouts: fx('workouts'), reha: fx('reha') };
const at = (day, hhmm) => new Date(`${day}T${hhmm}:00+01:00`);

// ── Tag ──────────────────────────────────────────────────────────────────────────────
test('Logischer Tag: 04:59 = Vortag, 05:00 = neuer Tag, 00:30 = Vortag', () => {
  assert.equal(logicalDay(at('2026-12-10', '04:59')), '2026-12-09');
  assert.equal(logicalDay(at('2026-12-10', '05:00')), '2026-12-10');
  assert.equal(logicalDay(at('2026-12-11', '00:30')), '2026-12-10');
  assert.equal(phaseOf(at('2026-12-10', '06:00')), 'morgen');
  assert.equal(phaseOf(at('2026-12-10', '11:00')), 'tag');
  assert.equal(phaseOf(at('2026-12-10', '20:00')), 'abend');
  assert.equal(phaseOf(at('2026-12-10', '01:00')), 'nacht');
  assert.equal(mondayOf('2026-12-13'), '2026-12-07');
  assert.equal(shift('2026-12-31', 1), '2027-01-01');
});

// ── Zusammenführen (B8) ──────────────────────────────────────────────────────────────
test('merge3: verschiedene Felder geändert → beide bleiben; gleiches Feld → lokal gewinnt; Löschen lokal bleibt gelöscht', () => {
  const base = { _rev: 3, items: { a: { done: true } }, journal: '' };
  const lokal = { _rev: 3, items: { a: { done: true }, b: { done: true } }, journal: '' };
  const remote = { _rev: 4, items: { a: { done: true } }, journal: 'von Claude' };
  assert.deepEqual(merge3(base, lokal, remote), { items: { a: { done: true }, b: { done: true } }, journal: 'von Claude' });
  assert.deepEqual(merge3({ x: 1 }, { x: 2 }, { x: 3 }), { x: 2 });
  assert.deepEqual(merge3({ items: { a: 1, b: 2 } }, { items: { a: 1 } }, { items: { a: 1, b: 2, c: 3 } }), { items: { a: 1, c: 3 } });
});

// ── Speicher ────────────────────────────────────────────────────────────────────────
function memStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m };
}
function fetchFor(fake, state = { offline: false }) {
  return async (url, init = {}) => {
    if (state.offline) throw new TypeError('Failed to fetch');
    const out = fake.handle({ method: init.method || 'GET', url, headers: init.headers || {}, body: init.body ?? null });
    return new Response(out.body ?? '', { status: out.status, headers: out.headers });
  };
}
const cfg = () => ({ url: 'https://fake-supabase.test', key: 'test-key' });

test('Speicher: neuer Key → rev 1; Änderung → rev 2 per Versionsprüfung; nie cfg_*', async () => {
  const fake = new FakeSupabase();
  const s = createStore({ getCfg: cfg, storage: memStorage(), fetchImpl: fetchFor(fake) });
  await s.load(['log_2026-12-10']);
  s.set('log_2026-12-10', { items: { licht: { done: true } } });
  await s.flush();
  assert.equal(fake.get('log_2026-12-10')._rev, 1);
  s.set('log_2026-12-10', { ...s.get('log_2026-12-10'), journal: 'x' });
  await s.flush();
  assert.equal(fake.get('log_2026-12-10')._rev, 2);
  assert.equal(fake.get('log_2026-12-10').journal, 'x');
  const patch = fake.requests.find(r => r.method === 'PATCH');
  assert.match(decodeURIComponent(patch.query), /value->>_rev=eq\.1/);
  assert.equal(s.pending(), 0);
});

test('B8: Claude ändert den Key nach dem Laden → App-Änderung wird zusammengeführt, nichts geht verloren', async () => {
  const fake = new FakeSupabase({ rows: [{ key: 'log_2026-12-10', value: { _rev: 1, items: { aufstehen: { done: true } } } }] });
  const s = createStore({ getCfg: cfg, storage: memStorage(), fetchImpl: fetchFor(fake) });
  await s.load(['log_2026-12-10']);
  fake.set('log_2026-12-10', { _rev: 2, items: { aufstehen: { done: true } }, journal: 'Notiz von Claude' });
  s.set('log_2026-12-10', { ...s.get('log_2026-12-10'), items: { aufstehen: { done: true }, licht: { done: true } } });
  await s.flush();
  const v = fake.get('log_2026-12-10');
  assert.equal(v._rev, 3);
  assert.equal(v.journal, 'Notiz von Claude');
  assert.equal(v.items.licht.done, true);
  assert.deepEqual(s.get('log_2026-12-10').journal, 'Notiz von Claude', 'App zeigt den zusammengeführten Stand');
});

test('B28/S1: offline geschrieben → Warteschlange im Speicher; neuer Start lädt zuerst hoch und zeigt den lokalen Stand', async () => {
  const fake = new FakeSupabase({ rows: [{ key: 'log_2026-12-10', value: { _rev: 1, items: {} } }] });
  const storage = memStorage();
  const net = { offline: false };
  const s1 = createStore({ getCfg: cfg, storage, fetchImpl: fetchFor(fake, net) });
  await s1.load(['log_2026-12-10']);
  net.offline = true;
  s1.set('log_2026-12-10', { items: { licht: { done: true } } });
  await s1.flush();
  assert.equal(s1.pending(), 1);
  assert.match(s1.error, /Sync-Fehler/);
  assert.ok(JSON.parse(storage.getItem(QUEUE_KEY))['log_2026-12-10'], 'Warteschlange liegt im Speicher (B20)');
  // App neu gestartet, wieder online
  net.offline = false;
  const s2 = createStore({ getCfg: cfg, storage, fetchImpl: fetchFor(fake, net) });
  await s2.flush();
  await s2.load(['log_2026-12-10']);
  assert.equal(fake.get('log_2026-12-10').items.licht.done, true);
  assert.equal(s2.get('log_2026-12-10').items.licht.done, true);
  assert.equal(s2.pending(), 0);
});

test('Ohne Zugangsdaten: nichts wird gesendet, Änderung wartet; nach dem Verbinden geht sie raus (B28)', async () => {
  const fake = new FakeSupabase();
  const storage = memStorage();
  let c = { url: '', key: '' };
  const s = createStore({ getCfg: () => c, storage, fetchImpl: fetchFor(fake) });
  s.set('todo_haken', { items: { t_aaaaaaaaaa: { t: 'x' } } });
  await s.flush();
  assert.equal(fake.requests.length, 0);
  assert.match(s.error, /Nicht verbunden/);
  c = cfg();
  await s.flush();
  assert.equal(fake.get('todo_haken').items.t_aaaaaaaaaa.t, 'x');
});

test('Listen-Werte (top3, auch von /morgen geschrieben): holen, zusammenführen, schreiben – ohne _rev', async () => {
  const fake = new FakeSupabase({ rows: [{ key: 'top3_2026-12-11', value: [{ t: 'A', done: false }, { t: '', done: false }, { t: '', done: false }] }] });
  const s = createStore({ getCfg: cfg, storage: memStorage(), fetchImpl: fetchFor(fake) });
  await s.load(['top3_2026-12-11']);
  fake.set('top3_2026-12-11', [{ t: 'A', done: true }, { t: '', done: false }, { t: '', done: false }]); // /morgen hakt ab
  s.set('top3_2026-12-11', [{ t: 'A', done: false }, { t: 'B', done: false }, { t: '', done: false }]);
  await s.flush();
  assert.deepEqual(fake.get('top3_2026-12-11'), [{ t: 'A', done: true }, { t: 'B', done: false }, { t: '', done: false }]);
});

test('B25: kaputtes JSON im Speicher blockiert nicht', async () => {
  const s = createStore({ getCfg: cfg, storage: memStorage({ [QUEUE_KEY]: '{kaputt', v4_cache: 'nope' }), fetchImpl: fetchFor(new FakeSupabase()) });
  assert.equal(s.pending(), 0);
  await s.load(['log_2026-12-10']);
});

// ── Routine-Engine ─────────────────────────────────────────────────────────────────
const model = (over = {}) => R.dayModel({ ...C, log: {}, reha: null, top3Next: null, workoutsDone: {}, tag: '2026-12-10', phase: 'morgen', ...over });

test('Tageslinie morgens: erster offener Knoten ist dran; Mittags-Einnahme nicht vor dem Tag-Abschnitt', () => {
  let m = model();
  assert.equal(m.active.id, 'aufstehen');
  assert.equal(m.satz, 'Aufstehen ist dran.');
  const log = { items: Object.fromEntries(['aufstehen', 'wasser_salz', 'licht', 'stretching', 'meditation'].map(id => [id, { done: true }])) };
  log.items.einnahme_morgen = { done: true };
  m = model({ log });
  assert.equal(m.active.id, 'training', 'Workout ist „Als Nächstes“');
  assert.equal(m.active.workoutId, 'lower_t');
  m = model({ log, workoutsDone: { '2026-12-10': ['lower_t'] } });
  assert.equal(m.active, null, 'Mittags-Einnahme erst ab 11:00');
  assert.equal(m.satz, 'Morgen geschafft.');
  m = model({ log, workoutsDone: { '2026-12-10': ['lower_t'] }, phase: 'tag' });
  assert.equal(m.active.id, 'med_mittag');
});

test('Abends hat der Abend Vorrang vor einem offenen Workout; optionale Meditation zählt nicht', () => {
  const m = model({ phase: 'abend', log: { items: { aufstehen: { done: true }, wasser_salz: { done: true }, einnahme_morgen: { done: true }, licht: { done: true }, stretching: { done: true }, meditation: { done: true }, med_mittag: { done: true } } } });
  assert.equal(m.active.id, 'stimmung');
  assert.ok(m.nodes.find(n => n.id === 'training'), 'Workout-Knoten bleibt sichtbar');
  assert.equal(m.nodes.find(n => n.id === 'meditation_abend').optional, true);
  assert.equal(m.total, 12, '13 Knoten, davon 1 optional');
});

test('Alles erledigt → Ring voll, „Alles durch.“', () => {
  const ids = ['aufstehen', 'wasser_salz', 'licht', 'stretching', 'meditation', 'med_mittag'];
  const m = model({ phase: 'abend', log: { items: { ...Object.fromEntries(ids.map(i => [i, { done: true }])), einnahme_morgen: { done: true } }, mood: { stimmung: 6 }, journal: 'ok' },
    reha: { logged: true }, top3Next: [{ t: 'X' }], workoutsDone: { '2026-12-10': ['lower_t'] } });
  assert.equal(m.allDone, true);
  assert.equal(m.ratio, 1);
  assert.equal(m.satz, 'Alles durch.');
});

test('Einnahmen: einzeln abhaken → erst mit allen aktiven erledigt; alle auf einmal; nochmal = zurück', () => {
  const ids = ['test_med', 'pulver_a'];
  let log = R.toggleDose({}, 'einnahme_morgen', 'test_med', ids);
  assert.equal(model({ log }).nodes.find(n => n.id === 'einnahme_morgen').done, false);
  log = R.toggleDose(log, 'einnahme_morgen', 'pulver_a', ids);
  assert.equal(model({ log }).nodes.find(n => n.id === 'einnahme_morgen').done, true);
  log = R.toggleDoses(log, 'einnahme_morgen', ids);
  assert.equal(model({ log }).nodes.find(n => n.id === 'einnahme_morgen').done, false);
  log = R.toggleDoses(log, 'einnahme_morgen', ids);
  assert.deepEqual(Object.keys(log.items.einnahme_morgen.dosen), ids);
});

test('Koffein-Hinweis: 90 Min nach dem echten Aufstehen, sonst nach der Zielzeit', () => {
  assert.equal(model().blocks[0].hinweise[0].text, 'Koffein ab 10:30');
  const log = R.toggleCheck({}, 'aufstehen', at('2026-12-10', '06:05').getTime());
  assert.equal(model({ log }).blocks[0].hinweise[0].text, 'Koffein ab 07:35');
});

test('Workout des Tages: Wochenziel, Pause nach Trainingstag, Aufholen am Wochenende', () => {
  const p = { wochenziel: 2, reihenfolge: ['lower_t', 'upper_t'] };
  const w = C.workouts;
  assert.equal(R.workoutOfDay({ plan: p, workouts: w, tag: '2026-12-07' }).id, 'lower_t');
  assert.equal(R.workoutOfDay({ plan: p, workouts: w, tag: '2026-12-08', done: { '2026-12-07': ['lower_t'] } }).due, false, 'Pause nach Trainingstag');
  assert.equal(R.workoutOfDay({ plan: p, workouts: w, tag: '2026-12-09', done: { '2026-12-07': ['lower_t'] } }).id, 'upper_t');
  assert.equal(R.workoutOfDay({ plan: p, workouts: w, tag: '2026-12-10', done: { '2026-12-07': ['lower_t'], '2026-12-09': ['upper_t'] } }).grund, 'wochenziel');
  const vier = { wochenziel: 4, reihenfolge: ['a', 'b', 'c', 'd'] };
  assert.equal(R.workoutOfDay({ plan: vier, workouts: { workouts: [] }, tag: '2026-12-12', done: { '2026-12-10': ['a'], '2026-12-11': ['b'] } }).id, 'c', 'Sa: 2 offen, 2 Tage → kein Pausentag');
  assert.deepEqual(R.workoutsDoneOn(null, { split: 'Test Lower', done: true }, w), ['lower_t'], 'alte wo_session zählt');
});

test('Streak: Kern-Morgen oder Training zählt; schlechter Tag mit Minimum zählt; heute offen → ab gestern', () => {
  const core = { items: { aufstehen: { done: true }, licht: { done: true }, meditation: { done: true } } };
  assert.equal(R.dayCounts({ log: core, routines: C.routines }), true);
  assert.equal(R.dayCounts({ log: { items: { aufstehen: { done: true } } }, routines: C.routines }), false);
  assert.equal(R.dayCounts({ log: { schlechterTag: true, mini: { t: 'x', done: true } }, routines: C.routines }), true);
  assert.equal(R.dayCounts({ log: {}, routines: C.routines, consistency: { mob: true } }), true, 'alte App');
  assert.equal(R.streakOf([{ counts: false }, { counts: true }, { counts: true }, { counts: false }]), 2);
  assert.equal(R.streakOf([{ counts: true }, { counts: true }]), 2);
});

// ── Reha (gleiche Regeln wie v3) ─────────────────────────────────────────────────────
function chron(pain, n = 7) {
  return Array.from({ length: 14 }, (_, i) => ({ tag: shift('2026-12-10', i - 13), data: i >= 14 - n ? { logged: true, log: { pain, ext_trend: 'gleich', quad_pop: 'ja', gait: 'sauber' } } : null }));
}
test('Schmerzbremse: 3 Tage Schmerz 4/10 → Rückstufung; 3/10 → keine; Bremse nie über 4', () => {
  const t1 = Reha.defaultTracks(C.reha, '2026-11-01'); t1.tracks.extension.level = 2;
  const n1 = Reha.evaluate(C.reha, t1, chron(4, 3), '2026-12-10');
  assert.ok(n1.some(n => n.type === 'demotion' && n.track === 'extension'));
  assert.equal(t1.tracks.extension.level, 1);
  const t2 = Reha.defaultTracks(C.reha, '2026-11-01'); t2.tracks.extension.level = 2;
  const n2 = Reha.evaluate(C.reha, t2, chron(3, 3), '2026-12-10');
  assert.ok(!n2.some(n => n.type === 'demotion'), 'keine Rückstufung bei 3/10');
  assert.ok(t2.tracks.extension.level >= 2);
  assert.equal(Reha.bremse({ schmerzBremse: 6 }), 4);
});
test('Reha-XP: Knie-Check +25, Streak ab 60 XP pro Tag', () => {
  const tracks = Reha.defaultTracks(C.reha, '2026-11-01');
  const x = Reha.nextXp({ days: { '2026-12-08': 60, '2026-12-09': 70 } }, '2026-12-10', { logged: true, items: {}, counters: {}, log: {} }, C.reha, tracks);
  assert.equal(x.days['2026-12-10'], 25);
  assert.equal(x.xp, 155);
  assert.equal(x.streak, 0);
  const y = Reha.nextXp(x, '2026-12-10', { logged: true, items: {}, counters: { ext_1_3: 3 }, log: { quad_pop: 'ja' } }, C.reha, tracks);
  assert.ok(y.days['2026-12-10'] >= 60);
  assert.equal(y.streak, 3);
  assert.ok(y.badges.includes('streak3') && y.badges.includes('quadpop'));
});
