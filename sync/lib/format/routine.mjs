// Formatierer Tagesroutinen: `[C] Routinen-Log (aus App).md` + Teil von app-daten.json.
// Quellen heute: r_<tag>, mob_<tag>, top3_<tag>, mood_<tag>, evening_<tag>, journal_<tag> (letzte 14 Tage), supp_state.
// v4.1: log_<tag> (Tageslinie: Haken mit Uhrzeit, Stimmung, Journal, schlechter Tag); Labels aus cfg_routines.
import { fmtTag, lastDays } from '../day.mjs';
import { inline, quote, table, isObj } from './md.mjs';
import { ROUTINE, ROUTINE_SINCE, MOB_NAMES, MOB_IDS, EVENING_ITEMS, SUPPS } from './labels.mjs';

export const FILE = '[C] Routinen-Log (aus App).md';
export const DAYS = 14;

/** id → Label aus cfg_routines (v4.1). Einnahmen ohne Label heißen nach ihrem Supplement. */
function routineLabels(data) {
  const out = {};
  const r = data.cfg_routines;
  const supps = isObj(data.cfg_supplements) && Array.isArray(data.cfg_supplements.items) ? data.cfg_supplements.items : [];
  for (const b of (isObj(r) && Array.isArray(r.blocks) ? r.blocks : [])) for (const it of b.items || []) {
    out[it.id] = it.label || (it.type === 'dose' && (supps.find(x => x.id === it.ref) || {}).name) || (it.type === 'workout' ? 'Workout' : it.id);
  }
  return out;
}
const uhr = iso => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? null : d.toLocaleTimeString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' }); };

const trueKeys = o => (isObj(o) ? Object.keys(o).filter(k => o[k] === true) : []);

/** Alles, was die App für einen logischen Tag gespeichert hat, in Normalform. */
export function dayInfo(data, tag) {
  const r = data[`r_${tag}`];
  const morgen = isObj(r) ? {
    erledigt: trueKeys(r).map(Number).filter(Number.isInteger).sort((a, b) => a - b)
      .map(i => (tag >= ROUTINE_SINCE && ROUTINE[i]) ? ROUTINE[i] : `Punkt ${i + 1} (alte Routine)`),
    von: ROUTINE.length,
  } : null;

  const mob = data[`mob_${tag}`];
  const mobility = isObj(mob) ? {
    erledigt: trueKeys(mob).sort((a, b) => (MOB_IDS.indexOf(a) + 1 || 99) - (MOB_IDS.indexOf(b) + 1 || 99)).map(id => MOB_NAMES[id] || id),
    von: MOB_IDS.length,
  } : null;

  const t3 = data[`top3_${tag}`];
  const top3list = Array.isArray(t3) ? t3.filter(x => isObj(x) && String(x.t || '').trim()).map(x => ({ t: String(x.t).trim(), done: x.done === true })) : [];
  const top3 = top3list.length ? top3list : null;

  const m = data[`mood_${tag}`];
  let stimmung = isObj(m) && (m.mood != null || m.energy != null) ? { mood: m.mood ?? null, energy: m.energy ?? null } : null;

  const ev = data[`evening_${tag}`];
  const abend = isObj(ev) ? Object.keys(ev).map(Number).filter(Number.isInteger).sort((a, b) => a - b)
    .map(i => ({ label: EVENING_ITEMS[i] || `Punkt ${i + 1}`, done: ev[i] === true })) : null;

  const j = data[`journal_${tag}`];
  let journal = typeof j === 'string' && j.trim() ? j.trim() : null;

  // v4.1 Tageslinie
  const lg = data[`log_${tag}`];
  let tageslinie = null;
  if (isObj(lg)) {
    const labels = routineLabels(data);
    const items = isObj(lg.items) ? lg.items : {};
    const erledigt = Object.entries(items).filter(([, e]) => isObj(e) && e.done === true)
      .map(([id, e]) => ({ id, label: labels[id] || id, um: e.t ? uhr(e.t) : null }))
      .sort((a, b) => String(a.um || '99').localeCompare(String(b.um || '99')));
    const mini = isObj(lg.mini) && String(lg.mini.t || '').trim() ? { t: String(lg.mini.t).trim(), done: lg.mini.done === true } : null;
    tageslinie = { erledigt, schlechterTag: lg.schlechterTag === true, mini };
    if (isObj(lg.mood) && (lg.mood.stimmung != null || lg.mood.energie != null)) stimmung = { mood: lg.mood.stimmung ?? null, energy: lg.mood.energie ?? null };
    if (typeof lg.journal === 'string' && lg.journal.trim()) journal = lg.journal.trim();
  }

  const leer = !morgen && !mobility && !top3 && !stimmung && !abend && !journal && !tageslinie;
  return { tag, morgen, mobility, top3, stimmung, abend, journal, tageslinie, leer };
}

const MONATE = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };
/** supp_state.date: seit I0 der logische Tag (`2026-08-19`), davor `toDateString()` („Wed Aug 19 2026“). */
export function suppTag(s) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))) return String(s);
  const m = String(s || '').match(/([A-Z][a-z]{2}) (\d{1,2}) (\d{4})/);
  if (!m || !MONATE[m[1]]) return null;
  return `${m[3]}-${String(MONATE[m[1]]).padStart(2, '0')}-${m[2].padStart(2, '0')}`;
}

