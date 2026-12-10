// Workout-Logik v4.1 (rein): Plan → heutiges Training, Sätze, Rekord (B21), Doppelprogression, Änderungen nur heute.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as W from '../../js/features/workout.js';

const fx = n => JSON.parse(readFileSync(new URL(`../fixtures/content/${n}.json`, import.meta.url), 'utf8'));
const EX = fx('exercises'), WO = fx('workouts');
const lower = WO.workouts.find(w => w.id === 'lower_t');

test('Plan → Training: Übungen aus den Slots, Zuhause nimmt die Alternative, Ziel-kg aus wo_state vor Plan-kg', () => {
  const gym = W.planSession(lower, { ort: 'gym', state: { ziele: { squat_a: { kg: 42.5 } } } });
  assert.deepEqual(gym.uebungen.map(u => u.ex), ['squat_a', 'hinge_a', 'iso_a']);
  assert.equal(gym.uebungen[0].kg, 42.5);
  assert.equal(gym.uebungen[1].kg, 60);
  assert.equal(gym.uebungen[2].sek, 45);
  const home = W.planSession(lower, { ort: 'zuhause' });
  assert.equal(home.uebungen[0].ex, 'squat_home');
  assert.equal(W.activeIdx(gym), 0);
});

test('Sätze: Vorschlag = letzter Satz; Ziel erreicht → nächste Übung aktiv; − Satz löscht überzählige', () => {
  let w = W.planSession(lower, {});
  assert.deepEqual(W.vorschlag(w.uebungen[0]), { kg: 40, reps: 8 });
  for (let k = 0; k < 4; k++) w = W.logSet(w, 0, { kg: 40, reps: 7 }, null);
  assert.equal(W.activeIdx(w), 1);
  assert.deepEqual(W.vorschlag(w.uebungen[0]), { kg: 40, reps: 7 });
  w = W.minusSatz(w, 0);
  assert.equal(w.uebungen[0].zielSaetze, 3);
  assert.equal(W.logged(w.uebungen[0]), 3);
  w = W.plusSatz(w, 0);
  assert.equal(W.activeIdx(w), 0);
});

test('B21: Rekord-Markierung gegen den Stand vor dem Satz (auch frühere Sätze heute)', () => {
  const st = { records: { squat_a: { kg: 40, reps: 8 } } };
  let w = W.planSession(lower, {});
  w = W.logSet(w, 0, { kg: 40, reps: 8 }, st);
  assert.ok(!w.uebungen[0].saetze[0].pr, 'gleich ist kein Rekord');
  w = W.logSet(w, 0, { kg: 42.5, reps: 6 }, st);
  assert.equal(w.uebungen[0].saetze[1].pr, true);
  w = W.logSet(w, 0, { kg: 42.5, reps: 6 }, st);
  assert.ok(!w.uebungen[0].saetze[2].pr, 'Wiederholung des Rekords heute ist keiner');
  w = W.logSet(w, 1, { kg: 50, reps: 5 }, st);
  assert.ok(!w.uebungen[1].saetze[0].pr, 'erster Eintrag überhaupt ist kein Rekord-Moment');
});

test('Doppelprogression: oben im Bereich → +2,5 kg; Reserve RIR ≥ 2 → hoch; sonst angleichen; Zeit-Übungen nie', () => {
  const u = { reps: { min: 6, max: 8 }, saetze: [{ kg: 40, reps: 8, rir: '1' }, { kg: 40, reps: 8, rir: '1' }] };
  assert.deepEqual(W.progression(u), { type: 'up', kg: 42.5 });
  assert.deepEqual(W.progression({ reps: { min: 6, max: 8 }, saetze: [{ kg: 40, reps: 6, rir: '2' }] }), { type: 'up', kg: 42.5 });
  assert.deepEqual(W.progression({ reps: { min: 6, max: 8 }, saetze: [{ kg: 37.5, reps: 6, rir: '0' }] }), { type: 'match', kg: 37.5 });
  assert.deepEqual(W.progression({ reps: { min: 6, max: 8 }, saetze: [{ kg: 8, reps: 8 }] }), { type: 'up', kg: 9.25 });
  assert.equal(W.progression({ sek: 45, saetze: [{ kg: 0, reps: 45 }] }), null);
});

