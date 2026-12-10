// App-Inhalte (cfg_*) laden, prüfen und offline vorhalten. Die App schreibt cfg_* nie (Besitzer: Sync-Dienst).
// Regel (Leitplanke 5): ungültig oder fehlend → letzter gültiger Stand aus dem Cache + sichtbarer Hinweis, nie Code-Defaults.
import { NAMES, LABELS, cfgKey, validate, describe, istNeueresSchema } from './validate.js';

export { NAMES, LABELS, describe };
export const CACHE_PREFIX = 'cfg_cache_';
export const SYNC_KEYS = ['sync_heartbeat', 'sync_notice'];
export const KEYS = [...NAMES.map(cfgKey), ...SYNC_KEYS];
export const HEARTBEAT_WARN_H = 48;

/** Ein Request für alle Inhalte + Sync-Infos. Wirft bei Netz-/HTTP-Fehlern. Ergebnis: { key: value }. */
export async function fetchContentRows({ url, key }, { timeoutMs = 10_000, fetchImpl = fetch } = {}) {
  const ctl = new AbortController();
  const to = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetchImpl(`${url}/rest/v1/app_state?key=in.(${KEYS.join(',')})&select=key,value`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` }, signal: ctl.signal,
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const d = await r.json();
    if (!Array.isArray(d)) throw new Error('Antwort unlesbar');
    return Object.fromEntries(d.filter(x => x && typeof x.key === 'string').map(x => [x.key, x.value]));
  } catch (e) {
    throw new Error(e && e.name === 'AbortError' ? 'Zeitüberschreitung' : ((e && e.message) || 'offline'));
  } finally { clearTimeout(to); }
}

function readCache(storage, name) {
  try { const raw = storage.getItem(CACHE_PREFIX + name); return raw ? JSON.parse(raw) : undefined; } catch { return undefined; }
}

/**
 * Entscheidet je Inhalt, welcher Stand gilt. rows = Ergebnis von fetchContentRows oder null (Laden fehlgeschlagen).
 * Reihenfolge NAMES: Verweisziele (Übungen, Supplements, Workouts) stehen fest, bevor ihre Nutzer geprüft werden.
 * Rückgabe: { content: {name: daten|null}, status: {name: {quelle, grund, fehler, rev, by, at, text}}, heartbeat, notice, loaded, loadError }
 */
export function resolveContent(rows, { storage = localStorage, loadError = null } = {}) {
  const content = {}, status = {};
  for (const n of NAMES) {
    const remote = rows ? rows[cfgKey(n)] : undefined;
    const cached = readCache(storage, n);
    let used = null, quelle = 'fehlt', grund = null, fehler = [];
    if (remote !== undefined) {
      fehler = validate(n, remote, content);
      if (!fehler.length) { used = remote; quelle = 'server'; storage.setItem(CACHE_PREFIX + n, JSON.stringify(remote)); }
      else grund = istNeueresSchema(fehler) ? 'update' : 'ungueltig'; // neueres Schema → App ist zu alt
    } else grund = rows ? 'fehlt' : 'offline';
    if (!used && cached !== undefined && !validate(n, cached, content).length) { used = cached; quelle = 'cache'; }
    content[n] = used;
    status[n] = {
      quelle, grund, fehler: fehler.slice(0, 3),
      rev: used ? used._rev ?? null : null, by: used ? used._updated_by ?? null : null, at: used ? used._updated_at ?? null : null,
      text: used ? describe(n, used) : '',
    };
  }
  const notice = rows && rows.sync_notice && Array.isArray(rows.sync_notice.eintraege) ? rows.sync_notice : null;
  return { content, status, heartbeat: rows ? rows.sync_heartbeat || null : null, notice, loaded: !!rows, loadError };
}

/** Alles in einem Schritt: laden (falls verbunden) und auflösen. Fehler beim Laden → Cache + loadError. */
export async function loadContent(cfg, opts = {}) {
  if (!cfg || !cfg.url || !cfg.key) return resolveContent(null, { ...opts, loadError: 'nicht verbunden' });
  try { return resolveContent(await fetchContentRows(cfg, opts), opts); }
  catch (e) { return resolveContent(null, { ...opts, loadError: e.message }); }
}

/** Probleme, die die App sichtbar melden muss (Startseite + Settings). Ein Satz je Problem. */
export function problems(res) {
  const out = [];
  for (const n of NAMES) {
    const s = res.status[n];
    if (s.quelle === 'server') continue;
    if (s.grund === 'offline') { if (s.quelle === 'fehlt') out.push(`${LABELS[n]}: nicht geladen (${res.loadError || 'offline'}), kein gespeicherter Stand`); continue; }
    if (s.grund === 'update') out.push(`${LABELS[n]}: neuere Version vom Laptop – App-Update nötig (Einstellungen → neu laden)${s.quelle === 'cache' ? ', bis dahin letzter Stand' : ''}`);
    else if (s.grund === 'ungueltig') out.push(`${LABELS[n]}: ungültig in Supabase – ${s.quelle === 'cache' ? 'letzter gültiger Stand aktiv' : 'kein gültiger Stand vorhanden'}`);
    else if (s.grund === 'fehlt') out.push(`${LABELS[n]}: fehlt in Supabase${s.quelle === 'cache' ? ' – letzter gespeicherter Stand aktiv' : ''}`);
  }
  for (const e of (res.notice && res.notice.eintraege) || []) out.push(`Laptop: ${LABELS[e.name] || e.name || 'Inhalt'} – ${e.text || e.art}`);
  return out;
}

/** „vor 5 Min“, „vor 3 Std“, „vor 2 Tagen“. */
export function ago(iso, now = Date.now()) {
  const t = Date.parse(iso || '');
  if (!Number.isFinite(t)) return 'nie';
  const m = Math.max(0, Math.round((now - t) / 60_000));
  if (m < 1) return 'gerade eben';
  if (m < 60) return `vor ${m} Min`;
  const h = Math.round(m / 60);
  if (h < 48) return `vor ${h} Std`;
  return `vor ${Math.round(h / 24)} Tagen`;
}

/** Laptop-Sync-Zeile: { text, warn }. Warnung ab 48 h oder wenn es noch nie einen Heartbeat gab. */
export function heartbeatInfo(hb, now = Date.now()) {
  if (!hb || !hb.at) return { text: 'Laptop-Sync: noch kein Lebenszeichen', warn: true };
  const t = Date.parse(hb.at);
  const warn = !Number.isFinite(t) || now - t > HEARTBEAT_WARN_H * 3_600_000;
  // nur bestehende Fehler zählen (hb.aktuell); hb.fehler ist der Verlauf inkl. längst behobener
  const fehler = Array.isArray(hb.aktuell) && hb.aktuell.length ? ` · ${hb.aktuell.length} Fehler` : '';
  return { text: `Laptop-Sync: zuletzt ${ago(hb.at, now)}${fehler}`, warn };
}
