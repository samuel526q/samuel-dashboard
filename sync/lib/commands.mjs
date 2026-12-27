// CLI-Befehle. Jeder Befehl: (cfg, io) → Exit-Code. I2: validate / push / pull / diff / rollback + Abschnitt „Inhalte“ in status.
import path from 'node:path';
import { loadSecrets, assertWorkspace, ConfigError, DIENST } from './config.mjs';
import { readJson } from './fsutil.mjs';
import { fmtZeit, fmtAlter } from './day.mjs';
import { createClient } from './supabase.mjs';
import { NAMES, LABELS } from '../../js/core/validate.js';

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
  try {
    const { lokalerStand } = await import('./content.mjs');
    const s = await lokalerStand(cfg);
    const nie = !s.ordner && NAMES.every(n => s.namen[n].rev == null);
    L.push(`Inhalte: ${cfg.contentDir}${nie ? ' (Ordner fehlt, noch nie abgeglichen)' : s.ordner ? '' : ' (Ordner fehlt)'}`);
    if (!nie) for (const n of NAMES) L.push(`  ${LABELS[n]}: rev ${s.namen[n].rev ?? '–'} · ${s.namen[n].zustand}`);
    L.push(`  Letzter Inhalts-Abgleich: ${t(s.letzterLauf, now)} · Hinweise: ${s.hinweise.length ? s.hinweise.map(h => `${LABELS[h.name] || h.name} ${h.art}`).join(' · ') : 'keine'}`);
  } catch (e) {
    L.push(`Inhalte: nicht lesbar (${e.message})`);
  }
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

// ── Inhalte (I2) ─────────────────────────────────────────────────
const rv = v => (v == null ? '–' : v);
const fehlerZeilen = (f, max = 10) => [...f.slice(0, max).map(x => `      - ${x}`), ...(f.length > max ? [`      … (+${f.length - max} weitere)`] : [])];

export async function cmdValidate(cfg, io) {
  const { pruefeDateien } = await import('./content.mjs');
  const p = await pruefeDateien(cfg);
  if (!p.ordner) { io.err(`Inhalts-Ordner nicht gefunden: ${cfg.contentDir}`); return 1; }
  const L = [`Inhalte prüfen · ${cfg.contentDir}`];
  for (const n of NAMES) {
    const x = p.namen[n];
    const kopf = `  ${LABELS[n]} (${n}.json): `;
    if (x.stand === 'fehlt') L.push(`${kopf}fehlt`);
    else if (x.stand === 'ok') L.push(`${kopf}ok – ${x.beschreibung}`);
    else L.push(`${kopf}UNGÜLTIG – ${x.fehler.length} Fehler`, ...fehlerZeilen(x.fehler, 30));
  }
  const da = NAMES.filter(n => p.namen[n].stand !== 'fehlt').length;
  L.push(p.ungueltig.length ? `Ergebnis: ${p.ungueltig.length} von ${da} Dateien ungültig – diese werden nicht hochgeladen.`
    : `Ergebnis: alles gültig (${da} Dateien${da < NAMES.length ? `, ${NAMES.length - da} fehlen` : ''}).`);
  io.out(L.join('\n'));
  return p.ungueltig.length ? 1 : 0;
}

function ergebnisText(x) {
  switch (x.ergebnis) {
    case 'nichts': return 'fehlt (weder Datei noch Supabase)';
    case 'synchron': return `synchron (rev ${rv(x.rev)})`;
    case 'angelegt': return 'neu in Supabase angelegt (rev 1)';
    case 'hochgeladen': return `hochgeladen (rev ${rv(x.revAlt)} → ${x.rev}), Vorversion: ${x.sicherung}`;
    case 'geholt': return `Datei aus Supabase angelegt (rev ${rv(x.rev)})`;
    case 'aktualisiert': return `Supabase war neuer → Datei aktualisiert (rev ${rv(x.rev)}), alte Datei: ${x.sicherung}`;
    case 'konflikt': return `KONFLIKT: Datei und Supabase geändert → Supabase gilt (rev ${rv(x.rev)}), Dateiversion: ${x.sicherung}`;
    case 'lokal': return 'Datei lokal geändert – nicht überschrieben (hochladen mit: push)';
    case 'ungueltig': return `UNGÜLTIG – nicht hochgeladen, Supabase bleibt (rev ${rv(x.rev)})`;
    case 'fehler': return `FEHLER: ${x.text}`;
    default: return x.ergebnis;
  }
}

