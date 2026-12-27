// Inhalte als Daten (I2): Code/app-inhalte/<name>.json ↔ Supabase cfg_<name>.
// Versionsprüfung, Konflikte, _versionen, sync_notice, watch, CLI. Alle Inhalte sind synthetisch (tests/fixtures/content).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { setupContent, runCli, waitFor, beforeRequest, fixture, syntheticRows, CONTENT_NAMES, API_KEY } from './_helpers.mjs';
import { syncContent, hashOf, MAX_VERSIONEN } from '../../sync/lib/content.mjs';
import { createClient, WRITABLE } from '../../sync/lib/supabase.mjs';
import { startWatch, runMirror } from '../../sync/lib/engine.mjs';
import { buildBrief } from '../../sync/lib/brief.mjs';
import { loadConfig } from '../../sync/lib/config.mjs';
import { logicalDay } from '../../sync/lib/day.mjs';
import { NAMES, sameContent, cfgKey } from '../../js/core/validate.js';

const statusJson = t => JSON.parse(fs.readFileSync(path.join(t.cfg.stateDir, 'status.json'), 'utf8'));
const statusMd = t => fs.readFileSync(t.cfg.statusFile, 'utf8');
const contentState = t => JSON.parse(fs.readFileSync(path.join(t.cfg.stateDir, 'content-state.json'), 'utf8'));
const readSub = (t, sub, f) => JSON.parse(fs.readFileSync(path.join(t.cfg.contentDir, sub, f), 'utf8'));
const neueSchreibzugriffe = (t, n0) => t.fake.requests.slice(n0).filter(r => r.method !== 'GET');
const sleep = ms => new Promise(r => setTimeout(r, ms));

test('Konfiguration: Inhalts-Ordner Standard <workspace>/Code/app-inhalte, Override per Option oder Umgebung', () => {
  const a = loadConfig({ workspace: 'C:/ws' }, {});
  assert.equal(a.contentDir, path.resolve('C:/ws', 'Code', 'app-inhalte'));
  assert.equal(a.contentDebounceMs, 2000);
  assert.equal(loadConfig({ workspace: 'C:/ws' }, { APP_SYNC_CONTENT_DIR: 'D:/x' }).contentDir, path.resolve('D:/x'));
  assert.equal(loadConfig({ workspace: 'C:/ws', contentDir: 'E:/y' }, { APP_SYNC_CONTENT_DIR: 'D:/x' }).contentDir, path.resolve('E:/y'));
});

test('validate (CLI): gültig → Exit 0; kaputtes JSON und Verweisfehler → Exit 1 mit Fehlern je Datei; kein Netz', async () => {
  const t = await setupContent();
  try {
    const ok = await runCli(['validate', '--workspace', t.ws], { env: t.env });
    assert.equal(ok.code, 0, ok.stdout + ok.stderr);
    assert.match(ok.stdout, /Übungen \(exercises\.json\): ok – 8 Übungen/);
    assert.match(ok.stdout, /Ergebnis: alles gültig \(10 Dateien\)/);

    t.writeContent('settings', '{ "aufstehen": "09:00", ');
    const w = t.readContent('workouts'); w.workouts[0].bloecke[0].slots[0].ex = 'gibts_nicht'; t.writeContent('workouts', w);
    fs.rmSync(t.contentFile('reha'));
    const bad = await runCli(['validate', '--workspace', t.ws], { env: t.env });
    assert.equal(bad.code, 1);
    assert.match(bad.stdout, /Einstellungen \(settings\.json\): UNGÜLTIG – 1 Fehler\n\s+- kein gültiges JSON/);
    assert.match(bad.stdout, /Workouts \(workouts\.json\): UNGÜLTIG – 1 Fehler\n\s+- workouts\[0:lower_t\]\.bloecke\[0\]\.slots\[0:s1\]\.ex: Übung „gibts_nicht“ gibt es nicht/);
    assert.match(bad.stdout, /Wochenplan \(plan\.json\): ok/);
    assert.match(bad.stdout, /Reha \(reha\.json\): fehlt/);
    assert.match(bad.stdout, /Ergebnis: 2 von 9 Dateien ungültig/);
    assert.equal(t.fake.requests.length, 0, 'validate fragt Supabase nicht');

    fs.rmSync(t.cfg.contentDir, { recursive: true });
    const weg = await runCli(['validate', '--workspace', t.ws], { env: t.env });
    assert.equal(weg.code, 1);
    assert.match(weg.stderr, /Inhalts-Ordner nicht gefunden/);
  } finally { await t.cleanup(); }
});