export function supplements(data) {
  const s = data.supp_state;
  if (!isObj(s)) return null;
  const logs = isObj(s.logs) ? s.logs : {};
  const eingenommen = Object.entries(logs).filter(([, z]) => Array.isArray(z) && z.length)
    .map(([id, z]) => ({ id, name: SUPPS[id] || id, zeiten: z.map(String) }));
  const nichtVorraetig = trueKeys(s.outOfStock).map(id => SUPPS[id] || id);
  return { tag: suppTag(s.date), eingenommen, nichtVorraetig };
}

const frac = (x, n) => (x ? `${x.erledigt.length}/${n ?? x.von}` : '–');

function dayJson(d) {
  return {
    tag: d.tag,
    morgenroutine: d.morgen ? { erledigt: d.morgen.erledigt.length, von: d.morgen.von, punkte: d.morgen.erledigt } : null,
    mobility: d.mobility ? { erledigt: d.mobility.erledigt.length, von: d.mobility.von } : null,
    top3: d.top3,
    stimmung: d.stimmung,
    abend: d.abend,
    journal: !!d.journal, // Text nur in der .md
    tageslinie: d.tageslinie ? { erledigt: d.tageslinie.erledigt.map(x => x.id), schlechterTag: d.tageslinie.schlechterTag } : null,
  };
}

export function build(data, { today }) {
  const days = lastDays(today, DAYS).map(tag => dayInfo(data, tag));
  const supp = supplements(data);
  const L = [];
  L.push('# Routinen-Log (aus App)', '');
  L.push('Quelle: Supabase `log_` (App v4.1: Tageslinie), dazu alt `r_`, `mob_`, `top3_`, `mood_`, `evening_`, `journal_` je Tag (letzte 14 Tage) und `supp_state`.');
  L.push('Logischer Tag: Europe/Berlin, 00:00–04:59 zählt zum Vortag. „–“ = nichts gespeichert.', '');

  L.push('## Übersicht (heute zuerst)', '');
  L.push(table(['Tag', 'Tageslinie', `Morgen alt (${ROUTINE.length})`, `Mobility (${MOB_IDS.length})`, 'Top 3', 'Stimmung / Energie', 'Abend', 'Journal'],
    days.map(d => [
      `${fmtTag(d.tag)}${d.tag === today ? ' (heute)' : ''}`,
      d.tageslinie ? `${d.tageslinie.erledigt.length} erledigt${d.tageslinie.schlechterTag ? ' · schlechter Tag' : ''}` : '–',
      frac(d.morgen), frac(d.mobility),
      d.top3 ? `${d.top3.filter(x => x.done).length}/${d.top3.length}` : '–',
      d.stimmung ? `${d.stimmung.mood ?? '–'} / ${d.stimmung.energy ?? '–'}` : '–',
      d.abend ? `${d.abend.filter(x => x.done).length}/${EVENING_ITEMS.length}` : '–',
      d.journal ? 'ja' : '–',
    ])), '');

  L.push('## Details', '');
  const filled = days.filter(d => !d.leer);
  if (!filled.length) L.push('Keine Einträge in den letzten 14 Tagen.', '');
  for (const d of filled) {
    L.push(`### ${fmtTag(d.tag)}${d.tag === today ? ' (heute)' : ''}`, '');
    if (d.tageslinie) {
      L.push(`- Tageslinie: ${d.tageslinie.erledigt.length ? d.tageslinie.erledigt.map(x => `${inline(x.label)}${x.um ? ` ${x.um}` : ''}`).join(', ') : 'nichts abgehakt'}`);
      if (d.tageslinie.schlechterTag) L.push(`- Schlechter Tag${d.tageslinie.mini ? `: Mini-Aufgabe ${d.tageslinie.mini.done ? '[x]' : '[ ]'} ${inline(d.tageslinie.mini.t)}` : ''}`);
    }
    if (d.morgen) L.push(`- Morgenroutine ${frac(d.morgen)}${d.morgen.erledigt.length ? `: ${d.morgen.erledigt.map(inline).join(', ')}` : ''}`);
    if (d.mobility) L.push(`- Mobility ${frac(d.mobility)}${d.mobility.erledigt.length === d.mobility.von ? ' (komplett)' : d.mobility.erledigt.length ? `: ${d.mobility.erledigt.map(inline).join(', ')}` : ''}`);
    if (d.top3) L.push(`- Top 3: ${d.top3.map(x => `${x.done ? '[x]' : '[ ]'} ${inline(x.t)}`).join(' · ')}`);
    if (d.stimmung) L.push(`- Stimmung ${d.stimmung.mood ?? '–'}/10 · Energie ${d.stimmung.energy ?? '–'}/10`);
    if (d.abend) L.push(`- Abend: ${d.abend.map(x => `${inline(x.label)} ${x.done ? 'ja' : 'nein'}`).join(' · ')}`);
    if (d.journal) L.push('- Journal:', quote(d.journal, '  '));
    L.push('');
  }

  L.push('## Supplements (`supp_state`, nur der zuletzt gespeicherte Tag)', '');
  if (!supp) L.push('Nichts gespeichert.', '');
  else {
    L.push(`- Tag: ${supp.tag ? fmtTag(supp.tag) : 'unbekannt'}`);
    L.push(`- Genommen: ${supp.eingenommen.length ? supp.eingenommen.map(e => `${inline(e.name)} (${e.zeiten.join(', ')})`).join(' · ') : 'nichts'}`);
    if (supp.nichtVorraetig.length) L.push(`- Nicht vorrätig: ${supp.nichtVorraetig.map(inline).join(', ')}`);
    L.push('');
  }

  return {
    file: FILE,
    md: L.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n',
    json: {
      routineHeute: dayJson(days[0]),
      routineGestern: dayJson(days[1]),
      supplements: supp ? { ...supp, heute: supp.tag === today } : null,
    },
  };
}
