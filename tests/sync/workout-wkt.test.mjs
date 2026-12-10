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

// Fix 10.12.2026: „nächstes Workout“ kam aus dem alten wo_current (3-Tage-Plan). Jetzt dieselbe Regel wie die App.
import { naechstesWorkout } from '../../sync/lib/format/workout.mjs';
const planDaten = (extra = {}) => ({ cfg_exercises: fx('exercises'), cfg_workouts: fx('workouts'), cfg_plan: fx('plan'), wo_current: 'Upper', wo_last: 'Lower', ...extra });

test('Nächstes Workout aus cfg_plan: ohne Training diese Woche → erstes der Reihenfolge, heute', () => {
  const out = build(planDaten(), { today: '2026-12-07' });
  assert.equal(out.json.training.naechstes, 'Test Lower');
  assert.equal(out.json.training.naechstesId, 'lower_t');
  assert.equal(out.json.training.naechstesWann, 'heute');
  assert.match(out.md, /Nächstes Workout laut App: \*\*Test Lower\*\* \(heute\)/);
  assert.doesNotMatch(out.md, /\*\*Upper\*\*/, 'alter wo_current wird ignoriert, wenn cfg_plan da ist');
  assert.match(out.md, /## Plan \(`cfg_plan`\)/);
  assert.match(out.md, /### Test Lower \(als Nächstes dran\)/);
});

test('Nächstes Workout: heute Lower fertig → Upper nach einem Pausentag; Entwurf wird genannt', () => {
  const d = planDaten({
    cfg_plan: { ...fx('plan'), entwurf: true },
    'wkt_2026-12-07': { workout: 'lower_t', fertig: true, uebungen: [{ ex: 'squat_a', saetze: [{ kg: 40, reps: 8 }] }] },
  });
  const nx = naechstesWorkout(d, '2026-12-07');
  assert.deepEqual({ id: nx.id, tag: nx.tag, wann: nx.wann, entwurf: nx.entwurf }, { id: 'upper_t', tag: '2026-12-09', wann: 'Mi 09.12.', entwurf: true });
  const out = build(d, { today: '2026-12-07' });
  assert.equal(out.json.training.naechstesWann, 'Mi 09.12., Plan-Entwurf');
  assert.match(out.md, /\*\*Test Upper\*\* \(Mi 09\.12\., Plan-Entwurf\) · zuletzt: Test Lower/);
  assert.match(out.md, /## Plan \(`cfg_plan`, \*\*Entwurf\*\*\)/);
});

test('Nächstes Workout: ohne cfg_plan Rückfall auf wo_current, klar als alt markiert', () => {
  const d = planDaten(); delete d.cfg_plan;
  const out = build(d, { today: '2026-12-07' });
  assert.equal(out.json.training.naechstes, 'Upper');
  assert.match(out.md, /\*\*Upper\*\* \(alter Plan `wo_current`\) · zuletzt: Lower/);
});
