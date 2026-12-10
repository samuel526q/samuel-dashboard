// Konfiguration: Pfade, Intervalle, Zugangsdaten.
// Zugangsdaten werden NIE ausgegeben, geloggt oder in Dateien geschrieben. Fehlermeldungen nennen nur Namen und Orte.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DIENST = 'app-sync v1';
export const DEFAULT_PORT = 48791;
export const MIRROR_SUBDIR = path.join('02 Projects', 'Fitness & Workout', 'App-Daten');
export const CONTENT_SUBDIR = path.join('Code', 'app-inhalte');
export const VBS_NAME = 'Samuel App-Sync.vbs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const SYNC_DIR = path.resolve(here, '..');          // …/samuel-dashboard/sync
export const REPO_DIR = path.resolve(SYNC_DIR, '..');      // …/samuel-dashboard
export const CLI_PATH = path.join(SYNC_DIR, 'app-sync.mjs');

export class ConfigError extends Error {
  constructor(msg) { super(msg); this.name = 'ConfigError'; }
}

const num = (v, d) => { const n = Number(v); return v != null && v !== '' && Number.isFinite(n) && n > 0 ? n : d; };

/**
 * Baut die Konfiguration aus Optionen (CLI/Tests) und Umgebungsvariablen.
 * Reihenfolge Workspace: --workspace → APP_SYNC_WORKSPACE → zwei Ebenen über dem Repo.
 */
export function loadConfig(opts = {}, env = process.env) {
  const workspace = path.resolve(opts.workspace || env.APP_SYNC_WORKSPACE || path.resolve(REPO_DIR, '..', '..'));
  const stateDir = path.resolve(opts.stateDir || env.APP_SYNC_STATE_DIR || path.join(SYNC_DIR, '.state'));
  return {
    workspace,
    mirrorDir: path.join(workspace, MIRROR_SUBDIR),
    // Inhalte (I2): lokal, nicht im Repo. Override für Tests: --content-dir / APP_SYNC_CONTENT_DIR
    contentDir: path.resolve(opts.contentDir || env.APP_SYNC_CONTENT_DIR || path.join(workspace, CONTENT_SUBDIR)),
    contentDebounceMs: num(opts.contentDebounceMs ?? env.APP_SYNC_CONTENT_DEBOUNCE_MS, 2000),
    noticeKeepMs: num(opts.noticeKeepMs ?? env.APP_SYNC_NOTICE_KEEP_MS, 24 * 3600_000), // Konflikt-Hinweise so lange sichtbar
    stateDir,
    statusFile: path.resolve(opts.statusFile || env.APP_SYNC_STATUS_FILE || path.join(SYNC_DIR, 'sync-status.md')),
    port: num(opts.port ?? env.APP_SYNC_PORT, DEFAULT_PORT),
    startupDir: opts.startupDir || env.APP_SYNC_STARTUP_DIR || path.join(env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'),
      'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup'),
    pollMs: num(opts.pollMs ?? env.APP_SYNC_POLL_MS, 60_000),
    heartbeatMs: num(opts.heartbeatMs ?? env.APP_SYNC_HEARTBEAT_MS, 5 * 60_000),
    fullMs: num(opts.fullMs ?? env.APP_SYNC_FULL_MS, 60 * 60_000),          // Sicherheitsnetz: Vollabgleich stündlich
    jsonRefreshMs: num(opts.jsonRefreshMs ?? env.APP_SYNC_JSON_REFRESH_MS, 30 * 60_000), // Lebenszeichen in app-daten.json
    timeoutMs: num(opts.timeoutMs ?? env.APP_SYNC_TIMEOUT_MS, 15_000),
    pageSize: num(opts.pageSize ?? env.APP_SYNC_PAGE_SIZE, 500),
    acceptShrink: opts.acceptShrink === true,
    confirm: opts.confirm === true, // rollback: wirklich löschen
    force: opts.force === true,     // rollback: auch seit der Migration geänderte Inhalte
    heartbeat: opts.heartbeat !== false,
    workspaceExplicit: !!(opts.workspace || env.APP_SYNC_WORKSPACE),
  };
}

/** Markierungen eines echten Workspace. Sonst könnten private Spiegel-Daten z. B. in einem Worktree landen. */
export const WORKSPACE_MARKER = [['CLAUDE.md', 'file'], [path.join('02 Projects', 'Fitness & Workout'), 'dir']];

export function assertWorkspace(cfg) {
  const ist = (p, typ) => {
    try { const st = fs.statSync(path.join(cfg.workspace, p)); return typ === 'dir' ? st.isDirectory() : st.isFile(); } catch { return false; }
  };
  if (!ist('', 'dir')) {
    throw new ConfigError(`Workspace nicht gefunden: ${cfg.workspace}\nMit --workspace <pfad> oder APP_SYNC_WORKSPACE angeben.`);
  }
  const fehlt = WORKSPACE_MARKER.filter(([p, typ]) => !ist(p, typ)).map(([p]) => p);
  if (fehlt.length) {
    throw new ConfigError(`Kein gültiger Workspace: ${cfg.workspace} (es fehlt: ${fehlt.join(', ')}).\n` +
      'Mit --workspace <pfad> oder APP_SYNC_WORKSPACE den richtigen Ordner angeben.');
  }
}

/** Liest `NAME=wert`-Zeilen. Kommentare, `export `, Anführungszeichen, CRLF und BOM werden toleriert. */
export function parseEnvFile(text) {
  const out = {};
  for (let line of String(text).replace(/^﻿/, '').split(/\r?\n/)) {
    line = line.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"') && v.length >= 2) || (v.startsWith("'") && v.endsWith("'") && v.length >= 2)) v = v.slice(1, -1);
    else v = v.replace(/\s+#.*$/, '');
    out[m[1]] = v.trim();
  }
  return out;
}

/**
 * Supabase-Zugang: erst Umgebungsvariablen, sonst `<workspace>/.secrets/keys.env`.
 * Wirft ConfigError mit klarer Meldung (ohne Werte), wenn etwas fehlt.
 */
export function loadSecrets(cfg, env = process.env) {
  let url = (env.SUPABASE_URL || '').trim();
  let key = (env.SUPABASE_ANON_KEY || '').trim();
  const file = path.join(cfg.workspace, '.secrets', 'keys.env');
  if (!url || !key) {
    let parsed = {};
    try { parsed = parseEnvFile(fs.readFileSync(file, 'utf8')); } catch { /* fehlt → unten Meldung */ }
    url = url || parsed.SUPABASE_URL || '';
    key = key || parsed.SUPABASE_ANON_KEY || '';
  }
  const missing = [!url && 'SUPABASE_URL', !key && 'SUPABASE_ANON_KEY'].filter(Boolean);
  if (missing.length) {
    throw new ConfigError(`Supabase-Zugang fehlt: ${missing.join(' und ')}.\n` +
      `Erwartet als Umgebungsvariable oder als Zeile NAME=wert in ${file}.`);
  }
  if (!/^https?:\/\/[^\s/]+/i.test(url)) throw new ConfigError('SUPABASE_URL ist keine gültige http(s)-Adresse.');
  return { url: url.replace(/\/+$/, ''), key };
}
