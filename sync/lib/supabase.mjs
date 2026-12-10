// Minimaler PostgREST-Client für `app_state`. Nur Standardbibliothek (fetch).
// Fehlermeldungen enthalten nie URL oder Key.
// Besitzer-Regel: Der Dienst darf nur Keys aus WRITABLE schreiben: sync_heartbeat, sync_notice und die Inhalte cfg_*.
// cfg_* nur mit Versionsprüfung (patchIfRev / insertNew), nie per Upsert. Logs und App-Zustand bleiben gesperrt.
import { NAMES, cfgKey } from '../../js/core/validate.js';

export const CFG_KEYS = NAMES.map(cfgKey);
export const WRITABLE = new Set(['sync_heartbeat', 'sync_notice', ...CFG_KEYS]);
/** Ohne Versionsprüfung (Upsert) nur Keys, die allein dem Dienst gehören und keine _rev haben. */
export const UPSERT_KEYS = new Set(['sync_heartbeat', 'sync_notice']);
const TABLE = 'app_state';
const CHUNK = 40; // Keys pro `in.(…)`-Abfrage, hält die URL kurz
export const PAGE_SIZE = 500; // Supabase liefert standardmäßig max. 1000 Zeilen pro Antwort → seitenweise laden
const MAX_PAGES = 400;
const REV = encodeURIComponent('value->>_rev');
const MIGRIERT = encodeURIComponent('value->>_migriert');

export class SupabaseError extends Error {
  constructor(msg, { status = null, code = null } = {}) { super(msg); this.name = 'SupabaseError'; this.status = status; this.code = code; }
}

/** Versionskonflikt: PATCH traf 0 Zeilen (_rev inzwischen weiter) oder POST fand den Key schon vor (409). Nichts wurde überschrieben. */
export class KonfliktError extends SupabaseError {
  constructor(key, msg) { super(msg, { code: 'konflikt' }); this.name = 'KonfliktError'; this.key = key; }
}

function darfSchreiben(k, { upsert = false } = {}) {
  if (!WRITABLE.has(k)) throw new SupabaseError(`Besitzer-Regel: Der Dienst darf ${k} nicht schreiben.`);
  if (upsert && !UPSERT_KEYS.has(k)) throw new SupabaseError(`Besitzer-Regel: ${k} nur mit Versionsprüfung schreiben (patchIfRev/insertNew), nie per Upsert.`);
}
const revFilter = rev => (Number.isInteger(rev) ? `${REV}=eq.${rev}` : `${REV}=is.null`);

function assertSafeTarget(url, env = process.env) {
  // Schutz in Tests: niemals gegen eine echte Supabase laufen.
  if (env.APP_SYNC_TEST === '1') {
    const host = new URL(url).hostname;
    if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host)) {
      throw new SupabaseError('Testmodus: Zugriff auf eine echte Supabase ist gesperrt.');
    }
  }
}