test('Push-Roundtrip: neu mit rev 1, Änderung → rev 2 mit Versionsprüfung; Verwaltungsfelder in Supabase und Datei', async () => {
  const t = await setupContent();
  try {
    const r1 = await syncContent(t.cfg);
    assert.equal(r1.ok, true, JSON.stringify(r1.hinweise));
    for (const n of CONTENT_NAMES) {
      const v = t.fake.get(cfgKey(n));
      assert.equal(r1.namen[n].ergebnis, 'angelegt', n);
      assert.equal(v._rev, 1);
      assert.equal(v._updated_by, 'claude');
      assert.equal(v._schema, 3); // v4.1: Schema 3 (Zuhause-Varianten)
      assert.ok(Date.parse(v._updated_at));
      assert.ok(sameContent(v, fixture(n)), `${n}: Inhalt unverändert`);
      const datei = t.readContent(n);
      assert.deepEqual(Object.keys(datei).slice(0, 4), ['_rev', '_updated_by', '_updated_at', '_schema'], 'Verwaltungsfelder oben');
      assert.deepEqual(datei, v, `${n}: Datei = Supabase-Stand`);
    }
    assert.equal(t.fake.get('sync_notice'), undefined, 'alles ok und keine alte Notice → nichts zu schreiben');

    const plan = t.readContent('plan'); plan.wochenziel = 3; plan._migriert = 'v4-1'; t.writeContent('plan', plan);
    const n0 = t.fake.requests.length;
    const r2 = await syncContent(t.cfg);
    assert.equal(r2.ok, true);
    assert.equal(r2.namen.plan.ergebnis, 'hochgeladen');
    assert.equal(r2.namen.exercises.ergebnis, 'synchron');
    const v = t.fake.get('cfg_plan');
    assert.equal(v._rev, 2);
    assert.equal(v.wochenziel, 3);
    assert.equal(v._migriert, 'v4-1', 'andere _-Felder aus der Datei bleiben erhalten');
    const w = neueSchreibzugriffe(t, n0);
    assert.equal(w.length, 1);
    assert.equal(w[0].method, 'PATCH');
    assert.match(decodeURIComponent(w[0].query), /^\?key=eq\.cfg_plan&value->>_rev=eq\.1$/);
    assert.deepEqual(w[0].matched, ['cfg_plan']);
    assert.equal(t.readContent('plan')._rev, 2, 'neue rev steht in der Datei');
    assert.deepEqual(t.listDir('_versionen'), ['plan-r1.json']);
    assert.equal(readSub(t, '_versionen', 'plan-r1.json').wochenziel, 2);
    const st = contentState(t).inhalte.plan;
    assert.deepEqual([st.rev, st.hash], [2, hashOf(plan)]);
    assert.match(statusMd(t), /Inhalt hochgeladen: Wochenplan rev 1 → 2/);
  } finally { await t.cleanup(); }
});

test('ungültige Datei wird nicht hochgeladen: Supabase bleibt, Status + sync_notice; behoben → Hinweis weg', async () => {
  const t = await setupContent();
  try {
    await syncContent(t.cfg);
    const s = t.readContent('settings'); s.tagesgrenze = '5'; t.writeContent('settings', s);
    t.writeContent('supplements', '{ "items": [ }');
    const n0 = t.fake.requests.length;
    const r = await syncContent(t.cfg);
    assert.equal(r.ok, false);
    assert.equal(r.namen.settings.ergebnis, 'ungueltig');
    assert.equal(r.namen.supplements.ergebnis, 'ungueltig');
    assert.equal(t.fake.get('cfg_settings').tagesgrenze, 5, 'Supabase behält den letzten gültigen Stand');
    assert.equal(t.fake.get('cfg_supplements')._rev, 1);
    assert.equal(fs.readFileSync(t.contentFile('supplements'), 'utf8'), '{ "items": [ }', 'kaputte Datei bleibt unangetastet');

    const notice = t.fake.get('sync_notice');
    assert.ok(Date.parse(notice.at));
    assert.deepEqual(notice.eintraege.map(e => [e.name, e.art]), [['settings', 'ungueltig'], ['supplements', 'ungueltig']]);
    assert.match(notice.eintraege[0].text, /^Einstellungen \(settings\.json\) ungültig, nicht hochgeladen: tagesgrenze: muss eine ganze Zahl sein/);
    assert.match(notice.eintraege[1].text, /kein gültiges JSON/);
    for (const e of notice.eintraege) assert.ok(Date.parse(e.at));
    assert.deepEqual(neueSchreibzugriffe(t, n0).map(w => w.body?.key), ['sync_notice'], 'nur die Notice geschrieben');
    assert.match(statusJson(t).aktuell['inhalt:settings'].msg, /tagesgrenze/);
    assert.match(statusMd(t), /FEHLER \(inhalt:supplements\): .*kein gültiges JSON/);

    const n1 = t.fake.requests.length;
    await syncContent(t.cfg);
    assert.deepEqual(neueSchreibzugriffe(t, n1), [], 'gleiche Hinweise → kein erneutes Schreiben');
    assert.equal(t.fake.get('sync_notice').at, notice.at);

    s.tagesgrenze = 6; t.writeContent('settings', s);
    t.writeContent('supplements', fixture('supplements'));
    const r3 = await syncContent(t.cfg);
    assert.equal(r3.ok, true, JSON.stringify(r3.hinweise));
    assert.equal(t.fake.get('cfg_settings')._rev, 2);
    assert.equal(t.fake.get('cfg_supplements')._rev, 1, 'gleicher Inhalt → keine neue rev');
    assert.equal(t.readContent('supplements')._rev, 1, 'Verwaltungsfelder wieder in der Datei');
    assert.deepEqual(t.fake.get('sync_notice').eintraege, []);
    assert.equal(statusJson(t).aktuell['inhalt:settings'], undefined);
    assert.match(statusMd(t), /wieder ok \(inhalt:settings\)/);
  } finally { await t.cleanup(); }
});

