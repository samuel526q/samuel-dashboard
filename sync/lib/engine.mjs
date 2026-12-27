// Abgleich-Kern: Vollabgleich, 60-s-Abgleich über die Key-Liste, Spiegel schreiben, Heartbeat.
// Verlässt sich NICHT auf das Format von updated_at oder Uhrzeitvergleiche zwischen Geräten:
// Ein Key gilt als geändert, wenn sein updated_at anders ist als zuletzt gesehen.
// Sicherheitsnetz: stündlicher Vollabgleich (falls ein Schreiber updated_at nicht mitschickt).
import path from 'node:path';
import { createClient, SupabaseError } from './supabase.mjs';
import { buildMirror, writeMirror } from './mirror.mjs';
import { writeAtomic, readJson } from './fsutil.mjs';
import { Status } from './status.mjs';
import { acquireLock, probeBanner } from './lock.mjs';
import { loadSecrets, assertWorkspace, DIENST } from './config.mjs';
import { createContentRunner } from './content.mjs';
import { todoLauf, HAKEN_KEY } from './todos.mjs';
import { kanalLauf, KANAL_HAKEN_KEY } from './kanaele.mjs';
import { logicalDay } from './day.mjs';

export const OWN_KEYS = new Set(['sync_heartbeat', 'sync_notice']); // schreibt der Dienst selbst → kein Grund zum Nachladen
const istCfg = k => typeof k === 'string' && k.startsWith('cfg_');
export const MIN_ANTEIL = 0.5; // weniger als 50 % der zuletzt gesehenen Keys → Antwort gilt als unvollständig

/**
 * Plausibilität einer Antwort (B1): 0 Zeilen oder ein Einbruch unter 50 % der zuletzt gesehenen Anzahl
 * deuten auf RLS/Policy-Fehler oder abgeschnittene Antworten hin, nicht auf echte Daten. Dann nichts überschreiben.
 */
export function pruefeAnzahl(n, zuletzt, { acceptShrink = false } = {}) {
  if (n === 0) {
    throw new SupabaseError(`Antwort unplausibel: 0 Keys${zuletzt ? ` (zuletzt ${zuletzt})` : ''} – RLS/Policy geändert? Spiegel nicht überschrieben.`);
  }
  if (!acceptShrink && zuletzt && n < zuletzt * MIN_ANTEIL) {
    throw new SupabaseError(`Antwort unplausibel: ${n} statt zuletzt ${zuletzt} Keys (unter 50 %). Spiegel nicht überschrieben. ` +
      'Falls gewollt (alte Keys gelöscht): node sync/app-sync.mjs mirror --accept-shrink');
  }
}

export class SyncEngine {
  constructor(cfg, secrets, { signal = null, now = () => new Date() } = {}) {
    this.cfg = cfg;
    this.now = now;
    this.client = createClient({ ...secrets, timeoutMs: cfg.timeoutMs, signal, pageSize: cfg.pageSize });
    this.data = {};
    this.seen = {};
    this.seenFile = path.join(cfg.stateDir, 'seen.json');
    this.prevSeen = null;
    this.seenDirty = false;
    this.zuletzt = null; // letzte plausible Key-Anzahl (in seen.json gemerkt)
  }

  async loadSeen() {
    const s = await readJson(this.seenFile);
    this.prevSeen = s && s.keys && typeof s.keys === 'object' ? s.keys : null;
    const n = Number(s?.anzahl ?? (this.prevSeen ? Object.keys(this.prevSeen).length : NaN));
    this.zuletzt = Number.isFinite(n) && n > 0 ? n : null;
  }

  /** Plausibilität prüfen; bei Einbruch nachsehen, ob `mirror --accept-shrink` den kleineren Stand inzwischen bestätigt hat. */
  async pruefe(n, { acceptShrink = false } = {}) {
    try { pruefeAnzahl(n, this.zuletzt, { acceptShrink }); } catch (e) {
      const s = await readJson(this.seenFile);
      const disk = Number(s?.anzahl);
      if (n > 0 && Number.isFinite(disk) && disk > 0 && disk !== this.zuletzt) { pruefeAnzahl(n, disk); this.zuletzt = disk; return; }
      throw e;
    }
  }

