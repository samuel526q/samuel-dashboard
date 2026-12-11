// Speicher der App (Logs und Zustand in Supabase `app_state`). Besitzer-Regel: die App schreibt nie cfg_*.
//
// Schreiben mit Versionsprüfung (Fix B8):
//   Objekt-Werte tragen `_rev`. PATCH …?key=eq.K&value->>_rev=eq.N mit _rev N+1. Trifft das 0 Zeilen,
//   hat jemand anderes geschrieben → frischen Stand holen, drei-Wege-zusammenführen (merge.js), erneut schreiben.
//   Neuer Key → POST ohne Überschreiben (ignore-duplicates); existiert er doch → wie Konflikt.
//   Listen-Werte (top3_<tag>, gemeinsam mit /morgen) tragen kein _rev → vor dem Schreiben holen + zusammenführen.
// Offline (Fix B28, B20): jede Änderung liegt sofort in der Warteschlange (localStorage), auch ohne Verbindung.
//   Abarbeitung beim Start (vor dem Laden), bei online/visibilitychange, alle 30 s und nach jedem Schreiben.
// Cache (Fix B26): nur die Keys, die die App gerade braucht; Tages-Keys anderer Tage fliegen beim Start raus.
import { merge3, sameValue, clone, isPlain } from './merge.js';

export const QUEUE_KEY = 'v4_queue';
export const CACHE_KEY = 'v4_cache';
const CHUNK = 40;

export class NotConnected extends Error { constructor() { super('nicht verbunden'); this.name = 'NotConnected'; } }
export class HttpError extends Error { constructor(s) { super(`HTTP ${s}`); this.name = 'HttpError'; this.status = s; } }

function readJSON(storage, k, fallback) {
  try { const v = JSON.parse(storage.getItem(k)); return v && typeof v === 'object' ? v : fallback; } catch { return fallback; } // B25
}
const revOf = v => (isPlain(v) && Number.isInteger(v._rev) ? v._rev : null);