test('Verweisfehler: Workout → unbekannte Übung sperrt nur Workouts; andere Änderungen gehen hoch', async () => {
  const t = await setupContent();
  try {
    await syncContent(t.cfg);
    const w = t.readContent('workouts'); w.workouts[0].bloecke[0].slots[0].ex = 'kniebeuge_neu'; t.writeContent('workouts', w);
    const p = t.readContent('plan'); p.wochenziel = 3; t.writeContent('plan', p);
    const s = t.readContent('settings'); s.aufstehen = '08:30'; t.writeContent('settings', s);
    const r = await syncContent(t.cfg);
    assert.equal(r.namen.workouts.ergebnis, 'ungueltig');
    assert.match(r.namen.workouts.fehler[0], /slots\[0:s1\]\.ex: Übung „kniebeuge_neu“ gibt es nicht/);
    assert.equal(t.fake.get('cfg_workouts')._rev, 1);
    assert.equal(t.fake.get('cfg_workouts').workouts[0].bloecke[0].slots[0].ex, 'squat_a');
    assert.equal(r.namen.plan.ergebnis, 'hochgeladen');
    assert.equal(r.namen.settings.ergebnis, 'hochgeladen');
    assert.deepEqual(t.fake.get('sync_notice').eintraege.map(e => e.name), ['workouts']);

    // Übung ergänzen → beide gehen im selben Lauf hoch (Ziele zuerst)
    const x = t.readContent('exercises');
    x.exercises.push({ ...x.exercises[0], id: 'kniebeuge_neu', name: 'Test-Kniebeuge neu', alternativen: [] });
    t.writeContent('exercises', x);
    const r2 = await syncContent(t.cfg);
    assert.equal(r2.ok, true, JSON.stringify(r2.hinweise));
    assert.equal(r2.namen.exercises.ergebnis, 'hochgeladen');
    assert.equal(r2.namen.workouts.ergebnis, 'hochgeladen');
    assert.deepEqual(t.fake.get('sync_notice').eintraege, []);
  } finally { await t.cleanup(); }
});

test('Rückwärts-Prüfung: Übung löschen, die ein Workout in Supabase noch nutzt → Übungen gesperrt, bis das Workout mitzieht', async () => {
  const t = await setupContent();
  try {
    await syncContent(t.cfg);
    const x = t.readContent('exercises'); x.exercises = x.exercises.filter(e => e.id !== 'hinge_a'); t.writeContent('exercises', x);
    const r = await syncContent(t.cfg);
    assert.equal(r.namen.exercises.ergebnis, 'ungueltig');
    assert.match(r.namen.exercises.fehler[0], /^Änderung würde Workouts ungültig machen: workouts\[0:lower_t\].*Übung „hinge_a“ gibt es nicht/);
    assert.ok(t.fake.get('cfg_exercises').exercises.some(e => e.id === 'hinge_a'), 'Supabase behält die Übung');
    assert.equal(r.namen.workouts.ergebnis, 'synchron');

    const w = t.readContent('workouts');
    w.workouts[0].bloecke[0].slots = w.workouts[0].bloecke[0].slots.filter(sl => sl.ex !== 'hinge_a');
    t.writeContent('workouts', w);
    const r2 = await syncContent(t.cfg);
    assert.equal(r2.ok, true, JSON.stringify(r2.hinweise));
    assert.equal(r2.namen.exercises.ergebnis, 'hochgeladen');
    assert.equal(r2.namen.workouts.ergebnis, 'hochgeladen');
  } finally { await t.cleanup(); }
});

test('Supabase neuer → Datei aktualisiert, alte Dateiversion in _versionen/, nichts hochgeladen', async () => {
  const t = await setupContent();
  try {
    await syncContent(t.cfg);
    const neu = { ...t.fake.get('cfg_plan'), _rev: 2, _updated_by: 'cowork', wochenziel: 4 };
    t.fake.set('cfg_plan', neu);
    const n0 = t.fake.requests.length;
    const r = await syncContent(t.cfg);
    assert.equal(r.ok, true);
    assert.equal(r.namen.plan.ergebnis, 'aktualisiert');
    assert.deepEqual(t.readContent('plan'), neu);
    assert.deepEqual(t.listDir('_versionen'), ['plan-r1.json']);
    assert.equal(readSub(t, '_versionen', 'plan-r1.json').wochenziel, 2);
    assert.deepEqual(neueSchreibzugriffe(t, n0), [], 'nichts nach Supabase geschrieben');
    assert.equal(contentState(t).inhalte.plan.rev, 2);
    assert.match(statusMd(t), /Inhalt aus Supabase übernommen: Wochenplan \(rev 2\)/);
  } finally { await t.cleanup(); }
});

