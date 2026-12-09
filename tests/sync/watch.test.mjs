// Dauerbetrieb: Heartbeat, Besitzer-Regel, Einzelinstanz, Nachholen, Fehler ohne Absturz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { setup, waitFor, runCli } from './_helpers.mjs';
import { startWatch } from '../../sync/lib/engine.mjs';
import { acquireLock } from '../../sync/lib/lock.mjs';
import { logicalDay, addDays, fmtTag } from '../../sync/lib/day.mjs';

const statusJson = t => JSON.parse(fs.readFileSync(path.join(t.cfg.stateDir, 'status.json'), 'utf8'));
const statusMd = t => fs.readFileSync(t.cfg.statusFile, 'utf8');

test('Heartbeat wird geschrieben, und der Dienst schreibt sonst nichts in Supabase', async () => {
  const t = await setup({ cfg: { heartbeatMs: 120 } });
  const ctl = await startWatch(t.cfg);
  try {
    await ctl.ready;
    const hb = t.fake.get('sync_heartbeat');
    assert.ok(hb, 'Heartbeat beim Start');
    assert.equal(hb.dienst, 'app-sync v1');
    assert.ok(Date.parse(hb.at) && Date.parse(hb.letzterAbgleich));
    assert.deepEqual(hb.fehler, []);
    assert.equal(t.fake.row('sync_heartbeat').updated_at, hb.at, 'updated_at wird mitgeschickt');
    const first = hb.at;
    await waitFor(() => t.fake.get('sync_heartbeat').at !== first, { msg: 'zweiter Heartbeat' });
    t.fake.set(`top3_${logicalDay()}`, [{ t: 'Neu', done: false }], new Date().toISOString());
    await waitFor(() => /Neu/.test(t.read('routine')), { msg: 'Änderung gespiegelt' });
    assert.deepEqual(t.fake.writtenKeys(), ['sync_heartbeat']);
    for (const w of t.fake.writes()) assert.equal(w.method, 'POST');
  } finally { await ctl.stop(); await t.cleanup(); }
});

test('60-s-Abgleich: Key-Liste ohne Werte, nur geänderte Keys werden nachgeladen', async () => {
  const t = await setup({ cfg: { heartbeat: false } });
  const ctl = await startWatch(t.cfg);
  try {
    await ctl.ready;
    const today = logicalDay();
    const n0 = t.fake.requests.length;
    t.fake.set(`r_${today}`, { 0: true, 1: true, 2: true }, new Date().toISOString());
    await waitFor(() => /Morgenroutine 3\/5/.test(t.read('routine')), { msg: 'Routine nachgeladen' });
    const reqs = t.fake.requests.slice(n0).map(r => decodeURIComponent(r.query));
    assert.ok(reqs.some(q => q === '?select=key,updated_at&order=key.asc&limit=500&offset=0'), 'Key-Liste wird seitenweise abgefragt');
    const nach = reqs.filter(q => q.includes('key=in.'));
    assert.ok(nach.length >= 1);
    for (const q of nach) assert.equal(q, `?select=key,value,updated_at&key=in.("r_${today}")`);
    assert.ok(!reqs.some(q => q.startsWith('?select=key,value,updated_at&order=')), 'kein Vollabgleich im Minutentakt');

    // Gelöschter Key verschwindet aus dem Spiegel
    t.fake.delete(`journal_${addDays(today, -1)}`);
    await waitFor(() => !/Synthetischer Testeintrag/.test(t.read('routine')), { msg: 'Löschung gespiegelt' });
    assert.deepEqual(t.fake.writtenKeys(), []);
  } finally { await ctl.stop(); await t.cleanup(); }
});

test('zweite Instanz beendet sich (Funktion und CLI), nach dem Stopp ist der Port frei', async () => {
  const t = await setup({ cfg: { heartbeat: false } });
  const ctl = await startWatch(t.cfg);
  try {
    await ctl.ready;
    const second = await startWatch(t.cfg);
    assert.deepEqual(second, { alreadyRunning: true });
    const r = await runCli(['watch', '--workspace', t.ws], { env: t.env });
    assert.equal(r.code, 0, r.stderr);
    assert.match(r.stdout, /läuft schon/);
  } finally { await ctl.stop(); }
  try {
    const lock = await acquireLock(t.port);
    assert.ok(lock, 'Port nach stop() wieder frei');
    await lock.release();
    assert.equal(statusJson(t).watch, null);
    assert.match(statusMd(t), /Stopp \(watch\)/);
  } finally { await t.cleanup(); }
});