async function runContentSync(cfg, io, mode) {
  const { syncContent } = await import('./content.mjs');
  const r = await syncContent(cfg, { mode });
  const L = [`Inhalte ${mode === 'pull' ? 'holen (Supabase → Dateien)' : 'abgleichen (push)'} · ${cfg.contentDir}`];
  for (const n of NAMES) {
    const x = r.namen[n];
    if (!x) continue;
    L.push(`  ${LABELS[n]}: ${ergebnisText(x)}`);
    if (x.ergebnis === 'ungueltig') L.push(...fehlerZeilen(x.fehler));
  }
  if (r.error) {
    io.out(L.join('\n'));
    io.err(`Fehler: ${r.error}\nNichts verloren: Was nicht geklappt hat, versucht der nächste Lauf erneut. Details: ${cfg.statusFile}`);
    return 1;
  }
  L.push(`Schreibzugriffe: ${r.schreibzugriffe.supabase} in Supabase, ${r.schreibzugriffe.dateien} Datei${r.schreibzugriffe.dateien === 1 ? '' : 'en'}${r.noticeGeschrieben ? ' (inkl. sync_notice für die App)' : ''}`);
  L.push(`Hinweise für die App: ${r.hinweise.length ? r.hinweise.map(h => h.text).join(' | ') : 'keine'}`);
  io.out(L.join('\n'));
  return r.ok ? 0 : 1;
}

export const cmdPush = (cfg, io) => runContentSync(cfg, io, 'push');
export const cmdPull = (cfg, io) => runContentSync(cfg, io, 'pull');

export async function cmdDiff(cfg, io) {
  const { diffContent } = await import('./content.mjs');
  const liste = await diffContent(cfg);
  const L = [`Inhalte: Datei ↔ Supabase · ${cfg.contentDir}`];
  for (const x of liste) {
    L.push(`  ${LABELS[x.name]}: ${x.stand} – ${x.text}`);
    if (x.fehler) L.push(...fehlerZeilen(x.fehler));
  }
  const offen = liste.filter(x => x.stand !== 'synchron' && x.stand !== 'fehlt').length;
  L.push(offen ? `${offen} Inhalt${offen === 1 ? '' : 'e'} nicht synchron. Abgleichen: node sync/app-sync.mjs push` : 'Alles synchron.');
  io.out(L.join('\n'));
  return liste.some(x => x.stand === 'ungültig' || x.stand === 'Fehler') ? 1 : 0;
}

export async function cmdRollback(cfg, io) {
  const { rollbackContent } = await import('./content.mjs');
  const r = await rollbackContent(cfg, { confirm: cfg.confirm, force: cfg.force });
  const L = [`Rollback der Migration (nur cfg_* mit _migriert)${r.vorschau ? ' – VORSCHAU, es wird nichts gelöscht' : ''}`];
  let fehler = 0;
  for (const x of r.liste) {
    const kopf = `  ${LABELS[x.name]} (${x.key}): `;
    if (x.aktion === 'fehlt') L.push(`${kopf}nicht in Supabase`);
    else if (x.aktion === 'bleibt') L.push(`${kopf}bleibt – nicht aus der Migration (kein _migriert)`);
    else if (x.ergebnis === 'geloescht') L.push(`${kopf}gelöscht (rev ${rv(x.rev)}, Sicherung: ${x.sicherung})`);
    else if (x.ergebnis === 'unveraendert') { fehler++; L.push(`${kopf}NICHT gelöscht – hat sich gerade geändert (Sicherung: ${x.sicherung})`); }
    else if (x.aktion === 'force') L.push(`${kopf}bleibt – seit der Migration geändert (rev ${rv(x.rev)}); löschen nur mit --force`);
    else L.push(`${kopf}wird gelöscht (rev 1, _migriert ${x.migriert})`);
  }
  if (r.vorschau) L.push('Zum Löschen: node sync/app-sync.mjs rollback --confirm (seit der Migration geänderte zusätzlich mit --force)');
  else {
    L.push(`Hinweis: Solange die Dateien in ${cfg.contentDir} liegen, legt der Dienst (watch/push) die Inhalte wieder an.`);
    L.push('Für einen echten Rückbau: Dienst stoppen und die Dateien vorher wegräumen.');
  }
  io.out(L.join('\n'));
  return fehler ? 1 : 0;
}

