// Spiegel: baut aus den App-Daten die lesbaren Dateien und schreibt sie atomar, nur bei echter Änderung.
// Neue Datentypen (I3: log_<tag>, I4: wkt_<tag>) = neuer/erweiterter Formatierer in FORMATTERS, sonst nichts.
import path from 'node:path';
import * as workout from './format/workout.mjs';
import * as routine from './format/routine.mjs';
import * as reha from './format/reha.mjs';
import { logicalDay, fmtStand } from './day.mjs';
import { writeAtomic, readText, readJson } from './fsutil.mjs';
import { DIENST } from './config.mjs';

export const FORMATTERS = [workout, routine, reha];
export const JSON_FILE = 'app-daten.json';
export const MD_FILES = FORMATTERS.map(f => f.FILE);
const HEADER_RE = /^> Stand: [^\n]*\n\n?/;

export function standZeile(now) {
  return `> Stand: ${fmtStand(now)} · automatisch vom Sync-Dienst, nicht bearbeiten\n\n`;
}

/** Reine Funktion: Daten (key → value) → Dateiinhalte (ohne Stand-Zeile) + JSON. */
export function buildMirror(data, { now = new Date() } = {}) {
  const today = logicalDay(now);
  const files = [];
  const json = { version: 1, quelle: DIENST, heute: today };
  for (const f of FORMATTERS) {
    const out = f.build(data, { today, now });
    files.push({ name: out.file, body: out.md });
    Object.assign(json, out.json);
  }
  return { today, files, json };
}

const META = ['stand', 'standLokal', 'sync'];
const ohneMeta = o => { const c = { ...(o || {}) }; for (const k of META) delete c[k]; return JSON.stringify(c); };

/**
 * Schreibt den Spiegel. .md nur, wenn sich der Inhalt außer der Stand-Zeile geändert hat.
 * app-daten.json bei Inhaltsänderung oder wenn das Lebenszeichen `sync.geprueft` älter als jsonRefreshMs ist.
 * Rückgabe: Liste der neu geschriebenen Dateien.
 */
export async function writeMirror(dir, built, { now = new Date(), heartbeat = null, jsonRefreshMs = 30 * 60_000 } = {}) {
  const geschrieben = [];
  for (const f of built.files) {
    const file = path.join(dir, f.name);
    const old = await readText(file);
    const m = old != null ? old.match(HEADER_RE) : null;
    if (m && old.slice(m[0].length) === f.body) continue;
    await writeAtomic(file, standZeile(now) + f.body);
    geschrieben.push(f.name);
  }

  const jfile = path.join(dir, JSON_FILE);
  const old = await readJson(jfile);
  const same = old && ohneMeta(old) === ohneMeta(built.json);
  const alt = old?.sync?.geprueft ? now.getTime() - Date.parse(old.sync.geprueft) : Infinity;
  if (!same || !(alt < jsonRefreshMs)) {
    const stand = same && old.stand ? old.stand : now.toISOString();
    const out = {
      ...built.json,
      stand, standLokal: fmtStand(new Date(stand)),
      sync: { dienst: DIENST, geprueft: now.toISOString(), heartbeat },
    };
    await writeAtomic(jfile, JSON.stringify(out, null, 2) + '\n');
    if (!same) geschrieben.push(JSON_FILE);
  }
  return { geschrieben };
}