test('Nachholen nach Neustart: Änderungen während der Dienst aus war landen im Spiegel', async () => {
  const t = await setup({ cfg: { heartbeat: false } });
  try {
    const a = await startWatch(t.cfg);
    await a.ready; await a.stop();
    const today = logicalDay();
    const d3 = addDays(today, -3);
    t.fake.set(`journal_${today}`, 'Nachgeholter Testeintrag', new Date().toISOString());
    t.fake.set(`wo_session_${d3}`, { split: 'Athletik', exercises: [{ name: 'Box Jump', sets: [{ kg: 0, reps: 5, bw: true, rir: null }] }] }, new Date().toISOString());

    const b = await startWatch(t.cfg);
    try {
      await b.ready;
      assert.match(t.read('routine'), /Nachgeholter Testeintrag/);
      assert.match(t.read('workout'), new RegExp(`### ${fmtTag(d3)} · Athletik · 1 Satz`));
      const md = statusMd(t);
      assert.match(md, /nachgeholt: .*journal_/);
      assert.match(md, /nachgeholt: .*wo_session_/);
    } finally { await b.stop(); }
  } finally { await t.cleanup(); }
});

test('HTTP 500 → Status-Eintrag, kein Absturz, nächster Lauf klappt', async () => {
  const t = await setup({ cfg: { heartbeat: false } });
  const ctl = await startWatch(t.cfg);
  try {
    await ctl.ready;
    t.fake.failNext({ method: 'GET', status: 500, times: 2 });
    await waitFor(() => /FEHLER \(abgleich\): HTTP 500/.test(statusMd(t)), { msg: 'Fehler im Status' });
    await waitFor(() => /wieder ok \(abgleich\) nach 2 Fehlversuchen/.test(statusMd(t)), { msg: 'Erholung im Status' });
    assert.equal((statusMd(t).match(/FEHLER \(abgleich\)/g) || []).length, 1, 'gleicher Fehler nur einmal protokolliert');
    const st = statusJson(t);
    assert.equal(st.aktuell.abgleich, undefined);
    assert.match(st.fehler.at(-1).msg, /HTTP 500/);
    t.fake.set(`top3_${logicalDay()}`, [{ t: 'Nach dem Fehler', done: true }], new Date().toISOString());
    await waitFor(() => /Nach dem Fehler/.test(t.read('routine')), { msg: 'Abgleich läuft weiter' });
  } finally { await ctl.stop(); await t.cleanup(); }
});

test('offline → Status-Eintrag, kein Absturz, Heartbeat meldet den Fehler danach', async () => {
  const t = await setup({ cfg: { heartbeatMs: 50 } });
  const ctl = await startWatch(t.cfg);
  try {
    await ctl.ready;
    t.fake.offline = true;
    await waitFor(() => statusJson(t).aktuell?.abgleich, { msg: 'Offline-Fehler im Status' });
    assert.match(statusJson(t).aktuell.abgleich.msg, /Supabase nicht erreichbar/);
    t.fake.offline = false;
    await waitFor(() => !statusJson(t).aktuell?.abgleich, { msg: 'wieder online' });
    await waitFor(() => (t.fake.get('sync_heartbeat')?.fehler || []).some(f => /nicht erreichbar/.test(f.msg)), { msg: 'Fehler im Heartbeat' });
    assert.deepEqual(t.fake.writtenKeys(), ['sync_heartbeat']);
  } finally { await ctl.stop(); await t.cleanup(); }
});

test('Start ohne Netz: Vollabgleich wird nachgeholt, sobald Supabase erreichbar ist', async () => {
  const t = await setup({ cfg: { heartbeat: false } });
  t.fake.offline = true;
  const ctl = await startWatch(t.cfg);
  try {
    await ctl.ready;
    assert.equal(fs.existsSync(t.file('workout')), false);
    assert.ok(statusJson(t).aktuell.abgleich);
    t.fake.offline = false;
    await waitFor(() => fs.existsSync(t.file('json')), { msg: 'Spiegel nach Reconnect' });
    assert.match(t.read('workout'), /Goblet Squat/);
  } finally { await ctl.stop(); await t.cleanup(); }
});