test('beide geändert → Supabase gewinnt, Datei in _konflikte/, Hinweis in Status + sync_notice (bleibt sichtbar)', async () => {
  const t = await setupContent();
  try {
    await syncContent(t.cfg);
    const p = t.readContent('plan'); p.wochenziel = 3; t.writeContent('plan', p);
    const remote = { ...t.fake.get('cfg_plan'), _rev: 2, _updated_by: 'cowork', wochenziel: 5 };
    t.fake.set('cfg_plan', remote);
    const n0 = t.fake.requests.length;
    const r = await syncContent(t.cfg);
    assert.equal(r.ok, false);
    assert.equal(r.namen.plan.ergebnis, 'konflikt');
    assert.deepEqual(t.fake.get('cfg_plan'), remote, 'Supabase unverändert');
    assert.ok(!neueSchreibzugriffe(t, n0).some(w => w.method === 'PATCH'), 'kein Hochladen');
    assert.deepEqual(t.readContent('plan'), remote, 'Supabase-Stand in der Datei');
    const k = t.listDir('_konflikte');
    assert.equal(k.length, 1);
    assert.match(k[0], /^plan-\d{8}-\d{6}\.json$/);
    assert.equal(readSub(t, '_konflikte', k[0]).wochenziel, 3, 'Dateiversion gesichert');
    const e = t.fake.get('sync_notice').eintraege;
    assert.deepEqual(e.map(x => [x.name, x.art]), [['plan', 'konflikt']]);
    assert.match(e[0].text, new RegExp(`Supabase gilt \\(rev 2\\), Dateiversion gesichert: _konflikte/${k[0].replace('.', '\\.')}`));
    assert.match(statusMd(t), /KONFLIKT Wochenplan: Datei und Supabase beide geändert/);

    // Nächster Lauf: kein neuer Konflikt, Hinweis bleibt sichtbar, nichts geschrieben
    const n1 = t.fake.requests.length;
    const r2 = await syncContent(t.cfg);
    assert.equal(r2.ok, true);
    assert.deepEqual(neueSchreibzugriffe(t, n1), []);
    assert.deepEqual(t.fake.get('sync_notice').eintraege, e);

    // Kein Zustand und verschieden → ebenfalls Konflikt, Supabase gewinnt
    fs.rmSync(path.join(t.cfg.stateDir, 'content-state.json'));
    const s = t.readContent('settings'); s.aufstehen = '07:00'; t.writeContent('settings', s);
    const r3 = await syncContent(t.cfg);
    assert.equal(r3.namen.settings.ergebnis, 'konflikt');
    assert.equal(t.fake.get('cfg_settings').aufstehen, '09:00');
    assert.equal(t.readContent('settings').aufstehen, '09:00');
    assert.equal(r3.namen.plan.ergebnis, 'synchron');
  } finally { await t.cleanup(); }
});

test('PATCH-Konflikt: rev ist inzwischen weiter → nichts überschrieben, neu geladen, Supabase gewinnt', async () => {
  const t = await setupContent();
  try {
    await syncContent(t.cfg);
    const p = t.readContent('plan'); p.wochenziel = 3; t.writeContent('plan', p);
    const fremd = { ...t.fake.get('cfg_plan'), _rev: 2, _updated_by: 'cowork', wochenziel: 6 };
    let einmal = true;
    beforeRequest(t.fake, (req, u) => { // gleichzeitiger Schreiber direkt vor unserem PATCH
      if (einmal && req.method === 'PATCH' && u.searchParams.get('key') === 'eq.cfg_plan') { einmal = false; t.fake.set('cfg_plan', fremd); }
    });
    const r = await syncContent(t.cfg);
    const patches = t.fake.requests.filter(q => q.method === 'PATCH');
    assert.equal(patches.length, 1);
    assert.deepEqual(patches[0].matched, [], '0 Zeilen getroffen');
    assert.deepEqual(t.fake.get('cfg_plan'), fremd, 'nichts überschrieben');
    assert.equal(r.namen.plan.ergebnis, 'konflikt');
    assert.deepEqual(t.readContent('plan'), fremd);
    const k = t.listDir('_konflikte');
    assert.equal(k.length, 1);
    assert.equal(readSub(t, '_konflikte', k[0]).wochenziel, 3);
    assert.equal(contentState(t).inhalte.plan.rev, 2);
  } finally { await t.cleanup(); }
});

test('POST 409: Key entsteht gleichzeitig → nichts überschrieben, Supabase gewinnt; andere Inhalte werden angelegt', async () => {
  const t = await setupContent();
  try {
    const fremd = { _rev: 1, _updated_by: 'cowork', _updated_at: '2026-12-09T10:00:00.000Z', _schema: 1, ...fixture('plan'), wochenziel: 7 };
    let einmal = true;
    beforeRequest(t.fake, (req, u, body) => {
      if (einmal && req.method === 'POST' && body?.key === 'cfg_plan') { einmal = false; t.fake.set('cfg_plan', fremd); }
    });
    const r = await syncContent(t.cfg);
    assert.equal(t.fake.requests.filter(q => q.method === 'POST' && q.body?.key === 'cfg_plan').length, 1);
    assert.deepEqual(t.fake.get('cfg_plan'), fremd, 'nichts überschrieben');
    assert.equal(r.namen.plan.ergebnis, 'konflikt');
    assert.deepEqual(t.readContent('plan'), fremd);
    assert.equal(readSub(t, '_konflikte', t.listDir('_konflikte')[0]).wochenziel, 2);
    for (const n of CONTENT_NAMES.filter(n => n !== 'plan')) {
      assert.equal(r.namen[n].ergebnis, 'angelegt', n);
      assert.equal(t.fake.get(cfgKey(n))._rev, 1);
    }
  } finally { await t.cleanup(); }
});

