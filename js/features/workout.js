// Workout-Logik (rein, ohne DOM). Plan kommt aus Inhalten (cfg_workouts, cfg_exercises, cfg_plan), die App schreibt nur:
//   wkt_<tag>  = das heutige Training (Übungen mit Übungs-ids, Sätze, Tausch/Einfügen/Entfernen/Reihenfolge – nur heute)
//   wo_state   = Ziele je Übungs-id (Doppelprogression), Rekorde, kurzer Verlauf
// Der Plan selbst ändert sich in der App nie („ab jetzt tauschen“ gibt es nur über Claude / die Inhalts-Dateien).
export const KEY = tag => `wkt_${tag}`;
export const STATE = 'wo_state';

const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
export const exList = exercises => (exercises && exercises.exercises) || [];
export const exById = (exercises, id) => exList(exercises).find(e => e.id === id) || null;
export const exName = (exercises, id) => (exById(exercises, id) || {}).name || id;
export const wIncr = kg => (kg < 10 ? 1.25 : 2.5);
export const repsText = (r, sek) => (sek ? `${sek} s` : !r ? '' : r.min === r.max ? `${r.min}` : `${r.min}–${r.max}`);

export function normState(v) {
  const s = isObj(v) ? structuredClone(v) : {};
  for (const k of ['ziele', 'records', 'verlauf']) if (!isObj(s[k])) s[k] = {};
  return s;
}

/** Übung aus einem Plan-Slot (Ort: gym/zuhause). Ziel-kg: Progressionsstand vor Plan-Vorgabe. */
function fromSlot(slot, block, ort, state) {
  const ex = ort === 'zuhause' && slot.zuhause ? slot.zuhause : slot.ex;
  const ziel = state.ziele[ex] || {};
  return {
    slot: slot.id, block: block.id, ex, zielSaetze: slot.saetze || 3, reps: slot.reps || null, sek: slot.sek || null,
    proSeite: !!slot.proSeite, prio: slot.prio ?? null, kg: ziel.kg ?? slot.kg ?? null, saetze: [], notiz: '',
  };
}

/** Frisches Training aus dem Plan (noch nicht gespeichert – gespeichert wird erst beim ersten Eintrag, B7). */
export function planSession(workout, { ort = 'gym', state } = {}) {
  const st = normState(state);
  const uebungen = [];
  // Block „warmup“ (Primer des Workouts) gehört zum Warm-up-Knoten, nicht zu den Übungen
  for (const b of (workout && workout.bloecke) || []) if (b.id !== 'warmup') for (const s of b.slots || []) uebungen.push(fromSlot(s, b, ort, st));
  return { workout: workout ? workout.id : null, ort, fertig: false, notiz: '', uebungen, warmup: { done: {} } };
}

const dauer = sek => (sek >= 120 && sek % 60 === 0 ? `${sek / 60} Min` : `${sek} s`);
/** Warm-up-Knoten: passende Kategorie aus der Bibliothek (workout.warmup, erste Variante) + eigene Primer des Workouts
 *  (Block „warmup“), Übungen nicht doppelt. null, wenn es nichts aufzuwärmen gibt. */
export function warmupSteps(workout, warmups, ort = 'gym') {
  if (!workout) return null;
  const kat = ((warmups && warmups.kategorien) || []).find(k => k.id === workout.warmup) || null;
  const v = kat ? kat.varianten[Object.keys(kat.varianten)[0]] : null;
  const schritte = v ? v.schritte.map(x => ({ ...x })) : [];
  const da = new Set(schritte.map(x => x.ex).filter(Boolean));
  const blk = (workout.bloecke || []).find(b => b.id === 'warmup');
  for (const sl of (blk && blk.slots) || []) {
    const ex = ort === 'zuhause' && sl.zuhause ? sl.zuhause : sl.ex;
    if (da.has(ex)) continue;
    da.add(ex);
    const n = sl.saetze || 1;
    const was = sl.sek ? dauer(sl.sek) : repsText(sl.reps);
    schritte.push({ id: sl.id, ex, dosis: `${n > 1 ? `${n} × ` : ''}${was}${sl.proSeite ? '/Seite' : ''}${sl.kg ? ` · ${sl.kg} kg` : ''}`, notiz: sl.notiz || '' });
  }
  if (!schritte.length) return null;
  return {
    titel: kat ? kat.titel : 'Aufwärmen', entwurf: !!(kat && kat.entwurf), notiz: (kat && kat.notiz) || '',
    minuten: v ? v.minuten : Math.max(3, schritte.length * 2), schritte,
  };
}

