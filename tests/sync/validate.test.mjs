// Validator der App-Inhalte (js/core/validate.js): dieselbe Prüfung läuft in der App und im Sync-Dienst.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { NAMES, validate, validateAll, stripMeta, stableStringify, sameContent, cfgKey, nameOfKey, describe } from '../../js/core/validate.js';

const load = n => JSON.parse(fs.readFileSync(new URL(`../fixtures/content/${n}.json`, import.meta.url), 'utf8'));
const all = () => Object.fromEntries(NAMES.map(n => [n, load(n)]));
const has = (errs, re) => assert.ok(errs.some(e => re.test(e)), `erwartet ${re}, bekommen:\n${errs.join('\n')}`);

test('synthetische Test-Inhalte sind zusammen gültig; Verwaltungsfelder stören nicht', () => {
  const c = all();
  c.exercises = { _rev: 3, _updated_by: 'claude', _updated_at: '2026-12-09T10:00:00Z', _schema: 1, _migriert: 'v4-1', ...c.exercises };
  c.reha._v = 1; // altes Feld aus reha_plan
  assert.deepEqual(validateAll(c), { ok: true, fehler: Object.fromEntries(NAMES.map(n => [n, []])) });
});

test('Tippfehler im Feldnamen, falscher Typ, falsches Format → klare Meldung mit Pfad', () => {
  const s = load('settings'); s.aufsthen = '09:00'; s.tagesgrenze = '5'; s.phasen.abend = '8 Uhr';
  const e = validate('settings', s);
  has(e, /^aufsthen: unbekanntes Feld/);
  has(e, /^tagesgrenze: muss eine ganze Zahl sein/);
  has(e, /^phasen\.abend: „8 Uhr“ hat das falsche Format \(HH:MM\)/);
  assert.ok(!e.some(x => /^aufstehen:/.test(x)), 'aufstehen ist noch da → kein Fehler dazu');
});

test('Übungen: doppelte id, unbekannte Alternative, min > max, falsches Equipment', () => {
  const x = load('exercises');
  x.exercises[1].id = 'squat_a';
  x.exercises[2].alternativen = ['gibts_nicht'];
  x.exercises[3].vorgabe.reps = { min: 12, max: 8 };
  x.exercises[4].equipment = ['hantel'];
  const e = validate('exercises', x);
  has(e, /^exercises\[4:push_a\]\.equipment\[0\]: „hantel“ ist nicht erlaubt/);
  // Regeln laufen erst, wenn die Form stimmt:
  x.exercises[4].equipment = ['gym'];
  const e2 = validate('exercises', x);
  has(e2, /Übungs-id „squat_a“ kommt doppelt vor/);
  has(e2, /exercises\[2:hinge_a\]\.alternativen: Übung „gibts_nicht“ gibt es nicht/);
  has(e2, /exercises\[3:pull_a\]\.vorgabe\.reps: min \(12\) ist größer als max \(8\)/);
});

test('Workouts verweisen auf Übungen; Plan auf Workouts (Verweise über validateAll)', () => {
  const c = all();
  c.workouts.workouts[0].bloecke[0].slots[0].ex = 'kniebeuge_neu';
  c.workouts.workouts[0].bloecke[0].slots[0].zuhause = 'auch_neu';
  c.plan.reihenfolge.push('athletik_t');
  const r = validateAll(c);
  assert.equal(r.ok, false);
  has(r.fehler.workouts, /workouts\[0:lower_t\]\.bloecke\[0\]\.slots\[0:s1\]\.ex: Übung „kniebeuge_neu“ gibt es nicht/);
  has(r.fehler.workouts, /\.zuhause: Übung „auch_neu“ gibt es nicht/);
  has(r.fehler.plan, /reihenfolge\[2\]: Workout „athletik_t“ gibt es nicht/);
  assert.deepEqual(r.fehler.exercises, []);
  // ohne Übungen im Kontext wird der Verweis nicht geprüft
  assert.deepEqual(validate('workouts', c.workouts, {}), []);
});

