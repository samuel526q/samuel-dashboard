// Spiegel: Inhalt, Format, „nur bei Änderung schreiben“, atomar.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { setup, FILES, tempDir, API_KEY, listAll } from './_helpers.mjs';
import { runMirror } from '../../sync/lib/engine.mjs';
import { writeAtomic } from '../../sync/lib/fsutil.mjs';
import { logicalDay, addDays, fmtTag } from '../../sync/lib/day.mjs';

const STAND_RE = /^> Stand: \d{2}\.\d{2}\.\d{4} \d{2}:\d{2} · automatisch vom Sync-Dienst, nicht bearbeiten\n\n# /;
const sleep = ms => new Promise(r => setTimeout(r, ms));

test('Spiegel wird geschrieben und ist korrekt formatiert', async () => {
  const t = await setup({ cfg: { heartbeat: false } });
  try {
    const today = logicalDay();
    const r = await runMirror(t.cfg);
    assert.equal(r.ok, true, r.error);
    assert.deepEqual(r.geschrieben.sort(), Object.values(FILES).sort());

    for (const f of ['workout', 'routine', 'reha']) assert.match(t.read(f), STAND_RE, `${f}: Kopfzeile`);

    const w = t.read('workout');
    assert.match(w, /Nächstes Workout laut App: \*\*Upper\*\* \(alter Plan `wo_current`\) · zuletzt: Lower/); // ohne cfg_plan: Rückfall
    assert.match(w, new RegExp(`### ${fmtTag(addDays(today, -2))} · Lower · 2 Sätze`));
    assert.match(w, /\*\*Goblet Squat\*\* \(Ziel 3 × 8–10 · 20 kg\): 20 kg × 10 \(RIR 2\) · 20 kg × 9 \(RIR 1\)/);
    assert.match(w, /\*\*Hamstring Curl\*\* \(Ziel 3 × 10–12 · 30 kg\): keine Sätze\n  - Notiz: Test-Notiz Maschine belegt/);
    assert.match(w, /- Nicht geloggt: Plank/);
    assert.match(w, /\*\*Dips\*\* \(Ziel 3 × 8 · BW\): BW × 8 · BW × bis Versagen/);
    assert.match(w, /\| 1 \| Goblet Squat \| 3 × 8–10 · 20 kg \|/);
    assert.match(w, /\| 2 \| Plank \(optional\) \| 2 × 45s · BW \|/);
    assert.match(w, /\| Goblet Squat \| 20 kg × 10 \| .* \| Sessions \|/, 'Bestwert aus Sessions schlägt wo_records');

    const r2 = t.read('routine');
    assert.match(r2, /## Übersicht \(heute zuerst\)/);
    assert.equal((r2.match(/^\| (Mo|Di|Mi|Do|Fr|Sa|So) /gm) || []).length, 14, '14 Tage in der Übersicht');
    assert.match(r2, /- Morgenroutine 2\/5: Aufstehen zur festen Zeit, 45 Min Hauptprojekt/);
    assert.match(r2, /- Mobility 2\/16: Cat-Cow, Tibialis Raises/);
    assert.match(r2, /- Top 3: \[x\] Test-Aufgabe A · \[ \] Test-Aufgabe B\n/);
    assert.match(r2, /- Stimmung 6\/10 · Energie 7\/10/);
    assert.match(r2, /- Abend: Meditation ja · Knie-Streckung \+ Kühlen nein/);
    assert.match(r2, /- Journal:\n  > Synthetischer Testeintrag\.\n  > Zweite Zeile\./);
    assert.match(r2, /- Genommen: Kreatin \(08:00\)/);
    assert.match(r2, /- Nicht vorrätig: Omega-3 Algenöl/);

    const rh = t.read('reha');
    assert.match(rh, /\| Streckung \| 1 \/ 2 \|/);
    assert.match(rh, /\| Quad \| 2 \/ 1 \|/);
    assert.match(rh, /Freigaben: Physio nein · Arzt ja/);
    assert.match(rh, /XP gesamt: 120 · Streak: 1 Tag \(/);
    assert.match(rh, /- Erledigt \(2\): Test-Dehnung \(Streckung\), Test-Quad \(Quad\)/);
    assert.match(rh, /- Zähler: Test-Runden \(Streckung\): 1\/2/);
    assert.match(rh, /- Knie-Check: Quad-Pop ja · Streckung gleich · Gang sauber · Schwellung 1 · Schmerz 2\/10/);
    assert.doesNotMatch(rh, new RegExp(fmtTag(addDays(today, -3))), 'leerer Reha-Tag fehlt');

    const j = JSON.parse(t.read('json'));
    assert.equal(j.heute, today);
    assert.equal(j.training.naechstes, 'Upper');
    assert.equal(j.letzteWorkouts.length, 2);
    assert.equal(j.letzteWorkouts[0].tag, addDays(today, -2));
    assert.equal(j.letzteWorkouts[0].saetze, 2);
    assert.equal(j.routineHeute.tag, today);
    assert.equal(j.routineHeute.morgenroutine.erledigt, 2);
    assert.equal(j.routineGestern.journal, true);
    assert.equal(j.reha.tage[today].knieCheck, true);
    assert.equal(j.supplements.heute, true);
    assert.ok(j.stand && j.sync.geprueft);
    assert.doesNotMatch(t.read('json'), /Synthetischer Testeintrag/, 'Journal-Text nur in der .md, nicht im JSON');
  } finally { await t.cleanup(); }
});

test('leere Sessions (Phantom, Legacy) fehlen im Workout-Log', async () => {
  const t = await setup({ cfg: { heartbeat: false } });
  try {
    await runMirror(t.cfg);
    const w = t.read('workout');
    const today = logicalDay();
    assert.doesNotMatch(w, new RegExp(`### ${fmtTag(addDays(today, -1))}`), 'Phantom-Session von gestern');
    assert.doesNotMatch(w, /Phantom Press/);
    assert.doesNotMatch(w, /12\.05\.2026/);
    assert.match(w, /Sessions mit Sätzen: 2/);
  } finally { await t.cleanup(); }
});

test('unverändert → Dateien werden nicht neu geschrieben (mtime), auch wenn nur die Stand-Zeile abweicht', async () => {
  const t = await setup({ cfg: { heartbeat: false } });
  try {
    await runMirror(t.cfg);
    const mt = () => Object.fromEntries(Object.values(FILES).map(f => [f, fs.statSync(t.file(f)).mtimeMs]));
    // Stand-Zeile künstlich verändern: Inhalt sonst gleich → trotzdem nicht neu schreiben.
    const wf = t.file('workout');
    fs.writeFileSync(wf, fs.readFileSync(wf, 'utf8').replace(/^> Stand: [^·]+·/, '> Stand: 01.01.2026 00:00 ·'));
    const before = mt();
    await sleep(40);
    const r = await runMirror(t.cfg);
    assert.equal(r.ok, true);
    assert.deepEqual(r.geschrieben, []);
    assert.deepEqual(mt(), before);

    // Eine echte Änderung → nur die betroffene Datei (+ JSON) wird neu geschrieben.
    const today = logicalDay();
    t.fake.set(`r_${today}`, { 0: true, 1: true, 4: true }, new Date().toISOString());
    await sleep(40);
    const r2 = await runMirror(t.cfg);
    assert.deepEqual(r2.geschrieben.sort(), [FILES.routine, FILES.json].sort());
    const after = mt();
    assert.equal(after[FILES.workout], before[FILES.workout]);
    assert.equal(after[FILES.reha], before[FILES.reha]);
    assert.notEqual(after[FILES.routine], before[FILES.routine]);
    assert.match(t.read('routine'), /Morgenroutine 3\/5/);
    assert.match(t.read('workout'), /^> Stand: 01\.01\.2026 00:00 ·/, 'unveränderte Datei behält ihre alte Stand-Zeile');
  } finally { await t.cleanup(); }
});

test('atomar: keine .tmp-Reste, auch nicht bei Schreibfehler', async () => {
  const t = await setup({ cfg: { heartbeat: false } });
  try {
    await runMirror(t.cfg);
    await runMirror(t.cfg);
    assert.deepEqual(fs.readdirSync(t.mirror).filter(f => f.endsWith('.tmp')), []);
    assert.deepEqual(listAll(t.ws).filter(f => f.endsWith('.tmp')), []);
  } finally { await t.cleanup(); }

  const dir = tempDir();
  try {
    const target = path.join(dir, 'ziel.md');
    fs.mkdirSync(target); // Umbenennen auf einen Ordner schlägt fehl
    await assert.rejects(writeAtomic(target, 'x'));
    assert.deepEqual(fs.readdirSync(dir), ['ziel.md']);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('Zugangsdaten landen in keiner geschriebenen Datei', async () => {
  const t = await setup({ cfg: { heartbeat: false } });
  try {
    await runMirror(t.cfg);
    for (const f of listAll(t.ws)) {
      if (f.includes(`${path.sep}.secrets${path.sep}`)) continue;
      const s = fs.readFileSync(f, 'utf8');
      assert.ok(!s.includes(API_KEY), `Key in ${f}`);
      assert.ok(!s.includes(t.srv.url), `URL in ${f}`);
    }
  } finally { await t.cleanup(); }
});