export const COMMANDS = {
  status: { run: cmdStatus, needsWorkspace: false },
  mirror: { run: cmdMirror, needsWorkspace: true },
  watch: { run: cmdWatch, needsWorkspace: false }, // prüft startWatch selbst und protokolliert Startfehler
  brief: { run: cmdBrief, needsWorkspace: false },
  install: { run: cmdInstall, needsWorkspace: true },
  uninstall: { run: cmdUninstall, needsWorkspace: false },
  validate: { run: cmdValidate, needsWorkspace: false }, // nur Dateien, kein Netz
  push: { run: cmdPush, needsWorkspace: true },
  pull: { run: cmdPull, needsWorkspace: true },
  diff: { run: cmdDiff, needsWorkspace: false },        // liest nur
  rollback: { run: cmdRollback, needsWorkspace: true },
  todos: { run: (...a) => cmdTodos(...a), needsWorkspace: true }, // v4.1: To-Do-Liste ↔ App
  kanaele: { run: (...a) => cmdKanaele(...a), needsWorkspace: true }, // Kanäle und Posting-Plan ↔ App
};

export { assertWorkspace, ConfigError };

/**
 * v4.1 · `todos`: einmal Haken aus der App holen, in die To-Do-Liste übertragen, todos.json erzeugen und hochladen.
 * Läuft auch im SessionStart-Hook („beim nächsten Claude-Kontakt“), wenn der Dienst nicht dauerhaft läuft.
 */
export async function cmdTodos(cfg, io) {
  assertWorkspace(cfg);
  const { todoLauf, HAKEN_KEY } = await import('./todos.mjs');
  const { logicalDay } = await import('./day.mjs');
  const { syncContent } = await import('./content.mjs');
  const { Status } = await import('./status.mjs');
  const client = createClient({ ...loadSecrets(cfg), timeoutMs: Math.min(cfg.timeoutMs, 8000) });
  const row = await client.getKey(HAKEN_KEY);
  const r = await todoLauf(cfg, row?.value, { tag: logicalDay(new Date()) });
  if (r.fehler) { io.err(r.fehler); return 1; }
  if (r.keineListe) { io.err('To-Do-Liste nicht gefunden ([C] To-Do Liste.md im Workspace)'); return 1; }
  if (r.spaeter) { io.out('To-Dos: Liste wird gerade bearbeitet – später erneut.'); return 0; }
  const status = await Status.load(cfg);
  const c = await syncContent(cfg, { client, status, mode: 'push' });
  await status.save(new Date()).catch(() => {});
  const rev = c?.namen?.todos?.rev;
  io.out(`To-Dos: ${r.uebertragen.length} Haken übertragen${r.fehlt.length ? ` (${r.fehlt.length} schon erledigt)` : ''} · ${r.offen} offen · App-Stand ${rev != null ? 'rev ' + rev : 'unverändert'}`);
  return 0;
}

/** `kanaele`: einmal „ist oben“ aus der App holen, kanaele.json prüfen, für die App erzeugen und hochladen. */
export async function cmdKanaele(cfg, io) {
  assertWorkspace(cfg);
  const { kanalLauf, KANAL_HAKEN_KEY } = await import('./kanaele.mjs');
  const { syncContent } = await import('./content.mjs');
  const { Status } = await import('./status.mjs');
  const client = createClient({ ...loadSecrets(cfg), timeoutMs: Math.min(cfg.timeoutMs, 8000) });
  const row = await client.getKey(KANAL_HAKEN_KEY);
  const r = await kanalLauf(cfg, row?.value);
  if (r.fehler) { io.err(r.fehler); return 1; }
  if (r.keineDatei) { io.err('Nicht gefunden: Code/kanal-werkzeug/kanaele.json'); return 1; }
  if (r.spaeter) { io.out('Kanäle: Datei wird gerade bearbeitet – später erneut.'); return 0; }
  const status = await Status.load(cfg);
  const c = await syncContent(cfg, { client, status, mode: 'push' });
  await status.save(new Date()).catch(() => {});
  const e = c?.namen?.kanaele;
  io.out(`Kanäle: ${r.kanaele} Kanäle, ${r.beitraege} Uploads${r.uebernommen.length ? ` · aus der App übernommen: ${r.uebernommen.join(', ')}` : ''} · App-Stand ${e?.rev != null ? `rev ${e.rev} (${e.ergebnis})` : 'unverändert'}`);
  return 0;
}
