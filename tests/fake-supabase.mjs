// Fake-Supabase: In-Memory-PostgREST für Tests. Keine Abhängigkeiten.
// Wird von den App-Tests (Playwright, über page.route) und den Sync-Tests
// (Node, als lokaler HTTP-Server) gleich benutzt. Tests schreiben so NIE in die echte Supabase.
//
// Unterstützt die Teile von PostgREST, die App und Sync-Dienst benutzen:
//   GET    /rest/v1/<tabelle>?select=a,b&<spalte>=<op>.<wert>&order=x.desc&limit=n
//   POST   /rest/v1/<tabelle>   Prefer: resolution=merge-duplicates | ignore-duplicates, return=representation
//   PATCH  /rest/v1/<tabelle>?<filter>   (z. B. key=eq.X&value->>_rev=eq.3 → Versionsprüfung)
//   DELETE /rest/v1/<tabelle>?<filter>
// Operatoren: eq neq gt gte lt lte like ilike in is · Spalten auch als JSON-Pfad: value->>_rev
// Fehler-Injektion: fake.failNext({ method, table, keyLike, status, times })
// Wie die echte Tabelle: updated_at kommt aus dem Payload; fehlt es, gilt beim Einfügen „jetzt“,
// beim Aktualisieren bleibt der alte Wert (es gibt keinen Trigger).

import http from 'node:http';

const PK = { app_state: 'key' };

export class FakeSupabase {
  constructor({ rows = [], tables = {}, apiKey = 'test-key', now = () => new Date() } = {}) {
    this.apiKey = apiKey;
    this.now = now;
    this.tables = { app_state: [], health_data: [], heart_rate_timeline: [] };
    for (const [name, list] of Object.entries(tables)) this.tables[name] = structuredClone(list);
    for (const r of rows) this.tables.app_state.push(normalizeRow(r, this.now));
    this.requests = [];
    this.failures = [];
    this.offline = false;
    this.latencyMs = 0;
  }

  // ── Hilfen für Tests ──────────────────────────────────────────
  get(key) { const r = this.tables.app_state.find(x => x.key === key); return r ? structuredClone(r.value) : undefined; }
  row(key) { const r = this.tables.app_state.find(x => x.key === key); return r ? structuredClone(r) : undefined; }
  set(key, value, updated_at) {
    const t = this.tables.app_state; const i = t.findIndex(x => x.key === key);
    const row = { key, value: structuredClone(value), updated_at: updated_at || this.now().toISOString() };
    if (i >= 0) t[i] = row; else t.push(row);
  }
  delete(key) { this.tables.app_state = this.tables.app_state.filter(x => x.key !== key); }
  keys() { return this.tables.app_state.map(r => r.key).sort(); }
  dump() { return structuredClone(this.tables.app_state); }
  writes() { return this.requests.filter(r => r.method !== 'GET' && r.method !== 'OPTIONS'); }
  writtenKeys() {
    const out = new Set();
    for (const w of this.writes()) {
      if (w.method === 'POST' && w.body) for (const r of [].concat(w.body)) if (r && r.key) out.add(r.key);
      if ((w.method === 'PATCH' || w.method === 'DELETE') && w.matched) w.matched.forEach(k => out.add(k));
    }
    return [...out].sort();
  }
  failNext({ method, table = 'app_state', keyLike, status = 500, times = 1 } = {}) {
    this.failures.push({ method, table, keyLike, status, times });
  }

