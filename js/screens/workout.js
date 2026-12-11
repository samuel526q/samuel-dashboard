// Workout: das Training als Linie. Erster Knoten Warm-up, dann jede Übung ein Knoten. Die aktive Übung klappt auf:
// Name (Tipp = tauschen), Gewicht, Wiederholungen, Sätze als Punkte, − Satz / + Satz, RIR, Rekord, Notiz, letztes Mal.
// Änderungen im Gym gelten nur heute (wkt_<tag>); der Plan bleibt unverändert und kommt über Claude.
import * as W from '../features/workout.js';
import { esc, haptic, pulse, $, reducedMotion } from '../ui/dom.js';
import { hhmm } from '../core/day.js';
import { sunSvg, echo } from '../ui/sigil.js';

function skeleton() {
  const el = $('#s-workout');
  if (!el.firstElementChild) el.innerHTML = '<div class="scroll" id="sc-workout"><div class="line" id="ln-workout"></div></div>';
}

/** Welches Workout zeigt der Screen? Begonnenes > ausgewähltes > Workout des Tages. */
function current(A) {
  const c = A.content;
  const saved = W.normWkt(A.store.get(W.KEY(A.tag)));
  const wos = (c.workouts && c.workouts.workouts) || [];
  const m = A.model();
  const id = (saved && saved.workout) || A.ui.woPick || (m.wod && m.wod.due ? m.wod.id : null);
  const workout = wos.find(w => w.id === id) || null;
  const ort = (saved && saved.ort) || A.ui.woOrt || (c.plan && c.plan.ort) || 'gym';
  const wkt = saved || (workout ? W.planSession(workout, { ort, state: A.store.get(W.STATE) }) : null);
  return { workout, wkt, saved: !!saved, wos, m };
}
function save(A, wkt, opts) { A.store.set(W.KEY(A.tag), wkt, opts); }

export function render(A) {
  skeleton();
  const { workout, wkt, saved, wos } = current(A);
  const c = A.content;
  const el = $('#ln-workout');
  if (!c.workouts || !c.exercises) { el.innerHTML = headHtml('Workout', 'Inhalte fehlen') + '<p class="empty">Workouts oder Übungen sind nicht geladen. Unter Einstellungen steht, warum.</p>'; return; }
  if (!workout || !wkt) { el.innerHTML = freiHtml(A, wos); return; }
  const entwurf = c.plan && c.plan.entwurf;
  const n = wkt.uebungen.length;
  const sub = `${n} Übungen · ca. ${workout.minuten || 60} Min${entwurf ? ' · Entwurf' : ''}`;
  let html = headHtml(esc(workout.name), esc(sub), '', wkt.fertig ? '' : ortHtml(wkt, saved));
  let prevDone = false; // Kopf zählt nicht als erledigt: Linie bis zum ersten erledigten Knoten gestrichelt
  // Warm-up
  // Solange das Warm-up offen ist und noch kein Satz steht, ist das Warm-up „dran“ (danach die erste Übung)
  const wu = warmupOf(A, workout, wkt);
  const warmAktiv = !!wu && !wkt.fertig && !warmupDone(wkt, wu) && W.satzSumme(wkt) === 0;
  if (wu) { html += warmupHtml(A, wkt, wu, prevDone, warmAktiv); prevDone = warmupDone(wkt, wu); }
  const act = wkt.fertig || warmAktiv ? -1 : W.activeIdx(wkt);
  wkt.uebungen.forEach((u, i) => { html += exHtml(A, wkt, u, i, i === act, prevDone); prevDone = W.logged(u) >= u.zielSaetze; });
  if (!wkt.fertig) {
    html += `<div class="nd add-nd${prevDone ? ' prev-done' : ''}"><button class="knot" data-act="wo-ins-open" data-at="${n}" aria-label="Übung einfügen"><i></i></button>
      <div class="nd-b"><button class="nd-t" data-act="wo-ins-open" data-at="${n}">+ Übung einfügen</button>${A.ui.woIns === n ? insertHtml(A, wkt, n) : ''}</div></div>`;
    html += finishHtml(A, wkt, prevDone);
  } else html += doneHtml(A, wkt);
  html += `<div class="tail${wkt.fertig ? ' lit' : ''}"></div>`;
  el.innerHTML = html;
}

