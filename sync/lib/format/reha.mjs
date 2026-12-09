// Formatierer Reha: `[C] Reha-Log (aus App).md` + Teil von app-daten.json.
// Quellen: reha_tracks (Level), reha_xp (XP/Streak), reha_plan (Namen), reha_<tag> (letzte 14 Tage).
import { fmtTag, lastDays, isTag } from '../day.mjs';
import { inline, table, isObj } from './md.mjs';
import { REHA_TRACKS, REHA_PREFIX } from './labels.mjs';

export const FILE = '[C] Reha-Log (aus App).md';
export const DAYS = 14;
const DAY_RE = /^reha_(\d{4}-\d{2}-\d{2})$/;

const GANG = { sauber: 'sauber', leicht: 'leicht hinkend', hinkend: 'hinkend' };

/** id → { name, trackId, trackName, level, type, target } aus reha_plan. */
export function exerciseIndex(plan) {
  const idx = new Map();
  const tracks = isObj(plan) && Array.isArray(plan.tracks) ? plan.tracks : [];
  for (const t of tracks) {
    if (!isObj(t)) continue;
    (Array.isArray(t.levels) ? t.levels : []).forEach((lv, li) => {
      for (const ex of (isObj(lv) && Array.isArray(lv.ex) ? lv.ex : [])) {
        if (isObj(ex) && ex.id) idx.set(ex.id, { name: ex.name || ex.id, trackId: t.id, trackName: t.name || REHA_TRACKS[t.id] || t.id, level: li + 1, type: ex.type, target: ex.target });
      }
    });
  }
  return idx;
}

function trackList(plan, tracksState) {
  const fromPlan = isObj(plan) && Array.isArray(plan.tracks) ? plan.tracks.filter(isObj).map(t => ({ id: t.id, name: t.name || REHA_TRACKS[t.id] || t.id, maxLevel: Array.isArray(t.levels) ? t.levels.length : null })) : [];
  const ids = new Set(fromPlan.map(t => t.id));
  const extra = Object.keys(isObj(tracksState) ? tracksState : {}).filter(id => !ids.has(id)).map(id => ({ id, name: REHA_TRACKS[id] || id, maxLevel: null }));
  const base = fromPlan.length ? fromPlan : Object.entries(REHA_TRACKS).map(([id, name]) => ({ id, name, maxLevel: null }));
  return [...base, ...extra];
}

const exName = (idx, id) => {
  const e = idx.get(id);
  if (e) return `${e.name} (${e.trackName})`;
  const tr = REHA_TRACKS[REHA_PREFIX[String(id).split('_')[0]]];
  return tr ? `${id} (${tr})` : String(id);
};

/** Ein reha_<tag>-Wert in Normalform, oder null wenn leer. */
export function rehaDay(tag, v, idx, xpDays = {}) {
  if (v == null) return null;
  if (!isObj(v) || !isObj(v.items)) return { tag, altesFormat: true };
  const erledigt = Object.keys(v.items).filter(k => v.items[k] === true).map(id => exName(idx, id));
  const zaehler = Object.entries(isObj(v.counters) ? v.counters : {}).filter(([, n]) => Number(n) > 0)
    .map(([id, n]) => { const e = idx.get(id); return `${exName(idx, id)}: ${n}${e && e.target ? `/${e.target}` : ''}`; });
  const schwierigkeit = Object.entries(isObj(v.difficulty) ? v.difficulty : {}).filter(([, d]) => d)
    .map(([id, d]) => `${idx.get(id)?.name || id} ${d}`);
  const log = isObj(v.log) ? v.log : {};
  const hatLog = ['quad_pop', 'ext_trend', 'gait', 'swelling', 'pain', 'note'].some(k => log[k] != null && log[k] !== '');
  const flags = isObj(v.flags) ? v.flags : {};
  const warn = [flags.wade && 'Wade warm/rot/hart', flags.fieber && 'Fieber'].filter(Boolean);
  const knie = (v.logged === true || hatLog) ? {
    eingetragen: v.logged === true,
    quadPop: log.quad_pop ?? null, streckung: log.ext_trend ?? null, gang: log.gait ?? null,
    schwellung: log.swelling ?? null, schmerz: log.pain ?? null, notiz: typeof log.note === 'string' && log.note.trim() ? log.note.trim() : null,
  } : null;
  const xp = Number.isFinite(Number(xpDays[tag])) ? Number(xpDays[tag]) : null;
  if (!erledigt.length && !zaehler.length && !knie && !warn.length) return null;
  return { tag, erledigt, zaehler, schwierigkeit, knie, warnzeichen: warn, xp };
}

function fmtKnie(k) {
  const v = x => (x == null || x === '' ? '–' : x);
  return `Quad-Pop ${v(k.quadPop)} · Streckung ${v(k.streckung)} · Gang ${v(GANG[k.gang] || k.gang)} · Schwellung ${v(k.schwellung)} · Schmerz ${k.schmerz == null ? '–' : `${k.schmerz}/10`}`;
}

