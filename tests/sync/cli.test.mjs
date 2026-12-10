// CLI: brief, fehlende Keys, mirror/status per Prozess, install/uninstall mit Test-Autostart-Ordner.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { setup, runCli, tempDir, tempWorkspace, freePort, FILES, API_KEY, CLI } from './_helpers.mjs';
import { readVbs } from '../../sync/lib/autostart.mjs';
import { buildBrief } from '../../sync/lib/brief.mjs';

const lines = s => s.replace(/\s+$/, '').split(/\r?\n/).filter(Boolean);
const noStack = s => !/^\s+at .+[:(]/m.test(s);

test('brief: ≤ 5 Zeilen, Exit 0, schnell – mit Spiegel-Dateien', async () => {
  const t = await setup();
  try {
    const m = await runCli(['mirror', '--no-heartbeat', '--workspace', t.ws], { env: t.env });
    assert.equal(m.code, 0, m.stderr);
    const r = await runCli(['brief', '--workspace', t.ws], { env: t.env });
    assert.equal(r.code, 0);
    assert.equal(r.stderr, '');
    const L = lines(r.stdout);
    assert.ok(L.length >= 3 && L.length <= 5, r.stdout);
    assert.match(L[0], /^App-Sync: Dienst aus · letzter Abgleich (gerade eben|vor \d+ Min)/);
    assert.match(L[1], /^Letztes Workout: Lower am .* \(vor 2 Tagen\) · 2 Übungen, 2 Sätze · nächstes laut App: Upper/);
    assert.match(L[1], / · nächstes laut App: Upper \(alter Plan wo_current\)$/, "Brief nennt, woher das nächste Workout kommt");
    assert.match(L[2], /^Routine heute \(.*\): Morgen 2\/5 · Top 3 1\/2 erledigt · Reha 2 Übungen \+ Knie-Check/);
    // Eigentliche Arbeit (Dateien lesen + formatieren) im Prozess messen; der Prozessstart hängt von der Last ab.
    const t0 = performance.now();
    const inproc = buildBrief(t.cfg);
    const arbeit = performance.now() - t0;
    assert.deepEqual(inproc, L);
    assert.ok(arbeit < 200, `brief-Arbeit dauerte ${arbeit.toFixed(0)} ms`);
    assert.ok(r.ms < 3000, `brief-Prozess dauerte ${r.ms} ms (inkl. Node-Start unter Testlast)`);
    assert.doesNotMatch(r.stdout, /Synthetischer Testeintrag/, 'kein Journal-Text im Hook');
  } finally { await t.cleanup(); }
});

test('brief: ohne Spiegel-Dateien und mit kaputtem JSON → trotzdem ≤ 5 Zeilen, Exit 0', async () => {
  const ws = tempDir();
  try {
    const env = { APP_SYNC_STATE_DIR: path.join(ws, '.state') };
    const r = await runCli(['brief', '--workspace', ws], { env });
    assert.equal(r.code, 0);
    assert.ok(lines(r.stdout).length >= 1 && lines(r.stdout).length <= 5, r.stdout);
    assert.match(r.stdout, /noch kein Spiegel/);

    const dir = path.join(ws, '02 Projects', 'Fitness & Workout', 'App-Daten');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, FILES.json), '{ kaputt');
    fs.mkdirSync(env.APP_SYNC_STATE_DIR);
    fs.writeFileSync(path.join(env.APP_SYNC_STATE_DIR, 'status.json'), '[]');
    const r2 = await runCli(['brief', '--workspace', ws], { env });
    assert.equal(r2.code, 0);
    assert.ok(lines(r2.stdout).length <= 5);

    const r3 = await runCli(['brief', '--workspace', path.join(ws, 'gibt-es-nicht')], { env });
    assert.equal(r3.code, 0);
  } finally { fs.rmSync(ws, { recursive: true, force: true }); }
});

test('fehlende Keys → klare Meldung ohne Stacktrace, Exit 2; bei watch zusätzlich im Status (für brief)', async () => {
  const ws = tempWorkspace();
  try {
    const env = { APP_SYNC_STATE_DIR: path.join(ws, '.state'), APP_SYNC_STATUS_FILE: path.join(ws, 's.md') };
    const r = await runCli(['mirror', '--workspace', ws], { env });
    assert.equal(r.code, 2);
    assert.match(r.stderr, /Supabase-Zugang fehlt: SUPABASE_URL und SUPABASE_ANON_KEY/);
    assert.match(r.stderr, /keys\.env/);
    assert.ok(noStack(r.stderr), r.stderr);

    fs.mkdirSync(path.join(ws, '.secrets'));
    fs.writeFileSync(path.join(ws, '.secrets', 'keys.env'), 'SUPABASE_URL=http://127.0.0.1:9\n');
    const r2 = await runCli(['watch', '--workspace', ws], { env: { ...env, APP_SYNC_PORT: String(await freePort()) } });
    assert.equal(r2.code, 2);
    assert.match(r2.stderr, /fehlt: SUPABASE_ANON_KEY\./);
    assert.ok(noStack(r2.stderr), r2.stderr);
    const st = JSON.parse(fs.readFileSync(path.join(env.APP_SYNC_STATE_DIR, 'status.json'), 'utf8'));
    assert.match(st.aktuell.start.msg, /^Supabase-Zugang fehlt: SUPABASE_ANON_KEY\. Erwartet/, 'Startfehler einzeilig im Status');
    assert.match(fs.readFileSync(env.APP_SYNC_STATUS_FILE, 'utf8'), /FEHLER \(start\): Supabase-Zugang fehlt/);
    const b = await runCli(['brief', '--workspace', ws], { env });
    assert.equal(b.code, 0);
    assert.match(lines(b.stdout)[0], /Fehler: Supabase-Zugang fehlt/);

    const r3 = await runCli(['mirror', '--workspace', path.join(ws, 'nope')], { env });
    assert.equal(r3.code, 2);
    assert.match(r3.stderr, /Workspace nicht gefunden/);

    const r4 = await runCli(['quatsch']);
    assert.equal(r4.code, 1);
    assert.match(r4.stderr, /Unbekannter Befehl: quatsch/);
  } finally { fs.rmSync(ws, { recursive: true, force: true }); }
});