function headHtml(h1, sub, side = '', unter = '') {
  return `<div class="head small wo-head"><span class="head-orb sun-head">${sunSvg()}</span><div><h1>${h1}</h1>${echo(h1)}<div class="h-sub">${sub}</div>${unter ? `<div class="h-ort">${unter}</div>` : ''}</div>${side ? `<div class="h-side">${side}</div>` : ''}</div>`;
}
function ortHtml(wkt, saved) {
  if (saved && W.satzSumme(wkt) > 0) return '';
  return ['gym', 'zuhause'].map(o => `<button class="h-tab${wkt.ort === o ? ' on' : ''}" data-act="wo-ort" data-o="${o}" aria-pressed="${wkt.ort === o}">${o === 'gym' ? 'Gym' : 'Zuhause'}</button>`).join('');
}

function freiHtml(A, wos) {
  const m = A.model();
  const grund = m.wod.grund === 'wochenziel' ? 'Wochenziel erreicht.' : m.wod.grund === 'pause' ? 'Heute ist Pause vom Training.' : 'Heute ist kein Workout dran.';
  let html = headHtml('Workout', esc(grund));
  html += `<div class="para on-line dash">Wenn du trotzdem trainieren willst, such dir eins aus:</div>`;
  wos.forEach(w => {
    const ex = (w.bloecke || []).filter(b => b.id !== 'warmup').reduce((a, b) => a + (b.slots || []).length, 0);
    html += `<div class="nd"><button class="knot" data-act="wo-pick" data-id="${esc(w.id)}" aria-label="${esc(w.name)} starten"><i></i></button>
      <div class="nd-b"><button class="nd-t" data-act="wo-pick" data-id="${esc(w.id)}">${esc(w.name)}</button><div class="nd-s quiet">${esc(w.fokus || '')}${ex ? ` · ${ex} Übungen` : ''}</div></div></div>`;
  });
  return html + '<div class="tail"></div>';
}

// ── Warm-up ─────────────────────────────────────────────────────────────────────────
function warmupOf(A, workout, wkt) { return W.warmupSteps(workout, A.content.warmups, (wkt && wkt.ort) || 'gym', { exercises: A.content.exercises, equipment: W.homeEquipment(A.content.settings) }); }
const warmupDone = (wkt, wu) => wu.schritte.every(s => wkt.warmup.done[s.id]);
function stepName(A, s) { return s.name || W.exName(A.content.exercises, s.ex); }
const dosisKurz = s => String(s.dosis || (s.sek ? `${s.sek} s` : '')).split(', ')[0];
const dosisRest = s => [String(s.dosis || '').split(', ').slice(1).join(', '), s.notiz || ''].filter(Boolean).join(' · ');
function warmupHtml(A, wkt, wu, prevDone, aktiv) {
  const done = warmupDone(wkt, wu);
  const open = A.ui.woWarm ?? aktiv;
  const k = Object.keys(wkt.warmup.done).filter(id => wkt.warmup.done[id]).length;
  const steps = wu.schritte.map(s => `<button class="sub-nd wo-step${wkt.warmup.done[s.id] ? ' on' : ''}" data-act="wo-step" data-id="${esc(s.id)}" aria-pressed="${!!wkt.warmup.done[s.id]}"><i></i><span class="nm">${esc(stepName(A, s))}${dosisRest(s) ? `<small>${esc(dosisRest(s))}</small>` : ''}</span><span class="r">${esc(dosisKurz(s))}</span></button>`).join('');
  return `<div class="nd${done ? ' is-done' : ''}${aktiv ? ' is-active' : ''}${prevDone ? ' prev-done' : ''}${open ? ' open' : ''}" data-id="warmup">
    <button class="knot" data-act="wo-warm-all" aria-label="Warm-up ${done ? 'zurücknehmen' : 'erledigt'}"><i></i></button>
    <div class="nd-b"><button class="nd-t" data-act="wo-warm" aria-expanded="${open}">Warm-up <span class="dur">· ${esc(wu.titel)} · ${wu.minuten}&nbsp;Min</span></button>
    ${!done && k ? `<div class="nd-s quiet">${k} von ${wu.schritte.length}</div>` : ''}
    ${aktiv ? '<div class="nd-s quiet tipp">Schritte einzeln abhaken · Kreis\u00a0=\u00a0alles\u00a0erledigt</div>' : ''}
    <div class="panel">${open ? `${wu.entwurf ? '<div class="quiet">Entwurf' + (wu.notiz ? ' · ' + esc(wu.notiz) : '') + '</div>' : ''}<div class="steps">${steps}</div>` : ''}</div></div></div>`;
}