  // ── Kern: eine Anfrage beantworten ────────────────────────────
  handle({ method, url, headers = {}, body = null }) {
    method = method.toUpperCase();
    const h = lowerKeys(headers);
    const u = new URL(url, 'http://fake.local');
    if (method === 'OPTIONS') return res(204, '', cors());
    const m = u.pathname.match(/\/rest\/v1\/([a-z_]+)$/);
    if (!m) return res(404, { message: 'not found' });
    const table = m[1];
    let parsed = null;
    if (body != null && body !== '') { try { parsed = typeof body === 'string' ? JSON.parse(body) : body; } catch { return res(400, { message: 'invalid json' }); } }
    const entry = { method, table, path: u.pathname, query: u.search, body: parsed, at: this.now().toISOString() };
    this.requests.push(entry);

    if (this.apiKey && h.apikey !== this.apiKey) return res(401, { message: 'Invalid API key' });
    const fail = this._takeFailure(method, table, u, parsed);
    if (fail) return res(fail.status, { message: `injected ${fail.status}` });
    if (!this.tables[table]) return res(404, { code: '42P01', message: `relation "${table}" does not exist` });

    const prefer = (h.prefer || '').split(',').map(s => s.trim());
    const wantRep = prefer.includes('return=representation');
    const filters = parseFilters(u.searchParams);
    const rows = this.tables[table];
    const pk = PK[table];

    if (method === 'GET') {
      let out = rows.filter(r => filters.every(f => f(r)));
      out = applyOrder(out, u.searchParams.get('order'));
      const lim = u.searchParams.get('limit'); if (lim) out = out.slice(0, +lim);
      return res(200, out.map(r => project(r, u.searchParams.get('select'))));
    }

    if (method === 'POST') {
      const list = [].concat(parsed || []);
      const merge = prefer.includes('resolution=merge-duplicates');
      const ignore = prefer.includes('resolution=ignore-duplicates');
      const written = [];
      for (const item of list) {
        const existing = pk ? rows.findIndex(r => r[pk] === item[pk]) : -1;
        if (existing >= 0) {
          if (ignore) continue;
          if (!merge) return res(409, { code: '23505', message: 'duplicate key value violates unique constraint' });
          rows[existing] = { ...rows[existing], ...structuredClone(item) };
          written.push(rows[existing]);
        } else {
          const row = normalizeRow(item, this.now);
          rows.push(row); written.push(row);
        }
      }
      entry.matched = written.map(r => r[pk]).filter(Boolean);
      return wantRep ? res(201, written.map(r => structuredClone(r))) : res(201, '');
    }

    if (method === 'PATCH') {
      const hit = rows.filter(r => filters.every(f => f(r)));
      for (const r of hit) Object.assign(r, structuredClone(parsed || {}));
      entry.matched = pk ? hit.map(r => r[pk]) : [];
      return wantRep ? res(200, hit.map(r => structuredClone(r))) : res(204, '');
    }

    if (method === 'DELETE') {
      const hit = rows.filter(r => filters.every(f => f(r)));
      this.tables[table] = rows.filter(r => !hit.includes(r));
      entry.matched = pk ? hit.map(r => r[pk]) : [];
      return wantRep ? res(200, hit) : res(204, '');
    }
    return res(405, { message: 'method not allowed' });
  }

  _takeFailure(method, table, u, parsed) {
    for (const f of this.failures) {
      if (f.times <= 0) continue;
      if (f.method && f.method.toUpperCase() !== method) continue;
      if (f.table && f.table !== table) continue;
      if (f.keyLike) {
        const re = likeToRegex(f.keyLike);
        const keys = [u.searchParams.get('key') || '', ...[].concat(parsed || []).map(x => x && x.key || '')].join(' ');
        if (!re.test(keys) && !keys.split(/[ (),.]/).some(k => re.test(k))) continue;
      }
      f.times--; return f;
    }
    return null;
  }
}

// ── Adapter: Playwright ─────────────────────────────────────────
// await page.route(`${FAKE_URL}/rest/v1/**`, playwrightHandler(fake))
export function playwrightHandler(fake) {
  return async route => {
    const req = route.request();
    if (fake.offline) return route.abort('internetdisconnected');
    if (fake.latencyMs) await new Promise(r => setTimeout(r, fake.latencyMs));
    const out = fake.handle({ method: req.method(), url: req.url(), headers: req.headers(), body: req.postData() });
    await route.fulfill({ status: out.status, headers: { ...out.headers, ...cors() }, body: out.body });
  };
}

export const FAKE_URL = 'https://fake-supabase.test';

// Komplett-Setup für eine Seite: Zugangsdaten in localStorage + Routing.
export async function installFakeSupabase(page, fake, { url = FAKE_URL, key = fake.apiKey } = {}) {
  await page.addInitScript(([u, k]) => {
    if (!localStorage.getItem('sb_url')) localStorage.setItem('sb_url', u);
    if (!localStorage.getItem('sb_key')) localStorage.setItem('sb_key', k);
  }, [url, key]);
  await page.route(`${url}/rest/v1/**`, playwrightHandler(fake));
}

// ── Adapter: Node-HTTP-Server (für den Sync-Dienst) ─────────────
export function startFakeServer(fake, { port = 0, host = '127.0.0.1' } = {}) {
  const server = http.createServer((req, resp) => {
    let data = '';
    req.on('data', c => { data += c; });
    req.on('end', async () => {
      if (fake.offline) { req.socket.destroy(); return; }
      if (fake.latencyMs) await new Promise(r => setTimeout(r, fake.latencyMs));
      const out = fake.handle({ method: req.method, url: req.url, headers: req.headers, body: data || null });
      resp.writeHead(out.status, { ...out.headers, ...cors() });
      resp.end(out.body);
    });
  });
  return new Promise(resolve => server.listen(port, host, () => {
    const { port: p } = server.address();
    resolve({ url: `http://${host}:${p}`, server, close: () => new Promise(r => { server.closeAllConnections?.(); server.close(() => r()); }) });
  }));
}

