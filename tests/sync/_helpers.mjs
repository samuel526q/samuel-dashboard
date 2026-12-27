// Gemeinsame Helfer für die Sync-Tests. Kein *.test.mjs → wird nicht selbst als Test ausgeführt.
// Alle Daten hier sind SYNTHETISCH. Nie echte Journal-, Medikamenten- oder Reha-Daten eintragen.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { FakeSupabase, startFakeServer } from '../fake-supabase.mjs';
import { loadConfig } from '../../sync/lib/config.mjs';
import { logicalDay, addDays } from '../../sync/lib/day.mjs';

// Schutz: In Tests darf der Dienst nie mit einer echten Supabase sprechen (siehe sync/lib/supabase.mjs).
process.env.APP_SYNC_TEST = '1';
for (const k of ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'APP_SYNC_WORKSPACE', 'APP_SYNC_STATE_DIR', 'APP_SYNC_STATUS_FILE', 'APP_SYNC_PORT', 'APP_SYNC_STARTUP_DIR',
  'APP_SYNC_CONTENT_DIR', 'APP_SYNC_CONTENT_DEBOUNCE_MS', 'APP_SYNC_NOTICE_KEEP_MS']) delete process.env[k];

export const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'sync', 'app-sync.mjs');
export const API_KEY = 'fake-anon-key-SENTINEL-7f3a';
export const MIRROR_REL = path.join('02 Projects', 'Fitness & Workout', 'App-Daten');
export const FILES = {
  workout: '[C] Workout-Log (aus App).md',
  routine: '[C] Routinen-Log (aus App).md',
  reha: '[C] Reha-Log (aus App).md',
  json: 'app-daten.json',
};

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function toDateString(tag) {
  const [y, m, d] = tag.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${WD[dt.getUTCDay()]} ${MON[m - 1]} ${String(d).padStart(2, '0')} ${y}`;
}

/** Synthetische Zeilen relativ zu „heute“ (logischer Tag). */
export function syntheticRows(today = logicalDay()) {
  const d = n => addDays(today, -n);
  const at = '2026-01-01T00:00:00.000Z';
  const rows = {
    [`wo_session_${d(2)}`]: { split: 'Lower', exercises: [
      { planId: 'lo_1', name: 'Goblet Squat', targetKg: 20, targetSets: 3, targetReps: '8–10', bw: false, setCount: 3,
        sets: [{ kg: 20, reps: 10, bw: false, rir: '2' }, { kg: 20, reps: 9, bw: false, rir: '1' }, null], note: '' },
      { planId: 'lo_2', name: 'Hamstring Curl', targetKg: 30, targetSets: 3, targetReps: '10–12', bw: false, setCount: 3, sets: [], note: 'Test-Notiz Maschine belegt' },
      { planId: 'lo_3', name: 'Plank', targetKg: 0, targetSets: 2, targetReps: '45s', bw: true, setCount: 2, sets: [] },
    ], sessionNote: 'Synthetische Session' },
    [`wo_session_${d(1)}`]: { split: 'Upper', exercises: [ // Phantom-Session: keine echten Sätze
      { planId: 'up_1', name: 'Phantom Press', targetKg: 40, targetSets: 3, targetReps: '6–8', bw: false, setCount: 3, sets: [null, null] },
    ], sessionNote: '' },
    [`wo_session_${d(5)}`]: { split: 'Upper', exercises: [
      { planId: 'up_1', name: 'Dips', targetKg: 0, targetSets: 3, targetReps: '8', bw: true, setCount: 3,
        sets: [{ kg: 0, reps: 8, bw: true, rir: null }, { kg: 0, reps: 'F', bw: true, rir: null }] },
    ] },
    'wo_session_2026-05-12': { 0: { 0: 4, 1: 4 } }, // Legacy-Format
    wo_plan: { _v: 4,
      Lower: [{ id: 'lo_1', name: 'Goblet Squat', kg: 20, bw: false, sets: 3, reps: '8–10', optional: false }, { id: 'lo_3', name: 'Plank', kg: 0, bw: true, sets: 2, reps: '45s', optional: true }],
      Upper: [{ id: 'up_1', name: 'Dips', kg: 0, bw: true, sets: 3, reps: '8', optional: false }] },
    wo_current: 'Upper',
    wo_last: 'Lower',
    wo_records: { 'Goblet Squat': { kg: 18, reps: 10, date: d(10) } },
    [`r_${today}`]: { 0: true, 1: false, 4: true },
    [`mob_${d(1)}`]: { m1: true, k5: true },
    [`top3_${today}`]: [{ t: 'Test-Aufgabe A', done: true }, { t: 'Test-Aufgabe B', done: false }, { t: '', done: false }],
    [`mood_${d(1)}`]: { mood: 6, energy: 7 },
    [`evening_${d(1)}`]: { 0: true, 1: false },
    [`journal_${d(1)}`]: 'Synthetischer Testeintrag.\nZweite Zeile.',
    supp_state: { date: toDateString(today), logs: { kreatin: ['08:00'] }, outOfStock: { omega3: true } },
    reha_plan: { _v: 1, tracks: [
      { id: 'extension', name: 'Streckung', levels: [{ ex: [{ id: 'ext_1_1', name: 'Test-Dehnung', type: 'check' }, { id: 'ext_1_3', name: 'Test-Runden', type: 'counter', target: 2 }] }, { ex: [] }] },
      { id: 'quad', name: 'Quad', levels: [{ ex: [{ id: 'quad_1_1', name: 'Test-Quad', type: 'check' }] }] },
    ] },
    reha_tracks: { _v: 1, tracks: { extension: { level: 1, since: d(30), sessions: 3, lastDay: today }, quad: { level: 2, since: d(20), sessions: 5 } }, gates: { physio: false, arzt: true }, history: [] },
    reha_xp: { xp: 120, days: { [today]: 45 }, streak: 1, badges: ['streak3'], lastDay: today },
    [`reha_${today}`]: { items: { ext_1_1: true, quad_1_1: true }, counters: { ext_1_3: 1 }, difficulty: {}, log: { quad_pop: 'ja', ext_trend: 'gleich', gait: 'sauber', swelling: 1, pain: 2 }, flags: {}, logged: true },
    [`reha_${d(3)}`]: { items: {}, counters: {}, difficulty: {}, log: {}, flags: {}, logged: false }, // leer → fehlt
    sprint: { title: 'Test', ms: [], done: {} },
  };
  return Object.entries(rows).map(([key, value]) => ({ key, value, updated_at: at }));
}

export function tempDir(prefix = 'app-sync-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

/** Temp-Ordner mit den Workspace-Markierungen (CLAUDE.md + 02 Projects/Fitness & Workout). */
export function tempWorkspace() {
  const ws = tempDir();
  fs.writeFileSync(path.join(ws, 'CLAUDE.md'), '# Test-Workspace\n');
  fs.mkdirSync(path.join(ws, '02 Projects', 'Fitness & Workout'), { recursive: true });
  return ws;
}

/**
 * Test-eigener Monkeypatch (die gemeinsame Fake bleibt unangetastet): `offset` für GET unterstützen.
 * Zählt die angefragten Offsets in `fake.offsets` mit.
 */
export function withOffsetSupport(fake) {
  const orig = fake.handle.bind(fake);
  fake.offsets = [];
  fake.handle = req => {
    const u = new URL(req.url, 'http://fake.local');
    if (String(req.method).toUpperCase() !== 'GET' || !u.searchParams.has('offset')) return orig(req);
    const off = +u.searchParams.get('offset');
    const lim = u.searchParams.get('limit');
    fake.offsets.push(off);
    u.searchParams.delete('offset');
    if (lim) u.searchParams.set('limit', String(off + +lim));
    const out = orig({ ...req, url: u.pathname + u.search });
    if (out.status !== 200) return out;
    return { ...out, body: JSON.stringify(JSON.parse(out.body).slice(off)) };
  };
  return fake;
}

/** Test-eigener Monkeypatch: die nächsten `times` GET-Antworten sind 200 mit Nicht-JSON. */
export function brokenJsonNext(fake, times = 1) {
  const orig = fake.handle.bind(fake);
  fake.handle = req => {
    if (times > 0 && String(req.method).toUpperCase() === 'GET') {
      times--;
      return { status: 200, body: '<html>Wartung</html>', headers: { 'content-type': 'text/html' } };
    }
    return orig(req);
  };
  return fake;
}

export function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
}

/** Fake-Supabase + temporärer Workspace mit .secrets/keys.env, die auf die Fake zeigt. */
export async function setup({ rows, cfg: cfgOpts = {}, keysEnv = true } = {}) {
  const fake = new FakeSupabase({ rows: rows ?? syntheticRows(), apiKey: API_KEY });
  const srv = await startFakeServer(fake);
  const ws = tempWorkspace();
  if (keysEnv) {
    fs.mkdirSync(path.join(ws, '.secrets'));
    fs.writeFileSync(path.join(ws, '.secrets', 'keys.env'), `# Test\nSUPABASE_URL="${srv.url}"\nSUPABASE_ANON_KEY='${API_KEY}'\n`);
  }
  const port = await freePort();
  const cfg = loadConfig({
    workspace: ws, stateDir: path.join(ws, '.state'), statusFile: path.join(ws, 'sync-status.md'),
    contentDir: path.join(ws, 'app-inhalte'), // existiert erst, wenn ein Test ihn anlegt (setupContent)
    port, pollMs: 100, heartbeatMs: 5 * 60_000, timeoutMs: 3000, ...cfgOpts,
  });
  const mirror = path.join(ws, MIRROR_REL);
  return {
    fake, srv, ws, cfg, port, mirror,
    file: name => path.join(mirror, FILES[name] || name),
    read: name => fs.readFileSync(path.join(mirror, FILES[name] || name), 'utf8'),
    env: { APP_SYNC_STATE_DIR: cfg.stateDir, APP_SYNC_STATUS_FILE: cfg.statusFile, APP_SYNC_PORT: String(port), APP_SYNC_CONTENT_DIR: cfg.contentDir },
    async cleanup() { await srv.close(); fs.rmSync(ws, { recursive: true, force: true }); },
  };
}