test('Netzfehler beim Hochladen: Fehler im Status, nichts verloren, nächster Lauf lädt hoch', async () => {
  const t = await setupContent();
  try {
    await syncContent(t.cfg);
    const p = t.readContent('plan'); p.wochenziel = 3; t.writeContent('plan', p);
    t.fake.failNext({ method: 'PATCH', status: 500 });
    const r = await syncContent(t.cfg);
    assert.equal(r.ok, false);
    assert.match(r.error, /HTTP 500 bei PATCH/);
    assert.equal(t.fake.get('cfg_plan')._rev, 1);
    assert.equal(t.readContent('plan').wochenziel, 3, 'Datei bleibt');
    assert.match(statusJson(t).aktuell.inhalte.msg, /HTTP 500/);
    const r2 = await syncContent(t.cfg);
    assert.equal(r2.ok, true);
    assert.equal(t.fake.get('cfg_plan')._rev, 2);
    assert.equal(statusJson(t).aktuell.inhalte, undefined);
  } finally { await t.cleanup(); }
});

test('kaputte _rev in Supabase → Hinweis „fehler“, weder Datei noch Supabase werden angefasst', async () => {
  const t = await setupContent();
  try {
    await syncContent(t.cfg);
    t.fake.set('cfg_plan', { ...t.fake.get('cfg_plan'), _rev: '3', wochenziel: 6 });
    const p = t.readContent('plan'); p.wochenziel = 4; t.writeContent('plan', p);
    const n0 = t.fake.requests.length;
    const r = await syncContent(t.cfg);
    assert.equal(r.namen.plan.ergebnis, 'fehler');
    assert.match(r.namen.plan.text, /cfg_plan in Supabase hat keine gültige _rev \("3"\)/);
    assert.equal(t.readContent('plan').wochenziel, 4);
    assert.equal(t.fake.get('cfg_plan').wochenziel, 6);
    assert.deepEqual(neueSchreibzugriffe(t, n0).map(w => w.body?.key), ['sync_notice']);
    assert.deepEqual(t.fake.get('sync_notice').eintraege.map(e => [e.name, e.art]), [['plan', 'fehler']]);
  } finally { await t.cleanup(); }
});

test('watch: Dateiänderung ist nach ≤ 5 s in Supabase (über fs.watch, Entprellen 2 s, ohne Poll)', async () => {
  // Poll alle 60 s wie im echten Betrieb → nur die Ordner-Beobachtung kann die Änderung so schnell liefern.
  const t = await setupContent({ cfg: { pollMs: 60_000 } });
  const ctl = await startWatch(t.cfg);
  try {
    await ctl.ready;
    for (const n of CONTENT_NAMES) assert.equal(t.fake.get(cfgKey(n))?._rev, 1, `${n} beim Start hochgeladen`);
    assert.ok(fs.existsSync(t.file('workout')), 'Spiegel läuft wie bisher');
    assert.ok(ctl.inhalt.beobachtet, 'Ordner wird beobachtet');
    const polls = () => t.fake.requests.filter(q => q.query.startsWith('?select=key,updated_at')).length;
    const p0 = polls();

    const p = t.readContent('plan'); p.wochenziel = 5;
    const t0 = Date.now();
    t.writeContent('plan', p);
    await waitFor(() => t.fake.get('cfg_plan').wochenziel === 5, { timeout: 8000, msg: 'Änderung in Supabase' });
    const ms = Date.now() - t0;
    assert.ok(ms <= 5000, `Datei → Supabase dauerte ${ms} ms`);
    assert.ok(ms >= 1500, `entprellt (~2 s), dauerte ${ms} ms`);
    assert.equal(polls(), p0, 'kein Poll beteiligt');
    assert.equal(t.fake.get('cfg_plan')._rev, 2);
    await waitFor(() => t.readContent('plan')._rev === 2, { msg: 'neue rev in der Datei' });
    await waitFor(() => /Inhalt hochgeladen: Wochenplan rev 1 → 2/.test(statusMd(t)), { msg: 'Protokoll gespeichert' });
  } finally { await ctl.stop(); await t.cleanup(); }
});

test('watch: kaputte Datei → kein Push, Hinweis für die App; Spiegel und Dienst laufen weiter', async () => {
  const t = await setupContent({ cfg: { contentDebounceMs: 200 } });
  const ctl = await startWatch(t.cfg);
  try {
    await ctl.ready;
    assert.equal(t.fake.get('cfg_settings')?._rev, 1);
    t.writeContent('settings', '{ kaputt');
    await waitFor(() => (t.fake.get('sync_notice')?.eintraege || []).some(e => e.name === 'settings'), { timeout: 8000, msg: 'Hinweis für die App' });
    t.fake.set(`top3_${logicalDay()}`, [{ t: 'Nach Inhaltsfehler', done: false }], new Date().toISOString());
    await waitFor(() => /Nach Inhaltsfehler/.test(t.read('routine')), { msg: 'Spiegel läuft weiter' });
    assert.equal(t.fake.get('cfg_settings')._rev, 1);
    assert.match(statusJson(t).aktuell['inhalt:settings'].msg, /kein gültiges JSON/);
  } finally { await ctl.stop(); await t.cleanup(); }
});