export function build(data, { today }) {
  const plan = data.reha_plan;
  const idx = exerciseIndex(plan);
  const ts = isObj(data.reha_tracks) ? data.reha_tracks : null;
  const tstate = ts && isObj(ts.tracks) ? ts.tracks : {};
  const xp = isObj(data.reha_xp) ? data.reha_xp : null;
  const xpDays = xp && isObj(xp.days) ? xp.days : {};
  const tracks = trackList(plan, tstate);

  const alleTage = Object.keys(data).map(k => k.match(DAY_RE)?.[1]).filter(Boolean).sort().reverse();
  const allDays = alleTage.map(tag => rehaDay(tag, data[`reha_${tag}`], idx, xpDays)).filter(d => d && !d.altesFormat);
  const window = new Set(lastDays(today, DAYS));
  const days = lastDays(today, DAYS).map(tag => rehaDay(tag, data[`reha_${tag}`], idx, xpDays)).filter(Boolean);
  const letzterTag = allDays[0]?.tag || null;
  const letzterKnie = allDays.find(d => d.knie && d.knie.eingetragen) || null;

  const L = [];
  L.push('# Reha-Log (aus App)', '');
  L.push('Quelle: Supabase `reha_tracks` (Level), `reha_xp` (XP/Streak), `reha_plan` (Übungsnamen), `reha_<tag>` (letzte 14 Tage).', '');

  L.push('## Level je Track', '');
  if (!ts) L.push('`reha_tracks` fehlt.', '');
  else {
    L.push(table(['Track', 'Level', 'seit', 'Sessions', 'zuletzt'], tracks.map(t => {
      const s = isObj(tstate[t.id]) ? tstate[t.id] : {};
      return [t.name, s.level != null ? `${s.level}${t.maxLevel ? ` / ${t.maxLevel}` : ''}` : '–', s.since ? fmtTag(s.since) : '–', s.sessions ?? '–', s.lastDay ? fmtTag(s.lastDay) : '–'];
    })), '');
    const g = isObj(ts.gates) ? ts.gates : {};
    L.push(`- Freigaben: Physio ${g.physio ? 'ja' : 'nein'} · Arzt ${g.arzt ? 'ja' : 'nein'}`);
    const datum = v => { const d = String(v || '').slice(0, 10); return isTag(d) ? fmtTag(d) : (v ? inline(v) : '–'); };
    L.push(`- Letzte Beförderung: ${datum(ts.lastPromotion)} · Letzte Auswertung: ${datum(ts.lastEval)}`);
    const hist = Array.isArray(ts.history) ? ts.history.filter(isObj).slice(-5) : [];
    if (hist.length) L.push(`- Verlauf (letzte ${hist.length}): ${hist.map(h => `${h.date || '?'} ${REHA_TRACKS[h.track] || h.track} ${h.from}→${h.to}${h.reason ? ` (${inline(h.reason)})` : ''}`).join(' · ')}`);
    L.push('');
  }

  L.push('## XP & Streak', '');
  if (!xp) L.push('`reha_xp` fehlt.', '');
  else {
    L.push(`- XP gesamt: ${xp.xp ?? 0} · Streak: ${xp.streak ?? 0} ${(xp.streak ?? 0) === 1 ? 'Tag' : 'Tage'} (Tag zählt ab 60 XP) · Abzeichen: ${Array.isArray(xp.badges) && xp.badges.length ? xp.badges.join(', ') : '–'}`);
    const recent = [...window].filter(t => Number(xpDays[t]) > 0).map(t => `${fmtTag(t, { jahr: false })} ${xpDays[t]}`);
    L.push(`- XP in den letzten 14 Tagen: ${recent.length ? recent.join(' · ') : 'keine'}`, '');
  }

  L.push('## Letzte 14 Tage', '');
  if (!days.length) L.push(`Keine Reha-Einträge in den letzten 14 Tagen.${letzterTag ? ` Letzter Tag mit Einträgen: ${fmtTag(letzterTag)}.` : ''}`, '');
  for (const d of days) {
    L.push(`### ${fmtTag(d.tag)}${d.tag === today ? ' (heute)' : ''}`, '');
    if (d.altesFormat) { L.push('- Altes Format (Reha v2), nicht auswertbar.', ''); continue; }
    if (d.erledigt.length) L.push(`- Erledigt (${d.erledigt.length}): ${d.erledigt.map(inline).join(', ')}`);
    if (d.zaehler.length) L.push(`- Zähler: ${d.zaehler.map(inline).join(' · ')}`);
    if (d.schwierigkeit.length) L.push(`- Schwierigkeit: ${d.schwierigkeit.map(inline).join(' · ')}`);
    if (d.knie) {
      L.push(`- Knie-Check${d.knie.eingetragen ? '' : ' (nicht eingetragen, nur Entwurf)'}: ${fmtKnie(d.knie)}`);
      if (d.knie.notiz) L.push(`  - Notiz: ${inline(d.knie.notiz)}`);
    }
    L.push(`- Warnzeichen: ${d.warnzeichen.length ? d.warnzeichen.join(', ') : 'keine'}`);
    if (d.xp != null) L.push(`- XP: ${d.xp}`);
    L.push('');
  }

  const trackJson = {};
  for (const t of tracks) {
    const s = isObj(tstate[t.id]) ? tstate[t.id] : {};
    trackJson[t.id] = { name: t.name, level: s.level ?? null, maxLevel: t.maxLevel, seit: s.since ?? null, sessions: s.sessions ?? null };
  }
  const knieJson = d => d && { tag: d.tag, quadPop: d.knie.quadPop, streckung: d.knie.streckung, gang: d.knie.gang, schwellung: d.knie.schwellung, schmerz: d.knie.schmerz, warnzeichen: d.warnzeichen };

  return {
    file: FILE,
    md: L.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n',
    json: {
      reha: {
        tracks: trackJson,
        freigaben: ts && isObj(ts.gates) ? { physio: !!ts.gates.physio, arzt: !!ts.gates.arzt } : null,
        xp: xp ? xp.xp ?? 0 : null, streak: xp ? xp.streak ?? 0 : null,
        letzterTag,
        letzterKnieCheck: knieJson(letzterKnie),
        tage: Object.fromEntries(days.filter(d => !d.altesFormat).map(d => [d.tag, { erledigt: d.erledigt.length, knieCheck: !!(d.knie && d.knie.eingetragen), xp: d.xp }])),
      },
    },
  };
}