// ── Übung ───────────────────────────────────────────────────────────────────────────
function exHtml(A, wkt, u, i, active, prevDone) {
  const ex = W.exById(A.content.exercises, u.ex) || { name: u.ex };
  const n = W.logged(u), done = n >= u.zielSaetze;
  const open = A.ui.woOpen === i || (A.ui.woOpen == null && active);
  const ziel = `${u.zielSaetze} × ${W.repsText(u.reps, u.sek)}${u.proSeite ? '/Seite' : ''}${u.kg ? ` · ${fmtKg(u.kg)} kg` : ''}`;
  const tags = [u.getauscht ? `statt ${W.exName(A.content.exercises, u.getauscht)}` : '', u.eingefuegt ? 'eingefügt' : ''].filter(Boolean).join(' · ');
  const pr = u.saetze.some(s => s && s.pr);
  const aus = wkt.fertig && n === 0;
  const cls = ['nd', 'ex', done && 'is-done keep-s', active && 'is-active', prevDone && 'prev-done', open && 'open', aus && 'skipped'].filter(Boolean).join(' ');
  return `<div class="${cls}" data-i="${i}">
    <button class="knot" data-act="wo-open" data-i="${i}" aria-label="${esc(ex.name)} ${open ? 'zuklappen' : 'öffnen'}"><i></i></button>
    <div class="nd-b">
      <button class="nd-t" data-act="${open ? 'wo-swap-open' : 'wo-open'}" data-i="${i}">${esc(ex.name)}${open && !wkt.fertig ? ' <span class="dur swap-i" aria-hidden="true">⇄</span>' : ''}${pr ? ' <span class="pr">Rekord</span>' : ''}</button>
      <div class="nd-s${open ? '' : ' quiet'}">${aus ? 'ausgelassen · ' : n && !open && !done ? `${n} von ${u.zielSaetze} Sätzen · ` : ''}${esc(ziel)}${tags ? ` · ${esc(tags)}` : ''}</div>
      <div class="panel">${open ? `${u.hinweis ? `<p class="how">${esc(u.hinweis)}</p>` : ''}${panelHtml(A, wkt, u, i)}` : ''}</div>
    </div></div>`;
}
const saetze = n => `${n} ${n === 1 ? 'Satz' : 'Sätze'}`;
const fmtKg = kg => String(Math.round(kg * 100) / 100).replace('.', ',');

// ── Timer für Zeit-Übungen (Sekunden): nach Wanduhr, damit er auch nach Sperrbildschirm stimmt.
// Läuft er ab, wird der Satz mit dieser Dauer eingetragen.
const mmss = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const restOf = t => Math.max(0, t.dauer - Math.floor((Date.now() - t.start) / 1000));
let woTicker = null;
function woTick(A) {
  const t = A.ui.woTimer;
  if (!t) { clearInterval(woTicker); woTicker = null; return; }
  const rest = restOf(t);
  if (rest <= 0) {
    clearInterval(woTicker); woTicker = null; A.ui.woTimer = null;
    haptic([60, 40, 60]);
    A.actions['wo-log']({ dataset: { i: String(t.i) } }, { sek: t.dauer });
    return;
  }
  const el = document.querySelector(`[data-wo-timer="${t.i}"]`);
  if (el) el.textContent = mmss(rest);
  if (!woTicker) woTicker = setInterval(() => woTick(A), 1000);
}
function timerHtml(A, u, i, v) {
  if (!u.sek) return '';
  const tm = A.ui.woTimer && A.ui.woTimer.i === i ? A.ui.woTimer : null;
  return `<div class="big-t" data-wo-timer="${i}">${mmss(tm ? restOf(tm) : v.reps)}</div><div class="acts">${tm
    ? `<button class="act" data-act="wo-timer-stop" data-i="${i}"><u>abbrechen</u></button>`
    : `<button class="act" data-act="wo-timer" data-i="${i}"><u>Timer starten</u></button>`}</div>`;
}

