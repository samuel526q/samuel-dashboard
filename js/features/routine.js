// Routine-Engine (rein, ohne DOM): aus Inhalten (cfg_routines …) und Tageslog (log_<tag>) wird die Tageslinie.
// Ein Knoten ist erledigt, wenn sein Typ es sagt (Haken, alle Einnahmen, Stimmung gesetzt …). Aktiv ist der erste
// offene Pflicht-Knoten, dessen Abschnitt schon dran ist. Der Ring am Orb = erledigte / alle Pflicht-Knoten des Tages.
import { phaseIdx, addMin, hhmm, shift, mondayOf, range } from '../core/day.js';

export function normLog(v) {
  const l = v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  return { ...l, items: l.items && typeof l.items === 'object' && !Array.isArray(l.items) ? l.items : {} };
}

/** Aktive Supplements eines Zeitpunkts (morgen/mittag/abend). */
export const suppsFor = (supplements, zeit) =>
  ((supplements && supplements.items) || []).filter(s => s.aktiv !== false && (s.zeiten || []).includes(zeit));

// ── Workout des Tages ────────────────────────────────────────────────────────────────
/** Erledigte Workouts eines Tages (neues wkt_<tag> und alte wo_session_<tag>), als Workout-ids. */
export function workoutsDoneOn(wkt, woSession, workouts) {
  const out = [];
  if (wkt && wkt.fertig && wkt.workout) out.push(wkt.workout);
  if (woSession && woSession.done && woSession.split) {
    const name = String(woSession.split).toLowerCase();
    const w = ((workouts && workouts.workouts) || []).find(x => x.id === name || String(x.name).toLowerCase() === name);
    out.push(w ? w.id : name);
  }
  return out;
}

/**
 * Ist heute ein Workout dran, und welches?
 * Regel (bewusst einfach): Wochenziel noch nicht erreicht UND (gestern kein Training ODER die restlichen Wochentage
 * reichen sonst nicht). Welches: das erste aus plan.reihenfolge, das diese Woche noch fehlt.
 * done = { tag: [ids] } für Mo..heute.
 */
export function workoutOfDay({ plan, workouts, tag, done = {}, wahl = null }) {
  const list = (plan && plan.reihenfolge) || [];
  const byId = id => ((workouts && workouts.workouts) || []).find(w => w.id === id) || null;
  const heute = done[tag] || [];
  if (heute.length) { const w = byId(heute[0]); return { due: true, done: true, id: heute[0], workout: w }; }
  // Für heute selbst gewählt (Warteschlange im Workout-Tab): gilt nur heute, der Plan bleibt unverändert
  if (wahl && byId(wahl)) return { due: true, done: false, id: wahl, workout: byId(wahl), gewaehlt: true };
  if (!list.length) return { due: false };
  const woche = range(mondayOf(tag), shift(tag, -1));
  const dieseWoche = woche.flatMap(t => done[t] || []);
  const ziel = plan.wochenziel || list.length;
  if (dieseWoche.length >= ziel) return { due: false, grund: 'wochenziel' };
  const restTage = 7 - woche.length;              // heute bis Sonntag
  const restWorkouts = ziel - dieseWoche.length;
  const gestern = (done[shift(tag, -1)] || []).length > 0;
  if (gestern && restTage > restWorkouts) return { due: false, grund: 'pause' };
  return { due: true, done: false, id: naechstes(list, done, tag), workout: byId(list.length ? naechstes(list, done, tag) : null) };
}
/** Warteschlange: das Workout, dessen Typ am längsten her ist (nie gemacht = zuerst, Gleichstand = Plan-Reihenfolge).
 *  Wer heute etwas anderes macht, verschiebt damit nur die Reihenfolge – als Nächstes kommt, was jetzt am längsten her ist. */
export function naechstes(list, done, tag) {
  const zuletzt = id => Object.keys(done).filter(t => t < tag && (done[t] || []).includes(id)).sort().pop() || '';
  return [...list].sort((a, b) => zuletzt(a).localeCompare(zuletzt(b)) || list.indexOf(a) - list.indexOf(b))[0];
}