export async function waitFor(fn, { timeout = 5000, interval = 20, msg = 'Bedingung' } = {}) {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) {
    try { last = await fn(); if (last) return last; } catch { /* weiter warten */ }
    await new Promise(r => setTimeout(r, interval));
  }
  throw new Error(`Zeitüberschreitung beim Warten auf: ${msg}`);
}

/** CLI als eigenen Prozess starten (asynchron, damit die Fake-Supabase im Testprozess antworten kann). */
export function runCli(args, { env = {}, timeout = 20_000 } = {}) {
  const base = { ...process.env };
  for (const k of Object.keys(base)) if (/^(SUPABASE_|APP_SYNC_)/.test(k)) delete base[k];
  const t0 = Date.now();
  return new Promise(resolve => {
    execFile(process.execPath, [CLI, ...args], { env: { ...base, APP_SYNC_TEST: '1', ...env }, timeout, windowsHide: true },
      (err, stdout, stderr) => resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout, stderr, ms: Date.now() - t0 }));
  });
}

export function listAll(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listAll(p)); else out.push(p);
  }
  return out;
}

// ── Inhalte (I2) ─────────────────────────────────────────────────
export const CONTENT_FIXTURES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'content');
export const CONTENT_NAMES = ['settings', 'supplements', 'exercises', 'warmups', 'workouts', 'plan', 'routines', 'reha', 'todos', 'kanaele'];