test('Abschluss: fertig, Ziele/Rekorde/Verlauf in wo_state; Plan-Objekt unverändert', () => {
  const planVorher = JSON.stringify(lower);
  let w = W.planSession(lower, {});
  for (let k = 0; k < 4; k++) w = W.logSet(w, 0, { kg: 40, reps: 8 }, null);
  w = W.setRir(w, 0, 3, '2');
  const { wkt, state, changes } = W.finish(w, {}, '2026-12-10');
  assert.equal(wkt.fertig, true);
  assert.deepEqual(changes, [{ ex: 'squat_a', type: 'up', kg: 42.5 }]);
  assert.deepEqual(state.ziele.squat_a, { kg: 42.5, seit: '2026-12-10' });
  assert.deepEqual(state.records.squat_a, { kg: 40, reps: 8, tag: '2026-12-10' });
  assert.equal(state.verlauf.squat_a[0].saetze.length, 4);
  assert.equal(JSON.stringify(lower), planVorher);
});

test('Nur heute: tauschen, einfügen, weglassen, umsortieren – mit Übungs-ids und Spur fürs Log', () => {
  let w = W.planSession(lower, {});
  w = W.swap(w, 0, 'squat_home', { ziele: { squat_home: { kg: 20 } } });
  assert.equal(w.uebungen[0].ex, 'squat_home');
  assert.equal(w.uebungen[0].getauscht, 'squat_a');
  assert.equal(w.uebungen[0].kg, 20);
  w = W.swap(w, 0, 'squat_a', {});
  assert.equal(w.uebungen[0].getauscht, undefined, 'zurückgetauscht = keine Spur');
  w = W.insert(w, 1, 'pull_a', EX, {});
  assert.equal(w.uebungen[1].ex, 'pull_a');
  assert.equal(w.uebungen[1].eingefuegt, true);
  w = W.remove(w, 2);
  assert.deepEqual(w.entfernt, ['s2']);
  w = W.move(w, 2, 0);
  assert.deepEqual(w.uebungen.map(u => u.ex), ['iso_a', 'squat_a', 'pull_a']);
});

test('Tausch-Liste: gleiche Bewegung/Alternativen oben, Suche über alle', () => {
  const { oben, rest } = W.swapListe(EX, 'squat_a');
  assert.deepEqual(oben.map(e => e.id), ['squat_home']);
  assert.ok(rest.length > 3);
  assert.deepEqual(W.swapListe(EX, 'squat_a', 'hüft').rest.map(e => e.id), ['hinge_a']);
});

test('Alte Rekorde (wo_records nach Namen) werden einmal nach Übungs-id übernommen', () => {
  const st = W.migrateRecords({}, { 'Alte Test-Kniebeuge': { kg: 50, reps: 5, date: '2026-08-20' }, 'Unbekannt': { kg: 1, reps: 1 } }, EX);
  assert.deepEqual(st.records.squat_a, { kg: 50, reps: 5, tag: '2026-08-20' });
  assert.equal(st._migriert, 'v4-1');
  assert.deepEqual(W.migrateRecords(st, { 'Alte Test-Kniebeuge': { kg: 99, reps: 1 } }, EX).records.squat_a.kg, 50);
});

test('Warm-up-Knoten: Bibliothek + eigene Primer des Workouts, Block „warmup“ zählt nicht zu den Übungen', () => {
  const WU = fx('warmups');
  const lo = W.warmupSteps(lower, WU);
  assert.equal(lo.titel, WU.kategorien.find(k => k.id === 'lower_gym').titel);
  assert.ok(lo.schritte.length >= 1);
  const upper = WO.workouts.find(w => w.id === 'upper_t');
  assert.deepEqual(W.planSession(upper, {}).uebungen.map(u => u.ex), ['pull_a', 'push_a']);
  const up = W.warmupSteps(upper, WU);
  assert.equal(up.titel, 'Aufwärmen');
  assert.deepEqual(up.schritte.map(s => [s.ex, s.dosis]), [['mob_a', '2 × 10']]);
  assert.equal(W.warmupSteps({ id: 'x', bloecke: [] }, WU), null);
});