// ── Interna ─────────────────────────────────────────────────────
function normalizeRow(r, now) {
  const row = structuredClone(r);
  if ('key' in row && !('updated_at' in row)) row.updated_at = now().toISOString();
  return row;
}
function res(status, body, headers = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return { status, body: text, headers: { 'content-type': 'application/json; charset=utf-8', ...headers } };
}
function cors() {
  return {
    'access-control-allow-origin': '*',
    'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS',
    'access-control-allow-headers': 'apikey,authorization,content-type,prefer,range,x-client-info',
    'access-control-expose-headers': 'content-range',
  };
}
function lowerKeys(o) { const out = {}; for (const [k, v] of Object.entries(o || {})) out[k.toLowerCase()] = v; return out; }

const RESERVED = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns']);
function parseFilters(sp) {
  const out = [];
  for (const [col, raw] of sp.entries()) {
    if (RESERVED.has(col)) continue;
    const dot = raw.indexOf('.');
    let op = raw.slice(0, dot), arg = raw.slice(dot + 1), neg = false;
    if (op === 'not') { neg = true; const d2 = arg.indexOf('.'); op = arg.slice(0, d2); arg = arg.slice(d2 + 1); }
    const get = colGetter(col);
    const test = makeTest(op, arg);
    out.push(r => { const v = test(get(r)); return neg ? !v : v; });
  }
  return out;
}
function colGetter(col) {
  // value->>_rev (Text) · value->_rev (JSON) · verschachtelt: value->a->>b
  if (!col.includes('->')) return r => r[col];
  const parts = col.split(/(->>|->)/);
  return r => {
    let v = r[parts[0]];
    for (let i = 1; i < parts.length; i += 2) {
      if (v == null || typeof v !== 'object') return null;
      v = v[parts[i + 1]];
      if (parts[i] === '->>' && v != null) v = typeof v === 'object' ? JSON.stringify(v) : String(v);
    }
    return v === undefined ? null : v;
  };
}
function cmp(a, b) {
  if (a == null) return NaN;
  const na = Number(a), nb = Number(b);
  if (a !== '' && b !== '' && !isNaN(na) && !isNaN(nb)) return na - nb;
  const da = Date.parse(a), db = Date.parse(b);
  if (!isNaN(da) && !isNaN(db) && /\d{4}-\d\d-\d\d/.test(String(a))) return da - db;
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
}
function likeToRegex(p) { return new RegExp('^' + p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/[*%]/g, '.*') + '$'); }
function makeTest(op, arg) {
  switch (op) {
    case 'eq': return v => v != null && String(v) === arg;
    case 'neq': return v => v == null || String(v) !== arg;
    case 'gt': return v => cmp(v, arg) > 0;
    case 'gte': return v => cmp(v, arg) >= 0;
    case 'lt': return v => cmp(v, arg) < 0;
    case 'lte': return v => cmp(v, arg) <= 0;
    case 'like': { const re = likeToRegex(arg); return v => v != null && re.test(String(v)); }
    case 'ilike': { const re = new RegExp(likeToRegex(arg).source, 'i'); return v => v != null && re.test(String(v)); }
    case 'in': {
      const list = arg.replace(/^\(|\)$/g, '').split(',').map(s => s.trim().replace(/^"|"$/g, ''));
      return v => v != null && list.includes(String(v));
    }
    case 'is': return v => arg === 'null' ? v == null : String(v) === arg;
    default: throw new Error(`Fake-Supabase: Operator ${op} nicht unterstützt`);
  }
}
function applyOrder(list, order) {
  if (!order) return list;
  const specs = order.split(',').map(s => { const [c, dir = 'asc'] = s.split('.'); return { get: colGetter(c), desc: dir === 'desc' }; });
  return [...list].sort((a, b) => {
    for (const s of specs) { const d = cmp(s.get(a), s.get(b)) || 0; if (d) return s.desc ? -d : d; }
    return 0;
  });
}
function project(row, select) {
  if (!select || select === '*') return structuredClone(row);
  const out = {};
  for (const c of select.split(',').map(s => s.trim())) out[c] = structuredClone(colGetter(c)(row));
  return out;
}
