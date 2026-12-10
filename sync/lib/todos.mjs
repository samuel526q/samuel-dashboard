// To-Do-Brücke (v4.1): „[C] To-Do Liste.md“ ↔ App.
// Besitzer-Regel bleibt: Die Liste pflegt Claude (Datei), die App schreibt nur Haken in `todo_haken`.
//   Datei → App:  offene Punkte → Code/app-inhalte/todos.json → (Inhalts-Abgleich) → cfg_todos
//   App → Datei:  todo_haken (von der App) → Zeile in der Liste auf „- [x] … ✅ TT.MM. (App)“ → todos.json ohne den Punkt
// Hakt Claude in der Datei ab, fällt der Punkt aus todos.json und verschwindet in der App.
// Die App blendet abgehakte Punkte sofort aus (todo_haken), auch wenn der Dienst gerade nicht läuft.
import path from 'node:path';
import crypto from 'node:crypto';
import { writeAtomic, readText, readJson } from './fsutil.mjs';

export const TODO_FILE = '[C] To-Do Liste.md';
export const HAKEN_KEY = 'todo_haken';
/** Abschnitte, die nicht in der App erscheinen (ruhen bewusst oder sind keine Aufgaben). */
export const RUHT = /parkplatz|pausiert|erledigt|wiederkehrend/i;

const OFFEN_RE = /^(\s*)- \[ \] (.+)$/;
const EMOJI_RE = /^[\p{Extended_Pictographic}‍️\s]+/u;

/** Text ohne Markdown-Deko für die Anzeige: **fett**, `code`, Links, „(hinzugefügt …)“. */
export function anzeigeText(md) {
  return String(md)
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\s*\(hinzugefügt[^)]*\)\s*/gi, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/** Stabile id aus dem Text (Kleinschreibung, ohne Deko). Ändert Claude den Text, entsteht ein neuer Punkt. */
export function todoId(md) {
  const norm = anzeigeText(md).toLowerCase().replace(/\s+/g, ' ');
  return 't_' + crypto.createHash('sha1').update(norm).digest('hex').slice(0, 10);
}

const ohneEmoji = s => String(s).replace(EMOJI_RE, '').replace(/\s*\(hinzugefügt[^)]*\)\s*/gi, '').trim();

/**
 * Offene Punkte der Liste. Abschnitt „Heute“ (## …Heute…) → heute: true, Gruppe = ### Überschrift.
 * Zeilennummern (line) sind 0-basiert und gelten für genau diesen Text.
 */