function panelHtml(A, wkt, u, i) {
  if (A.ui.woSwap === i) return swapHtml(A, wkt, u, i);
  const v = A.ui.woVal && A.ui.woVal.i === i ? A.ui.woVal : W.vorschlag(u);
  const n = W.logged(u);
  const verlauf = (W.normState(A.store.get(W.STATE)).verlauf[W.stKey(u, wkt.ort)] || [])[0];
  const letztes = verlauf ? `<div class="quiet hist-l">Letztes Mal: ${verlauf.saetze.map(s => `${fmtKg(s.kg)}&nbsp;×&nbsp;${s.reps}`).join(', ')}</div>` : '';
  const sets = u.saetze.map((s, k) => s ? `<div class="set-l"><span>${k + 1}</span>${fmtKg(s.kg)}&nbsp;kg × ${s.reps}${s.rir != null ? ` <span class="quiet">· RIR ${s.rir}</span>` : ''}${s.pr ? ' <b class="pr">Rekord</b>' : ''}</div>` : '').join('');
  if (wkt.fertig) return `${sets}${letztes}`;
  // Punkte: erledigte gefüllt, der nächste offene trägt den Satz ein
  const dots = Array.from({ length: Math.max(u.zielSaetze, n) }, (_, k) => k < n
    ? `<span class="dot on" aria-label="Satz ${k + 1} erledigt"><i></i></span>`
    : k === n ? `<button class="dot next" data-act="wo-log" data-i="${i}" aria-label="Satz ${k + 1} eintragen"><i></i></button>`
      : `<span class="dot" aria-hidden="true"><i></i></span>`).join('');
  const last = u.saetze.length ? u.saetze[u.saetze.length - 1] : null;
  const rir = last ? `<div class="rir"><div class="lbl">Reserve nach Satz ${u.saetze.length} (RIR)</div><div class="rir-r">${['0', '1', '2', '3', '4+'].map(r => `<button class="${last.rir === r ? 'on' : ''}" data-act="wo-rir" data-i="${i}" data-k="${u.saetze.length - 1}" data-r="${r}" aria-pressed="${last.rir === r}"><b>${r}</b><i></i></button>`).join('')}</div></div>` : '';
  const einheit = u.sek ? 's' : 'Wdh';
  const mehr = A.ui.woMehr === i;
  const notizOffen = mehr || (u.notiz || '').trim();
  return `<div class="dots-row"><div class="dots">${dots}</div>
      <div class="satz-pm"><button data-act="wo-minus" data-i="${i}" aria-label="Satz weniger">−</button><span>Satz</span><button data-act="wo-plus" data-i="${i}" aria-label="Satz mehr">+</button></div></div>
    ${sets}${rir}
    <div class="stepper"><button data-act="wo-val" data-i="${i}" data-f="kg" data-d="-1" aria-label="Gewicht weniger">−</button><span><b>${fmtKg(v.kg)}</b> kg</span><button data-act="wo-val" data-i="${i}" data-f="kg" data-d="1" aria-label="Gewicht mehr">+</button></div>
    <div class="stepper"><button data-act="wo-val" data-i="${i}" data-f="reps" data-d="-1" aria-label="${einheit} weniger">−</button><span><b>${v.reps}</b> ${einheit}</span><button data-act="wo-val" data-i="${i}" data-f="reps" data-d="1" aria-label="${einheit} mehr">+</button></div>
    ${timerHtml(A, u, i, v)}
    <button class="main-act" data-act="wo-log" data-i="${i}">Satz ${n + 1} eintragen</button>
    ${letztes}
    <button class="act q mehr" data-act="wo-mehr" data-i="${i}" aria-expanded="${mehr}">${mehr ? 'weniger' : 'ändern …'}</button>
    ${mehr ? `<div class="mehr-l">
      ${u.saetze.length ? `<button class="act q" data-act="wo-undo" data-i="${i}">letzten Satz löschen</button>` : ''}
      <button class="act q" data-act="wo-swap-open" data-i="${i}">tauschen</button>
      <button class="act q" data-act="wo-ins-open" data-at="${i + 1}">danach einfügen</button>
      <button class="act q" data-act="wo-move" data-i="${i}" data-d="-1">nach oben</button>
      <button class="act q" data-act="wo-move" data-i="${i}" data-d="1">nach unten</button>
      <button class="act q" data-act="wo-del" data-i="${i}">heute weglassen</button></div>` : ''}
    ${A.ui.woIns === i + 1 ? insertHtml(A, wkt, i + 1) : ''}
    ${notizOffen ? `<textarea class="field small" data-in="wo-note" data-i="${i}" maxlength="500" placeholder="Notiz zur Übung …" aria-label="Notiz">${esc(u.notiz || '')}</textarea>` : ''}`;
}