test('mirror per CLI: --no-heartbeat schreibt nichts nach Supabase, ohne Option nur sync_heartbeat; keine Secrets in der Ausgabe', async () => {
  const t = await setup();
  try {
    const r = await runCli(['mirror', '--no-heartbeat', '--workspace', t.ws], { env: t.env });
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /Spiegel ok: \d+ Keys gelesen/);
    assert.equal(t.fake.writes().length, 0);
    for (const f of Object.values(FILES)) assert.ok(fs.existsSync(t.file(f)), f);

    const r2 = await runCli(['mirror', `--workspace=${t.ws}`], { env: t.env });
    assert.equal(r2.code, 0, r2.stderr);
    assert.match(r2.stdout, /nichts \(unverändert\)/);
    assert.match(r2.stdout, /Heartbeat: gesendet/);
    assert.deepEqual(t.fake.writtenKeys(), ['sync_heartbeat']);

    const s = await runCli(['status', '--workspace', t.ws], { env: t.env });
    assert.equal(s.code, 0, s.stderr);
    assert.match(s.stdout, /Letzter Abgleich: \d{2}\.\d{2}\.\d{4}/);
    assert.match(s.stdout, /Heartbeat in Supabase: \d{2}\.\d{2}\.\d{4}/);
    assert.match(s.stdout, /Aktuelle Fehler: keine/);

    for (const out of [r, r2, s]) for (const txt of [out.stdout, out.stderr]) {
      assert.ok(!txt.includes(API_KEY), 'Key in Ausgabe');
      assert.ok(!txt.includes(t.srv.url), 'URL in Ausgabe');
    }
  } finally { await t.cleanup(); }
});

test('mirror per CLI bei HTTP 500: Exit 1, Status-Eintrag, nächster Lauf klappt', async () => {
  const t = await setup();
  try {
    t.fake.failNext({ method: 'GET', status: 500 });
    const r = await runCli(['mirror', '--no-heartbeat', '--workspace', t.ws], { env: t.env });
    assert.equal(r.code, 1);
    assert.match(r.stderr, /HTTP 500/);
    assert.ok(noStack(r.stderr));
    assert.match(fs.readFileSync(t.cfg.statusFile, 'utf8'), /FEHLER \(abgleich\): HTTP 500/);
    const r2 = await runCli(['mirror', '--no-heartbeat', '--workspace', t.ws], { env: t.env });
    assert.equal(r2.code, 0, r2.stderr);
    assert.match(fs.readFileSync(t.cfg.statusFile, 'utf8'), /wieder ok \(abgleich\)/);
  } finally { await t.cleanup(); }
});

test('install / uninstall mit Test-Autostart-Ordner', async () => {
  const t = await setup();
  const startup = path.join(t.ws, 'Startup');
  try {
    const env = { ...t.env, APP_SYNC_STARTUP_DIR: startup };
    const r = await runCli(['install', '--workspace', t.ws], { env });
    assert.equal(r.code, 0, r.stderr);
    const file = path.join(startup, 'Samuel App-Sync.vbs');
    assert.match(r.stdout, new RegExp(`Autostart eingerichtet: ${file.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}`));
    const buf = fs.readFileSync(file);
    assert.deepEqual([buf[0], buf[1]], [0xff, 0xfe], 'UTF-16 mit BOM');
    const vbs = readVbs(file);
    assert.ok(vbs.includes(`"""${process.execPath}"" ""${CLI}"" watch`), vbs);
    assert.ok(vbs.includes(`--workspace ""${t.ws}""`), 'expliziter Workspace wird übernommen');
    assert.match(vbs, /, 0, False\r\n/);
    assert.match(vbs, /CreateObject\("WScript\.Shell"\)/);

    const s = await runCli(['status', '--workspace', t.ws], { env });
    assert.match(s.stdout, /Autostart: eingerichtet/);

    const u = await runCli(['uninstall', '--workspace', t.ws], { env });
    assert.equal(u.code, 0, u.stderr);
    assert.match(u.stdout, /Autostart entfernt/);
    assert.equal(fs.existsSync(file), false);
    const u2 = await runCli(['uninstall', '--workspace', t.ws], { env });
    assert.equal(u2.code, 0);
    assert.match(u2.stdout, /Kein Autostart eingerichtet/);
  } finally { await t.cleanup(); }
});