/** Synthetische Test-Inhalte (tests/fixtures/content), frisch geparst. */
export function fixture(name) {
  return JSON.parse(fs.readFileSync(path.join(CONTENT_FIXTURES, `${name}.json`), 'utf8'));
}

/**
 * Wie setup(), dazu ein Inhalts-Ordner mit den synthetischen Fixtures (`dateien`).
 * Helfer: contentFile(n) · readContent(n) · writeContent(n, daten | text) · listDir(unterordner)
 */
export async function setupContent({ dateien = CONTENT_NAMES, rows, cfg = {} } = {}) {
  const t = await setup({ rows, cfg: { heartbeat: false, ...cfg } });
  fs.mkdirSync(t.cfg.contentDir);
  const alsText = d => JSON.stringify(d, null, 2) + '\n';
  for (const n of dateien) fs.writeFileSync(path.join(t.cfg.contentDir, `${n}.json`), alsText(fixture(n)));
  t.contentFile = n => path.join(t.cfg.contentDir, `${n}.json`);
  t.readContent = n => JSON.parse(fs.readFileSync(t.contentFile(n), 'utf8'));
  t.writeContent = (n, d) => fs.writeFileSync(t.contentFile(n), typeof d === 'string' ? d : alsText(d));
  t.listDir = sub => { try { return fs.readdirSync(path.join(t.cfg.contentDir, sub)).sort(); } catch { return []; } };
  return t;
}

/**
 * Test-eigener Monkeypatch: ruft `fn(req, url, body)` vor jeder Anfrage auf, z. B. um einen gleichzeitigen
 * Schreiber zu simulieren. `body` ist der geparste JSON-Body (oder null).
 */
export function beforeRequest(fake, fn) {
  const orig = fake.handle.bind(fake);
  fake.handle = req => {
    let body = null;
    try { body = req.body ? (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) : null; } catch { /* egal */ }
    fn({ ...req, method: String(req.method).toUpperCase() }, new URL(req.url, 'http://fake.local'), body);
    return orig(req);
  };
  return fake;
}
