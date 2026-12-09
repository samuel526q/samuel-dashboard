// Windows-Autostart: legt `Samuel App-Sync.vbs` in den Autostart-Ordner, das Node unsichtbar mit `watch` startet.
// Die Datei wird als UTF-16 mit BOM geschrieben (Windows Script Host liest das sicher, auch bei Umlauten im Pfad).
import fs from 'node:fs';
import path from 'node:path';
import { VBS_NAME, CLI_PATH, REPO_DIR } from './config.mjs';

const vbsStr = s => `"${String(s).replace(/"/g, '""')}"`;

export function vbsContent({ nodePath = process.execPath, cliPath = CLI_PATH, repoDir = REPO_DIR, workspace = null } = {}) {
  // Kommandozeile: "node.exe" "…\app-sync.mjs" watch [--workspace "…"]
  const cmd = `"${nodePath}" "${cliPath}" watch${workspace ? ` --workspace "${workspace}"` : ''}`;
  return [
    "' Samuel App-Sync: startet den Sync-Dienst unsichtbar beim Anmelden.",
    "' Automatisch erzeugt von: node sync/app-sync.mjs install · Entfernen: node sync/app-sync.mjs uninstall",
    'Set sh = CreateObject("WScript.Shell")',
    `sh.CurrentDirectory = ${vbsStr(repoDir)}`,
    `sh.Run ${vbsStr(cmd)}, 0, False`,
    '',
  ].join('\r\n');
}

export function readVbs(file) {
  const buf = fs.readFileSync(file);
  return buf[0] === 0xff && buf[1] === 0xfe ? buf.subarray(2).toString('utf16le') : buf.toString('utf8');
}

/**
 * Sucht eine Kopie im MSIX-Container (`%LOCALAPPDATA%\Packages\*\LocalCache\Roaming\…`).
 * Läuft der Aufruf aus einer paketierten App (z. B. Claude Desktop), landet der Schreibzugriff dort statt im echten Ordner.
 */
export function findContainerCopies(startupDir, env = process.env) {
  const appdata = env.APPDATA, local = env.LOCALAPPDATA;
  if (!appdata || !local) return [];
  const rel = path.relative(appdata, startupDir);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return [];
  const pk = path.join(local, 'Packages');
  let dirs = [];
  try { dirs = fs.readdirSync(pk); } catch { return []; }
  const out = [];
  for (const d of dirs) {
    const cand = path.join(pk, d, 'LocalCache', 'Roaming', rel, VBS_NAME);
    try { if (fs.statSync(cand).isFile()) out.push(cand); } catch { /* nicht da */ }
  }
  return out;
}

export function install(cfg, { nodePath = process.execPath, env = process.env } = {}) {
  const file = path.join(cfg.startupDir, VBS_NAME);
  const content = vbsContent({ nodePath, workspace: cfg.workspaceExplicit ? cfg.workspace : null });
  fs.mkdirSync(cfg.startupDir, { recursive: true });
  fs.writeFileSync(file, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(content, 'utf16le')]));
  const da = fs.existsSync(file) && readVbs(file) === content;
  const container = findContainerCopies(cfg.startupDir, env);
  return { file, ok: da, container, content };
}

export function uninstall(cfg, { env = process.env } = {}) {
  const file = path.join(cfg.startupDir, VBS_NAME);
  const existed = fs.existsSync(file);
  fs.rmSync(file, { force: true });
  return { file, existed, weg: !fs.existsSync(file), container: findContainerCopies(cfg.startupDir, env) };
}

export function isInstalled(cfg) {
  return fs.existsSync(path.join(cfg.startupDir, VBS_NAME));
}
