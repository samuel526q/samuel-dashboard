// Dateihilfen: atomar schreiben (Temp-Datei im selben Ordner + Umbenennen), JSON sicher lesen.
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const RETRY_CODES = new Set(['EPERM', 'EBUSY', 'EACCES']);
const sleep = ms => new Promise(r => setTimeout(r, ms));

/**
 * Schreibt `content` atomar nach `file`. Die Temp-Datei beginnt mit einem Punkt (Obsidian ignoriert sie)
 * und wird bei jedem Fehler wieder entfernt, damit nie `.tmp`-Reste liegen bleiben.
 * Unter Windows kann das Umbenennen kurz scheitern, wenn ein anderes Programm die Zieldatei offen hat → kurze Wiederholungen.
 */
export async function writeAtomic(file, content) {
  const dir = path.dirname(file);
  // Nur den letzten Ordner anlegen (z. B. App-Daten), nie ganze Pfade: Ein falscher Workspace soll scheitern statt Ordner zu erzeugen.
  await fs.mkdir(dir).catch(e => { if (e.code !== 'EEXIST') throw e; });
  const tmp = path.join(dir, `.${path.basename(file)}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`);
  try {
    await fs.writeFile(tmp, content);
    for (let i = 0; ; i++) {
      try { await fs.rename(tmp, file); return; } catch (e) {
        if (!RETRY_CODES.has(e.code) || i >= 5) throw e;
        await sleep(50 * (i + 1));
      }
    }
  } catch (e) {
    await fs.rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
}

export async function readText(file) {
  try { return await fs.readFile(file, 'utf8'); } catch { return null; }
}

export function readJsonSync(file) {
  try { return JSON.parse(fsSync.readFileSync(file, 'utf8')); } catch { return null; }
}

export async function readJson(file) {
  const t = await readText(file);
  if (t == null) return null;
  try { return JSON.parse(t); } catch { return null; }
}