export function normWkt(v) {
  if (!isObj(v) || !Array.isArray(v.uebungen)) return null;
  const w = structuredClone(v);
  w.uebungen = w.uebungen.filter(isObj).map(u => ({ saetze: [], notiz: '', ...u, saetze: Array.isArray(u.saetze) ? u.saetze : [] }));
  if (!isObj(w.warmup)) w.warmup = { done: {} };
  if (!isObj(w.warmup.done)) w.warmup.done = {};
  return w;
}

export const logged = u => u.saetze.filter(s => s && s.reps != null).length;
/** Aktive Übung: erste, deren Satzziel noch nicht erreicht ist. */
export const activeIdx = w => w.uebungen.findIndex(u => logged(u) < u.zielSaetze);
export const satzSumme = w => w.uebungen.reduce((n, u) => n + logged(u), 0);

/** Vorschlag für den nächsten Satz: letzter Satz heute, sonst Ziel. */
export function vorschlag(u) {
  const last = [...u.saetze].reverse().find(s => s && s.reps != null);
  const reps = last ? last.reps : u.reps ? u.reps.max : u.sek ? u.sek : 8;
  return { kg: last ? last.kg : u.kg ?? 0, reps };
}

/** Ist der Satz ein neuer Rekord (B21: gegen den Stand VOR diesem Satz, auch gegen frühere Sätze heute)? */
export function istPR(state, exId, set, heute = []) {
  if (!set || !(set.kg > 0) || typeof set.reps !== 'number') return false;
  const rec = normState(state).records[exId];
  const best = [rec, ...heute].filter(Boolean).reduce((b, s) => (!b || s.kg > b.kg || (s.kg === b.kg && s.reps > b.reps) ? s : b), null);
  if (!best) return false; // erster Eintrag überhaupt ist kein „Rekord“-Moment
  return set.kg > best.kg || (set.kg === best.kg && set.reps > best.reps);
}

// ── Änderungen (geben neue Objekte zurück) ────────────────────────────────────────────
const cp = w => structuredClone(w);
export function logSet(w0, i, { kg, reps }, state, now = Date.now()) {
  const w = cp(w0); const u = w.uebungen[i];
  const heute = u.saetze.filter(s => s && s.reps != null);
  const set = { kg: +kg || 0, reps: +reps, rir: null, t: new Date(now).toISOString() };
  if (istPR(state, u.ex, set, heute)) set.pr = true;
  u.saetze.push(set);
  if (!w.start) w.start = set.t;
  return w;
}
export function setRir(w0, i, k, rir) { const w = cp(w0); const s = w.uebungen[i].saetze[k]; if (s) s.rir = s.rir === rir ? null : rir; return w; }
export function undoSet(w0, i) { const w = cp(w0); w.uebungen[i].saetze.pop(); return w; }
export function plusSatz(w0, i) { const w = cp(w0); w.uebungen[i].zielSaetze = Math.min(12, w.uebungen[i].zielSaetze + 1); return w; }
export function minusSatz(w0, i) {
  const w = cp(w0); const u = w.uebungen[i];
  if (u.zielSaetze > 1) u.zielSaetze--;
  while (logged(u) > u.zielSaetze) u.saetze.pop();
  return w;
}
export function setNotiz(w0, i, text) { const w = cp(w0); if (i == null) w.notiz = text; else w.uebungen[i].notiz = text; return w; }
/** Tauschen nur für heute. Ziel-kg vom Progressionsstand der neuen Übung. */
export function swap(w0, i, exId, state) {
  const w = cp(w0); const u = w.uebungen[i];
  if (u.ex === exId) return w;
  u.getauscht = u.getauscht || u.ex;
  u.ex = exId; u.kg = normState(state).ziele[exId]?.kg ?? null; u.saetze = [];
  if (u.getauscht === exId) delete u.getauscht;
  return w;
}
export function insert(w0, at, exId, exercises, state) {
  const w = cp(w0); const e = exById(exercises, exId) || {};
  const v = e.vorgabe || {};
  w.uebungen.splice(Math.max(0, Math.min(at, w.uebungen.length)), 0, {
    slot: null, block: 'extra', ex: exId, zielSaetze: v.saetze || 3, reps: v.reps || null, sek: v.sek || null, proSeite: false,
    prio: null, kg: normState(state).ziele[exId]?.kg ?? null, saetze: [], notiz: '', eingefuegt: true,
  });
  return w;
}
export function remove(w0, i) { const w = cp(w0); const [u] = w.uebungen.splice(i, 1); if (u && u.slot) (w.entfernt = w.entfernt || []).push(u.slot); return w; }
export function move(w0, from, to) {
  const w = cp(w0); if (from === to || from < 0 || from >= w.uebungen.length) return w;
  const [u] = w.uebungen.splice(from, 1); w.uebungen.splice(Math.max(0, Math.min(to, w.uebungen.length)), 0, u); return w;
}