export function parseTodos(text) {
  const lines = String(text).split(/\r?\n/);
  const items = [];
  let h2 = '', h3 = '', ruht = false;
  const gesehen = new Map();
  lines.forEach((ln, i) => {
    let m;
    if ((m = ln.match(/^## (.+)$/))) { h2 = m[1]; h3 = ''; ruht = RUHT.test(h2); return; }
    if ((m = ln.match(/^### (.+)$/))) { h3 = m[1]; ruht = RUHT.test(h2) || RUHT.test(h3); return; }
    if (ruht || !(m = ln.match(OFFEN_RE))) return;
    const md = m[2].trim();
    const text = anzeigeText(md);
    if (!text) return;
    let id = todoId(md);
    const n = gesehen.get(id) || 0;
    gesehen.set(id, n + 1);
    if (n) id = `${id.slice(0, 10)}${n}`; // gleicher Text zweimal → eigene id
    const heute = /heute/i.test(h2);
    items.push({ id, text, gruppe: heute ? 'Heute' : ohneEmoji(h3 || h2) || 'Offen', heute, line: i });
  });
  return items;
}

/** „✅ 10.12. (App)“ für den logischen Tag. */
const stempel = tag => `✅ ${tag.slice(8, 10)}.${tag.slice(5, 7)}. (App)`;

/**
 * Überträgt App-Haken in den Listentext. haken = { <id>: { t, text } }.
 * Trifft die id keinen offenen Punkt mehr, wird über den gemerkten Text gesucht (Claude hat nur umformuliert → nichts tun).
 * Rückgabe: { text, uebertragen: [ids], fehlt: [ids] } – fehlt = Punkt ist schon erledigt oder nicht mehr da.
 */
export function hakenAnwenden(text, haken, tag) {
  const lines = String(text).split(/\r?\n/);
  const eol = /\r\n/.test(text) ? '\r\n' : '\n';
  const offen = parseTodos(text);
  const byId = new Map(offen.map(x => [x.id, x]));
  const uebertragen = [], fehlt = [];
  for (const [id, h] of Object.entries(haken || {})) {
    if (!h || typeof h !== 'object' || h.rueckgaengig) continue;
    const it = byId.get(id) || offen.find(x => h.text && x.text === h.text);
    if (!it) { fehlt.push(id); continue; }
    const m = lines[it.line].match(OFFEN_RE);
    if (!m) { fehlt.push(id); continue; }
    lines[it.line] = `${m[1]}- [x] ${m[2].trim()} ${stempel(h.tag || tag)}`;
    uebertragen.push(id);
  }
  return { text: lines.join(eol), uebertragen, fehlt };
}

/** Inhalt für todos.json (ohne Verwaltungsfelder). */
export const todosInhalt = items => ({
  quelle: TODO_FILE,
  items: items.map(({ id, text, gruppe, heute }) => ({ id, text, gruppe, heute })),
});

const gleicheItems = (a, b) => JSON.stringify(a?.items || []) === JSON.stringify(b?.items || []);

/**
 * Ein Durchlauf: Haken übertragen (falls vorhanden), dann todos.json aus der Liste erzeugen.
 * Schreibt nur bei echter Änderung (Datei und todos.json). Verwaltungsfelder (_rev …) in todos.json bleiben erhalten,
 * den Push übernimmt der normale Inhalts-Abgleich.
 * Rückgabe: { listeGeaendert, inhaltGeaendert, uebertragen, fehlt, offen }
 */
export async function todoLauf(cfg, haken, { tag, todoFile = path.join(cfg.workspace, TODO_FILE) } = {}) {
  const text = await readText(todoFile);
  if (text == null) return { keineListe: true }; // ohne Liste kein To-Do-Abgleich (kein Fehler)
  let neu = text, uebertragen = [], fehlt = [];
  const offeneHaken = Object.fromEntries(Object.entries(haken?.items || {}).filter(([, h]) => h && !h.rueckgaengig));
  if (Object.keys(offeneHaken).length) {
    const r = hakenAnwenden(text, offeneHaken, tag);
    neu = r.text; uebertragen = r.uebertragen; fehlt = r.fehlt;
  }
  let listeGeaendert = false;
  if (neu !== text) {
    // Sicherheitsnetz: Datei hat sich seit dem Lesen geändert (Claude schreibt gerade) → nächster Lauf
    const jetzt = await readText(todoFile);
    if (jetzt !== text) return { listeGeaendert: false, inhaltGeaendert: false, uebertragen: [], fehlt: [], spaeter: true };
    await writeAtomic(todoFile, neu);
    listeGeaendert = true;
  }
  const items = parseTodos(neu);
  const datei = path.join(cfg.contentDir, 'todos.json');
  const alt = await readJson(datei);
  const inhalt = todosInhalt(items);
  let inhaltGeaendert = false;
  if (!gleicheItems(alt, inhalt)) {
    const meta = {};
    for (const [k, v] of Object.entries(alt || {})) if (k.startsWith('_')) meta[k] = v;
    if (meta._schema == null) meta._schema = 2;
    await writeAtomic(datei, JSON.stringify({ ...meta, ...inhalt }, null, 2) + '\n');
    inhaltGeaendert = true;
  }
  return { listeGeaendert, inhaltGeaendert, uebertragen, fehlt, offen: items.length };
}