test('Neustart holt nach: verpasste Supabase-Änderung → Datei, verpasste Dateiänderung → Supabase', async () => {
  const t = await setupContent();
  try {
    const a = await startWatch(t.cfg);
    await a.ready; await a.stop();
    const neu = structuredClone(t.fake.get('cfg_routines'));
    neu._rev = 2; neu._updated_by = 'cowork'; neu.blocks[0].title = 'Test-Morgen neu';
    t.fake.set('cfg_routines', neu, new Date().toISOString());
    const p = t.readContent('plan'); p.notiz = 'offline geändert'; t.writeContent('plan', p);

    const b = await startWatch(t.cfg);
    try {
      await b.ready;
      assert.equal(t.readContent('routines').blocks[0].title, 'Test-Morgen neu');
      assert.equal(t.readContent('routines')._rev, 2);
      assert.deepEqual(t.listDir('_versionen').filter(f => f.startsWith('routines')), ['routines-r1.json']);
      assert.equal(t.fake.get('cfg_plan').notiz, 'offline geändert');
      assert.equal(t.fake.get('cfg_plan')._rev, 2);
      assert.match(statusMd(t), /Inhalt aus Supabase übernommen: Routinen \(rev 2\)/);
    } finally { await b.stop(); }
  } finally { await t.cleanup(); }
});

test('_versionen: höchstens 20 je Inhalt, die ältesten fliegen raus; andere Inhalte unberührt', async () => {
  const t = await setupContent();
  try {
    await syncContent(t.cfg);
    fs.mkdirSync(path.join(t.cfg.contentDir, '_versionen'));
    fs.writeFileSync(path.join(t.cfg.contentDir, '_versionen', 'exercises-r1.json'), '{}\n');
    for (let i = 0; i < 23; i++) {
      const p = t.readContent('plan'); p.notiz = `Version ${i}`; t.writeContent('plan', p);
      const r = await syncContent(t.cfg);
      assert.equal(r.namen.plan.ergebnis, 'hochgeladen', `Lauf ${i}`);
    }
    assert.equal(t.fake.get('cfg_plan')._rev, 24);
    const v = t.listDir('_versionen').filter(f => f.startsWith('plan-'));
    assert.equal(v.length, MAX_VERSIONEN);
    const revs = v.map(f => +/-r(\d+)\.json$/.exec(f)[1]).sort((a, b) => a - b);
    assert.deepEqual(revs, Array.from({ length: 20 }, (_, i) => i + 4));
    assert.equal(readSub(t, '_versionen', 'plan-r23.json').notiz, 'Version 21');
    assert.ok(t.listDir('_versionen').includes('exercises-r1.json'));
  } finally { await t.cleanup(); }
});

test('Besitzer-Regel (I2): cfg_* nur mit Versionsprüfung, sync_notice per Upsert, Logs und andere Keys gesperrt', async () => {
  const c = createClient({ url: 'http://127.0.0.1:9', key: 'k', fetchImpl: () => { throw new Error('darf nicht aufgerufen werden'); } });
  for (const k of ['log_2026-12-09', 'wkt_2026-12-09', 'wo_state', 'top3_2026-12-09', 'reha_xp', 'supp_stock', 'wo_plan', 'cfg_wetter']) {
    await assert.rejects(c.upsert(k, {}), /Besitzer-Regel/, k);
    await assert.rejects(c.patchIfRev(k, {}, 1), /Besitzer-Regel/, k);
    await assert.rejects(c.insertNew(k, {}), /Besitzer-Regel/, k);
    await assert.rejects(c.deleteKey(k), /Besitzer-Regel/, k);
  }
  await assert.rejects(c.upsert('cfg_plan', {}), /Besitzer-Regel: cfg_plan nur mit Versionsprüfung/);
  await assert.rejects(c.deleteKey('sync_notice'), /Besitzer-Regel/);
  assert.deepEqual([...WRITABLE].sort(), ['sync_heartbeat', 'sync_notice', ...NAMES.map(cfgKey)].sort());

  const t = await setupContent();
  try {
    const vorher = t.fake.dump();
    await syncContent(t.cfg);
    const s = t.readContent('settings'); s.tagesgrenze = 'x'; t.writeContent('settings', s);
    const p = t.readContent('plan'); p.wochenziel = 4; t.writeContent('plan', p);
    await syncContent(t.cfg);
    for (const k of t.fake.writtenKeys()) assert.ok(/^cfg_/.test(k) || k === 'sync_notice', `Dienst schrieb ${k}`);
    for (const r of vorher) assert.deepEqual(t.fake.row(r.key), r, `${r.key} unverändert`);
  } finally { await t.cleanup(); }
});

