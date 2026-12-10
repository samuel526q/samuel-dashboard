// Formatierer Training: `[C] Workout-Log (aus App).md` + Teil von app-daten.json.
// Quellen v4.1: wkt_<tag> (App-Workout-Linie, Übungs-ids → Namen aus cfg_exercises), wo_state = Ziele/Rekorde,
// cfg_plan + cfg_workouts = gültiger Plan. „Nächstes Workout“ nach derselben Regel wie die App (routine.js).
// Alt und nur noch Rückfall: wo_session_<tag>, wo_plan, wo_current, wo_last, wo_records.
import { fmtTag, daysBetween, addDays } from '../day.mjs';
import { workoutOfDay, workoutsDoneOn } from '../../../js/features/routine.js';
import { num, inline, table, isObj } from './md.mjs';

export const FILE = '[C] Workout-Log (aus App).md';
export const MAX_SESSIONS = 30;
export const JSON_SESSIONS = 5;

/** Ein „echter“ Satz: Wiederholungen > 0 oder „F“ (bis Versagen). Leere/gelöschte Sätze (null) zählen nicht. */
export function isRealSet(s) {
  if (!isObj(s)) return false;
  if (s.reps === 'F') return true;
  const r = Number(s.reps);
  return s.reps != null && s.reps !== '' && Number.isFinite(r) && r > 0;
}

/** Alt-Format `wo_session_<tag>` → Normalform. Legacy `{"0":{…}}` ohne `exercises` → null. */
export function fromLegacySession(tag, v) {
  if (!isObj(v) || !Array.isArray(v.exercises)) return null;
  const uebungen = v.exercises.filter(isObj).map(ex => ({
    name: String(ex.name || ex.planId || 'Übung ohne Namen'),
    ziel: { saetze: ex.targetSets ?? null, reps: ex.targetReps ?? null, kg: ex.targetKg ?? null, bw: !!ex.bw },
    saetze: (Array.isArray(ex.sets) ? ex.sets : []).filter(isRealSet).map(s => ({
      kg: Number.isFinite(Number(s.kg)) ? Number(s.kg) : 0,
      reps: s.reps === 'F' ? 'F' : Number(s.reps),
      bw: !!s.bw,
      rir: s.rir == null || s.rir === '' ? null : String(s.rir),
    })),
    notiz: typeof ex.note === 'string' ? ex.note.trim() : '',
  }));
  return {
    tag, quelle: 'wo_session', split: String(v.split || '?'), abgeschlossen: v.done === true,
    uebungen, notiz: typeof v.sessionNote === 'string' ? v.sessionNote.trim() : '',
  };
}

/** v4.1-Format `wkt_<tag>` → Normalform. Tausch/Einfügen/Entfernen (nur heute) steht beim Namen. */
export function fromWkt(tag, v, data = {}) {
  if (!isObj(v) || !Array.isArray(v.uebungen)) return null;
  const exs = isObj(data.cfg_exercises) && Array.isArray(data.cfg_exercises.exercises) ? data.cfg_exercises.exercises : [];
  const wks = isObj(data.cfg_workouts) && Array.isArray(data.cfg_workouts.workouts) ? data.cfg_workouts.workouts : [];
  const name = id => (exs.find(e => e.id === id) || {}).name || String(id || 'Übung');
  const w = wks.find(x => x.id === v.workout);
  const slotName = id => { for (const b of (w && w.bloecke) || []) for (const sl of b.slots || []) if (sl.id === id) return name(sl.ex); return String(id); };
  const repsZiel = u => (u.sek ? `${u.sek} s` : isObj(u.reps) ? (u.reps.min === u.reps.max ? String(u.reps.min) : `${u.reps.min}-${u.reps.max}`) : null);
  return {
    tag, quelle: 'wkt', split: `${w ? w.name : String(v.workout || '?')}${v.ort === 'zuhause' ? ' · Zuhause' : ''}`, abgeschlossen: v.fertig === true,
    uebungen: v.uebungen.filter(isObj).map(u => ({
      name: name(u.ex),
      ziel: { saetze: u.zielSaetze ?? null, reps: repsZiel(u), kg: u.kg ?? null, bw: false },
      saetze: (Array.isArray(u.saetze) ? u.saetze : []).filter(isRealSet).map(s => ({
        kg: Number.isFinite(Number(s.kg)) ? Number(s.kg) : 0, reps: s.reps === 'F' ? 'F' : Number(s.reps), bw: false,
        rir: s.rir == null || s.rir === '' ? null : String(s.rir),
      })),
      notiz: [u.getauscht ? `heute statt ${name(u.getauscht)}` : '', u.eingefuegt ? 'heute eingefügt' : '', typeof u.notiz === 'string' ? u.notiz.trim() : '']
        .filter(Boolean).join(' · '),
    })),
    notiz: [typeof v.notiz === 'string' ? v.notiz.trim() : '', Array.isArray(v.entfernt) && v.entfernt.length ? `heute weggelassen: ${v.entfernt.map(slotName).join(', ')}` : '']
      .filter(Boolean).join(' · '),
  };
}

