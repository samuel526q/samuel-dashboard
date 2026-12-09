// Selbsttest der Fake-Supabase: Versionsprüfung, Filter, Upsert-Semantik.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeSupabase, startFakeServer } from '../fake-supabase.mjs';

const H = { apikey: 'test-key', authorization: 'Bearer test-key', 'content-type': 'application/json' };

test('PATCH mit _rev-Filter trifft nur die passende Version', async () => {
  const fake = new FakeSupabase({ rows: [{ key: 'cfg_x', value: { _rev: 3, a: 1 } }] });
  const srv = await startFakeServer(fake);
  try {
    const miss = await fetch(`${srv.url}/rest/v1/app_state?key=eq.cfg_x&value->>_rev=eq.2`, { method: 'PATCH', headers: { ...H, prefer: 'return=representation' }, body: JSON.stringify({ value: { _rev: 3, a: 9 } }) });
    assert.deepEqual(await miss.json(), []);
    const hit = await fetch(`${srv.url}/rest/v1/app_state?key=eq.cfg_x&value->>_rev=eq.3`, { method: 'PATCH', headers: { ...H, prefer: 'return=representation' }, body: JSON.stringify({ value: { _rev: 4, a: 2 } }) });
    assert.equal((await hit.json()).length, 1);
    assert.deepEqual(fake.get('cfg_x'), { _rev: 4, a: 2 });
  } finally { await srv.close(); }
});

test('GET mit in/like/gt/order/select', () => {
  const fake = new FakeSupabase({ rows: [
    { key: 'reha_2026-12-01', value: 1, updated_at: '2026-12-01T10:00:00Z' },
    { key: 'reha_2026-12-02', value: 2, updated_at: '2026-12-02T10:00:00Z' },
    { key: 'top3_2026-12-02', value: [], updated_at: '2026-12-02T11:00:00Z' },
  ] });
  const get = q => JSON.parse(fake.handle({ method: 'GET', url: `/rest/v1/app_state?${q}`, headers: H }).body);
  assert.equal(get('key=like.reha_*&select=key').length, 2);
  assert.deepEqual(get('key=in.(reha_2026-12-01,top3_2026-12-02)&select=key&order=key.asc').map(r => r.key), ['reha_2026-12-01', 'top3_2026-12-02']);
  assert.deepEqual(get('updated_at=gt.2026-12-01T12:00:00Z&select=key&order=updated_at.desc').map(r => r.key), ['top3_2026-12-02', 'reha_2026-12-02']);
});

test('POST: merge-duplicates überschreibt, ohne Prefer gibt es 409, ignore-duplicates lässt stehen', () => {
  const fake = new FakeSupabase({ rows: [{ key: 'k', value: 1, updated_at: '2026-01-01T00:00:00Z' }] });
  const post = (prefer, value) => fake.handle({ method: 'POST', url: '/rest/v1/app_state', headers: { ...H, prefer }, body: JSON.stringify({ key: 'k', value }) });
  assert.equal(post('', 2).status, 409);
  assert.equal(post('resolution=ignore-duplicates', 3).status, 201); assert.equal(fake.get('k'), 1);
  assert.equal(post('resolution=merge-duplicates', 4).status, 201); assert.equal(fake.get('k'), 4);
  assert.equal(fake.row('k').updated_at, '2026-01-01T00:00:00Z', 'ohne updated_at im Payload bleibt der alte Wert');
});

test('falscher API-Key → 401, Fehler-Injektion greift genau einmal', () => {
  const fake = new FakeSupabase();
  assert.equal(fake.handle({ method: 'GET', url: '/rest/v1/app_state', headers: { apikey: 'x' } }).status, 401);
  fake.failNext({ method: 'GET', status: 500 });
  assert.equal(fake.handle({ method: 'GET', url: '/rest/v1/app_state', headers: H }).status, 500);
  assert.equal(fake.handle({ method: 'GET', url: '/rest/v1/app_state', headers: H }).status, 200);
});