test('rollback: ohne --confirm nur Vorschau; löscht nur cfg_* mit _migriert und rev 1; geänderte erst mit --force', async () => {
  const at = '2026-12-09T10:00:00.000Z';
  const mig = (n, rev, extra = {}) => ({ key: cfgKey(n), value: { _rev: rev, _updated_by: 'migration', _updated_at: at, _schema: 1, ...extra, ...fixture(n) }, updated_at: at });
  const rows = [...syntheticRows(), mig('settings', 1, { _migriert: 'v4-1' }), mig('plan', 3, { _migriert: 'v4-1' }), mig('supplements', 1)];
  const t = await setupContent({ dateien: [], rows });
  try {
    const v = await runCli(['rollback', '--workspace', t.ws], { env: t.env });
    assert.equal(v.code, 0, v.stderr);
    assert.match(v.stdout, /VORSCHAU/);
    assert.match(v.stdout, /Einstellungen \(cfg_settings\): wird gelöscht \(rev 1, _migriert v4-1\)/);
    assert.match(v.stdout, /Wochenplan \(cfg_plan\): bleibt – seit der Migration geändert \(rev 3\); löschen nur mit --force/);
    assert.match(v.stdout, /Supplements \(cfg_supplements\): bleibt – nicht aus der Migration/);
    assert.match(v.stdout, /Reha \(cfg_reha\): nicht in Supabase/);
    assert.equal(t.fake.writes().length, 0, 'Vorschau löscht nichts');

    const c = await runCli(['rollback', '--confirm', '--workspace', t.ws], { env: t.env });
    assert.equal(c.code, 0, c.stdout + c.stderr);
    assert.match(c.stdout, /\(cfg_settings\): gelöscht \(rev 1, Sicherung: _versionen\/settings-r1\.json\)/);
    assert.equal(t.fake.get('cfg_settings'), undefined);
    assert.ok(t.fake.get('cfg_plan'));
    assert.ok(t.fake.get('cfg_supplements'));
    assert.equal(readSub(t, '_versionen', 'settings-r1.json')._migriert, 'v4-1', 'vor dem Löschen gesichert');
    const del = t.fake.requests.filter(q => q.method === 'DELETE');
    assert.equal(del.length, 1);
    assert.match(decodeURIComponent(del[0].query), /key=eq\.cfg_settings&value->>_migriert=not\.is\.null&value->>_rev=eq\.1/);

    const f = await runCli(['rollback', '--confirm', '--force', '--workspace', t.ws], { env: t.env });
    assert.equal(f.code, 0, f.stdout + f.stderr);
    assert.equal(t.fake.get('cfg_plan'), undefined);
    assert.ok(t.fake.get('cfg_supplements'), 'ohne _migriert wird nie gelöscht');
    assert.deepEqual(t.fake.writtenKeys(), ['cfg_plan', 'cfg_settings']);
  } finally { await t.cleanup(); }
});

test('push (CLI) zweimal ohne Änderung: beim zweiten Mal keine Schreibzugriffe (idempotent), keine Secrets in der Ausgabe', async () => {
  const t = await setupContent();
  try {
    const a = await runCli(['push', '--workspace', t.ws], { env: t.env });
    assert.equal(a.code, 0, a.stdout + a.stderr);
    assert.equal((a.stdout.match(/neu in Supabase angelegt \(rev 1\)/g) || []).length, 10);
    const n = t.fake.writes().length;
    assert.equal(n, 10);
    const mt = () => Object.fromEntries(CONTENT_NAMES.map(x => [x, fs.statSync(t.contentFile(x)).mtimeMs]));
    const vorher = mt();
    await sleep(30);
    const b = await runCli(['push', '--workspace', t.ws], { env: t.env });
    assert.equal(b.code, 0, b.stdout + b.stderr);
    assert.equal((b.stdout.match(/synchron \(rev 1\)/g) || []).length, 10);
    assert.match(b.stdout, /Schreibzugriffe: 0 in Supabase, 0 Dateien/);
    assert.equal(t.fake.writes().length, n, 'keine Schreibzugriffe in Supabase');
    assert.deepEqual(mt(), vorher, 'keine Datei neu geschrieben');
    for (const out of [a, b]) for (const s of [out.stdout, out.stderr]) {
      assert.ok(!s.includes(API_KEY), 'Key in Ausgabe');
      assert.ok(!s.includes(t.srv.url), 'URL in Ausgabe');
    }
  } finally { await t.cleanup(); }
});

