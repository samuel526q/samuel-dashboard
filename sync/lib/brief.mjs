// Kurzinfo für den Claude-SessionStart-Hook: max. 5 Zeilen, nur lokale Dateien, kein Netz, nie ein Fehlercode.
import path from 'node:path';
import { readJsonSync } from './fsutil.mjs';
import { logicalDay, fmtTag, fmtAlter, daysBetween, isTag } from './day.mjs';
import { LABELS } from '../../js/core/validate.js';

const LIVE_MS = 10 * 60_000;   // Abgleich jünger als 10 Min + Prozess lebt → „läuft“
const STALE_MS = 48 * 3600_000;
const ART = { ungueltig: 'ungültig', konflikt: 'Konflikt', fehler: 'Fehler' };
const istInhalt = kanal => kanal === 'inhalte' || kanal.startsWith('inhalt:');

/** Eine Zeile zu Inhaltsproblemen (ungültige Dateien, Konflikte, Abgleich-Fehler) oder null. */
export function inhaltZeile(st) {
  const h = Array.isArray(st?.inhalte?.hinweise) ? st.inhalte.hinweise.filter(e => e && e.name) : [];
  const lauf = st?.aktuell?.inhalte?.msg;
  if (!h.length && !lauf) return null;
  const teile = h.map(e => `${LABELS[e.name] || e.name} ${ART[e.art] || e.art}`);
  if (lauf) teile.push(String(lauf).slice(0, 80));
  const n = h.length + (lauf ? 1 : 0);
  return `Inhalte: ${n} Problem${n === 1 ? '' : 'e'} – ${teile.join(' · ')} (Details: node sync/app-sync.mjs diff)`;
}

function pidLebt(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

export function buildBrief(cfg, now = new Date()) {
  const json = readJsonSync(path.join(cfg.mirrorDir, 'app-daten.json'));
  const st = readJsonSync(path.join(cfg.stateDir, 'status.json'));
  const today = logicalDay(now);
  const lines = [];

  // 1 · Sync-Status
  const letzter = st?.letzterAbgleich || json?.sync?.geprueft || null;
  const alterMs = letzter ? now.getTime() - Date.parse(letzter) : Infinity;
  const laeuft = !!(st?.watch?.pid && pidLebt(st.watch.pid) && alterMs < LIVE_MS);
  // Inhaltsprobleme stehen in einer eigenen Zeile (unten), nicht hier.
  const fehler = st?.aktuell && typeof st.aktuell === 'object' ? Object.entries(st.aktuell).filter(([k]) => !istInhalt(k)).map(([, f]) => f) : [];
  if (!json && !st) {
    lines.push('App-Sync: noch kein Spiegel. Einmal ausführen: node sync/app-sync.mjs mirror');
  } else {
    let s = `App-Sync: ${laeuft ? 'läuft' : 'Dienst aus'} · letzter Abgleich ${letzter ? fmtAlter(letzter, now) : 'nie'}`;
    if (fehler.length) s += ` · Fehler: ${String(fehler[fehler.length - 1].msg).slice(0, 80)}`;
    if (alterMs > STALE_MS) s += ' · Achtung: Spiegel älter als 48 h';
    lines.push(s);
  }
  const inh = inhaltZeile(st);
  if (inh) lines.push(inh);
  if (!json) return fertig(lines);

  // 2 · Letztes Workout
  const w = Array.isArray(json.letzteWorkouts) ? json.letzteWorkouts[0] : null;
  const nw = json.training?.naechstesWann ? ` (${String(json.training.naechstesWann).replace(/`/g, '')})` : '';
  const naechstes = json.training?.naechstes ? ` · nächstes laut App: ${json.training.naechstes}${nw}` : '';
  if (w && isTag(w.tag)) {
    const d = daysBetween(w.tag, today);
    lines.push(`Letztes Workout: ${w.split} am ${fmtTag(w.tag)} (${d === 0 ? 'heute' : d === 1 ? 'gestern' : `vor ${d} Tagen`}) · ${w.uebungen?.length ?? 0} Übungen, ${w.saetze ?? 0} Sätze${naechstes}`);
  } else {
    lines.push(`Letztes Workout: keins mit Sätzen im Spiegel${naechstes}`);
  }

  // 3 · Routine heute
  const r = json.routineHeute;
  if (r && r.tag === today) {
    const parts = [];
    if (r.morgenroutine) parts.push(`Morgen ${r.morgenroutine.erledigt}/${r.morgenroutine.von}`);
    if (r.mobility) parts.push(`Mobility ${r.mobility.erledigt}/${r.mobility.von}`);
    if (Array.isArray(r.top3) && r.top3.length) parts.push(`Top 3 ${r.top3.filter(x => x.done).length}/${r.top3.length} erledigt`);
    if (json.reha?.tage?.[today]) parts.push(`Reha ${json.reha.tage[today].erledigt} Übungen${json.reha.tage[today].knieCheck ? ' + Knie-Check' : ''}`);
    lines.push(`Routine heute (${fmtTag(today, { jahr: false })}): ${parts.length ? parts.join(' · ') : 'noch nichts eingetragen'}`);
  } else {
    lines.push(`Routine heute: keine Daten im Spiegel (Spiegel-Stand ${json.standLokal || 'unbekannt'})`);
  }
  lines.push(`Details: 02 Projects/Fitness & Workout/App-Daten/`);
  return fertig(lines);
}

/** Jede Zeile einzeilig (Zeilenumbrüche in Fehlern/Daten), höchstens 5 Zeilen. */
const fertig = lines => lines.map(l => String(l ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 5);
