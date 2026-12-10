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

test('Zuhause: Objekt-Variante erbt vom Gym-Slot (ohne kg), eigener Fortschritt unter „<id>@zuhause“', () => {
  const st = { ziele: { hinge_a: { kg: 70 }, 'squat_home@zuhause': { kg: 8 } } };
  const h = W.planSession(lower, { ort: 'zuhause', state: st });
  assert.deepEqual(h.uebungen.map(u => [u.ex, u.ort]), [['squat_home', 'zuhause'], ['hinge_a', 'zuhause'], ['iso_a', 'zuhause']]);
  assert.equal(h.uebungen[0].kg, 8);
  assert.equal(h.uebungen[1].kg, null, 'Gym-Gewicht 60/70 kg gilt zu Hause nicht');
  assert.deepEqual(h.uebungen[1].reps, { min: 12, max: 20 });
  assert.equal(h.uebungen[1].hinweis, 'Test-Hinweis zuhause');
  assert.equal(h.uebungen[2].sek, 45);
  let w = h;
  for (let k = 0; k < 3; k++) w = W.logSet(w, 1, { kg: 7.5, reps: 20 }, st);
  const { state, changes } = W.finish(w, st, '2026-12-10');
  assert.equal(state.ziele.hinge_a.kg, 70, 'Gym-Ziel bleibt');
  assert.equal(state.ziele['hinge_a@zuhause'].kg, 8.75);
  assert.deepEqual(state.records['hinge_a@zuhause'], { kg: 7.5, reps: 20, tag: '2026-12-10' });
  assert.equal(state.records.hinge_a, undefined);
  assert.equal(state.verlauf['hinge_a@zuhause'][0].saetze.length, 3);
  assert.equal(changes[0].key, 'hinge_a@zuhause');
  assert.equal(W.stKey({ ex: 'a' }, 'gym'), 'a');
});

test('Zuhause: Tausch-Liste und Warm-up nur mit Ausstattung von zu Hause', () => {
  const eq = W.homeEquipment(null);
  assert.deepEqual(eq, W.HOME_DEFAULT);
  assert.deepEqual(W.homeEquipment({ zuhause: { equipment: ['bw'] } }), ['bw']);
  const alle = W.swapListe(EX, 'squat_a', '');
  const heim = W.swapListe(EX, 'squat_a', '', eq);
  assert.ok([...alle.oben, ...alle.rest].some(e => e.id === 'hinge_a'));
  assert.ok(![...heim.oben, ...heim.rest].some(e => e.id === 'hinge_a'), 'Gym-Übung fehlt zu Hause');
  assert.ok(heim.oben.some(e => e.id === 'squat_home'));
  const wu = { kategorien: [{ id: 'k', titel: 'K', varianten: { a: { minuten: 5, schritte: [{ id: 's1', ex: 'hinge_a' }, { id: 's2', ex: 'squat_a' }, { id: 's3', name: 'Kreisen' }] } } }] };
  const wo = { id: 'x', warmup: 'k', bloecke: [] };
  assert.deepEqual(W.warmupSteps(wo, wu, 'gym', { exercises: EX }).schritte.map(s => s.ex || s.name), ['hinge_a', 'squat_a', 'Kreisen']);
  assert.deepEqual(W.warmupSteps(wo, wu, 'zuhause', { exercises: EX, equipment: eq }).schritte.map(s => s.ex || s.name), ['squat_a', 'Kreisen']);
});
