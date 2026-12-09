// Auflagen aus dem Review (B1, S1, S2, S3, K1, K2): unplausible Antworten, Paging, Startfehler, Workspace-Schutz, brief, Timeout/JSON.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { setup, runCli, tempDir, freePort, waitFor, withOffsetSupport, brokenJsonNext, FILES, MIRROR_REL } from './_helpers.mjs';
import { runMirror, startWatch } from '../../sync/lib/engine.mjs';
import { loadConfig } from '../../sync/lib/config.mjs';
import { writeAtomic } from '../../sync/lib/fsutil.mjs';
import { buildBrief } from '../../sync/lib/brief.mjs';
import { briefGuard, GUARD_ZEILE } from '../../sync/app-sync.mjs';
import { logicalDay } from '../../sync/lib/day.mjs';

const statusJson = t => JSON.parse(fs.readFileSync(path.join(t.cfg.stateDir, 'status.json'), 'utf8'));
const mtimes = t => Object.fromEntries(Object.values(FILES).map(f => [f, fs.statSync(t.file(f)).mtimeMs]));
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ── B1 ───────────────────────────────────────────────────────────
test('B1: leere 200-Antwort → Fehler, Spiegel bleibt unverändert, Status ≠ ok', async () => {
  const t = await setup({ cfg: { heartbeat: false } });
  try {
    assert.equal((await runMirror(t.cfg)).ok, true);
    const before = mtimes(t);
    for (const k of t.fake.keys()) t.fake.delete(k); // z. B. RLS ohne SELECT-Policy → 200 []
    await sleep(30);
    const r = await runMirror(t.cfg);
    assert.equal(r.ok, false);
    assert.match(r.error, /Antwort unplausibel: 0 Keys \(zuletzt \d+\).*Spiegel nicht überschrieben/);
    assert.deepEqual(mtimes(t), before);
    assert.match(t.read('workout'), /Goblet Squat/);
    const st = statusJson(t);
    assert.match(st.aktuell.abgleich.msg, /unplausibel/);
    assert.match(buildBrief(t.cfg)[0], /Fehler: Antwort unplausibel/);
  } finally { await t.cleanup(); }
});

test('B1: allererster Lauf mit leerer Tabelle → Fehler, keine Dateien', async () => {
  const t = await setup({ rows: [], cfg: { heartbeat: false } });
  try {
    const r = await runMirror(t.cfg);
    assert.equal(r.ok, false);
    assert.match(r.error, /0 Keys/);
    assert.equal(fs.existsSync(t.mirror), false);
  } finally { await t.cleanup(); }
});

test('B1: Einbruch unter 50 % → Fehler; --accept-shrink übernimmt den kleineren Stand einmalig', async () => {
  const t = await setup({ cfg: { heartbeat: false } });
  try {
    await runMirror(t.cfg);
    const alle = t.fake.keys();
    const rest = alle.filter(k => k.startsWith('wo_session_') || k.startsWith('reha_'));
    for (const k of alle) if (!rest.includes(k)) t.fake.delete(k);
    assert.ok(rest.length < alle.length * 0.5, 'Test-Voraussetzung');
    const before = mtimes(t);
    const r = await runMirror(t.cfg);
    assert.equal(r.ok, false);
    assert.match(r.error, new RegExp(`${rest.length} statt zuletzt ${alle.length} Keys.*--accept-shrink`));
    assert.deepEqual(mtimes(t), before);

    const cli = await runCli(['mirror', '--no-heartbeat', '--accept-shrink', '--workspace', t.ws], { env: t.env });
    assert.equal(cli.code, 0, cli.stderr);
    assert.doesNotMatch(t.read('routine'), /Test-Aufgabe A/);
    assert.equal((await runMirror(t.cfg)).ok, true, 'danach gilt die neue Anzahl');
  } finally { await t.cleanup(); }
});

test('B1: im Dauerbetrieb → Fehler im Status, Spiegel bleibt; danach geht es weiter', async () => {
  const t = await setup({ cfg: { heartbeat: false } });
  const ctl = await startWatch(t.cfg);
  try {
    await ctl.ready;
    const backup = t.fake.dump();
    const before = mtimes(t);
    for (const k of t.fake.keys()) t.fake.delete(k);
    await waitFor(() => statusJson(t).aktuell?.abgleich, { msg: 'Fehler im Status' });
    assert.match(statusJson(t).aktuell.abgleich.msg, /unplausibel: 0 Keys/);
    await sleep(250);
    assert.deepEqual(mtimes(t), before, 'Spiegel unverändert');
    for (const r of backup) t.fake.set(r.key, r.value, r.updated_at);
    t.fake.set(`top3_${logicalDay()}`, [{ t: 'Wieder da', done: false }], new Date().toISOString());
    await waitFor(() => /Wieder da/.test(t.read('routine')), { msg: 'Abgleich nach Erholung' });
    await waitFor(() => statusJson(t).aktuell.abgleich === undefined, { msg: 'Status wieder ok' });
    // sync-status.md wird kurz nach status.json geschrieben → warten statt sofort lesen
    await waitFor(() => /wieder ok \(abgleich\)/.test(fs.readFileSync(t.cfg.statusFile, 'utf8')), { msg: 'Protokoll „wieder ok“' });
  } finally { await ctl.stop(); await t.cleanup(); }
});