export function createStore({ getCfg, storage = globalThis.localStorage, fetchImpl = (...a) => globalThis.fetch(...a), onChange = () => {}, onStatus = () => {}, timeoutMs = 10_000 } = {}) {
  const server = new Map();   // key → { exists, value } zuletzt bekannter Server-Stand
  const cur = new Map();      // key → Wert, den die App zeigt
  let queue = readJSON(storage, QUEUE_KEY, {});   // key → { value, base }
  let cache = readJSON(storage, CACHE_KEY, {});
  let lastError = null, flushing = null, again = false, timer = null;
  // B31: Zähler je Key, wann der Server-Stand zuletzt durch Schreiben bekannt wurde. Eine Lade-Antwort, die
  // vorher losgeschickt wurde, ist dann veraltet und darf den neueren Stand nicht überschreiben.
  let gen = 0; const fresh = new Map();

  const persist = () => {
    try { storage.setItem(QUEUE_KEY, JSON.stringify(queue)); } catch { /* voll → bleibt im Speicher */ }
    try { storage.setItem(CACHE_KEY, JSON.stringify(cache)); } catch { cache = {}; try { storage.setItem(CACHE_KEY, '{}'); } catch { /* */ } }
  };
  const status = () => onStatus({ pending: Object.keys(queue).length, error: lastError });

  async function req(method, query, { body, prefer } = {}) {
    const c = getCfg();
    if (!c.url || !c.key) throw new NotConnected();
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const r = await fetchImpl(`${c.url}/rest/v1/app_state${query}`, {
        method, signal: ctl.signal, body: body === undefined ? undefined : JSON.stringify(body),
        headers: { apikey: c.key, Authorization: `Bearer ${c.key}`, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(prefer ? { Prefer: prefer } : {}) },
      });
      if (!r.ok) throw new HttpError(r.status);
      const t = await r.text();
      return t ? JSON.parse(t) : null;
    } catch (e) {
      if (e && e.name === 'AbortError') throw new Error('Zeitüberschreitung');
      throw e;
    } finally { clearTimeout(to); }
  }

  const keyQ = k => `key=eq.${encodeURIComponent(k)}`;
  async function fetchOne(k) {
    const rows = await req('GET', `?${keyQ(k)}&select=key,value`);
    return Array.isArray(rows) && rows.length ? { exists: true, value: rows[0].value } : { exists: false, value: null };
  }

  /** Lädt Keys vom Server (ein Request je 40 Keys). Wirft bei Fehlern; dann gilt der Cache (fromCache). */
  async function load(keys) {
    keys = [...new Set(keys)];
    const got = {}, seit = gen;
    for (let i = 0; i < keys.length; i += CHUNK) {
      const part = keys.slice(i, i + CHUNK);
      const rows = await req('GET', `?key=in.(${part.map(encodeURIComponent).join(',')})&select=key,value`);
      if (!Array.isArray(rows)) throw new Error('Antwort unlesbar');
      for (const r of rows) if (r && typeof r.key === 'string') got[r.key] = r.value;
    }
    for (const k of keys) {
      if ((fresh.get(k) || 0) > seit) continue; // inzwischen geschrieben → der Stand ist neuer als diese Antwort
      const exists = Object.prototype.hasOwnProperty.call(got, k);
      server.set(k, { exists, value: exists ? got[k] : null });
      const q = queue[k];
      // S1: Noch nicht hochgeladene lokale Änderung bleibt sichtbar, zusammengeführt mit dem Server-Stand
      const v = q ? merge3(q.base, q.value, exists ? got[k] : null) : (exists ? got[k] : undefined);
      if (v === undefined) { cur.delete(k); delete cache[k]; } else { cur.set(k, v); cache[k] = v; }
    }
    persist();
    return got;
  }
  /** Ohne Netz: Werte aus dem Cache (bzw. der Warteschlange) übernehmen. */
  function fromCache(keys) {
    for (const k of keys) {
      const v = queue[k] ? queue[k].value : cache[k];
      if (v !== undefined) cur.set(k, clone(v));
    }
  }
  /** Cache auf die gebrauchten Keys beschränken (B26). */
  function pruneCache(keep) {
    const s = new Set(keep);
    for (const k of Object.keys(cache)) if (!s.has(k) && !queue[k]) delete cache[k];
    persist();
  }

  const has = k => cur.has(k);
  const get = k => (cur.has(k) ? clone(cur.get(k)) : undefined);
  const known = k => server.has(k) || k in queue || k in cache;

  /** Lokal setzen + in die Warteschlange. soon = Netz erst nach `soon` ms (Tippen), gespeichert ist es sofort. */
  function set(k, value, { soon = 0 } = {}) {
    value = clone(value);
    const q = queue[k];
    const base = q ? q.base : (server.get(k)?.exists ? server.get(k).value : (cache[k] !== undefined && !server.has(k) ? cache[k] : null));
    queue[k] = { value, base: clone(base) };
    cur.set(k, value); cache[k] = value;
    persist(); status();
    clearTimeout(timer);
    timer = setTimeout(() => { flush(); }, soon);
  }

  async function pushOne(k) {
    let q = queue[k];
    if (!q) return;
    let value = q.value, base = q.base;
    let srv = server.get(k);
    for (let versuch = 0; versuch < 4; versuch++) {
      const now = new Date().toISOString();
      if (isPlain(value)) {
        if (!srv) srv = await fetchOne(k);
        let rows;
        const rev = srv.exists ? revOf(srv.value) : null;
        const next = { ...value, _rev: (rev || 0) + 1 };
        if (!srv.exists) {
          rows = await req('POST', '', { body: { key: k, value: next, updated_at: now }, prefer: 'resolution=ignore-duplicates,return=representation' });
        } else {
          const f = rev == null ? 'is.null' : `eq.${rev}`;
          rows = await req('PATCH', `?${keyQ(k)}&${encodeURIComponent('value->>_rev')}=${f}`, { body: { value: next, updated_at: now }, prefer: 'return=representation' });
        }
        if (Array.isArray(rows) && rows.length) return done(k, q, rows[0].value ?? next);
        // Konflikt: jemand war schneller → zusammenführen, nichts geht verloren
        srv = await fetchOne(k);
        server.set(k, srv); fresh.set(k, ++gen);
        value = merge3(base, value, srv.exists ? srv.value : null);
        base = srv.exists ? srv.value : null;
        if (queue[k] === q) { q = queue[k] = { value, base: clone(base) }; cur.set(k, value); cache[k] = value; persist(); onChange(k); }
        else return; // inzwischen neuer lokaler Stand → der nächste Durchlauf übernimmt
      } else {
        const r = await fetchOne(k);
        const merged = r.exists ? merge3(base, value, r.value) : value;
        await req('POST', '', { body: { key: k, value: merged, updated_at: now }, prefer: 'resolution=merge-duplicates,return=minimal' });
        return done(k, q, merged);
      }
    }
    throw new Error(`Konflikt bei ${k} nicht auflösbar`);
  }
  function done(k, q, v) {
    server.set(k, { exists: true, value: v }); fresh.set(k, ++gen);
    if (queue[k] === q) {
      delete queue[k];
      if (!sameValue(cur.get(k), v)) onChange(k);
      cur.set(k, v); cache[k] = v;
    } else if (queue[k]) queue[k].base = clone(v); // neuere lokale Änderung baut auf dem Gesendeten auf
    persist();
  }

  function flush() {
    if (flushing) { again = true; return flushing; }
    flushing = (async () => {
      do {
        again = false;
        for (const k of Object.keys(queue)) {
          try { await pushOne(k); lastError = null; }
          catch (e) {
            lastError = e instanceof NotConnected ? 'Nicht verbunden – Einstellungen öffnen' : `Sync-Fehler (${e.message || 'offline'}) – wird nachgeholt`;
            break;
          }
        }
        status();
      } while (again);
    })().finally(() => { flushing = null; });
    return flushing;
  }

  /** Alt-Warteschlange der v3-App (`_pending_sync`) einmalig hochladen, wie sie es selbst getan hätte. */
  async function flushLegacy() {
    const list = readJSON(storage, '_pending_sync', null);
    if (!Array.isArray(list) || !list.length) return;
    const rest = [];
    for (const it of list) {
      if (!it || typeof it.key !== 'string') continue;
      try { await req('POST', '', { body: { key: it.key, value: it.value, updated_at: new Date().toISOString() }, prefer: 'resolution=merge-duplicates,return=minimal' }); }
      catch { rest.push(it); }
    }
    storage.setItem('_pending_sync', JSON.stringify(rest));
  }

  /** Tabelle lesen (health_data, heart_rate_timeline). */
  async function table(name, query) {
    const c = getCfg();
    if (!c.url || !c.key) throw new NotConnected();
    const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const r = await fetchImpl(`${c.url}/rest/v1/${name}?${query}`, { headers: { apikey: c.key, Authorization: `Bearer ${c.key}` }, signal: ctl.signal });
      if (!r.ok) throw new HttpError(r.status);
      return await r.json();
    } finally { clearTimeout(to); }
  }

  return {
    load, fromCache, pruneCache, get, has, known, set, flush, flushLegacy, table,
    pending: () => Object.keys(queue).length,
    isPending: k => k in queue,
    get error() { return lastError; },
    connected: () => { const c = getCfg(); return !!(c.url && c.key); },
  };
}
