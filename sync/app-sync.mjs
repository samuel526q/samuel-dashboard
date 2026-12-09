#!/usr/bin/env node
// App-Sync v1: spiegelt die App-Daten (Supabase app_state) als lesbare Dateien in den Workspace.
// Nur Node-Standardbibliothek. Schreibt in Supabase ausschließlich `sync_heartbeat`.
//
//   node sync/app-sync.mjs status      Heartbeat-Alter, letzter Spiegel, Fehler
//   node sync/app-sync.mjs mirror      einmal spiegeln
//   node sync/app-sync.mjs watch       Dauerbetrieb (Abgleich alle 60 s, Heartbeat alle 5 Min)
//   node sync/app-sync.mjs brief       max. 5 Zeilen für den Claude-SessionStart-Hook (nur lokal, nie Fehlercode)
//   node sync/app-sync.mjs install     Windows-Autostart einrichten · uninstall: entfernen
// Optionen: --no-heartbeat · --workspace <pfad>
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const HELP = `App-Sync v1 – spiegelt App-Daten aus Supabase in den Workspace

Befehle:
  status      Zustand: Heartbeat-Alter, letzter Spiegel, Fehler
  mirror      einmal spiegeln
  watch       Dauerbetrieb (nur eine Instanz: Port 48791 oder APP_SYNC_PORT)
  brief       Kurzinfo (max. 5 Zeilen) für den Claude-SessionStart-Hook
  install     Windows-Autostart einrichten
  uninstall   Windows-Autostart entfernen

Optionen:
  --no-heartbeat       nichts nach Supabase schreiben (auch kein sync_heartbeat)
  --workspace <pfad>   Workspace-Ordner (sonst APP_SYNC_WORKSPACE oder zwei Ebenen über dem Repo)
  --accept-shrink      nur mirror: deutlich weniger Keys als zuletzt einmalig als gewollt übernehmen

Zugang: SUPABASE_URL / SUPABASE_ANON_KEY aus der Umgebung oder <workspace>/.secrets/keys.env`;

export function parseArgs(argv) {
  const opts = {};
  let cmd = null;
  const fehler = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--no-heartbeat') opts.heartbeat = false;
    else if (a === '--accept-shrink') opts.acceptShrink = true;
    else if (a === '--workspace') { if (argv[i + 1] == null) fehler.push('--workspace braucht einen Pfad'); else opts.workspace = argv[++i]; }
    else if (a.startsWith('--workspace=')) opts.workspace = a.slice('--workspace='.length);
    else if (a === '-h' || a === '--help') cmd = cmd || 'help';
    else if (a.startsWith('-')) fehler.push(`Unbekannte Option: ${a}`);
    else if (!cmd) cmd = a;
    else fehler.push(`Unerwartetes Argument: ${a}`);
  }
  return { cmd: cmd || 'help', opts, fehler };
}

function defaultIo() {
  return { out: s => process.stdout.write(s + '\n'), err: s => process.stderr.write(s + '\n') };
}

export const GUARD_ZEILE = 'App-Sync: Kurzinfo hat zu lange gedauert (Details: node sync/app-sync.mjs status).';

/**
 * Notbremse für `brief`: Nach `ms` eine kurze Zeile ausgeben und mit Exit 0 beenden.
 * Steht hier (ohne Imports), damit sie auch greift, wenn ein Modul hängt. Rückgabe: Abschalter.
 */
export function briefGuard(ms, out, exit = code => process.exit(code)) {
  const t = setTimeout(() => { try { out(GUARD_ZEILE); } finally { exit(0); } }, ms);
  t.unref?.();
  return () => clearTimeout(t);
}

/** `brief` darf nie scheitern und muss schnell sein: eigener, abgeschotteter Pfad. */
async function runBrief(opts, io) {
  const aus = briefGuard(900, io.out);
  try {
    const { loadConfig } = await import('./lib/config.mjs');
    const { cmdBrief } = await import('./lib/commands.mjs');
    await cmdBrief(loadConfig(opts), io);
  } catch {
    io.out('App-Sync: Kurzinfo gerade nicht verfügbar (node sync/app-sync.mjs status).');
  } finally {
    aus();
  }
  return 0;
}

export async function main(argv = process.argv.slice(2), io = defaultIo()) {
  const { cmd, opts, fehler } = parseArgs(argv);
  if (cmd === 'brief') return runBrief(opts, io);
  if (cmd === 'help') { io.out(HELP); return fehler.length ? 1 : 0; }
  if (fehler.length) { io.err(`${fehler.join('\n')}\n\n${HELP}`); return 1; }
  try {
    const { loadConfig } = await import('./lib/config.mjs');
    const { COMMANDS, assertWorkspace } = await import('./lib/commands.mjs');
    const c = COMMANDS[cmd];
    if (!c) { io.err(`Unbekannter Befehl: ${cmd}\n\n${HELP}`); return 1; }
    const cfg = loadConfig(opts);
    if (c.needsWorkspace) assertWorkspace(cfg);
    return await c.run(cfg, io);
  } catch (e) {
    // Klare Meldung, kein Stacktrace. Fehlermeldungen enthalten nie Zugangsdaten.
    io.err(`Fehler: ${e?.message || e}`);
    return e?.name === 'ConfigError' ? 2 : 1;
  }
}

const isMain = !!process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (isMain) {
  main().then(code => { process.exitCode = code; }, () => { process.exitCode = 1; });
}
