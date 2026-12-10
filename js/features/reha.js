// Reha-Logik (Knie / VKB), rein und ohne DOM. 1:1 aus der v3-App übernommen (gleiche Keys, gleiche Regeln):
// reha_<tag> = Tag (items, counters, difficulty, log, flags, logged), reha_tracks = Level je Track, reha_xp = Punkte.
// Übungen und Schmerzbremse kommen aus cfg_reha (Inhalte). Knie-Regel: Schmerz > Bremse (max. 4/10) bremst Level.
import { shift, noon } from '../core/day.js';

export const OP_DATE = '2026-06-16';
export const KEY = tag => `reha_${tag}`;
export const RANKS = [
  { min: 0, name: 'Rookie' }, { min: 400, name: 'Starter' }, { min: 1000, name: 'All-Star' },
  { min: 2500, name: 'MVP' }, { min: 5000, name: 'Champion' }, { min: 8000, name: 'Hall of Fame' }, { min: 12000, name: 'GOAT' },
];
export const BADGES = { streak3: 'Streak 3', streak7: 'Streak 7', streak14: 'Streak 14', streak30: 'Streak 30', perfectday: 'Perfekter Tag', quadpop: 'Quad-Pop' };
const PREFIX = { ext: 'extension', quad: 'quad', feet: 'feet', flex: 'flexion', hip: 'hip', gait: 'gait' };
export const trackOfEx = id => PREFIX[String(id).split('_')[0]] || null;

export function normDay(v) {
  const t = v && typeof v === 'object' && !Array.isArray(v) ? structuredClone(v) : {};
  for (const k of ['items', 'counters', 'difficulty', 'log', 'flags']) if (!t[k] || typeof t[k] !== 'object') t[k] = {};
  if (t.ext_rounds == null) t.ext_rounds = 0;
  if (t.logged == null) t.logged = false;
  if (t.ts === undefined) t.ts = null;
  return t;
}
export function defaultTracks(plan, tag) {
  const tracks = {};
  for (const tr of (plan && plan.tracks) || []) tracks[tr.id] = { level: 1, sessions: 0, since: tag, demotedAt: null, unlockedBy: null };
  return { _v: 1, tracks, gates: { physio: false, arzt: false }, lastPromotion: null, history: [] };
}
export const bremse = plan => (plan && Number.isInteger(plan.schmerzBremse) ? Math.min(4, plan.schmerzBremse) : 4);
export const weeksPostOp = tag => Math.max(0, Math.floor((noon(tag) - noon(OP_DATE)) / (7 * 86400000)));

export function levelEx(plan, tracks, track) {
  const st = tracks && tracks.tracks && tracks.tracks[track.id];
  const lvl = Math.min(4, Math.max(1, st ? st.level : 1));
  return (track.levels[lvl - 1] || track.levels[0]).ex;
}
export function dayXp(plan, tracks, day) {
  let xp = 0, total = 0, done = 0;
  for (const track of (plan && plan.tracks) || []) for (const ex of levelEx(plan, tracks, track)) {
    total++;
    if (ex.type === 'counter') { const c = (day.counters || {})[ex.id] || 0; xp += c * 15; if (c >= ex.target) done++; }
    else if ((day.items || {})[ex.id]) { xp += ex.prio ? 20 : 10; done++; }
  }
  total++; if (day.logged) { xp += 25; done++; }
  const perfect = total > 0 && done >= total; if (perfect) xp += 50;
  return { xp, total, done, perfect };
}
/** Neuer reha_xp-Stand nach einer Änderung am Tag (rein). */
export function nextXp(xpIn, tag, day, plan, tracks) {
  const x = xpIn && typeof xpIn === 'object' ? structuredClone(xpIn) : {};
  x.days = x.days && typeof x.days === 'object' ? x.days : {};
  const d = dayXp(plan, tracks, day);
  x.days[tag] = d.xp;
  x.xp = Object.values(x.days).reduce((a, b) => a + (+b || 0), 0);
  let streak = 0; for (let t = tag; (x.days[t] || 0) >= 60; t = shift(t, -1)) streak++;
  x.streak = streak; x.lastDay = tag;
  const b = new Set(x.badges || []);
  if (streak >= 3) b.add('streak3'); if (streak >= 7) b.add('streak7'); if (streak >= 14) b.add('streak14'); if (streak >= 30) b.add('streak30');
  if (d.perfect) b.add('perfectday');
  if ((day.log || {}).quad_pop === 'ja') b.add('quadpop');
  x.badges = [...b];
  return x;
}
export function rankFor(xp) {
  let rank = RANKS[0], next = null;
  RANKS.forEach((r, i) => { if (xp >= r.min) { rank = r; next = RANKS[i + 1] || null; } });
  return { rank, next };
}
/** Einheit zählt für den Track (einmal pro Tag). Gibt true zurück, wenn sich tracks geändert hat. */
export function bumpSession(tracks, exId, tag) {
  const tid = trackOfEx(exId);
  const st = tid && tracks && tracks.tracks && tracks.tracks[tid];
  if (!st || st.lastDay === tag) return false;
  st.lastDay = tag; st.sessions = (st.sessions || 0) + 1; return true;
}