export const SOURCES = [
  { re: /^wo_session_(\d{4}-\d{2}-\d{2})$/, read: fromLegacySession },
  { re: /^wkt_(\d{4}-\d{2}-\d{2})$/, read: fromWkt },
];

/** Alle Sessions mit mindestens einem echten Satz, neueste zuerst. */
export function collectSessions(data) {
  const out = [];
  for (const [key, value] of Object.entries(data)) {
    for (const src of SOURCES) {
      const m = key.match(src.re);
      if (!m) continue;
      const s = src.read(m[1], value, data);
      if (s && s.uebungen.some(u => u.saetze.length)) out.push(s);
    }
  }
  return out.sort((a, b) => b.tag.localeCompare(a.tag));
}

/**
 * Nächstes Workout aus cfg_plan wie in der App: heute dran und offen → heute; sonst der erste Tag (bis 7 Tage voraus),
 * an dem die Regel ein Workout ansetzt, wenn bis dahin keins dazukommt. Ohne gültigen Plan → null (dann Rückfall wo_current).
 */
export function naechstesWorkout(data, today) {
  const plan = isObj(data.cfg_plan) ? data.cfg_plan : null;
  const workouts = isObj(data.cfg_workouts) ? data.cfg_workouts : null;
  if (!plan || !Array.isArray(plan.reihenfolge) || !plan.reihenfolge.length) return null;
  const done = {};
  for (let i = 0; i <= 13; i++) { const t = addDays(today, -i); done[t] = workoutsDoneOn(data[`wkt_${t}`], data[`wo_session_${t}`], workouts); }
  for (let i = 0; i <= 7; i++) {
    const tag = addDays(today, i);
    const w = workoutOfDay({ plan, workouts, tag, done });
    if (w.due && !w.done) return { id: w.id, name: (w.workout && w.workout.name) || w.id, tag, wann: i === 0 ? 'heute' : i === 1 ? 'morgen' : fmtTag(tag, { jahr: false }), entwurf: plan.entwurf === true };
  }
  return null;
}

/** Ziel eines Slots aus cfg_workouts für die Plan-Tabelle. */
function slotZiel(sl) {
  const reps = sl.sek ? `${sl.sek}s` : isObj(sl.reps) ? (sl.reps.min === sl.reps.max ? String(sl.reps.min) : `${sl.reps.min}–${sl.reps.max}`) : null;
  return fmtZiel({ saetze: sl.saetze ?? null, reps: reps && sl.proSeite ? `${reps}/Seite` : reps, kg: sl.kg ?? null, bw: false });
}

export const satzZahl = s => s.uebungen.reduce((n, u) => n + u.saetze.length, 0);

export function fmtSet(s) {
  const w = s.bw ? (s.kg > 0 ? `BW + ${num(s.kg)} kg` : 'BW') : `${num(s.kg)} kg`;
  const r = s.reps === 'F' ? 'bis Versagen' : String(s.reps);
  let rir = '';
  if (s.rir != null) rir = /^\d/.test(s.rir) ? ` (RIR ${s.rir})` : ` (${s.rir})`;
  return `${w} × ${r}${rir}`;
}

function fmtZiel(z) {
  const parts = [];
  if (z.saetze != null && z.reps != null) parts.push(`${z.saetze} × ${z.reps}`);
  else if (z.reps != null) parts.push(String(z.reps));
  if (z.bw) parts.push('BW');
  else if (z.kg != null && Number(z.kg) > 0) parts.push(`${num(z.kg)} kg`);
  return parts.join(' · ');
}

/** Bestwerte je Übungsname aus den Sessions (schwerster Satz, bei Gleichstand mehr Wdh.; nur-BW: meiste Wdh.). */
export function bestwerte(sessions) {
  const best = new Map();
  for (const s of sessions) for (const u of s.uebungen) for (const x of u.saetze) {
    if (x.reps === 'F') continue;
    const cand = { kg: x.kg > 0 ? x.kg : 0, reps: x.reps, bw: !(x.kg > 0), tag: s.tag };
    const cur = best.get(u.name);
    const better = !cur
      || (!cand.bw && cur.bw)
      || (cand.bw === cur.bw && (cand.kg > cur.kg || (cand.kg === cur.kg && cand.reps > cur.reps)));
    if (better) best.set(u.name, cand);
  }
  return best;
}