// ── S1 ───────────────────────────────────────────────────────────
test('S1: Paging mit order=key.asc + limit/offset, bis eine Seite kürzer ist', async () => {
  const t = await setup({ cfg: { heartbeat: false, pageSize: 10 } });
  try {
    withOffsetSupport(t.fake);
    const n = t.fake.keys().length;
    const r = await runMirror(t.cfg);
    assert.equal(r.ok, true, r.error);
    assert.equal(r.keys, n);
    const seiten = Math.floor(n / 10) + 1;
    assert.deepEqual(t.fake.offsets, Array.from({ length: seiten }, (_, i) => i * 10));
    assert.ok(t.fake.requests.every(q => q.method !== 'GET' || /order=key\.asc&limit=\d+/.test(q.query) || /key=(in|eq)\./.test(q.query)));
    assert.match(t.read('workout'), /Goblet Squat/);
    assert.match(t.read('reha'), /Test-Dehnung/);
  } finally { await t.cleanup(); }
});

test('S1: Server ignoriert offset → Fehler statt Endlosschleife oder halbem Spiegel', async () => {
  const t = await setup({ cfg: { heartbeat: false, pageSize: 10 } }); // Fake ohne offset-Patch
  try {
    const r = await runMirror(t.cfg);
    assert.equal(r.ok, false);
    assert.match(r.error, /Paging fehlerhaft/);
    assert.equal(fs.existsSync(t.file('json')), false);
  } finally { await t.cleanup(); }
});

// ── S2 ───────────────────────────────────────────────────────────
test('S2: fremdes Programm auf dem Port → Startfehler im Status, kein „läuft schon“', async () => {
  const t = await setup({ cfg: { heartbeat: false } });
  const fremd = net.createServer(() => { /* antwortet nicht */ });
  await new Promise(r => fremd.listen(t.port, '127.0.0.1', r));
  try {
    await assert.rejects(startWatch(t.cfg), /Port \d+ ist von einem anderen Programm belegt/);
    const st = statusJson(t);
    assert.match(st.aktuell.start.msg, /anderen Programm belegt/);
    assert.match(fs.readFileSync(t.cfg.statusFile, 'utf8'), /FEHLER \(start\)/);
    assert.match(buildBrief(t.cfg)[0], /Dienst aus .*Fehler: Port \d+ ist von einem anderen Programm belegt/);

    const cli = await runCli(['watch', '--workspace', t.ws], { env: t.env });
    assert.equal(cli.code, 1);
    assert.match(cli.stderr, /anderen Programm belegt/);
  } finally { fremd.closeAllConnections?.(); await new Promise(r => fremd.close(() => r())); }
  try {
    // Port wieder frei → Start klappt, Startfehler wird als behoben protokolliert.
    const ctl = await startWatch(t.cfg);
    await ctl.ready; await ctl.stop();
    assert.equal(statusJson(t).aktuell.start, undefined);
    assert.match(fs.readFileSync(t.cfg.statusFile, 'utf8'), /wieder ok \(start\)/);
  } finally { await t.cleanup(); }
});

test('S2: Port nicht nutzbar (anderer Fehler als belegt) → Startfehler im Status', async () => {
  const t = await setup({ cfg: { heartbeat: false, port: 70000 } });
  try {
    await assert.rejects(startWatch(t.cfg));
    assert.ok(statusJson(t).aktuell.start, 'Startfehler festgehalten');
  } finally { await t.cleanup(); }
});

// ── S3 ───────────────────────────────────────────────────────────
test('S3: Ordner ohne Workspace-Markierung → Abbruch, es entstehen keine Ordner', async () => {
  const fremd = tempDir();
  const port = await freePort();
  try {
    const env = { APP_SYNC_STATE_DIR: path.join(fremd, '.state'), APP_SYNC_STATUS_FILE: path.join(fremd, 's.md'), APP_SYNC_PORT: String(port), SUPABASE_URL: 'http://127.0.0.1:9', SUPABASE_ANON_KEY: 'x' };
    for (const cmd of ['mirror', 'install']) {
      const r = await runCli([cmd, '--workspace', fremd], { env: { ...env, APP_SYNC_STARTUP_DIR: path.join(fremd, 'Startup') } });
      assert.equal(r.code, 2, `${cmd}: ${r.stderr}`);
      assert.match(r.stderr, /Kein gültiger Workspace: .* \(es fehlt: CLAUDE\.md, 02 Projects[\\/]Fitness & Workout\)/);
    }
    const w = await runCli(['watch', '--workspace', fremd], { env });
    assert.equal(w.code, 2);
    assert.match(JSON.parse(fs.readFileSync(path.join(env.APP_SYNC_STATE_DIR, 'status.json'), 'utf8')).aktuell.start.msg, /Kein gültiger Workspace/);
    assert.equal(fs.existsSync(path.join(fremd, '02 Projects')), false);
    assert.equal(fs.existsSync(path.join(fremd, 'Startup')), false);

    // Nur CLAUDE.md reicht nicht.
    fs.writeFileSync(path.join(fremd, 'CLAUDE.md'), '#');
    const r2 = await runCli(['mirror', '--workspace', fremd], { env });
    assert.match(r2.stderr, /es fehlt: 02 Projects[\\/]Fitness & Workout\)/);
  } finally { fs.rmSync(fremd, { recursive: true, force: true }); }
});