// ── Knoten ───────────────────────────────────────────────────────────────────────────
function nodeDone(it, ctx) {
  const e = ctx.log.items[it.id] || {};
  switch (it.type) {
    case 'doses': {
      if (e.done) return true;
      const s = suppsFor(ctx.supplements, it.zeit);
      return s.length > 0 && s.every(x => e.dosen && e.dosen[x.id]);
    }
    case 'workout': return !!(ctx.wod && ctx.wod.done);
    case 'mood': return !!(ctx.log.mood && ctx.log.mood.stimmung != null);
    case 'knie': return !!(ctx.reha && ctx.reha.logged);
    case 'journal': return typeof ctx.log.journal === 'string' && ctx.log.journal.trim().length > 0;
    case 'top3_morgen': return Array.isArray(ctx.top3Next) && ctx.top3Next.some(x => x && String(x.t || '').trim());
    default: return !!e.done;
  }
}
function nodeLabel(it, ctx) {
  if (it.label) return it.label;
  if (it.type === 'dose') { const s = ((ctx.supplements && ctx.supplements.items) || []).find(x => x.id === it.ref); return s ? s.name : it.ref; }
  if (it.type === 'workout') return 'Workout';
  return it.id;
}
/** Kurzname für „… ist dran.“ */
export function satzName(n) {
  if (n.type === 'doses') return 'Einnahme';
  if (n.type === 'workout') return n.workoutName ? `Workout · ${n.workoutName}` : 'Workout';
  return n.label;
}

/** Aufstehzeit des Tages: echter Haken-Zeitpunkt, sonst Zielzeit aus den Einstellungen. */
export function aufstehZeit(log, settings) {
  const t = log.items.aufstehen && log.items.aufstehen.done && log.items.aufstehen.t;
  if (t) { const d = new Date(t); if (!Number.isNaN(d.getTime())) return hhmm(d); }
  return (settings && settings.aufstehen) || '09:00';
}

/**
 * Das Tagesmodell für Start und Heute.
 * in: { routines, supplements, settings, plan, workouts, log, reha, top3Next, workoutsDone, tag, phase }
 * out: { blocks:[{ id,title,phase,ab,bis,state,hinweise,nodes }], nodes, active, done, total, ratio, allDone, satz, sub, wod }
 */
export function dayModel(inp) {
  const log = normLog(inp.log);
  const wod = workoutOfDay({ plan: inp.plan, workouts: inp.workouts, tag: inp.tag, done: inp.workoutsDone || {}, wahl: inp.woWahl || null });
  const ctx = { ...inp, log, wod };
  const cur = phaseIdx(inp.phase || 'morgen');
  const blocks = [], nodes = [];
  for (const b of (inp.routines && inp.routines.blocks) || []) {
    const bi = phaseIdx(b.phase);
    const block = { id: b.id, title: b.title, phase: b.phase, ab: b.ab || null, bis: b.bis || null, schlaf: !!b.schlaf,
      state: bi < cur ? 'past' : bi === cur ? 'now' : 'later', nodes: [], hinweise: [] };
    for (const it of b.items || []) {
      if (it.type === 'workout' && !wod.due) continue;            // Ruhetag / Wochenziel erreicht → kein Knoten
      // Wann darf der Knoten „dran“ sein? Workout schon morgens (Als Nächstes), sonst ab seinem Abschnitt.
      const ab = it.type === 'workout' ? 'morgen' : b.phase;
      const n = {
        id: it.id, type: it.type, block: b.id, label: nodeLabel(it, ctx), hint: it.hint || '', dauer: it.dauer || '',
        core: !!it.core, optional: !!it.optional, zeit: it.zeit || null, ref: it.ref || null, minuten: it.minuten || null,
        // Dran sein kann nur, was im laufenden Abschnitt liegt (Verpasstes bleibt offen und abhakbar, wird aber nicht
        // mehr „dran“). Workout ist bis zum Abend „Als Nächstes“; abends haben die Abendpunkte Vorrang.
        eligible: it.type === 'workout' ? cur < phaseIdx('abend') : phaseIdx(ab) === cur, done: nodeDone(it, ctx),
      };
      if (it.type === 'workout' && wod.workout) { n.workoutId = wod.id; n.workoutName = wod.workout.name; n.workoutInfo = wod.workout; }
      if (it.type === 'doses') n.sub = suppsFor(inp.supplements, it.zeit).map(s => ({ id: s.id, label: s.name, dosis: s.dosis || '', done: !!((log.items[it.id] || {}).dosen || {})[s.id] }));
      block.nodes.push(n); nodes.push(n);
    }
    const auf = aufstehZeit(log, inp.settings);
    for (const h of b.hinweise || []) {
      const zeit = h.nachAufstehen != null ? addMin(auf, h.nachAufstehen) : (h.bis || '');
      block.hinweise.push({ id: h.id, text: String(h.text).replace('{zeit}', zeit), nachAufstehen: h.nachAufstehen ?? null });
    }
    blocks.push(block);
  }
  const pflicht = nodes.filter(n => !n.optional);
  const done = pflicht.filter(n => n.done).length;
  const active = nodes.find(n => !n.done && !n.optional && n.eligible) || null;
  if (active) active.active = true;
  const allDone = pflicht.length > 0 && done === pflicht.length;
  const spaeter = n => phaseIdx(blocks.find(b => b.id === n.block).phase) > cur;
  const naechster = !active && !allDone ? nodes.find(n => !n.done && !n.optional && spaeter(n)) : null;
  const blockOf = id => blocks.find(b => b.id === id);
  let satz, sub = '';
  if (allDone) { satz = 'Alles durch.'; sub = 'Der Tag ist rund.'; }
  else if (active) { satz = `${satzName(active)} ist dran.`; }
  else if (naechster) {
    const b = blockOf(naechster.block);
    satz = cur === 0 ? 'Morgen geschafft.' : 'Gerade nichts offen.';
    sub = `Weiter${b && b.ab ? ` ab ${b.ab}` : ''}: ${b ? b.title : naechster.label}`;
  } else if (pflicht.length) { satz = 'Genug für heute.'; sub = `${pflicht.length - done} ${pflicht.length - done === 1 ? 'Punkt' : 'Punkte'} offen geblieben – morgen ist ein neuer Tag.`; }
  else { satz = 'Heute ist nichts geplant.'; }
  return { blocks, nodes, active, done, total: pflicht.length, ratio: pflicht.length ? done / pflicht.length : 0, allDone, satz, sub, wod };
}