/**
 * Level-Entscheidung (Beförderung, Rückstufung, Freigabe nötig). chron = 14 Tage alt → heute [{tag, data}].
 * Verändert tracks direkt, gibt Hinweise zurück. Gleiche Regeln wie v3 (biologische Untergrenze nie umgehbar).
 */
export function evaluate(plan, tracks, chron, tag) {
  if (!tracks || !tracks.tracks || !plan) return [];
  if (!tracks.gates) tracks.gates = { physio: false, arzt: false };
  if (!tracks.history) tracks.history = [];
  const last7 = chron.slice(-7), last3 = chron.slice(-3);
  const L = d => (d.data && d.data.log) || null;
  const symptom = d => { const l = L(d); return !!(l && ((l.swelling >= 2) || (l.pain >= bremse(plan)) || (l.ext_trend === 'schlechter'))); };
  const cnt = (arr, f) => arr.filter(f).length;
  const noSymptom7 = !last7.some(symptom), symptomCount7 = cnt(last7, symptom), hasLog3 = last3.some(d => d.data && d.data.logged);
  const crit = {
    extension: cnt(last7, d => L(d) && L(d).ext_trend && L(d).ext_trend !== 'schlechter') >= 6,
    quad: cnt(last7, d => L(d) && L(d).quad_pop === 'ja') >= 5,
    feet: true, flexion: noSymptom7, hip: true,
    gait: cnt(last7, d => L(d) && ['sauber', 'leicht'].includes(L(d).gait)) >= 6,
  };
  const exIds = {};
  for (const t of plan.tracks) { const s = new Set(); t.levels.forEach(l => l.ex.forEach(e => s.add(e.id))); exIds[t.id] = s; }
  const schwer = (tid, arr) => cnt(arr, d => { const df = d.data && d.data.difficulty; return df && Object.keys(df).some(k => exIds[tid].has(k) && df[k] === 'schwer'); });
  const wk = weeksPostOp(tag);
  const within = (ds, n) => (ds ? (noon(tag) - noon(ds)) / 86400000 < n : false);
  const hist = tracks.history;
  let promos7 = cnt(hist, h => h.reason === 'promotion' && within(h.date, 7));
  const notices = [];
  for (const track of plan.tracks) {
    const st = tracks.tracks[track.id]; if (!st) continue;
    if ((schwer(track.id, last3) >= 3 || symptomCount7 >= 3) && st.level > 1 && !within(st.demotedAt, 7)) {
      const from = st.level; st.level--; st.sessions = 0; st.demotedAt = tag;
      hist.push({ date: tag, track: track.id, from, to: st.level, reason: 'demotion' });
      notices.push({ track: track.id, type: 'demotion', level: st.level }); continue;
    }
    if (symptomCount7 >= 3 || within(st.demotedAt, 14)) continue;
    const nextLevel = track.levels[st.level]; if (!nextLevel) continue;
    const u = nextLevel.unlock;
    if (wk < u.minWeek) continue;
    if (cnt(hist, h => h.reason === 'promotion' && h.track === track.id && within(h.date, 7)) >= 1) continue;
    if (!hasLog3) continue;
    const perfReady = (st.sessions || 0) >= u.reqSessions && schwer(track.id, last3) === 0 && noSymptom7 && crit[track.id] === true;
    const timeReady = wk >= u.stdWeek;
    if ((u.gate === 'physio' || u.gate === 'arzt') && !tracks.gates[u.gate]) {
      if (timeReady || perfReady) notices.push({ track: track.id, type: 'gate', gate: u.gate, level: st.level + 1 });
      continue;
    }
    if ((timeReady || perfReady) && promos7 < 2) {
      const from = st.level; st.level++; st.sessions = 0; st.since = tag; st.unlockedBy = perfReady && !timeReady ? 'leistung' : 'zeit';
      hist.push({ date: tag, track: track.id, from, to: st.level, reason: 'promotion', by: st.unlockedBy });
      promos7++; tracks.lastPromotion = tag;
      notices.push({ track: track.id, type: 'promotion', level: st.level, by: st.unlockedBy });
    }
  }
  tracks.history = hist.slice(-50); tracks.lastEval = tag;
  return notices;
}

/** Knie-Check-Felder (gleiche Werte wie v3). */
export const KNIE = {
  quad_pop: [['ja', 'ja'], ['schwach', 'schwach'], ['nein', 'nein']],
  ext_trend: [['besser', 'besser'], ['gleich', 'gleich'], ['schlechter', 'schlechter']],
  gait: [['sauber', 'sauber'], ['leicht', 'leicht hinkend'], ['hinkend', 'hinkend']],
  swelling: [[0, '0'], [1, '1'], [2, '2'], [3, '3']],
};
