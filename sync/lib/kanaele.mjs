// Kanal-Brücke: „Code/kanal-werkzeug/kanaele.json“ ↔ App (Tab „Kanäle“).
// Besitzer-Regel wie bei den To-Dos: Die Datei pflegt Claude, die App schreibt nur Haken in `kanal_haken`.
//   Datei → App:  kanaele.json → Code/app-inhalte/kanaele.json (ohne Laptop-Pfade) → (Inhalts-Abgleich) → cfg_kanaele
//   App → Datei:  kanal_haken („ist oben“) → status „online“ mit Tag und Uhrzeit des Tippens
// Jeder Haken zählt genau einmal: `haken_t` merkt sich den zuletzt übernommenen, `vorher` den Stand fürs Zurücknehmen.
import path from 'node:path';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import { writeAtomic, readText, readJson } from './fsutil.mjs';
import { validate, sameContent } from '../../js/core/validate.js';

export const KANAL_DATEI = path.join('Code', 'kanal-werkzeug', 'kanaele.json');
export const KANAL_HAKEN_KEY = 'kanal_haken';

/** Stabile id je Upload aus Kanal, Plattform und Titel. */
export const beitragId = b => 'k_' + crypto.createHash('sha1').update([b.kanal, b.plattform, b.titel].join('|').toLowerCase()).digest('hex').slice(0, 10);

/** ISO-Zeit → { tag: 'JJJJ-MM-TT', zeit: 'HH:MM' } in Europe/Berlin. null, wenn unlesbar. */
export function berlin(iso) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return null;
  const [tag, zeit] = d.toLocaleString('sv-SE', { timeZone: 'Europe/Berlin' }).split(' ');
  return { tag, zeit: zeit.slice(0, 5) };
}

/** Überträgt neue App-Haken in die Daten (verändert `d`). Rückgabe: Titel der geänderten Uploads. */
export function kanalHaken(d, haken) {
  const geaendert = [];
  for (const b of Array.isArray(d.beitraege) ? d.beitraege : []) {
    const h = haken?.items?.[beitragId(b)], wann = h && berlin(h.t);
    if (!wann || (b.haken_t && h.t <= b.haken_t)) continue;
    if (h.rueckgaengig) {
      if (b.vorher) { const { vorher } = b; delete b.vorher; delete b.tag; delete b.zeit; delete b.vorschlag; Object.assign(b, vorher); geaendert.push(b.titel); }
    } else if (b.status !== 'online') {
      b.vorher = Object.fromEntries(['status', 'tag', 'zeit', 'vorschlag'].filter(k => b[k] !== undefined).map(k => [k, b[k]]));
      Object.assign(b, { status: 'online', ...wann });
      delete b.vorschlag;
      geaendert.push(b.titel);
    }
    b.haken_t = h.t;
  }
  return geaendert;
}

const nimm = (o, felder) => Object.fromEntries(felder.filter(k => o[k] != null).map(k => [k, o[k]]));

/** Nur was die App anzeigt. `bilder` = { pfad: data-URL }. */
export function kanalInhalt(d, bilder = {}) {
  const videos = new Map((d.kanaele || []).flatMap(k => (k.videos || []).map(v => [`${k.id}|${v.titel}`, v])));
  return {
    stand: d.stand,
    kanaele: (d.kanaele || []).map(k => ({ ...nimm(k, ['id', 'name', 'sprache', 'tiktok', 'youtube', 'naechster', 'offen']), ...(bilder[k.bild] ? { bild: bilder[k.bild] } : {}) })),
    beitraege: (d.beitraege || []).map(b => {
      const out = { id: beitragId(b), ...nimm(b, ['kanal', 'plattform', 'titel', 'status', 'tag', 'zeit', 'link', 'braucht', 'vorschlag', 'haken_t']) };
      const v = b.video ? videos.get(`${b.kanal}|${b.video}`) : null;
      if (v) {
        out.texte = { ...(v.plattformen?.[b.plattform]?.texte || {}), ...(v.kommentar ? { Kommentar: v.kommentar } : {}) };
        if (v.hinweis) out.hinweis = v.hinweis;
      }
      return out;
    }),
  };
}

async function ladeBilder(ordner, d) {
  const out = {};
  for (const p of new Set((d.kanaele || []).map(k => k.bild).filter(Boolean))) {
    try { out[p] = `data:image/${/\.png$/i.test(p) ? 'png' : 'jpeg'};base64,${(await fs.readFile(path.join(ordner, p))).toString('base64')}`; }
    catch { /* Bild fehlt → die App zeigt den Anfangsbuchstaben */ }
  }
  return out;
}

/**
 * Ein Durchlauf: Haken übernehmen, dann app-inhalte/kanaele.json erzeugen. Schreibt nur bei echter Änderung und nie
 * etwas Ungültiges (die App behält dann den letzten guten Stand). Hochladen macht der normale Inhalts-Abgleich.
 */
export async function kanalLauf(cfg, haken) {
  const quelle = path.join(cfg.workspace, KANAL_DATEI);
  const text = await readText(quelle);
  if (text == null) return { keineDatei: true };
  let d;
  try { d = JSON.parse(text); } catch (e) { return { fehler: `kanaele.json ist kein gültiges JSON: ${e.message}` }; }
  const vorher = JSON.stringify(d);
  const uebernommen = kanalHaken(d, haken);
  const inhalt = kanalInhalt(d, await ladeBilder(path.dirname(quelle), d));
  const fehlt = (d.beitraege || []).filter(b => b.video && !(d.kanaele || []).some(k => k.id === b.kanal && (k.videos || []).some(v => v.titel === b.video)));
  const fehler = [...validate('kanaele', inhalt), ...fehlt.map(b => `${b.titel}: Video „${b.video}“ fehlt beim Kanal`)];
  if (fehler.length) return { fehler: `kanaele.json: ${fehler.slice(0, 3).join('; ')}` };
  if (JSON.stringify(d) !== vorher) {
    if (await readText(quelle) !== text) return { spaeter: true, uebernommen: [] }; // Claude schreibt gerade → nächster Lauf
    await writeAtomic(quelle, JSON.stringify(d, null, 2) + '\n');
  }
  const datei = path.join(cfg.contentDir, 'kanaele.json');
  const alt = await readJson(datei);
  const inhaltGeaendert = !alt || !sameContent(alt, inhalt);
  if (inhaltGeaendert) {
    const meta = Object.fromEntries(Object.entries(alt || {}).filter(([k]) => k.startsWith('_')));
    await writeAtomic(datei, JSON.stringify({ _schema: 3, ...meta, ...inhalt }, null, 2) + '\n');
  }
  return { uebernommen, inhaltGeaendert, kanaele: inhalt.kanaele.length, beitraege: inhalt.beitraege.length };
}