// ── Änderungen am Log (rein: geben ein neues Log zurück) ──────────────────────────────
const stamp = now => new Date(now).toISOString();
export function toggleCheck(logIn, id, now = Date.now()) {
  const log = normLog(structuredClone(logIn || {}));
  const e = log.items[id] || {};
  log.items[id] = e.done ? { ...e, done: false, t: null } : { ...e, done: true, t: stamp(now) };
  return log;
}
/** Sammel-Knoten (Einnahmen): alle an/aus. */
export function toggleDoses(logIn, id, ids, now = Date.now()) {
  const log = normLog(structuredClone(logIn || {}));
  const e = log.items[id] || {};
  const alle = ids.length > 0 && ids.every(s => e.dosen && e.dosen[s]);
  if (e.done || alle) log.items[id] = { done: false, t: null, dosen: {} };
  else log.items[id] = { done: true, t: stamp(now), dosen: Object.fromEntries(ids.map(s => [s, (e.dosen && e.dosen[s]) || stamp(now)])) };
  return log;
}
export function toggleDose(logIn, id, sid, ids, now = Date.now()) {
  const log = normLog(structuredClone(logIn || {}));
  const e = { dosen: {}, ...(log.items[id] || {}) };
  e.dosen = { ...(e.dosen || {}) };
  if (e.dosen[sid]) { delete e.dosen[sid]; e.done = false; e.t = null; }
  else { e.dosen[sid] = stamp(now); if (ids.every(s => e.dosen[s])) { e.done = true; e.t = stamp(now); } }
  log.items[id] = e;
  return log;
}

// ── Konsequenz-Streak (im Orb-Ring) ───────────────────────────────────────────────────
/** Zählt ein Tag? Kern der Morgenroutine erledigt, Training gemacht oder am schlechten Tag das Minimum. */
export function dayCounts({ log, routines, consistency, workoutDone }) {
  if (workoutDone) return true;
  const l = normLog(log);
  if (l.schlechterTag && ((l.mini && l.mini.done) || Object.values(l.koerper || {}).some(Boolean))) return true;
  const core = ((routines && routines.blocks) || []).flatMap(b => b.items || []).filter(i => i.core);
  if (core.length && core.every(i => l.items[i.id] && l.items[i.id].done)) return true;
  if (consistency && (consistency.mob || consistency.wo)) return true; // alte App
  return false;
}
/** days = [{ tag, counts }] heute zuerst. Streak zählt ab heute, wenn heute schon zählt, sonst ab gestern. */
export function streakOf(days) {
  let i = days.length && !days[0].counts ? 1 : 0, n = 0;
  for (; i < days.length && days[i].counts; i++) n++;
  return n;
}
