// Kleine Bausteine: logischer Tag, keys.env, Satz-Erkennung, Besitzer-Regel, Testschutz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import './_helpers.mjs';
import { logicalDay, addDays, fmtTag, daysBetween } from '../../sync/lib/day.mjs';
import { parseEnvFile, loadConfig } from '../../sync/lib/config.mjs';
import { isRealSet } from '../../sync/lib/format/workout.mjs';
import { suppTag } from '../../sync/lib/format/routine.mjs';
import { createClient } from '../../sync/lib/supabase.mjs';

test('logischer Tag: Europe/Berlin, 00:00–04:59 zählt zum Vortag (Winter- und Sommerzeit)', () => {
  assert.equal(logicalDay(new Date('2026-12-09T03:59:00Z')), '2026-12-08'); // 04:59 MEZ
  assert.equal(logicalDay(new Date('2026-12-09T04:00:00Z')), '2026-12-09'); // 05:00 MEZ
  assert.equal(logicalDay(new Date('2026-12-08T23:30:00Z')), '2026-12-08'); // 00:30 MEZ am 09.
  assert.equal(logicalDay(new Date('2026-07-01T02:59:00Z')), '2026-06-30'); // 04:59 MESZ
  assert.equal(logicalDay(new Date('2026-07-01T03:00:00Z')), '2026-07-01'); // 05:00 MESZ
  assert.equal(logicalDay(new Date('2027-01-01T03:00:00Z')), '2026-12-31'); // Jahreswechsel
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(daysBetween('2026-12-01', '2026-12-09'), 8);
  assert.equal(fmtTag('2026-12-09'), 'Mi 09.12.2026');
});

test('keys.env: Kommentare, Anführungszeichen, export, CRLF, BOM', () => {
  const env = parseEnvFile('\uFEFF# Kommentar\r\nSUPABASE_URL="https://x.example"\r\nexport SUPABASE_ANON_KEY=\'abc=def\'\r\nOTHER = wert # Notiz\r\nkaputt\r\n');
  assert.deepEqual(env, { SUPABASE_URL: 'https://x.example', SUPABASE_ANON_KEY: 'abc=def', OTHER: 'wert' });
});

test('Konfiguration: Workspace-Reihenfolge und Intervalle aus der Umgebung', () => {
  const a = loadConfig({ workspace: 'C:/a' }, { APP_SYNC_WORKSPACE: 'C:/b' });
  assert.match(a.workspace, /[\\/]a$/);
  const b = loadConfig({}, { APP_SYNC_WORKSPACE: 'C:/b', APP_SYNC_POLL_MS: '250', APP_SYNC_PORT: '50000' });
  assert.match(b.workspace, /[\\/]b$/);
  assert.equal(b.pollMs, 250);
  assert.equal(b.port, 50000);
  const c = loadConfig({}, {});
  assert.match(c.workspace, /Claude cowork$/, 'Standard: zwei Ebenen über dem Repo');
  assert.equal(c.pollMs, 60_000);
  assert.equal(c.heartbeatMs, 300_000);
  assert.equal(c.port, 48791);
});

test('echter Satz: Wiederholungen > 0 oder „F“; null/leer zählt nicht', () => {
  assert.equal(isRealSet({ kg: 20, reps: 8 }), true);
  assert.equal(isRealSet({ kg: 0, reps: 'F', bw: true }), true);
  assert.equal(isRealSet({ kg: 0, reps: '6', bw: true }), true);
  assert.equal(isRealSet(null), false);
  assert.equal(isRealSet({ kg: 20, reps: 0 }), false);
  assert.equal(isRealSet({ kg: 20, reps: null }), false);
  assert.equal(isRealSet({ kg: 20, reps: '' }), false);
});

test('supp_state-Datum (toDateString) → Tag', () => {
  assert.equal(suppTag('Wed Aug 19 2026'), '2026-08-19');
  assert.equal(suppTag('Wed Dec 9 2026'), '2026-12-09');
  assert.equal(suppTag('kaputt'), null);
  assert.equal(suppTag('2026-12-09'), '2026-12-09'); // Format seit I0 (logischer Tag)
});

test('Besitzer-Regel: Der Dienst kann nur sync_heartbeat schreiben; Testmodus sperrt echte Supabase', async () => {
  const c = createClient({ url: 'http://127.0.0.1:9', key: 'k', fetchImpl: () => { throw new Error('darf nicht aufgerufen werden'); } });
  await assert.rejects(c.upsert('wo_plan', {}), /Besitzer-Regel/);
  await assert.rejects(c.upsert('cfg_routines', {}), /Besitzer-Regel/);
  assert.throws(() => createClient({ url: 'https://example.supabase.co', key: 'k' }), /Testmodus/);
});
