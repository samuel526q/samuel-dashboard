// Spiegel: wkt_<tag> (App v4.1) landet mit Übungsnamen, Tausch-/Einfüge-Spur und Zielen im Workout-Log für Claude.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build, collectSessions, fromWkt } from '../../sync/lib/format/workout.mjs';

const fx = n => JSON.parse(readFileSync(new URL(`../fixtures/content/${n}.json`, import.meta.url), 'utf8'));
const data = {
  cfg_exercises: fx('exercises'), cfg_workouts: fx('workouts'),
  wo_state: { ziele: { squat_a: { kg: 42.5, seit: '2026-12-09' } } },
  'wkt_2026-12-09': {
    _rev: 4, workout: 'lower_t', fertig: true, entfernt: ['s3'], notiz: 'gut',
    uebungen: [
      { slot: 's1', ex: 'squat_home', getauscht: 'squat_a', zielSaetze: 3, reps: { min: 6, max: 8 }, kg: 20, saetze: [{ kg: 20, reps: 8, rir: '2' }], notiz: '' },
      { slot: null, ex: 'pull_a', eingefuegt: true, zielSaetze: 2, reps: { min: 8, max: 10 }, saetze: [{ kg: 30, reps: 10 }, null], notiz: 'leicht' },
      { slot: 's2', ex: 'hinge_a', zielSaetze: 4, saetze: [] },
    ],
  },
};

test('wkt_<tag> → Normalform mit Namen aus cfg_exercises, Spur im Notizfeld, leere Sätze zählen nicht', () => {
  const s = fromWkt('2026-12-09', data['wkt_2026-12-09'], data);
  assert.equal(s.split, 'Test Lower');
  assert.equal(s.abgeschlossen, true);
  assert.equal(s.uebungen[0].name, 'Test-Kniebeuge zu Hause');
  assert.match(s.uebungen[0].notiz, /heute statt Test-Kniebeuge/);
  assert.match(s.uebungen[1].notiz, /heute eingefügt · leicht/);
  assert.equal(s.uebungen[1].saetze.length, 1);
  assert.match(s.notiz, /heute weggelassen: Test-Halten/);
  assert.equal(collectSessions(data).length, 1);
});

test('Workout-Log: Session aus wkt_ und Ziel-Gewichte aus wo_state stehen drin', () => {
  const out = build(data, { today: '2026-12-10' });
  const md = out.md || out.markdown || String(out);
  assert.match(md, /Test Lower · 2 Sätze · abgeschlossen/);
  assert.match(md, /Test-Kniebeuge zu Hause/);
  assert.match(md, /Nächste Ziel-Gewichte/);
  assert.match(md, /42,5 kg/);
});
