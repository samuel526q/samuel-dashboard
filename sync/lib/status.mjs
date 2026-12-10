// Status des Dienstes: maschinenlesbar in <stateDir>/status.json, lesbar in sync/sync-status.md (rotiert, nicht im Git).
// Fehler werden pro Kanal (abgleich, heartbeat) zusammengefasst: Derselbe Fehler im Minutentakt ergibt EINE Zeile, nicht hunderte.
import path from 'node:path';
import { writeAtomic, readJson, readText } from './fsutil.mjs';
import { fmtZeit, fmtAlter } from './day.mjs';
import { DIENST } from './config.mjs';

const MAX_PROTOKOLL = 180;
/** Fehlertexte immer einzeilig (Protokoll, brief, Heartbeat). */
export const einzeilig = m => String(m ?? '').replace(/\s+/g, ' ').trim();
const MAX_FEHLER = 20;

export class Status {
  constructor(cfg, data = {}, protokoll = []) {
    this.cfg = cfg;
    this.file = path.join(cfg.stateDir, 'status.json');
    this.d = {
      version: 1, dienst: DIENST, watch: null,
      letzterAbgleich: null, letzterVollabgleich: null, keys: null,
      letzterSpiegel: null, spiegelOrdner: cfg.mirrorDir,
      letzterHeartbeat: null, fehler: [], aktuell: {},
      ...data,
    };
    this.d.spiegelOrdner = cfg.mirrorDir;
    if (!this.d.aktuell || typeof this.d.aktuell !== 'object') this.d.aktuell = {};
    if (!Array.isArray(this.d.fehler)) this.d.fehler = [];
    this.protokoll = protokoll;
  }

  static async load(cfg) {
    const data = (await readJson(path.join(cfg.stateDir, 'status.json'))) || {};
    const md = (await readText(cfg.statusFile)) || '';
    const i = md.indexOf('## Protokoll');
    const protokoll = i < 0 ? [] : md.slice(i).split(/\r?\n/).filter(l => l.startsWith('- '));
    return new Status(cfg, data, protokoll);
  }

  get data() { return this.d; }

  log(msg, now = new Date()) {
    this.protokoll.push(`- ${fmtZeit(now)} · ${msg}`);
    if (this.protokoll.length > MAX_PROTOKOLL) this.protokoll.splice(0, this.protokoll.length - MAX_PROTOKOLL);
  }

  /** Fehler in einem Kanal. Gleicher Text wie zuletzt → nur Zähler hoch. */
  error(kanal, msg, now = new Date()) {
    msg = einzeilig(msg);
    const at = now.toISOString();
    const cur = this.d.aktuell[kanal];
    if (cur && cur.msg === msg) { cur.anzahl = (cur.anzahl || 1) + 1; cur.zuletzt = at; return; }
    this.d.aktuell[kanal] = { msg, seit: at, zuletzt: at, anzahl: 1 };
    this.d.fehler.push({ at, kanal, msg });
    if (this.d.fehler.length > MAX_FEHLER) this.d.fehler.splice(0, this.d.fehler.length - MAX_FEHLER);
    this.log(`FEHLER (${kanal}): ${msg}`, now);
  }

  ok(kanal, now = new Date()) {
    const cur = this.d.aktuell[kanal];
    if (!cur) return;
    delete this.d.aktuell[kanal];
    this.log(`wieder ok (${kanal}) nach ${cur.anzahl} Fehlversuch${cur.anzahl === 1 ? '' : 'en'}`, now);
  }

  /** Fehler, die gerade bestehen (je Kanal) – für den Heartbeat; behobene fallen raus. */
  aktuelleFehler() { return Object.entries(this.d.aktuell).map(([kanal, f]) => ({ seit: f.seit, msg: `${kanal}: ${f.msg}` })); }

  /** Letzte n Fehler für den Heartbeat (Verlauf, auch behobene). */
  letzteFehler(n = 5) { return this.d.fehler.slice(-n).map(f => ({ at: f.at, msg: `${f.kanal}: ${f.msg}` })); }

  async save(now = new Date()) {
    await writeAtomic(this.file, JSON.stringify(this.d, null, 2) + '\n');
    await writeAtomic(this.cfg.statusFile, this.renderMd(now));
  }

  renderMd(now = new Date()) {
    const d = this.d;
    const t = iso => (iso ? `${fmtZeit(new Date(iso))} (${fmtAlter(iso, now)})` : '–');
    const aktuell = Object.entries(d.aktuell);
    return [
      `# Sync-Status · ${DIENST}`,
      '',
      '> Automatisch geschrieben, nicht bearbeiten. Liegt nicht im Git. Ältere Protokollzeilen fallen raus.',
      '',
      `- Dienst: ${d.watch ? `Dauerbetrieb (PID ${d.watch.pid}, seit ${fmtZeit(new Date(d.watch.seit))})` : 'kein Dauerbetrieb aktiv'}`,
      `- Letzter Abgleich: ${t(d.letzterAbgleich)}${d.keys != null ? ` · ${d.keys} Keys` : ''}`,
      `- Letzter Spiegel geschrieben: ${t(d.letzterSpiegel)}`,
      `- Spiegel-Ordner: ${d.spiegelOrdner}`,
      `- Letzter Heartbeat: ${t(d.letzterHeartbeat)}`,
      `- Aktuelle Fehler: ${aktuell.length ? aktuell.map(([k, f]) => `${k}: ${f.msg} (seit ${fmtZeit(new Date(f.seit))}, ${f.anzahl}×)`).join(' · ') : 'keine'}`,
      '',
      '## Protokoll (neueste unten)',
      ...this.protokoll,
      '',
    ].join('\n');
  }
}