function swapHtml(A, wkt, u, i) {
  const q = A.ui.woQ || '';
  const drin = new Set(wkt.uebungen.map(x => x.ex));
  const { oben: o, rest: r } = W.swapListe(A.content.exercises, u.ex, q, wkt.ort === 'zuhause' ? W.homeEquipment(A.content.settings) : null);
  const oben = o.filter(e => !drin.has(e.id)), rest = r.filter(e => !drin.has(e.id) || q);
  const row = e => `<button class="sub-nd wo-step" data-act="wo-swap" data-i="${i}" data-ex="${esc(e.id)}"><i></i><span class="nm">${esc(e.name)}</span>${drin.has(e.id) ? '<span class="r">schon im Training</span>' : ''}</button>`;
  return `<div class="lbl">${esc(W.exName(A.content.exercises, u.ex))} heute tauschen gegen</div>
    ${oben.length ? '<div class="quiet">gleiche Bewegung</div>' : ''}${oben.slice(0, 8).map(row).join('') || '<p class="quiet">Keine Alternative mit gleicher Bewegung.</p>'}
    <input class="field" data-in="wo-q" placeholder="Alle Übungen durchsuchen …" value="${esc(q)}" aria-label="Übung suchen">
    ${q ? rest.slice(0, 12).map(row).join('') : ''}
    <div class="acts"><button class="act q" data-act="wo-swap-close" data-i="${i}">abbrechen</button></div>`;
}
function insertHtml(A, wkt, at) {
  const q = A.ui.woQ || '';
  const drin = new Set(wkt.uebungen.map(x => x.ex));
  const eq = wkt.ort === 'zuhause' ? W.homeEquipment(A.content.settings) : null;
  const list = W.exList(A.content.exercises).filter(e => !drin.has(e.id) && (!eq || W.homeOk(A.content.exercises, e.id, eq)) && (!q || e.name.toLowerCase().includes(q.trim().toLowerCase()))).slice(0, q ? 14 : 8);
  return `<div class="ins">
    <input class="field" data-in="wo-q" placeholder="Übung suchen …" value="${esc(q)}" aria-label="Übung suchen">
    ${list.map(e => `<button class="sub-nd wo-step" data-act="wo-ins" data-at="${at}" data-ex="${esc(e.id)}"><i></i><span class="nm">${esc(e.name)}</span></button>`).join('')}
    <div class="acts"><button class="act q" data-act="wo-ins-close">abbrechen</button></div></div>`;
}