export function createClient({ url, key, timeoutMs = 15_000, signal = null, fetchImpl = globalThis.fetch, pageSize = PAGE_SIZE }) {
  assertSafeTarget(url);
  const base = `${url}/rest/v1/${TABLE}`;
  const headers = { apikey: key, authorization: `Bearer ${key}` };

  async function request(method, query, { body, prefer } = {}) {
    // Eigener Controller pro Anfrage: Zeitlimit + Abbruch beim Stoppen des Dienstes.
    const ctl = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; ctl.abort(); }, timeoutMs);
    const onAbort = () => ctl.abort();
    if (signal) { if (signal.aborted) ctl.abort(); else signal.addEventListener('abort', onAbort, { once: true }); }
    let res, text;
    try {
      res = await fetchImpl(`${base}${query}`, {
        method,
        headers: { ...headers, ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(prefer ? { prefer } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: ctl.signal,
      });
      text = await res.text();
    } catch (e) {
      const why = timedOut ? `Zeitüberschreitung nach ${timeoutMs < 1000 ? `${timeoutMs} ms` : `${Math.round(timeoutMs / 1000)} s`}`
        : ctl.signal.aborted ? 'abgebrochen'
        : (e?.cause?.code || e?.code || 'Netzwerkfehler');
      throw new SupabaseError(`Supabase nicht erreichbar (${why}) bei ${method} ${TABLE}`, { code: e?.cause?.code || e?.name });
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    }
    if (!res.ok) {
      let hint = '';
      if (res.status === 401 || res.status === 403) hint = ' – Key ungültig?';
      throw new SupabaseError(`HTTP ${res.status} bei ${method} ${TABLE}${hint}`, { status: res.status });
    }
    if (!text) return null;
    try { return JSON.parse(text); } catch { throw new SupabaseError(`Ungültige Antwort (kein JSON) bei ${method} ${TABLE}`); }
  }

  /**
   * Seitenweise laden: `order=key.asc&limit=N&offset=M`, bis eine Seite kürzer als N ist.
   * Ohne Paging schneidet Supabase bei max_rows (1000) still ab. Doppelte Keys (Einfügen zwischen zwei Seiten) werden entfernt.
   */
  async function paged(select) {
    const out = [];
    const seen = new Set();
    let prevFirst;
    for (let page = 0; ; page++) {
      if (page >= MAX_PAGES) throw new SupabaseError(`Zu viele Seiten (> ${MAX_PAGES}) bei GET ${TABLE}`);
      const offset = page * pageSize;
      const rows = await request('GET', `?select=${select}&order=key.asc&limit=${pageSize}&offset=${offset}`);
      if (!Array.isArray(rows)) throw new SupabaseError(`Unerwartete Antwort bei GET ${TABLE}`);
      if (page > 0 && rows.length && rows[0]?.key === prevFirst) {
        throw new SupabaseError(`Paging fehlerhaft: Seite ${page + 1} wiederholt Seite ${page} (offset ignoriert?) bei GET ${TABLE}`);
      }
      prevFirst = rows[0]?.key;
      for (const r of rows) {
        if (!r || typeof r.key !== 'string' || seen.has(r.key)) continue;
        seen.add(r.key); out.push(r);
      }
      if (rows.length < pageSize) return out;
    }
  }

  return {
    /** Komplette Liste `[{key, updated_at}]` – winzig, für den 60-s-Abgleich. */
    listKeys: () => paged('key,updated_at'),
    /** Alle Zeilen mit Wert (Vollabgleich). */
    fetchAll: () => paged('key,value,updated_at'),
    /** Nur bestimmte Keys nachladen (`key=in.(…)`). */
    async fetchKeys(keys) {
      const out = [];
      for (let i = 0; i < keys.length; i += CHUNK) {
        const list = keys.slice(i, i + CHUNK).map(k => `"${String(k).replace(/"/g, '')}"`).join(',');
        const rows = await request('GET', `?select=key,value,updated_at&key=in.(${encodeURIComponent(list)})`);
        if (!Array.isArray(rows)) throw new SupabaseError('Unerwartete Antwort bei GET app_state');
        out.push(...rows);
      }
      return out;
    },
    async getKey(k) {
      const rows = await request('GET', `?select=key,value,updated_at&key=eq.${encodeURIComponent(k)}`);
      return Array.isArray(rows) && rows[0] ? rows[0] : null;
    },
    /** Mehrere Keys auf einmal (`key=in.(…)`). Rückgabe: Map key → Zeile; fehlende Keys fehlen in der Map. */
    async getMany(keys) {
      const rows = await this.fetchKeys(keys);
      return new Map(rows.filter(r => r && typeof r.key === 'string').map(r => [r.key, r]));
    },
    /** Upsert einer Zeile. Nur für Keys, die allein dem Dienst gehören (sync_heartbeat, sync_notice). */
    async upsert(k, value, updatedAt = new Date().toISOString()) {
      darfSchreiben(k, { upsert: true });
      await request('POST', '', { body: { key: k, value, updated_at: updatedAt }, prefer: 'resolution=merge-duplicates,return=minimal' });
    },
    /**
     * Schreiben mit Versionsprüfung: nur, wenn `value->>_rev` in Supabase noch `rev` ist (rev null = Zeile ohne _rev).
     * 0 Zeilen getroffen → KonfliktError (jemand war schneller, nichts überschrieben). Rückgabe: die neue Zeile.
     */
    async patchIfRev(k, value, rev, updatedAt = new Date().toISOString()) {
      darfSchreiben(k);
      const rows = await request('PATCH', `?key=eq.${encodeURIComponent(k)}&${revFilter(rev)}`,
        { body: { value, updated_at: updatedAt }, prefer: 'return=representation' });
      if (!Array.isArray(rows) || rows.length === 0) throw new KonfliktError(k, `Konflikt: ${k} hat nicht mehr rev ${rev ?? '–'} (inzwischen geändert)`);
      return rows[0];
    },
    /** Neuen Key anlegen, nie überschreiben: existiert er schon (HTTP 409) → KonfliktError. */
    async insertNew(k, value, updatedAt = new Date().toISOString()) {
      darfSchreiben(k);
      try {
        await request('POST', '', { body: { key: k, value, updated_at: updatedAt }, prefer: 'return=minimal' });
      } catch (e) {
        if (e instanceof SupabaseError && e.status === 409) throw new KonfliktError(k, `Konflikt: ${k} existiert schon in Supabase`);
        throw e;
      }
    },
    /**
     * Nur für den Rollback der Migration: löscht einen cfg_*-Key, und nur, wenn er (noch) `_migriert` trägt
     * und – falls angegeben – noch `rev` hat. Rückgabe: Anzahl gelöschter Zeilen (0 = inzwischen geändert).
     */
    async deleteKey(k, { rev, nurMigriert = true } = {}) {
      darfSchreiben(k);
      if (!k.startsWith('cfg_')) throw new SupabaseError(`Besitzer-Regel: ${k} darf der Dienst nicht löschen (nur cfg_* beim Rollback).`);
      const q = [`key=eq.${encodeURIComponent(k)}`];
      if (nurMigriert) q.push(`${MIGRIERT}=not.is.null`);
      if (rev !== undefined) q.push(revFilter(rev));
      const rows = await request('DELETE', `?${q.join('&')}`, { prefer: 'return=representation' });
      return Array.isArray(rows) ? rows.length : 0;
    },
  };
}