test('Routinen: Pflichtfelder je Typ, Verweise auf Supplements und Flows, doppelte Item-ids', () => {
  const c = all();
  // v4.1-Fixture hat keine Flows/alten Typen mehr → hier gezielt ergänzen (Validator kennt sie weiter)
  c.routines.flows = [{ id: 'mobility', title: 'Mobility', varianten: { voll: { minuten: 18, schritte: [
    { id: 'm1', ex: 'mob_a', dosis: '60 s' }, { id: 'm2', ex: 'mob_b' }, { id: 'm3', name: 'Frei' }] } } }];
  const items = c.routines.blocks[0].items;
  items.push({ id: 'med_morgen', type: 'dose', ref: 'unbekannt', zeit: 'morgen' });   // dose → Supplement fehlt
  items.push({ id: 'block1', type: 'timer', label: 'Block 1' });                     // minuten fehlt
  items.push({ id: 'mobility', type: 'flow', ref: 'yoga' });                         // Flow fehlt
  c.routines.blocks[2].items[0].id = 'aufstehen';                                    // doppelt
  c.routines.flows[0].varianten.voll.schritte[2] = { id: 'm3', dosis: '30 s' };      // weder ex noch name
  c.routines.blocks[1].items.push({ id: 'top3', type: 'top3', days: ['mo', 'feiertag'] });
  const e = validateAll(c).fehler.routines;
  has(e, /blocks\[1:tag\]\.items\[2:top3\]\.days: \["mo","feiertag"\] ist nicht erlaubt/);
  c.routines.blocks[1].items[2].days = ['mo', 'mi'];
  const e2 = validateAll(c).fehler.routines;
  has(e2, /Item-id „aufstehen“ kommt doppelt vor/);
  has(e2, /items\[\d+:med_morgen\]\.ref: Supplement „unbekannt“ gibt es nicht/);
  has(e2, /items\[\d+:block1\]\.minuten: fehlt \(Typ timer\)/);
  has(e2, /items\[\d+:mobility\]\.ref: Flow „yoga“ gibt es nicht/);
  has(e2, /schritte\[2:m3\]: braucht „ex“ \(Übungs-id\) oder „name“/);
});

test('Reha: Schmerzbremse Pflicht, id-Kürzel passt zum Track, timer/counter brauchen ihre Zahl', () => {
  const r = load('reha'); delete r.schmerzBremse;
  has(validate('reha', r), /^schmerzBremse: fehlt$/);
  const r2 = load('reha');
  const ex = r2.tracks[0].levels[0].ex;
  ex[0].id = 'quad_9_9';
  const t = ex.find(e => e.type === 'timer'); delete t.timer;
  const e = validate('reha', r2);
  has(e, /Kürzel „quad“ passt nicht zum Track „extension“/);
  has(e, /\.timer: fehlt \(Typ timer, Sekunden\)/);
});

test('kaputte Grundform: kein Objekt, Liste fehlt, unbekannter Inhalt', () => {
  has(validate('plan', null), /darf nicht leer/);
  has(validate('plan', []), /muss ein Objekt/);
  has(validate('supplements', {}), /^items: fehlt$/);
  has(validate('wetter', {}), /unbekannter Inhalt „wetter“/);
  has(validate('plan', { ...load('plan'), _rev: 0 }), /^_rev: 0 ist zu klein/);
});

test('Hilfsfunktionen: Keys, Meta entfernen, stabiler Vergleich, Kurzbeschreibung', () => {
  assert.equal(cfgKey('plan'), 'cfg_plan');
  assert.equal(nameOfKey('cfg_reha'), 'reha');
  assert.equal(nameOfKey('cfg_wetter'), null);
  assert.equal(nameOfKey('reha_plan'), null);
  assert.deepEqual(stripMeta({ _rev: 2, a: 1 }), { a: 1 });
  assert.equal(stableStringify({ b: [2, { d: 1, c: 0 }], a: 1 }), '{"a":1,"b":[2,{"c":0,"d":1}]}');
  assert.ok(sameContent({ _rev: 1, a: { x: 1, y: 2 } }, { a: { y: 2, x: 1 }, _rev: 7, _updated_by: 'app' }));
  assert.ok(!sameContent({ a: 1 }, { a: 2 }));
  assert.equal(describe('plan', load('plan')), '2×/Woche · lower_t → upper_t');
  assert.equal(describe('reha', load('reha')), '6 Tracks · Schmerzbremse ab 4/10');
});

test('Zuhause-Variante: Übungs-id oder Objekt; Ausstattung in den Einstellungen', () => {
  const c = all();
  const sl = c.workouts.workouts[0].bloecke[0].slots[0];
  sl.zuhause = { ex: 'squat_home', reps: { min: 12, max: 20 }, notiz: 'x' };
  c.settings.zuhause = { equipment: ['bw', 'db', 'bar', 'miniband'], kgMax: 15 };
  assert.equal(validateAll(c).ok, true);
  sl.zuhause = { ex: 'gibts_nicht' };
  has(validateAll(c).fehler.workouts, /\.zuhause: Übung „gibts_nicht“ gibt es nicht/);
  sl.zuhause = { wdh: 3 };
  c.settings.zuhause = { equipment: ['hantelbank'] };
  const r = validateAll(c);
  has(r.fehler.workouts, /wdh: unbekanntes Feld/);
  has(r.fehler.settings, /zuhause\.equipment\[0\]: „hantelbank“ ist nicht erlaubt/);
  sl.zuhause = { reps: { min: 9, max: 5 } };
  has(validateAll(c).fehler.workouts, /zuhause\.reps: min ist größer als max/);
});
