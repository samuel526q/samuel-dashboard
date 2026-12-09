// CLI-Befehle. Jeder Befehl: (cfg, io) → Exit-Code. I2 ergänzt hier pull / push / validate / diff.
import path from 'node:path';
import { loadSecrets, assertWorkspace, ConfigError, DIENST } from './config.mjs';
import { readJson } from './fsutil.mjs';
import { fmtZeit, fmtAlter } from './day.mjs';
import { createClient } from './supabase.mjs';

const t = (iso, now) => (iso ? `${fmtZeit(new Date(iso))} (${fmtAlter(iso, now)})` : '–');

export async function cmdStatus(cfg, io) {
  const now = new Date();
  const { isInstalled } = await import('./autostart.mjs');
  const st = (await readJson(path.join(cfg.stateDir, 'status.json'))) || {};
  const json = await readJson(path.join(cfg.mirrorDir, 'app-daten.json'));
  const L = [`${DIENST} · Workspace: ${cfg.workspace}`];
  L.push(`Dienst: ${st.watch ? `Dauerbetrieb (PID ${st.watch.pid}, seit ${fmtZeit(new Date(st.watch.seit))})` : 'kein Dauerbetrieb eingetragen'}`);
  L.push(`Letzter Abgleich: ${t(st.letzterAbgleich, now)}${st.keys != null ? ` · ${st.keys} Keys` : ''}`);
  L.push(`Letzter Spiegel geschrieben: ${t(st.letzterSpiegel, now)} · ${cfg.mirrorDir}`);
  L.push(`Spiegel-Datenstand: ${json?.standLokal || 'kein Spiegel'}`);
  L.push(`Heartbeat (zuletzt gesendet): ${t(st.letzterHeartbeat, now)}`);
  try {
    const sec = loadSecrets(cfg);
    const row = await createClient({ ...sec, timeoutMs: Math.min(cfg.timeoutMs, 5000) }).getKey('sync_heartbeat');
    L.push(`Heartbeat in Supabase: ${row?.value?.at ? t(row.value.at, now) : 'noch keiner'}`);
  } catch (e) {
    L.push(`Heartbeat in Supabase: nicht abrufbar (${e instanceof ConfigError ? 'Zugang fehlt' : e.message})`);
  }
  const akt = Object.entries(st.aktuell || {});
  L.push(`Aktuelle Fehler: ${akt.length ? akt.map(([k, f]) => `${k}: ${f.msg} (${f.anzahl}×, seit ${fmtZeit(new Date(f.seit))})`).join(' · ') : 'keine'}`);
  const last = (st.fehler || []).slice(-5);
  if (last.length) for (const f of last) L.push(`  - ${fmtZeit(new Date(f.at))} ${f.kanal}: ${f.msg}`);
  L.push(`Autostart: ${isInstalled(cfg) ? `eingerichtet (${cfg.startupDir})` : 'nicht eingerichtet'}`);
  L.push(`Protokoll: ${cfg.statusFile}`);
  io.out(L.join('\n'));
  return 0;
}

export async function cmdMirror(cfg, io) {
  const { runMirror } = await import('./engine.mjs');
  const r = await runMirror(cfg);
  if (!r.ok) { io.err(`Spiegel fehlgeschlagen: ${r.error}\nDetails: ${cfg.statusFile}`); return 1; }
  io.out(`Spiegel ok: ${r.keys} Keys gelesen · neu geschrieben: ${r.geschrieben.length ? r.geschrieben.join(', ') : 'nichts (unverändert)'}`);
  io.out(`Ordner: ${cfg.mirrorDir}`);
  if (!cfg.heartbeat) io.out('Heartbeat: übersprungen (--no-heartbeat), nichts nach Supabase geschrieben.');
  else if (r.heartbeat) io.out('Heartbeat: gesendet (sync_heartbeat).');
  else io.err(`Heartbeat fehlgeschlagen: ${r.heartbeatError}`);
  return 0;
}

export async function cmdWatch(cfg, io) {
  const { startWatch } = await import('./engine.mjs');
  const ctl = await startWatch(cfg);
  if (ctl.alreadyRunning) { io.out(`App-Sync läuft schon (Port ${cfg.port} belegt). Nichts zu tun.`); return 0; }
  io.out(`App-Sync läuft (PID ${process.pid}, Port ${cfg.port}). Spiegel: ${cfg.mirrorDir}\nBeenden mit Strg+C. Protokoll: ${cfg.statusFile}`);
  await new Promise(resolve => {
    const fin = () => { ctl.stop().then(resolve, resolve); };
    for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP']) { try { process.once(sig, fin); } catch { /* Signal gibt es hier nicht */ } }
    // Unerwartete Fehler sollen den Dauerbetrieb nicht beenden: ins Protokoll, weiterlaufen.
    process.on('unhandledRejection', e => { ctl.status.error('intern', String(e?.message || e)); });
    process.on('uncaughtException', e => { ctl.status.error('intern', String(e?.message || e)); });
  });
  return 0;
}

export async function cmdInstall(cfg, io) {
  const { install } = await import('./autostart.mjs');
  const r = install(cfg);
  if (!r.ok) { io.err(`Autostart-Datei konnte nicht geprüft werden: ${r.file}`); return 1; }
  io.out(`Autostart eingerichtet: ${r.file}`);
  if (r.container.length) {
    io.out(`Achtung: Eine Kopie liegt im App-Container:\n  ${r.container.join('\n  ')}\n` +
      'Wurde dieser Befehl aus der Claude-App gestartet, sieht Windows die Datei evtl. nicht.\n' +
      'Dann bitte im normalen Terminal (PowerShell) erneut ausführen: node sync/app-sync.mjs install');
  }
  io.out('Prüfen (normales Terminal): explorer shell:startup · Starten ohne Neuanmeldung: Datei doppelklicken.');
  return 0;
}

export async function cmdUninstall(cfg, io) {
  const { uninstall } = await import('./autostart.mjs');
  const r = uninstall(cfg);
  io.out(r.existed ? `Autostart entfernt: ${r.file}` : `Kein Autostart eingerichtet (${r.file}).`);
  if (r.container.length) io.out(`Hinweis: Kopie im App-Container noch vorhanden:\n  ${r.container.join('\n  ')}`);
  return r.weg ? 0 : 1;
}

export async function cmdBrief(cfg, io) {
  const { buildBrief } = await import('./brief.mjs');
  io.out(buildBrief(cfg).join('\n'));
  return 0;
}

export const COMMANDS = {
  status: { run: cmdStatus, needsWorkspace: false },
  mirror: { run: cmdMirror, needsWorkspace: true },
  watch: { run: cmdWatch, needsWorkspace: false }, // prüft startWatch selbst und protokolliert Startfehler
  brief: { run: cmdBrief, needsWorkspace: false },
  install: { run: cmdInstall, needsWorkspace: true },
  uninstall: { run: cmdUninstall, needsWorkspace: false },
};

export { assertWorkspace, ConfigError };