export function build(data, { today }) {
  const sessions = collectSessions(data);
  const shown = sessions.slice(0, MAX_SESSIONS);
  const plan = isObj(data.wo_plan) ? data.wo_plan : null;
  const letztes = sessions[0] || null;
  const nx = naechstesWorkout(data, today);
  const naechstes = nx ? nx.name : typeof data.wo_current === 'string' ? data.wo_current : null;
  const zuletzt = nx ? (letztes ? letztes.split : null) : typeof data.wo_last === 'string' ? data.wo_last : null;
  const wann = nx ? [nx.wann, nx.entwurf ? 'Plan-Entwurf' : ''].filter(Boolean).join(', ') : naechstes ? 'alter Plan `wo_current`' : '';
  const L = [];

  L.push('# Workout-Log (aus App)', '');
  L.push('Quelle: Supabase `wkt_<tag>` (App v4.1) und alt `wo_session_<tag>` (nur Sessions mit mindestens einem echten Satz), `wo_state` (Ziele/Rekorde nach Übungs-id), `cfg_plan`/`cfg_workouts` (gültiger Plan, gepflegt in `Code/app-inhalte/`), alt `wo_records`.');
  L.push('Sätze: kg × Wiederholungen (RIR = Wiederholungen in Reserve). BW = Körpergewicht.', '');

  L.push('## Überblick', '');
  L.push(`- Nächstes Workout laut App: ${naechstes ? `**${inline(naechstes)}**${wann ? ` (${wann})` : ''}` : '–'}${zuletzt ? ` · zuletzt: ${inline(zuletzt)}` : ''}`);
  L.push(`- Letztes Training mit Sätzen: ${letztes ? `${fmtTag(letztes.tag)} · ${inline(letztes.split)} (vor ${daysBetween(letztes.tag, today)} Tagen)` : 'keins'}`);
  L.push(`- Sessions mit Sätzen: ${sessions.length}${sessions.length > MAX_SESSIONS ? ` (hier die letzten ${MAX_SESSIONS})` : ''}`, '');

  L.push(`## Sessions (neueste zuerst)`, '');
  if (!shown.length) L.push('Noch keine Session mit Sätzen.', '');
  for (const s of shown) {
    L.push(`### ${fmtTag(s.tag)} · ${inline(s.split)} · ${satzZahl(s)} ${satzZahl(s) === 1 ? 'Satz' : 'Sätze'}${s.abgeschlossen ? ' · abgeschlossen' : ''}`, '');
    for (const u of s.uebungen) {
      if (!u.saetze.length && !u.notiz) continue;
      const ziel = fmtZiel(u.ziel);
      L.push(`- **${inline(u.name)}**${ziel ? ` (Ziel ${inline(ziel)})` : ''}: ${u.saetze.length ? u.saetze.map(fmtSet).join(' · ') : 'keine Sätze'}`);
      if (u.notiz) L.push(`  - Notiz: ${inline(u.notiz)}`);
    }
    const offen = s.uebungen.filter(u => !u.saetze.length && !u.notiz).map(u => inline(u.name));
    if (offen.length) L.push(`- Nicht geloggt: ${offen.join(', ')}`);
    if (s.notiz) L.push(`- Session-Notiz: ${inline(s.notiz)}`);
    L.push('');
  }

  const cp = isObj(data.cfg_plan) && Array.isArray(data.cfg_plan.reihenfolge) ? data.cfg_plan : null;
  const cw = isObj(data.cfg_workouts) && Array.isArray(data.cfg_workouts.workouts) ? data.cfg_workouts.workouts : [];
  const exs = isObj(data.cfg_exercises) && Array.isArray(data.cfg_exercises.exercises) ? data.cfg_exercises.exercises : [];
  const exName = id => (exs.find(e => e.id === id) || {}).name || String(id || '?');
  if (cp) {
    L.push(`## Plan (\`cfg_plan\`${cp.entwurf === true ? ', **Entwurf**' : ''})`, '');
    L.push(`- ${cp.wochenziel ?? '?'}× pro Woche · Reihenfolge: ${cp.reihenfolge.map(id => inline((cw.find(w => w.id === id) || {}).name || id)).join(' → ')}`, '');
    for (const id of cp.reihenfolge) {
      const w = cw.find(x => x.id === id);
      if (!w) continue;
      L.push(`### ${inline(w.name)}${nx && nx.id === id ? ' (als Nächstes dran)' : ''}`, '');
      const rows = [];
      for (const b of w.bloecke || []) for (const sl of b.slots || []) rows.push([String(rows.length + 1), `${exName(sl.ex)}${b.id === 'warmup' ? ' (Primer)' : ''}`, slotZiel(sl)]);
      L.push(rows.length ? table(['#', 'Übung', 'Ziel'], rows) : 'Keine Übungen.', '');
    }
  }
  const splits = !cp && plan ? Object.keys(plan).filter(k => Array.isArray(plan[k])) : [];
  if (!cp) L.push('## Plan (alt `wo_plan`)', '');
  if (!cp && !splits.length) L.push('Kein Plan gespeichert.', '');
  for (const split of splits) {
    L.push(`### ${inline(split)}${split === naechstes ? ' (als Nächstes dran)' : ''}`, '');
    L.push(table(['#', 'Übung', 'Ziel'], plan[split].filter(isObj).map((p, i) => [
      String(i + 1),
      `${p.name || p.id || '?'}${p.optional ? ' (optional)' : ''}`,
      fmtZiel({ saetze: p.sets ?? null, reps: p.reps ?? null, kg: p.kg ?? null, bw: !!p.bw }),
    ])), '');
  }

  L.push('## Rekorde', '');
  const rec = new Map();
  for (const [name, b] of bestwerte(sessions)) rec.set(name, { wert: b.bw ? `BW × ${b.reps}` : `${num(b.kg)} kg × ${b.reps}`, kg: b.kg, reps: b.reps, tag: b.tag, quelle: 'Sessions' });
  if (isObj(data.wo_records)) for (const [name, r] of Object.entries(data.wo_records)) {
    if (!isObj(r)) continue;
    const cur = rec.get(name);
    const kg = Number(r.kg) || 0, reps = Number(r.reps) || 0;
    if (cur && cur.kg === kg && cur.reps === reps) { cur.quelle = 'Sessions + wo_records'; continue; }
    if (!cur || kg > cur.kg || (kg === cur.kg && reps > cur.reps)) rec.set(name, { wert: `${num(kg)} kg × ${reps}`, kg, reps, tag: r.date || null, quelle: 'wo_records' });
  }
  const recRows = [...rec.entries()].sort((a, b) => a[0].localeCompare(b[0], 'de'))
    .map(([name, r]) => [name, r.wert, r.tag ? fmtTag(r.tag) : '–', r.quelle]);
  L.push(recRows.length ? table(['Übung', 'Bestwert', 'Datum', 'Quelle'], recRows) : 'Noch keine Rekorde.', '');

  const ws = isObj(data.wo_state) ? data.wo_state : null;
  if (ws && isObj(ws.ziele) && Object.keys(ws.ziele).length) {
    const exs = isObj(data.cfg_exercises) && Array.isArray(data.cfg_exercises.exercises) ? data.cfg_exercises.exercises : [];
    const nm = id => { const [b, o] = String(id).split('@'); return `${(exs.find(e => e.id === b) || {}).name || b}${o === 'zuhause' ? ' (zuhause)' : ''}`; };
    L.push('## Nächste Ziel-Gewichte (`wo_state`, Progression der App)', '');
    L.push(table(['Übung', 'Ziel', 'seit'], Object.entries(ws.ziele).filter(([, z]) => isObj(z))
      .map(([id, z]) => [inline(nm(id)), `${num(Number(z.kg) || 0)} kg`, z.seit ? fmtTag(z.seit) : '–'])), '');
  }

  const toJson = s => ({
    tag: s.tag, split: s.split, abgeschlossen: s.abgeschlossen, saetze: satzZahl(s),
    uebungen: s.uebungen.filter(u => u.saetze.length || u.notiz).map(u => ({ name: u.name, saetze: u.saetze, ...(u.notiz ? { notiz: u.notiz } : {}) })),
    ...(s.notiz ? { notiz: s.notiz } : {}),
  });

  return {
    file: FILE,
    md: L.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n',
    json: {
      training: {
        naechstes, zuletzt, naechstesWann: wann || null, naechstesId: nx ? nx.id : null,
        letztesWorkout: letztes ? letztes.tag : null,
        tageSeitLetztemWorkout: letztes ? daysBetween(letztes.tag, today) : null,
        sessionsMitSaetzen: sessions.length,
      },
      letzteWorkouts: sessions.slice(0, JSON_SESSIONS).map(toJson),
    },
  };
}