test('S3: writeAtomic legt höchstens den letzten Ordner (App-Daten) an', async () => {
  const dir = tempDir();
  try {
    await writeAtomic(path.join(dir, 'App-Daten', 'a.md'), 'x');
    assert.equal(fs.readFileSync(path.join(dir, 'App-Daten', 'a.md'), 'utf8'), 'x');
    await assert.rejects(writeAtomic(path.join(dir, 'gibt', 'es', 'nicht', 'b.md'), 'x'), { code: 'ENOENT' });
    assert.equal(fs.existsSync(path.join(dir, 'gibt')), false);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ── K1 ───────────────────────────────────────────────────────────
test('K1: Fehler mit Zeilenumbrüchen bleiben in brief eine Zeile, höchstens 5 Zeilen', async () => {
  const t = await setup({ cfg: { heartbeat: false } });
  try {
    await runMirror(t.cfg);
    const sf = path.join(t.cfg.stateDir, 'status.json');
    const st = JSON.parse(fs.readFileSync(sf, 'utf8'));
    st.aktuell = { intern: { msg: 'Zeile eins\nZeile zwei\r\n\tZeile drei', seit: new Date().toISOString(), anzahl: 1 } };
    fs.writeFileSync(sf, JSON.stringify(st));
    const L = buildBrief(t.cfg);
    assert.ok(L.length <= 5);
    assert.ok(L.every(l => !/[\r\n]/.test(l)));
    assert.match(L[0], /Fehler: Zeile eins Zeile zwei Zeile drei/);
    const cli = await runCli(['brief', '--workspace', t.ws], { env: t.env });
    assert.equal(cli.stdout.trimEnd().split(/\r?\n/).length, L.length);
  } finally { await t.cleanup(); }
});

test('K1: Notbremse gibt vor dem Beenden eine kurze Zeile aus (Exit 0)', async () => {
  const out = []; const codes = [];
  briefGuard(10, s => out.push(s), c => codes.push(c));
  await sleep(60);
  assert.deepEqual(out, [GUARD_ZEILE]);
  assert.deepEqual(codes, [0]);
  const out2 = [];
  const aus = briefGuard(10, s => out2.push(s), () => {});
  aus();
  await sleep(40);
  assert.deepEqual(out2, [], 'abgeschaltet → keine Ausgabe');
});

// ── K2 ───────────────────────────────────────────────────────────
test('K2: Antwort ohne JSON → Fehler, Spiegel bleibt, nächster Lauf klappt', async () => {
  const t = await setup({ cfg: { heartbeat: false } });
  try {
    await runMirror(t.cfg);
    const before = mtimes(t);
    brokenJsonNext(t.fake);
    const r = await runMirror(t.cfg);
    assert.equal(r.ok, false);
    assert.match(r.error, /Ungültige Antwort \(kein JSON\) bei GET app_state/);
    assert.deepEqual(mtimes(t), before);
    assert.equal((await runMirror(t.cfg)).ok, true);
  } finally { await t.cleanup(); }
});

test('K2: Zeitüberschreitung (latencyMs > timeoutMs) → Fehler, kein Hänger, danach ok', async () => {
  const t = await setup({ cfg: { heartbeat: false, timeoutMs: 150 } });
  try {
    t.fake.latencyMs = 600;
    const t0 = Date.now();
    const r = await runMirror(t.cfg);
    assert.equal(r.ok, false);
    assert.match(r.error, /Supabase nicht erreichbar \(Zeitüberschreitung nach 150 ms\) bei GET app_state/);
    assert.ok(Date.now() - t0 < 2000, 'bricht nach dem Zeitlimit ab');
    assert.match(statusJson(t).aktuell.abgleich.msg, /Zeitüberschreitung/);
    t.fake.latencyMs = 0;
    assert.equal((await runMirror(t.cfg)).ok, true);
  } finally { await t.cleanup(); }
});

test('Konfiguration: Seitengröße und accept-shrink haben sichere Standardwerte', () => {
  const c = loadConfig({}, {});
  assert.equal(c.pageSize, 500);
  assert.equal(c.acceptShrink, false);
  assert.ok(MIRROR_REL.endsWith(path.join('Fitness & Workout', 'App-Daten')));
});