  async saveSeen() {
    if (!this.seenDirty) return;
    this.seenDirty = false;
    await writeAtomic(this.seenFile, JSON.stringify({ stand: this.now().toISOString(), anzahl: this.zuletzt, keys: this.seen }, null, 2) + '\n');
  }

  /** Alle Zeilen laden. Gibt zurück, welche Keys sich seit dem letzten gespeicherten Stand geändert haben (Nachholen). */
  async fullSync({ acceptShrink = false } = {}) {
    const rows = await this.client.fetchAll();
    const data = {}, seen = {};
    for (const r of rows) {
      if (!r || typeof r.key !== 'string' || OWN_KEYS.has(r.key)) continue;
      data[r.key] = r.value;
      seen[r.key] = r.updated_at ?? null;
    }
    await this.pruefe(Object.keys(seen).length, { acceptShrink });
    const prev = this.prevSeen || this.seen;
    const nachgeholt = Object.keys(seen).filter(k => prev[k] !== seen[k]);
    const entfernt = Object.keys(prev).filter(k => !(k in seen));
    this.data = data; this.seen = seen; this.prevSeen = null; this.seenDirty = true;
    this.zuletzt = Object.keys(seen).length;
    return { keys: Object.keys(seen).length, nachgeholt, entfernt };
  }

  /** Kleiner Abgleich: Key-Liste holen, nur Geändertes nachladen. */
  async poll() {
    const list = await this.client.listKeys();
    const current = new Map();
    for (const r of list) if (r && typeof r.key === 'string' && !OWN_KEYS.has(r.key)) current.set(r.key, r.updated_at ?? null);
    if (this.zuletzt == null && Object.keys(this.seen).length) this.zuletzt = Object.keys(this.seen).length;
    await this.pruefe(current.size);
    const changed = [...current].filter(([k, u]) => !(k in this.seen) || this.seen[k] !== u).map(([k]) => k);
    const removed = Object.keys(this.seen).filter(k => !current.has(k));
    if (changed.length) {
      const rows = await this.client.fetchKeys(changed);
      const got = new Set();
      for (const r of rows) { this.data[r.key] = r.value; this.seen[r.key] = r.updated_at ?? null; got.add(r.key); }
      for (const k of changed) if (!got.has(k)) { delete this.data[k]; delete this.seen[k]; } // zwischendurch gelöscht
    }
    for (const k of removed) { delete this.data[k]; delete this.seen[k]; }
    if (changed.length || removed.length) this.seenDirty = true;
    if (this.zuletzt !== Object.keys(this.seen).length) { this.zuletzt = Object.keys(this.seen).length; this.seenDirty = true; }
    return { keys: Object.keys(this.seen).length, changed, removed };
  }

  async render(status) {
    const now = this.now();
    const built = buildMirror(this.data, { now });
    return writeMirror(this.cfg.mirrorDir, built, { now, heartbeat: status?.data.letzterHeartbeat ?? null, jsonRefreshMs: this.cfg.jsonRefreshMs });
  }

  async heartbeat(status) {
    const now = this.now();
    const value = {
      at: now.toISOString(),
      dienst: DIENST,
      letzterAbgleich: status.data.letzterAbgleich,
      fehler: status.letzteFehler(5),     // Verlauf (auch behobene)
      aktuell: status.aktuelleFehler(),    // nur bestehende Fehler → zählt die App
    };
    await this.client.upsert('sync_heartbeat', value, value.at);
    status.data.letzterHeartbeat = value.at;
    return value;
  }
}

const kurz = list => (list.length > 6 ? `${list.slice(0, 6).join(', ')} … (+${list.length - 6})` : list.join(', '));