test('diff, status und pull (CLI): Zustand je Inhalt; pull holt Neueres und lässt lokale Änderungen stehen', async () => {
  const t = await setupContent();
  try {
    await syncContent(t.cfg);
    const p = t.readContent('plan'); p.wochenziel = 3; t.writeContent('plan', p);                       // Datei geändert
    t.fake.set('cfg_settings', { ...t.fake.get('cfg_settings'), _rev: 2, aufstehen: '08:00' });         // Supabase neuer
    const w = t.readContent('workouts'); w.workouts[0].name = 'Datei-Name'; t.writeContent('workouts', w); // beide
    const wr = t.fake.get('cfg_workouts'); wr._rev = 2; wr.workouts[0].name = 'Supabase-Name'; t.fake.set('cfg_workouts', wr);
    const r = t.readContent('routines'); r.blocks[0].items[0].type = 'quatsch'; t.writeContent('routines', r); // ungültig
    fs.rmSync(t.contentFile('reha'));                                                                     // Datei fehlt
    const n0 = t.fake.requests.length;

    const d = await runCli(['diff', '--workspace', t.ws], { env: t.env });
    assert.equal(d.code, 1, 'ungültige Datei → Exit 1');
    assert.match(d.stdout, /Wochenplan: Datei geändert – Supabase rev 1 → push lädt rev 2 hoch/);
    assert.match(d.stdout, /Einstellungen: Supabase neuer – Supabase rev 2, Datei unverändert seit rev 1/);
    assert.match(d.stdout, /Workouts: beide geändert – seit dem letzten Abgleich → Supabase gewinnt/);
    assert.match(d.stdout, /Routinen: ungültig – wird nicht hochgeladen\n\s+- blocks\[0:morgen\]\.items\[0:aufstehen\]\.type: „quatsch“ ist nicht erlaubt/);
    assert.match(d.stdout, /Reha: Supabase neuer – Datei fehlt, Supabase hat rev 1/);
    assert.match(d.stdout, /Supplements: synchron – rev 1/);
    assert.deepEqual(neueSchreibzugriffe(t, n0), [], 'diff schreibt nichts');

    const st = await runCli(['status', '--workspace', t.ws], { env: t.env });
    assert.equal(st.code, 0, st.stderr);
    assert.match(st.stdout, /Inhalte: .*app-inhalte\n/);
    assert.match(st.stdout, / {2}Wochenplan: rev 1 · Datei geändert seit dem letzten Abgleich/);
    assert.match(st.stdout, / {2}Supplements: rev 1 · wie beim letzten Abgleich/);
    assert.match(st.stdout, / {2}Routinen: rev 1 · ungültig \(1 Fehler, Details: validate\)/);
    assert.match(st.stdout, / {2}Reha: rev 1 · Datei fehlt/);

    const pl = await runCli(['pull', '--workspace', t.ws], { env: t.env });
    assert.equal(pl.code, 1, 'Konflikt und ungültige Datei → Exit 1');
    assert.match(pl.stdout, /Wochenplan: Datei lokal geändert – nicht überschrieben/);
    assert.match(pl.stdout, /Einstellungen: Supabase war neuer → Datei aktualisiert \(rev 2\)/);
    assert.match(pl.stdout, /Workouts: KONFLIKT/);
    assert.match(pl.stdout, /Reha: Datei aus Supabase angelegt \(rev 1\)/);
    assert.equal(t.readContent('plan').wochenziel, 3, 'lokale Änderung bleibt');
    assert.equal(t.readContent('settings').aufstehen, '08:00');
    assert.equal(t.readContent('workouts').workouts[0].name, 'Supabase-Name');
    assert.equal(t.readContent('reha')._rev, 1);
    assert.equal(t.fake.get('cfg_plan')._rev, 1, 'pull lädt nichts hoch');
    assert.deepEqual(neueSchreibzugriffe(t, n0).map(x => x.body?.key), ['sync_notice'], 'nur der Hinweis für die App');
  } finally { await t.cleanup(); }
});

test('brief: Inhaltsprobleme in einer Zeile, insgesamt höchstens 5 Zeilen', async () => {
  const t = await setupContent();
  try {
    assert.equal((await runMirror(t.cfg)).ok, true);
    await syncContent(t.cfg);
    assert.ok(!buildBrief(t.cfg).some(l => /^Inhalte:/.test(l)), 'ohne Probleme keine Zeile');
    t.writeContent('plan', '{ kaputt');
    await syncContent(t.cfg);
    const L = buildBrief(t.cfg);
    assert.equal(L.length, 5, L.join('\n'));
    assert.match(L[0], /^App-Sync: /);
    assert.doesNotMatch(L[0], /Fehler/, 'Inhaltsproblem nicht doppelt in Zeile 1');
    assert.equal(L[1], 'Inhalte: 1 Problem – Wochenplan ungültig (Details: node sync/app-sync.mjs diff)');
    assert.match(L[2], /^Letztes Workout/);
    const cli = await runCli(['brief', '--workspace', t.ws], { env: t.env });
    assert.equal(cli.code, 0);
    assert.equal(cli.stdout.trimEnd().split(/\r?\n/).length, 5);
  } finally { await t.cleanup(); }
});

// ── Review I2 ────────────────────────────────────────────────────
test('Review S3: Datei nicht lesbar (z. B. kurz gesperrt) → Fehler + Wiederholung beim nächsten Tick; danach hochgeladen', async () => {
  const t = await setupContent();
  try {
    await syncContent(t.cfg);
    const plan = t.readContent('plan');
    fs.rmSync(t.contentFile('plan'));
    fs.mkdirSync(t.contentFile('plan')); // Ordner statt Datei → readFile scheitert (EISDIR), wie eine gesperrte Datei
    const r = await syncContent(t.cfg);
    assert.equal(r.namen.plan.ergebnis, 'fehler');
    assert.equal(r.wiederholen, true, 'nächster Tick soll es erneut versuchen');
    fs.rmdirSync(t.contentFile('plan'));
    t.writeContent('plan', { ...plan, wochenziel: 3 });
    const r2 = await syncContent(t.cfg);
    assert.equal(r2.wiederholen, false);
    assert.equal(t.fake.get('cfg_plan').wochenziel, 3);
  } finally { await t.cleanup(); }
});

test('Review S4: Heartbeat schickt nur bestehende Fehler als „aktuell“, behobene bleiben im Verlauf', async () => {
  const t = await setupContent({ cfg: { heartbeat: true } });
  try {
    t.fake.failNext({ method: 'GET', status: 500 });
    await runMirror(t.cfg).catch(() => {});
    await runMirror(t.cfg);
    const hb = t.fake.get('sync_heartbeat');
    assert.ok(Array.isArray(hb.aktuell));
    assert.deepEqual(hb.aktuell, []);
    assert.ok(hb.fehler.length >= 1, 'Verlauf enthält den behobenen Fehler');
  } finally { await t.cleanup(); }
});