function finishHtml(A, wkt, prevDone) {
  const n = W.satzSumme(wkt);
  const ask = A.ui.woFinish;
  return `<div class="nd fin${prevDone ? ' prev-done' : ''}${ask ? ' open' : ''}">
    <button class="knot" data-act="wo-finish" aria-label="Workout abschließen"><i></i></button>
    <div class="nd-b"><button class="nd-t" data-act="wo-finish">Workout abschließen</button>
    <div class="nd-s quiet">${n ? `${saetze(n)} eingetragen` : 'noch keine Sätze'}</div>
    <div class="panel">${ask ? (n ? `<p>Abschließen? ${saetze(n)}. Danach steht das Training fest und die Ziele für nächstes Mal werden berechnet.</p>
      <div class="acts"><button class="act" data-act="wo-finish-ja"><u>ja, abschließen</u></button><button class="act q" data-act="wo-finish-nein">noch nicht</button></div>`
      : '<p class="quiet">Noch keine Sätze – nichts abzuschließen.</p>') : ''}</div></div></div>`;
}
function doneHtml(A, wkt) {
  const ch = (wkt.progression || []).filter(c => c.type === 'up');
  return `<div class="nd is-done keep-s prev-done fin"><span class="knot"><i></i></span><div class="nd-b"><div class="nd-t">Abgeschlossen${wkt.fertigAt ? ` · ${hhmm(new Date(wkt.fertigAt))}` : ''}</div>
    <div class="nd-s">${saetze(W.satzSumme(wkt))}</div>${ch.length ? `<div class="lbl">Nächstes Mal mehr</div>${ch.map(c => `<div class="set-l">${esc(W.exName(A.content.exercises, c.ex))} → ${fmtKg(c.kg)}&nbsp;kg</div>`).join('')}` : ''}</div></div>`;
}