/** Einmal spiegeln (CLI `mirror`). Wirft ConfigError bei fehlenden Zugangsdaten. */
export async function runMirror(cfg, { now = () => new Date() } = {}) {
  assertWorkspace(cfg);
  const secrets = loadSecrets(cfg);
  const status = await Status.load(cfg);
  const engine = new SyncEngine(cfg, secrets, { now });
  await engine.loadSeen();
  let result;
  try {
    const r = await engine.fullSync({ acceptShrink: !!cfg.acceptShrink });
    const w = await engine.render(status);
    const t = now();
    status.data.letzterAbgleich = status.data.letzterVollabgleich = t.toISOString();
    status.data.keys = r.keys;
    if (w.geschrieben.length) status.data.letzterSpiegel = t.toISOString();
    status.ok('abgleich', t);
    status.log(`Spiegel (einmalig): ${r.keys} Keys, ${r.nachgeholt.length} neu/geändert seit letztem Lauf, geschrieben: ${w.geschrieben.length ? kurz(w.geschrieben) : 'nichts (unverändert)'}`, t);
    await engine.saveSeen();
    result = { ok: true, keys: r.keys, nachgeholt: r.nachgeholt, geschrieben: w.geschrieben };
  } catch (e) {
    status.error('abgleich', e.message, now());
    await status.save(now()).catch(() => {});
    return { ok: false, error: e.message };
  }
  if (cfg.heartbeat) {
    try { await engine.heartbeat(status); status.ok('heartbeat', now()); result.heartbeat = true; } catch (e) { status.error('heartbeat', e.message, now()); result.heartbeat = false; result.heartbeatError = e.message; }
  }
  await status.save(now());
  return result;
}

/**
 * Dauerbetrieb. Gibt `{ alreadyRunning: true }` zurück, wenn der Port belegt ist,
 * sonst einen Controller `{ ready, stop, status, engine }`. `ready` erfüllt sich nach dem ersten Durchlauf.
 */