/** Tausch-Liste: Alternativen + gleiches Bewegungsmuster zuerst, dann alles andere (Pool, gefiltert per Suche). */
export function swapListe(exercises, exId, suche = '') {
  const cur = exById(exercises, exId) || {};
  const q = suche.trim().toLowerCase();
  const all = exList(exercises).filter(e => e.id !== exId && (!q || e.name.toLowerCase().includes(q)));
  const alt = new Set(cur.alternativen || []);
  const oben = all.filter(e => alt.has(e.id) || (cur.muster && e.muster === cur.muster));
  const rest = all.filter(e => !oben.includes(e));
  return { oben, rest };
}

// ── Abschluss: Doppelprogression (aus v3 übernommen), Rekorde, Verlauf ─────────────────
/** Neues Ziel für eine Übung: oben im Wdh-Bereich (RIR ≥ 1) oder Reserve (RIR ≥ 2) → mehr Gewicht, sonst angleichen. */
export function progression(u) {
  const sets = u.saetze.filter(s => s && s.reps != null && s.kg > 0);
  if (!sets.length || u.sek) return null;
  const topKg = Math.max(...sets.map(s => s.kg));
  const atTop = sets.filter(s => s.kg === topKg);
  const topReps = Math.max(...atTop.map(s => (typeof s.reps === 'number' ? s.reps : 0)));
  const rirs = atTop.map(s => s.rir).filter(v => v != null && v !== '').map(Number);
  const minRir = rirs.length ? Math.min(...rirs) : null;
  const hitTop = !!(u.reps && topReps >= u.reps.max);
  if ((hitTop && (minRir == null || minRir >= 1)) || (minRir != null && minRir >= 2)) return { type: 'up', kg: Math.round((topKg + wIncr(topKg)) * 4) / 4 };
  return { type: 'match', kg: topKg };
}

export function finish(w0, state0, tag, now = Date.now()) {
  const w = cp(w0); const st = normState(state0);
  const changes = [];
  for (const u of w.uebungen) {
    const p = progression(u);
    if (p && p.kg !== (st.ziele[u.ex] || {}).kg) { st.ziele[u.ex] = { kg: p.kg, seit: tag }; changes.push({ ex: u.ex, ...p }); }
    for (const s of u.saetze) {
      if (!s || !(s.kg > 0) || typeof s.reps !== 'number') continue;
      const r = st.records[u.ex];
      if (!r || s.kg > r.kg || (s.kg === r.kg && s.reps > r.reps)) st.records[u.ex] = { kg: s.kg, reps: s.reps, tag };
    }
    const done = u.saetze.filter(s => s && s.reps != null).map(s => ({ kg: s.kg, reps: s.reps, rir: s.rir ?? null }));
    if (done.length) st.verlauf[u.ex] = [{ tag, saetze: done }, ...(st.verlauf[u.ex] || []).filter(v => v.tag !== tag)].slice(0, 3);
  }
  w.fertig = true; w.fertigAt = new Date(now).toISOString();
  w.progression = changes;
  return { wkt: w, state: st, changes };
}

/** Einmalige Übernahme alter Rekorde (wo_records, nach Namen) in wo_state (nach Übungs-id). */
export function migrateRecords(state0, woRecords, exercises) {
  const st = normState(state0);
  if (st._migriert || !isObj(woRecords)) return st;
  for (const [name, r] of Object.entries(woRecords)) {
    const e = exList(exercises).find(x => x.name === name || (x.legacy && (x.legacy.namen || []).includes(name)));
    if (e && isObj(r) && r.kg > 0 && !st.records[e.id]) st.records[e.id] = { kg: r.kg, reps: r.reps, tag: r.date || null };
  }
  st._migriert = 'v4-1';
  return st;
}