// ── Aktionen ────────────────────────────────────────────────────────────────────────
export function init(A) {
  const get = () => current(A);
  const upd = (fn, opts) => { const { wkt } = get(); if (!wkt) return; save(A, fn(wkt), opts); A.render(true); };
  A.actions['wo-pick'] = el => { A.ui.woPick = el.dataset.id; A.ui.woOpen = null; A.render(true); };
  A.actions['wo-ort'] = el => {
    const { workout, saved } = get(); const o = el.dataset.o;
    A.ui.woOrt = o;
    if (saved && workout) save(A, { ...W.planSession(workout, { ort: o, state: A.store.get(W.STATE) }), warmup: W.normWkt(A.store.get(W.KEY(A.tag))).warmup });
    A.render(true);
  };
  A.actions['wo-open'] = el => { const i = +el.dataset.i; A.ui.woOpen = A.ui.woOpen === i ? -1 : i; A.ui.woSwap = null; A.ui.woIns = null; A.ui.woVal = null; A.ui.woMehr = null; A.render(true); };
  A.actions['wo-warm'] = () => { const { wkt, workout } = get(); const wu = warmupOf(A, workout, wkt); const open = A.ui.woWarm ?? (wu && !warmupDone(wkt, wu) && W.satzSumme(wkt) === 0); A.ui.woWarm = !open; A.render(true); };
  A.actions['wo-step'] = el => upd(w => { const x = structuredClone(w); x.warmup.done[el.dataset.id] = !x.warmup.done[el.dataset.id]; return x; });
  A.actions['wo-warm-all'] = () => upd(w => {
    const wu = warmupOf(A, get().workout, w); const x = structuredClone(w); if (!wu) return x;
    const all = warmupDone(x, wu); wu.schritte.forEach(s => { x.warmup.done[s.id] = !all; });
    if (!all) { A.ui.woWarm = false; A.ui.woOpen = null; haptic(14); setTimeout(() => pulse($('#sc-workout'), document.querySelector('#ln-workout .nd[data-id="warmup"]'), document.querySelector('#ln-workout .nd.ex.is-active')), 0); }
    return x;
  });
  A.actions['wo-val'] = el => {
    const i = +el.dataset.i; const { wkt } = get(); const u = wkt.uebungen[i];
    const v = A.ui.woVal && A.ui.woVal.i === i ? A.ui.woVal : { i, ...W.vorschlag(u) };
    const d = +el.dataset.d;
    if (el.dataset.f === 'kg') v.kg = Math.max(0, Math.round((v.kg + d * W.wIncr(v.kg + (d < 0 ? -0.01 : 0))) * 100) / 100);
    else v.reps = Math.max(1, v.reps + d * (u.sek ? 5 : 1));
    A.ui.woVal = { ...v, i }; haptic(4); A.render(true);
  };
  A.actions['wo-timer'] = el => {
    const i = +el.dataset.i; const { wkt } = get(); const u = wkt.uebungen[i];
    const v = A.ui.woVal && A.ui.woVal.i === i ? A.ui.woVal : W.vorschlag(u);
    A.ui.woTimer = { i, start: Date.now(), dauer: v.reps }; haptic(12); A.render(true); woTick(A);
  };
  A.actions['wo-timer-stop'] = () => { A.ui.woTimer = null; woTick(A); A.render(true); };
  A.actions['wo-log'] = (el, ev) => {
    const i = +el.dataset.i; const { wkt } = get(); const u = wkt.uebungen[i];
    if (A.ui.woTimer && A.ui.woTimer.i === i) { A.ui.woTimer = null; woTick(A); }
    let v = A.ui.woVal && A.ui.woVal.i === i ? A.ui.woVal : W.vorschlag(u);
    if (ev && ev.sek) v = { ...v, reps: ev.sek };
    const w = W.logSet(wkt, i, v, A.store.get(W.STATE));
    save(A, w); A.ui.woVal = null; haptic(18);
    const fertig = W.logged(w.uebungen[i]) >= w.uebungen[i].zielSaetze;
    if (fertig) A.ui.woOpen = null;
    A.render(true);
    if (fertig) {
      const from = document.querySelector(`#ln-workout .nd.ex[data-i="${i}"]`);
      const to = document.querySelector('#ln-workout .nd.ex.is-active') || document.querySelector('#ln-workout .nd.fin');
      pulse($('#sc-workout'), from, to);
      if (to) setTimeout(() => to.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' }), 350);
    }
  };
  A.actions['wo-mehr'] = el => { const i = +el.dataset.i; A.ui.woMehr = A.ui.woMehr === i ? null : i; A.render(true); };
  A.actions['wo-undo'] = el => upd(w => W.undoSet(w, +el.dataset.i));
  A.actions['wo-rir'] = el => upd(w => W.setRir(w, +el.dataset.i, +el.dataset.k, el.dataset.r));
  A.actions['wo-plus'] = el => upd(w => W.plusSatz(w, +el.dataset.i));
  A.actions['wo-minus'] = el => upd(w => W.minusSatz(w, +el.dataset.i));
  A.actions['wo-move'] = el => { const i = +el.dataset.i, to = i + +el.dataset.d; A.ui.woOpen = Math.max(0, to); upd(w => W.move(w, i, to)); };
  A.actions['wo-del'] = el => { A.ui.woOpen = null; A.ui.woMehr = null; upd(w => W.remove(w, +el.dataset.i)); };
  A.actions['wo-swap-open'] = el => { A.ui.woSwap = +el.dataset.i; A.ui.woQ = ''; A.render(true); };
  A.actions['wo-swap-close'] = () => { A.ui.woSwap = null; A.render(true); };
  A.actions['wo-swap'] = el => { A.ui.woSwap = null; A.ui.woVal = null; haptic(12); upd(w => W.swap(w, +el.dataset.i, el.dataset.ex, A.store.get(W.STATE))); };
  A.actions['wo-ins-open'] = el => { const at = +el.dataset.at; A.ui.woIns = A.ui.woIns === at ? null : at; A.ui.woQ = ''; A.render(true); };
  A.actions['wo-ins-close'] = () => { A.ui.woIns = null; A.render(true); };
  A.actions['wo-ins'] = el => { const at = +el.dataset.at; A.ui.woIns = null; A.ui.woOpen = at; haptic(12); upd(w => W.insert(w, at, el.dataset.ex, A.content.exercises, A.store.get(W.STATE))); };
  A.inputs['wo-q'] = el => {
    A.ui.woQ = el.value;
    // Liste neu zeichnen, Fokus im Suchfeld behalten
    const pos = el.selectionStart; A.render(true);
    const f = document.querySelector('#ln-workout [data-in="wo-q"]'); if (f) { f.focus(); try { f.setSelectionRange(pos, pos); } catch { /* */ } }
  };
  A.inputs['wo-note'] = el => { const { wkt } = get(); save(A, W.setNotiz(wkt, +el.dataset.i, el.value), { soon: 800 }); };
  A.actions['wo-finish'] = () => { A.ui.woFinish = !A.ui.woFinish; A.render(true); };
  A.actions['wo-finish-nein'] = () => { A.ui.woFinish = false; A.render(true); };
  A.actions['wo-finish-ja'] = () => {
    const { wkt } = get(); if (!wkt || !W.satzSumme(wkt)) return;
    const st0 = W.migrateRecords(A.store.get(W.STATE), A.store.get('wo_records'), A.content.exercises);
    const { wkt: w, state } = W.finish(wkt, st0, A.tag);
    save(A, w); A.store.set(W.STATE, state);
    A.ui.woFinish = false; A.ui.woOpen = null; haptic([40, 30, 60]);
    A.render(true);
  };

  // Halten & ziehen: Übung lang drücken, dann an die neue Stelle ziehen (nur heute)
  const root = $('#s-workout');
  let hold = null, drag = null;
  const nodes = () => [...root.querySelectorAll('#ln-workout .nd.ex')];
  root.addEventListener('pointerdown', ev => {
    const t = ev.target.closest('.nd.ex > .nd-b > .nd-t, .nd.ex > .knot'); if (!t || get().wkt?.fertig) return;
    const nd = t.closest('.nd.ex');
    clearTimeout(hold);
    hold = setTimeout(() => {
      drag = { nd, from: +nd.dataset.i, y0: ev.clientY, to: +nd.dataset.i };
      nd.classList.add('dragging'); haptic(20);
    }, 420);
  });
  const stopHold = () => clearTimeout(hold);
  root.addEventListener('pointermove', ev => {
    if (!drag) { if (hold && Math.abs(ev.movementY) > 6) stopHold(); return; }
    const dy = ev.clientY - drag.y0;
    drag.nd.style.transform = `translateY(${dy}px)`;
    let to = 0;
    for (const n of nodes()) { if (n === drag.nd) continue; const r = n.getBoundingClientRect(); if (ev.clientY > r.top + r.height / 2) to++; }
    drag.to = to;
  });
  root.addEventListener('touchmove', ev => { if (drag) ev.preventDefault(); }, { passive: false });
  const end = () => {
    stopHold(); if (!drag) return;
    const { from, to, nd } = drag; drag = null;
    nd.classList.remove('dragging'); nd.style.transform = '';
    A.ui.suppressClick = true; setTimeout(() => { A.ui.suppressClick = false; }, 50);
    if (from !== to) { A.ui.woOpen = null; upd(w => W.move(w, from, to)); haptic(14); } else A.render(true);
  };
  root.addEventListener('pointerup', end); root.addEventListener('pointercancel', end);
  root.addEventListener('click', ev => { if (A.ui.suppressClick) { ev.stopPropagation(); ev.preventDefault(); } }, true);
}

export function enter(A, prev, anim) {
  const l = $('#ln-workout');
  if (anim === 'bend' && l && !reducedMotion()) { l.classList.remove('reveal'); void l.offsetWidth; l.classList.add('reveal'); setTimeout(() => l.classList.remove('reveal'), 900); }
  const a = $('#ln-workout .nd.ex.is-active');
  if (a) { const r = a.getBoundingClientRect(); if (r.bottom > innerHeight - 140) $('#sc-workout').scrollTop += r.top - innerHeight * 0.3; }
}