export async function startWatch(cfg, { now = () => new Date(), onTick = null } = {}) {
  // Startfehler landen in status.json + sync-status.md (Kanal „start“): Im Autostart gibt es keine Konsole.
  const status = await Status.load(cfg);
  let lock = null, secrets;
  try {
    assertWorkspace(cfg);
    lock = await acquireLock(cfg.port);
    if (!lock) {
      const banner = await probeBanner(cfg.port);
      if (banner && banner.startsWith('app-sync')) return { alreadyRunning: true };
      const e = new Error(`Port ${cfg.port} ist von einem anderen Programm belegt (keine app-sync-Antwort). Anderen Port über APP_SYNC_PORT setzen.`);
      e.name = 'StartError';
      throw e;
    }
    secrets = loadSecrets(cfg);
  } catch (e) {
    if (lock) await lock.release().catch(() => {});
    status.error('start', e.message, now());
    await status.save(now()).catch(() => {});
    throw e;
  }
  status.ok('start', now());

  const ac = new AbortController();
  const engine = new SyncEngine(cfg, secrets, { signal: ac.signal, now });
  await engine.loadSeen();
  status.data.watch = { pid: process.pid, seit: now().toISOString(), port: cfg.port };
  status.log(`Start (watch, PID ${process.pid}, Abgleich alle ${Math.round(cfg.pollMs / 1000)} s${cfg.heartbeat ? '' : ', ohne Heartbeat'})`);
  // Inhalte (I2): eigener Abgleich mit Ordner-Beobachtung. Fehler dort bleiben im Kanal „inhalte“ und stören den Spiegel nicht.
  const inhalt = createContentRunner(cfg, { client: engine.client, status, now, signal: ac.signal });

  let stopped = false;
  let erstAbgleich = true;
  let lastFull = 0, lastHb = 0;

  async function tick() {
    const t = now();
    let abgleichOk = false, cfgGeaendert = false;
    try {
      if (erstAbgleich || t.getTime() - lastFull >= cfg.fullMs) {
        const r = await engine.fullSync();
        cfgGeaendert = true; // Start (Nachholen) und stündlich: Inhalte immer mit abgleichen
        lastFull = t.getTime();
        status.data.letzterVollabgleich = t.toISOString();
        if (erstAbgleich) status.log(`Vollabgleich: ${r.keys} Keys, nachgeholt: ${r.nachgeholt.length ? kurz(r.nachgeholt) : 'nichts'}${r.entfernt.length ? `, entfernt: ${kurz(r.entfernt)}` : ''}`, t);
        else if (r.nachgeholt.length || r.entfernt.length) status.log(`Vollabgleich (stündlich): geändert ${kurz(r.nachgeholt)}`, t);
        erstAbgleich = false;
        status.data.keys = r.keys;
      } else {
        const r = await engine.poll();
        cfgGeaendert = r.changed.some(istCfg) || r.removed.some(istCfg);
        status.data.keys = r.keys;
        if (r.changed.length || r.removed.length) status.log(`Änderungen: ${r.changed.length ? kurz(r.changed) : ''}${r.removed.length ? ` entfernt: ${kurz(r.removed)}` : ''}`.trim(), t);
      }
      const w = await engine.render(status);
      if (w.geschrieben.length) { status.data.letzterSpiegel = t.toISOString(); status.log(`Spiegel geschrieben: ${kurz(w.geschrieben)}`, t); }
      status.data.letzterAbgleich = t.toISOString();
      status.ok('abgleich', t);
      await engine.saveSeen();
      abgleichOk = true;
    } catch (e) {
      if (ac.signal.aborted) return;
      status.error('abgleich', e.message, t);
    }
    // v4.1 To-Dos: Haken der App in die Liste übertragen, todos.json aus der Liste erzeugen (Push macht der Inhalts-Abgleich)
    if (abgleichOk && cfg.todos !== false) {
      try {
        const r = await todoLauf(cfg, engine.data[HAKEN_KEY], { tag: logicalDay(t) });
        if (r.fehler) status.error('todos', r.fehler, t);
        else if (r.keineListe) { /* Workspace ohne To-Do-Liste: nichts zu tun */ }
        else {
          status.ok('todos', t);
          if (r.uebertragen.length) status.log(`To-Dos: ${r.uebertragen.length} Haken aus der App in die Liste übertragen`, t);
          if (r.inhaltGeaendert) { status.log(`To-Dos: todos.json neu (${r.offen} offen)`, t); cfgGeaendert = true; }
        }
      } catch (e) { status.error('todos', `To-Do-Abgleich: ${e.message}`, t); }
    }
    // Kanäle: „ist oben“ aus der App übernehmen, app-inhalte/kanaele.json aus der Quelle erzeugen
    if (abgleichOk && cfg.todos !== false) {
      try {
        const r = await kanalLauf(cfg, engine.data[KANAL_HAKEN_KEY]);
        if (r.fehler) status.error('kanaele', r.fehler, t);
        else if (!r.keineDatei) {
          status.ok('kanaele', t);
          if (r.uebernommen.length) status.log(`Kanäle: aus der App übernommen: ${kurz(r.uebernommen)}`, t);
          if (r.inhaltGeaendert) { status.log('Kanäle: kanaele.json neu', t); cfgGeaendert = true; }
        }
      } catch (e) { status.error('kanaele', `Kanal-Abgleich: ${e.message}`, t); }
    }
    // Inhalte nur nach plausiblem Abgleich (B1: leere Antwort ≠ „alles gelöscht“). lauf() wirft nie.
    if (abgleichOk && (cfgGeaendert || inhalt.offen)) await inhalt.lauf(cfgGeaendert ? 'Supabase' : 'Wiederholung');
    if (ac.signal.aborted) return;
    inhalt.beobachte();
    if (abgleichOk && cfg.heartbeat && t.getTime() - lastHb >= cfg.heartbeatMs) {
      try { await engine.heartbeat(status); lastHb = t.getTime(); status.ok('heartbeat', t); } catch (e) { if (!ac.signal.aborted) status.error('heartbeat', e.message, t); }
    }
    try { await status.save(now()); } catch { /* Status-Datei gesperrt → nächster Lauf */ }
    if (onTick) onTick({ ok: abgleichOk, status: status.data });
  }

  let wake = null;
  const sleep = ms => new Promise(r => { const tm = setTimeout(r, ms); wake = () => { clearTimeout(tm); r(); }; });
  let readyResolve;
  const ready = new Promise(r => { readyResolve = r; });
  const loop = (async () => {
    await tick().catch(() => {});
    readyResolve();
    while (!stopped) {
      await sleep(cfg.pollMs);
      if (stopped) break;
      await tick().catch(() => {});
    }
  })();

  let stopping = null;
  function stop() {
    if (stopping) return stopping;
    stopped = true; ac.abort(); if (wake) wake();
    const inhaltStopp = inhalt.stop();
    stopping = (async () => {
      await loop;
      await inhaltStopp;
      status.data.watch = null;
      status.log('Stopp (watch)');
      await status.save(now()).catch(() => {});
      await lock.release();
    })();
    return stopping;
  }
  return { ready, stop, status, engine, inhalt, port: cfg.port };
}
