// Heute: Kopf mit Sonne und Fortschritt, darunter die Routinen als Zeilen. Die Ranke wächst von der Sonne bis zur letzten
// erledigten Routine (ui/nacht.js). Abhaken per Tipp oder durch Ziehen des Knotens nach rechts. Logik (Panels, Timer) wie v4.1.
import { shift, hhmm, minOf, minutesUntil, dauerText } from '../core/day.js';
import * as R from '../features/routine.js';
import * as Reha from '../features/reha.js';
import { esc, haptic, ringSvg, $, reducedMotion } from '../ui/dom.js';
import { tabSonne } from '../ui/sigil.js';
import { header, before, stamp, trace } from '../ui/nacht.js';
import { zeile, sektion, markiere, sekAus, starteTimer, stoppeTimer, timerLaeuft } from '../ui/zeile.js';

const PANEL_TYPES = new Set(['doses', 'timer', 'mood', 'knie', 'journal', 'top3_morgen']);
const TIMER_KEY = 'v4_timer';

// ── Gerüst (einmal), damit Scroll-Positionen beim Neuzeichnen bleiben ───────────────
function skeleton() {
  const el = $('#s-heute');
  if (el.firstElementChild) return;
  el.innerHTML = `<div class="scroll hb-sc" id="sc-heute"><div class="hb" id="ln-heute"><svg class="hb-svg" id="hb-svg" aria-hidden="true"></svg><div class="hb-body" id="hb-body"></div><div class="hb-rest" id="hb-rest" aria-live="polite"></div></div></div>`;
}

export function render(A) {
  skeleton();
  const m = A.model();
  const body = $('#hb-body');
  header($('#ln-heute'), A, m);
  const html = listHtml(A, m) + routinenHtml(A);
  if (html !== S.html) {
    const alt = before(body);
    body.innerHTML = html; S.html = html;
    stamp(body.querySelectorAll('.hb-row'));
    trace(alt);
  }
  $('#hb-rest').textContent = m.total ? (m.allDone ? 'für heute genug.' : `noch ${m.total - m.done} offen`) : '';
  trace();
  tick(A);
}

/** To-Dos als eigener Tab (Runde 4: im Sternbild ein eigener Orb, kein Pager mehr unter Heute). */
export const Todos = {
  render(A) {
    const el = $('#s-todos');
    if (!el.firstElementChild) el.innerHTML = '<div class="scroll" id="sc-todos"><div class="line" id="ln-todos"></div></div>';
    const list = $('#ln-todos'), html = todosHtml(A);
    if (list._html !== html) { list.innerHTML = html; list._html = html; } // unverändert = nichts neu aufbauen
  },
};

// ── Routinen ────────────────────────────────────────────────────────────────────────
function listHtml(A, m) {
  if (!A.content.routines) return `<p class="hb-note">Routinen sind nicht geladen. Unter Einstellungen steht, warum.</p>`;
  const log = A.log(), phase = A.phase();
  let html = '<div class="hb-list">', prevDone = true;
  m.blocks.forEach(b => {
    if (!(b.nodes.length || b.id === 'tag')) return;
    // Nur der aktuelle Tagesabschnitt (und einer mit der nächsten offenen Routine) ist offen; der Rest schrumpft auf eine Statuszeile
    const pflicht = b.nodes.filter(n => !n.optional), fertig = pflicht.filter(n => n.done).length;
    const auf = A.ui.blkOpen && A.ui.blkOpen[b.id] != null ? A.ui.blkOpen[b.id] : b.state === 'now' || b.nodes.some(n => n.active);
    const status = `${pflicht.length ? `${fertig}/${pflicht.length}` : ''}${b.ab && b.state === 'later' ? ` · ab ${esc(b.ab)}` : ''}`.replace(/^ · /, '');
    if (!auf) { html += `<button class="hb-blk zu${b.state === 'past' ? ' past' : ''}" data-act="blk" data-id="${esc(b.id)}" aria-expanded="false"><span>${esc(b.title)}</span><span class="st">${status}</span></button>`; prevDone = prevDone && fertig === pflicht.length; return; }
    html += `<button class="hb-blk${b.state === 'now' ? ' now' : ''}" data-act="blk" data-id="${esc(b.id)}" aria-expanded="true"><span>${esc(b.title)}</span><span class="st">${status}</span></button>`;
    if (b.id === 'tag' && !m.wod.due) {
      const t = m.wod.grund === 'wochenziel' ? 'Training: Wochenziel erreicht' : m.wod.grund === 'pause' ? 'Training: heute Pause' : '';
      if (t) html += `<div class="hb-note">${t}</div>`;
    }
    b.nodes.forEach(n => {
      html += nodeHtml(A, n, b, prevDone, log);
      prevDone = n.done || n.optional && prevDone;
      if (n.id === 'aufstehen') for (const h of b.hinweise) html += `<div class="hb-note">${esc(h.text)}</div>`;
    });
    if (b.id === 'tag') html += tagAufgaben(A);
    if (b.schlaf) html += bedHtml(A, b, phase);
  });
  return html + '</div>';
}

/** Bis zu drei Aufgaben für heute direkt im Tag, abhakbar wie im Aufgaben-Tab. */
function tagAufgaben(A) {
  const items = ((A.content.todos && A.content.todos.items) || []).filter(it => it.heute).slice(0, 3);
  if (!items.length) return '';
  const haken = (A.store.get('todo_haken') || {}).items || {};
  return `<div class="daytasks"><button data-act="to-todos" class="more2">heute vor <span>↗</span></button>${items.map(it => {
    const d = !!haken[it.id] && !haken[it.id].rueckgaengig;
    return `<button aria-pressed="${d}" data-act="todo" data-id="${esc(it.id)}" class="daytask"><i></i><span>${esc(anzeige(it.text))}</span></button>`;
  }).join('')}</div>`;
}

function isOpen(A, n) {
  const o = A.ui.open[n.id];
  if (o !== undefined) return o;
  return !!n.active && PANEL_TYPES.has(n.type);
}

const NOW_RING = ''; // Runde 4: „jetzt“ zeigt die rote Raute am Knoten
function nodeHtml(A, n, b, prevDone, log) {
  const open = PANEL_TYPES.has(n.type) && isOpen(A, n);
  const cls = ['nd', 'hb-row', n.done && 'is-done', n.active && 'is-active', prevDone && 'prev-done', open && 'open',
    b.state === 'later' && !n.done && 'later', n.type === 'workout' && n.active && 'nx'].filter(Boolean).join(' ');
  const e = log.items[n.id] || {};
  const zeit = n.done && e.t ? hhmm(new Date(e.t)) : '';
  let dur = n.dauer || (n.minuten ? `${n.minuten} min` : '');
  if (n.type === 'dose') { const s = (A.content.supplements.items || []).find(x => x.id === n.ref); if (s && s.dosis) dur = s.dosis; }
  // „+“ nie am Zeilenende: „Medikament / + Supplements“
  let label = esc(n.label).replace(/ \+ /g, ' +&nbsp;'), sub = '';
  if (n.type === 'workout') {
    const w = n.workoutInfo || {};
    label = `Workout · ${esc(n.workoutName || '')}`;
    dur = '';
    const ex = (w.bloecke || []).filter(bl => bl.id !== 'warmup').reduce((a, bl) => a + (bl.slots || []).length, 0);
    const info = `${ex ? `${ex} Übungen · ` : ''}${w.minuten ? `ca. ${w.minuten} Min` : ''}`.replace(/ · $/, '');
    sub = n.done ? '' : info;
  } else if (n.active) {
    sub = n.hint || '';
  } else if (n.type === 'doses' && n.sub && !n.done) {
    const k = n.sub.filter(s => s.done).length;
    if (k) sub = `${k} von ${n.sub.length}`;
  } else if (n.optional && !n.done) sub = n.hint || 'optional';
  const detail = [zeit, dur, sub].filter(Boolean).map(esc).join(' · ');
  const knotLabel = n.type === 'workout' ? `Workout öffnen` : PANEL_TYPES.has(n.type) && n.type !== 'doses' && n.type !== 'timer' ? `${n.label} öffnen` : `${n.label} ${n.done ? 'zurücknehmen' : 'abhaken'}`;
  return `<div class="${cls}" data-id="${esc(n.id)}">${n.active ? '<span class="hb-glow" aria-hidden="true"></span>' : ''}
    <button class="knot" data-act="knot" data-id="${esc(n.id)}" aria-label="${esc(knotLabel)}" aria-pressed="${n.done}"><i></i></button>
    <div class="nd-b">
      <button class="nd-t" data-act="tap" data-id="${esc(n.id)}"${n.done ? '' : ' data-hold="knot"'} aria-expanded="${open}"><span class="hb-l">${n.active ? NOW_RING : ''}${label}</span></button>
      ${detail ? `<div class="nd-s">${detail}</div>` : ''}
      ${PANEL_TYPES.has(n.type) ? `<div class="panel">${open ? panelHtml(A, n, log) : ''}</div>` : ''}
    </div></div>`;
}


// ── Routinen-Sammlung (Dehnen, Warm-ups): aufklappbar unter den Habits, für morgens und im Gym ──────
// Unterpunkte = Gruppen der Warm-up-Bibliothek, darin jede Routine; aufgeklappt sind ihre Schritte abhakbar.
// Gespeichert wie im Körper-Tab: log_<tag>.warmups[kategorie] = { v, done: { schritt: true } }.
const gruppeVon = k => (/mobil|dehn|stretch/i.test(`${k.id} ${k.titel}`) ? 'dehnroutinen' : 'warm-ups');
const warmLog = A => { const l = A.log(); return l.warmups && typeof l.warmups === 'object' ? l.warmups : {}; };
const variante = (k, wl) => (wl[k.id] && k.varianten[wl[k.id].v] ? wl[k.id].v : Object.keys(k.varianten)[0]);
const schrittName = (A, s) => s.name || (((A.content.exercises && A.content.exercises.exercises) || []).find(e => e.id === s.ex) || {}).name || s.ex;
function routinenHtml(A) {
  const kats = (A.content.warmups && A.content.warmups.kategorien) || [];
  if (!kats.length) return '';
  const wl = warmLog(A), gruppen = new Map();
  let fertigGesamt = 0;
  for (const k of kats) {
    const g = gruppeVon(k); if (!gruppen.has(g)) gruppen.set(g, []);
    const vid = variante(k, wl), v = k.varianten[vid], st = wl[k.id] || {};
    const n = v.schritte.filter(x => st.done && st.done[x.id]).length;
    if (n === v.schritte.length) fertigGesamt++;
    gruppen.get(g).push({ k, vid, v, st, n });
  }
  const sortiert = [...gruppen.entries()].sort((a, b) => (a[0] === 'dehnroutinen' ? -1 : b[0] === 'dehnroutinen' ? 1 : 0));
  const body = sortiert.map(([g, list]) => sektion(A, 'heute-r', {
    id: g, titel: g, status: `${list.filter(r => r.n === r.v.schritte.length).length}/${list.length}`,
    body: list.map(r => routineHtml(A, r)).join(''),
  })).join('');
  return sektion(A, 'heute', { id: 'routinen', titel: 'routinen', status: `${fertigGesamt}/${kats.length} heute`, body, cls: 'hb-sek' });
}
function routineHtml(A, { k, vid, v, st, n }) {
  const open = A.ui.rtOpen === k.id, done = n === v.schritte.length;
  let body = '';
  if (open) {
    const vs = Object.keys(k.varianten);
    if (vs.length > 1) body += `<div class="pick">${vs.map(x => `<button class="${x === vid ? 'on' : ''}" data-act="wu-var" data-k="${esc(k.id)}" data-v="${esc(x)}" aria-pressed="${x === vid}">${esc(x)} · ${k.varianten[x].minuten} min</button>`).join('')}</div>`;
    if (k.notiz) body += A.ui.rtInfo === k.id ? `<p class="zr-info">${esc(k.notiz)}</p>` : `<button class="zr-more" data-act="rt-info" data-k="${esc(k.id)}"><u>notiz</u></button>`;
    body += v.schritte.map(x => {
      const key = `rt|${k.id}|${x.id}`, sek = sekAus(x.dosis, x.sek), d = !!(st.done && st.done[x.id]);
      return zeile({ key, act: 'rt-step', hold: sek && !d ? 'rt-sofort' : null, data: { k: k.id, id: x.id }, label: schrittName(A, x), detail: esc(x.dosis || ''), done: d, timer: sek });
    }).join('');
  }
  return zeile({ key: `rt|${k.id}`, act: 'wu-all', tap: 'rt-open', data: { k: k.id }, label: k.titel, detail: esc(`${v.minuten} min · ${n}/${v.schritte.length}`), done, open, body });
}

// ── Ranke ───────────────────────────────────────────────────────────────────────────
// Kopf, Knoten und Ranke zeichnet ui/nacht.js; hier nur der zuletzt gerenderte Stand und das Nachmessen.
const S = { html: '' };
/** Beim Betreten von Heute wird die Liste neu aufgebaut. */
export function prepare() { S.html = ''; const svg = $('#hb-svg'); if (svg) delete svg.dataset.geometry; }
function initDraw(A) {
  const again = () => { if (A.screen === 'heute') trace(); };
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(again);
  let rt = null;
  addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(again, 120); });
  if (window.ResizeObserver) {
    let ro = null, rh = 0;
    const neu = () => { const hb = $('#ln-heute'); if (!hb || ro) return; ro = new ResizeObserver(() => { const h = hb.offsetHeight; if (h === rh) return; rh = h; requestAnimationFrame(again); }); ro.observe(hb); };
    neu(); setTimeout(neu, 500);
  }
}

function panelHtml(A, n, log) {
  const e = log.items[n.id] || {};
  switch (n.type) {
    case 'doses': {
      const sub = n.sub || [], nx = sub.find(s => !s.done);
      return sub.map(s => zeile({ key: `d|${n.id}|${s.id}`, act: 'dose', data: { id: n.id, sid: s.id }, label: s.label, detail: esc(s.dosis || ''), done: s.done, now: n.active && s === nx })).join('')
        + (sub.length ? `<button class="zr-more" data-act="knot" data-id="${esc(n.id)}"><u>${n.done ? 'alle zurücknehmen' : 'alle genommen'}</u></button>` : '<p class="quiet">Keine aktiven Supplements für diese Zeit.</p>');
    }
    case 'timer': {
      const tm = timerOf(A, n.id);
      const rest = tm ? Math.max(0, tm.dauer - Math.floor((Date.now() - tm.start) / 1000)) : (n.minuten || 10) * 60;
      if (n.done && !tm) return `<div class="quiet">erledigt${e.t ? ` um ${hhmm(new Date(e.t))}` : ''}</div>`;
      return `<div class="big-t" data-timer="${esc(n.id)}">${mmss(rest)}</div><div class="acts">${tm
        ? `<button class="act" data-act="t-stop" data-id="${esc(n.id)}"><u>abbrechen</u></button>`
        : `<button class="act" data-act="t-start" data-id="${esc(n.id)}" data-min="${n.minuten || 10}"><u>starten</u></button><button class="act q" data-act="knot" data-id="${esc(n.id)}"><u>erledigt</u></button>`}</div>`;
    }
    case 'mood': {
      const md = log.mood || {};
      return slideHtml('stimmung', 'Stimmung', md.stimmung, 1, 10, 'schwer', 'leicht')
        + slideHtml('energie', 'Energie', md.energie, 1, 10, 'leer', 'voll');
    }
    case 'journal':
      return `<textarea class="field" data-in="journal" maxlength="4000" placeholder="Was war heute? Was nimmst du mit?" aria-label="Journal">${esc(log.journal || '')}</textarea>`;
    case 'top3_morgen': {
      const t3 = norm3(A.store.get(`top3_${shift(A.tag, 1)}`));
      return t3.map((x, i) => `<div class="sub-nd${x.t.trim() ? ' on' : ''}"><i></i><input class="in3" data-in="top3" data-i="${i}" maxlength="140" placeholder="Punkt ${i + 1}" value="${esc(x.t)}" aria-label="Punkt ${i + 1} für morgen"></div>`).join('');
    }
    case 'knie': return knieHtml(A);
    default: return '';
  }
}

function slideHtml(name, title, v, min, max, lo, hi) {
  const has = v != null && v !== '';
  const pct = has ? ((v - min) / (max - min)) * 100 : 0;
  const ticks = Array.from({ length: max - min + 1 }, (_, i) => `<span class="tick" style="left:${(i / (max - min)) * 100}%"></span>`).join('');
  return `<div class="lbl">${title}</div>
    <div class="slide" data-slide="${name}" data-min="${min}" data-max="${max}" role="slider" aria-label="${title}" aria-valuemin="${min}" aria-valuemax="${max}"${has ? ` aria-valuenow="${v}"` : ''} tabindex="0">
      ${ticks}<span class="fill" style="width:${pct}%"></span>${has ? `<span class="kn" style="left:${pct}%"></span>` : ''}</div>
    <div class="slide-h"><span>${lo}</span><b>${has ? v : ''}</b><span>${hi}</span></div>`;
}

// ── Knie-Check (gleiche Werte wie bisher, schreibt reha_<tag>) ───────────────────────
function knieHtml(A) {
  const day = Reha.normDay(A.store.get(Reha.KEY(A.tag)));
  const L = day.log, bremse = Reha.bremse(A.content.reha);
  const pick = (f, opts) => `<div class="pick" role="group">${opts.map(([v, l]) => `<button class="${L[f] === v ? 'on' : ''}" data-act="knie" data-f="${f}" data-v="${v}" aria-pressed="${L[f] === v}">${l}</button>`).join('')}</div>`;
  const flags = `<div class="pick" role="group">${[['wade', 'Wade warm/rot/hart'], ['fieber', 'Fieber']].map(([f, l]) => `<button class="${day.flags[f] ? 'on' : ''}" data-act="knie-flag" data-f="${f}" aria-pressed="${!!day.flags[f]}">${l}</button>`).join('')}</div>`;
  const warn = [];
  if (day.flags.wade || day.flags.fieber) warn.push('Warnzeichen gemeldet: bitte heute ärztlich abklären lassen. Heute nur ruhige Streckung, keine Belastung.');
  if (L.pain != null && L.pain > bremse - 1 && L.pain >= 4) warn.push(`Schmerz ${L.pain}/10: heute nichts, was über 3/10 geht. Ruhig strecken, Rest Pause.`);
  return `<div class="lbl">Quad-Pop im Seitenvergleich</div>${pick('quad_pop', Reha.KNIE.quad_pop)}
    <div class="lbl">Streckung</div>${pick('ext_trend', Reha.KNIE.ext_trend)}
    <div class="lbl">Gangbild</div>${pick('gait', Reha.KNIE.gait)}
    <div class="lbl">Schwellung</div>${pick('swelling', Reha.KNIE.swelling)}
    ${slideHtml('pain', 'Schmerz', L.pain, 0, 10, 'keiner', 'stark')}
    <div class="lbl">Warnzeichen</div>${flags}
    <textarea class="field" data-in="knie-note" maxlength="1000" placeholder="Notiz zum Knie …" aria-label="Notiz zum Knie">${esc(L.note || '')}</textarea>
    ${warn.map(w => `<p class="warn-l">${esc(w)}</p>`).join('')}
    <div class="acts"><button class="act" data-act="knie-save"><u>${day.logged ? 'Knie-Check aktualisieren' : 'Knie-Check eintragen'}</u></button></div>`;
}

function bedHtml(A, b, phase) {
  const ziel = (A.content.settings && A.content.settings.schlafZiel) || '23:00';
  const ab = b.ab || '20:00';
  let span = minOf(ziel) - minOf(ab); if (span <= 0) span += 1440;
  const now = new Date();
  const abend = phase === 'abend' || phase === 'nacht';
  const rest = minutesUntil(now, ziel);
  const ratio = abend ? Math.max(0, Math.min(1, 1 - rest / span)) : 0;
  const text = !abend ? `Schlafenszeit ${ziel}` : rest > 0 ? `Schlafenszeit ${ziel} · noch ${dauerText(rest)}` : `Schlafenszeit ${ziel} · Licht aus`;
  return `<div class="bed">${ringSvg('bed-ring', ratio, 44)}<span>${text}</span></div>`;
}

// ── To-Dos ──────────────────────────────────────────────────────────────────────────
/** Anzeige-Text: Klammern mit Dateipfaden weglassen (ganz lesbar beim Aufklappen). */
const anzeige = t => String(t).replace(/\s*\((?=[^)]*(?:\/|\.md|\[C\]))[^)]*\)/g, '').replace(/\s*→\s*[^\s]*\/\S*/g, '').trim() || String(t);
const todoOrb = tabSonne('todos'); // einmal erzeugen: jede neue Verlaufs-ID würde die Liste neu aufbauen
function todosHtml(A) {
  const td = A.content.todos;
  const haken = (A.store.get('todo_haken') || {}).items || {};
  const items = (td && td.items) || [];
  const isDone = id => !!(haken[id] && !haken[id].rueckgaengig);
  const offen = items.filter(x => !isDone(x.id)).length;
  let html = `<div class="head small"><button class="head-orb sun-head" data-act="home" aria-label="Zurück zum Sternbild">${todoOrb}</button>
    <div><h1>aufgaben</h1><div class="h-sub">${td ? `${offen} offen` : 'noch keine daten'}</div></div></div>`;
  if (!td) return html + `<p class="empty">noch keine daten</p>`;
  const groups = [];
  for (const it of items) {
    const g = it.heute ? 'heute' : String(it.gruppe || 'weitere').toLowerCase();
    let grp = groups.find(x => x.name === g);
    if (!grp) groups.push(grp = { name: g, items: [] });
    grp.items.push(it);
  }
  groups.sort((a, b) => (b.name === 'heute') - (a.name === 'heute'));
  // Akkordeon: standardmäßig die erste Gruppe mit offenen Punkten
  const def = (groups.find(g => g.items.some(x => !isDone(x.id))) || groups[0] || {}).name || null;
  A.ui.sekDef = A.ui.sekDef || {}; A.ui.sekDef.todos = def;
  for (const g of groups) {
    const n = g.items.filter(x => !isDone(x.id)).length;
    const nx = g.items.find(x => !isDone(x.id));
    const body = g.items.map(it => {
      const d = isDone(it.id), kurz = anzeige(it.text), voll = A.ui.todoOpen === it.id;
      const lang = kurz !== String(it.text) || kurz.length > 48;
      const info = voll && lang ? `<p class="zr-info">${esc(it.text)}</p>` : '';
      return zeile({ key: `td|${it.id}`, act: 'todo', tap: lang ? 'todo-open' : 'todo', hold: d ? null : 'todo', data: { id: it.id },
        label: kurz, detail: '', done: d, now: it === nx && g.name === def, open: voll, body: info, cls: 'td' });
    }).join('');
    html += sektion(A, 'todos', { id: g.name, titel: g.name, status: n ? `${n} offen` : 'erledigt', body, def });
  }
  html += `<div class="tail"></div>`;
  return html;
}

// ── Timer nach Wanduhr (B15): läuft weiter, auch wenn die App im Hintergrund war ────
function timers() { try { const t = JSON.parse(localStorage.getItem(TIMER_KEY)); return t && typeof t === 'object' ? t : null; } catch { return null; } }
function timerOf(A, id) { const t = timers(); return t && t.id === id && t.tag === A.tag ? t : null; }
const mmss = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
let ticker = null;
function tick(A) {
  const t = timers();
  if (!t || t.tag !== A.tag) { clearInterval(ticker); ticker = null; if (t) localStorage.removeItem(TIMER_KEY); return; }
  const rest = t.dauer - Math.floor((Date.now() - t.start) / 1000);
  if (rest <= 0) {
    localStorage.removeItem(TIMER_KEY); clearInterval(ticker); ticker = null;
    A.setLog(l => (l.items[t.id] && l.items[t.id].done ? l : R.toggleCheck(l, t.id)));
    haptic([60, 40, 60]);
    A.ui.open[t.id] = false;
    A.render(true);
    return;
  }
  const el = document.querySelector(`[data-timer="${t.id}"]`);
  if (el) el.textContent = mmss(rest);
  if (!ticker) ticker = setInterval(() => tick(A), 1000);
}

const norm3 = a => { const r = Array.isArray(a) ? a.slice(0, 3).map(x => ({ t: String((x && x.t) || ''), done: !!(x && x.done) })) : []; while (r.length < 3) r.push({ t: '', done: false }); return r; };

// ── Aktionen ────────────────────────────────────────────────────────────────────────
function nodeById(A, id) { return A.model().nodes.find(n => n.id === id); }

/** Nach dem Abhaken: das neue Segment + Knoten zeichnen sich (draw). Ist alles durch, geht es danach zurück zum Orb. */
function afterCheck(A, id, wasDone) {
  A.render(true);
  const m = A.model();
  const n = m.nodes.find(x => x.id === id);
  if (!n || wasDone || !n.done) return;
  haptic(16);
  if (m.allDone) {
    // erst wachsen Ranke, Haken und Strich zu Ende (rund 1 s), dann zurück zur vollen Sonne
    setTimeout(() => { if (A.screen === 'heute') A.go('start', { anim: 'home' }); }, 1600);
  }
}

export function init(A) {
  initDraw(A);
  A.actions.knot = el => {
    const n = nodeById(A, el.dataset.id); if (!n) return;
    const was = n.done;
    if (n.type === 'workout') return A.go('workout', { anim: 'bend' });
    if (n.type === 'doses') { A.setLog(l => R.toggleDoses(l, n.id, (n.sub || []).map(s => s.id))); return afterCheck(A, n.id, was); }
    if (n.type === 'check' || n.type === 'dose' || n.type === 'timer' || n.type === 'flow') {
      if (n.type === 'timer' && timerOf(A, n.id)) localStorage.removeItem(TIMER_KEY);
      A.setLog(l => R.toggleCheck(l, n.id));
      return afterCheck(A, n.id, was);
    }
    A.ui.open[n.id] = !isOpen(A, n); A.render(true);
  };
  A.actions.tap = el => {
    const n = nodeById(A, el.dataset.id); if (!n) return;
    if (PANEL_TYPES.has(n.type)) { A.ui.open[n.id] = !isOpen(A, n); return A.render(true); }
    A.actions.knot(el);
  };
  A.actions.dose = el => {
    const n = nodeById(A, el.dataset.id); if (!n) return;
    const was = n.done;
    const s0 = (n.sub || []).find(x => x.id === el.dataset.sid);
    if (s0 && !s0.done) markiere(`d|${n.id}|${s0.id}`);
    A.setLog(l => R.toggleDose(l, n.id, el.dataset.sid, (n.sub || []).map(s => s.id)));
    haptic(10);
    afterCheck(A, n.id, was);
  };
  A.actions['t-start'] = el => {
    localStorage.setItem(TIMER_KEY, JSON.stringify({ id: el.dataset.id, tag: A.tag, start: Date.now(), dauer: (+el.dataset.min || 10) * 60 }));
    haptic(12); A.render(true);
  };
  A.actions['t-stop'] = () => { localStorage.removeItem(TIMER_KEY); A.render(true); };

  // Tagesabschnitte auf/zu
  A.actions.blk = el => { A.ui.blkOpen = A.ui.blkOpen || {}; A.ui.blkOpen[el.dataset.id] = el.getAttribute('aria-expanded') !== 'true'; haptic(6); A.render(true); };
  // Routinen-Sammlung: Routine aufklappen, Schritte abhaken (Zeit-Schritte: Tippen startet den Timer, lang drücken = sofort)
  const setWarm = fn => A.setLog(l => { const x = structuredClone(l); x.warmups = x.warmups && typeof x.warmups === 'object' ? x.warmups : {}; fn(x.warmups); return x; });
  const stepSet = (k, id, an) => setWarm(w => { const e = w[k] = w[k] || {}; e.done = e.done || {}; if (an) e.done[id] = true; else delete e.done[id]; });
  const stepDone = (k, id) => { const e = warmLog(A)[k]; return !!(e && e.done && e.done[id]); };
  const stepOf = (k, id) => { const kat = ((A.content.warmups && A.content.warmups.kategorien) || []).find(x => x.id === k); if (!kat) return null; return kat.varianten[variante(kat, warmLog(A))].schritte.find(x => x.id === id) || null; };
  const hake = (k, id) => { markiere(`rt|${k}|${id}`); stepSet(k, id, true); haptic(14); A.render(true); };
  A.actions['rt-open'] = el => { A.ui.rtOpen = A.ui.rtOpen === el.dataset.k ? null : el.dataset.k; A.ui.rtInfo = null; A.render(true); };
  A.actions['rt-info'] = el => { A.ui.rtInfo = el.dataset.k; A.render(true); };
  A.actions['rt-step'] = el => {
    const { k, id } = el.dataset, key = `rt|${k}|${id}`;
    if (stepDone(k, id)) { stepSet(k, id, false); return A.render(true); }
    const x = stepOf(k, id), sek = x && sekAus(x.dosis, x.sek);
    if (!sek) return hake(k, id);
    if (timerLaeuft(key)) return stoppeTimer(A);
    starteTimer(A, key, sek, () => hake(k, id));
  };
  A.actions['rt-sofort'] = el => { const { k, id } = el.dataset; if (timerLaeuft(`rt|${k}|${id}`)) stoppeTimer(); hake(k, id); };
  A.actions['to-todos'] = () => A.go('todos', { anim: 'swipe', dir: 1 });
  A.actions['to-heute'] = () => A.go('heute', { anim: 'swipe', dir: -1 });

  A.inputs.journal = el => A.setLog(l => ({ ...l, journal: el.value }), { soon: 800 });
  A.inputs.top3 = el => {
    const k = `top3_${shift(A.tag, 1)}`;
    const a = norm3(A.store.get(k)); a[+el.dataset.i].t = el.value;
    A.store.set(k, a, { soon: 800 });
  };

  // To-Dos: Haken in todo_haken (App schreibt), der Sync-Dienst trägt sie in die Liste ein
  A.actions['todo-open'] = el => { const id = el.dataset.id; A.ui.todoOpen = A.ui.todoOpen === id ? null : id; A.render(true); };
  A.actions.todo = el => {
    const id = el.dataset.id;
    const it = ((A.content.todos && A.content.todos.items) || []).find(x => x.id === id); if (!it) return;
    const h = A.store.get('todo_haken') || {};
    const items = { ...(h.items || {}) };
    const cur = items[id];
    items[id] = cur && !cur.rueckgaengig ? { ...cur, rueckgaengig: true, t: new Date().toISOString() } : { t: new Date().toISOString(), tag: A.tag, text: it.text };
    A.store.set('todo_haken', { ...h, items });
    if (!(cur && !cur.rueckgaengig)) { haptic(14); markiere(`td|${id}`); }
    A.render(true);
  };

  // Knie-Check
  const rehaDay = () => Reha.normDay(A.store.get(Reha.KEY(A.tag)));
  const saveReha = (day, opts) => A.store.set(Reha.KEY(A.tag), day, opts);
  A.actions.knie = el => { const d = rehaDay(); const f = el.dataset.f; let v = el.dataset.v; if (f === 'swelling') v = +v; d.log[f] = d.log[f] === v ? null : v; saveReha(d); A.render(true); };
  A.actions['knie-flag'] = el => { const d = rehaDay(); d.flags[el.dataset.f] = !d.flags[el.dataset.f]; saveReha(d); haptic(20); A.render(true); };
  A.inputs['knie-note'] = el => { const d = rehaDay(); d.log.note = el.value; saveReha(d, { soon: 800 }); };
  A.actions['knie-save'] = async () => {
    const d = rehaDay(); const was = d.logged;
    d.logged = true; d.ts = new Date().toISOString();
    saveReha(d);
    const plan = A.content.reha;
    if (plan) {
      const tracks = A.store.get('reha_tracks') || Reha.defaultTracks(plan, A.tag);
      A.store.set('reha_xp', Reha.nextXp(A.store.get('reha_xp'), A.tag, d, plan, tracks));
      // Level-Entscheidung nur mit vollständigem Verlauf (14 Tage), sonst keine (wie bisher)
      const tage = Array.from({ length: 14 }, (_, i) => shift(A.tag, i - 13));
      if (await A.loadMore(tage.map(Reha.KEY))) {
        const chron = tage.map(t => ({ tag: t, data: t === A.tag ? d : A.store.get(Reha.KEY(t)) || null }));
        const tr = structuredClone(tracks);
        A.ui.rehaNotices = Reha.evaluate(plan, tr, chron, A.tag).concat(A.ui.rehaNotices || []);
        A.store.set('reha_tracks', tr);
      }
    }
    A.ui.open.knie = false;
    afterCheck(A, 'knie', was);
  };

  // Text-Knoten (Journal, 3 Punkte): erledigt beim Verlassen des Felds → Puls / Rückzug wie beim Abhaken
  const root = $('#s-heute');
  const textNode = el => el && el.closest && el.closest('#ln-heute .nd[data-id]');
  root.addEventListener('focusin', ev => {
    const nEl = textNode(ev.target); if (!nEl || !ev.target.matches('[data-in="top3"],[data-in="journal"]')) return;
    if (A.ui.focusNode !== nEl.dataset.id) { const n = nodeById(A, nEl.dataset.id); A.ui.focusNode = nEl.dataset.id; A.ui.focusDone = !!(n && n.done); }
  });
  root.addEventListener('focusout', ev => {
    const nEl = textNode(ev.target); if (!nEl || !ev.target.matches('[data-in="top3"],[data-in="journal"]')) return;
    const id = nEl.dataset.id;
    setTimeout(() => {
      const a = document.activeElement;
      if (a && textNode(a) && textNode(a).dataset.id === id) return; // nur Feld gewechselt
      const was = A.ui.focusDone; A.ui.focusNode = null;
      afterCheck(A, id, was);
    }, 0);
  });

  // Regler (Stimmung, Energie, Schmerz): ziehen oder tippen, gespeichert beim Loslassen
  let drag = null;
  const valAt = (sl, x) => { const r = sl.getBoundingClientRect(), min = +sl.dataset.min, max = +sl.dataset.max; return Math.round(min + Math.max(0, Math.min(1, (x - r.left) / r.width)) * (max - min)); };
  const show = (sl, v) => {
    const min = +sl.dataset.min, max = +sl.dataset.max, pct = ((v - min) / (max - min)) * 100;
    let kn = sl.querySelector('.kn'); if (!kn) { kn = document.createElement('span'); kn.className = 'kn'; sl.appendChild(kn); }
    kn.style.left = `${pct}%`; sl.querySelector('.fill').style.width = `${pct}%`;
    const b = sl.nextElementSibling && sl.nextElementSibling.querySelector('b'); if (b) b.textContent = v;
  };
  const commit = (name, v) => {
    if (name === 'pain') { const d = rehaDay(); d.log.pain = v; saveReha(d); }
    else A.setLog(l => ({ ...l, mood: { ...(l.mood || {}), [name]: v, t: new Date().toISOString() } }));
    const n = nodeById(A, 'stimmung');
    A.render(true);
    if (name === 'stimmung' && n && !n.done) afterCheck(A, n.id, false);
  };
  root.addEventListener('pointerdown', ev => {
    const sl = ev.target.closest('.slide'); if (!sl) return;
    drag = { sl, v: valAt(sl, ev.clientX), last: null };
    sl.setPointerCapture(ev.pointerId); show(sl, drag.v);
  });
  root.addEventListener('pointermove', ev => {
    if (!drag) return;
    const v = valAt(drag.sl, ev.clientX);
    if (v !== drag.v) { drag.v = v; show(drag.sl, v); haptic(4); }
  });
  const end = () => { if (!drag) return; const { sl, v } = drag; drag = null; commit(sl.dataset.slide, v); };
  root.addEventListener('pointerup', end); root.addEventListener('pointercancel', () => { drag = null; A.render(true); });
  root.addEventListener('keydown', ev => {
    const sl = ev.target.closest && ev.target.closest('.slide'); if (!sl) return;
    const d = ev.key === 'ArrowRight' || ev.key === 'ArrowUp' ? 1 : ev.key === 'ArrowLeft' || ev.key === 'ArrowDown' ? -1 : 0; if (!d) return;
    ev.preventDefault();
    const cur = +(sl.getAttribute('aria-valuenow') ?? Math.round((+sl.dataset.min + +sl.dataset.max) / 2));
    commit(sl.dataset.slide, Math.max(+sl.dataset.min, Math.min(+sl.dataset.max, cur + d)));
  });
}

// ── Übergänge ──────────────────────────────────────────────────────────────────────
export function enter(A) {
  const sc = $('#sc-heute');
  // Aktiven Knoten in Sicht holen (abends liegt er weiter unten): erst den Kopf zeigen, dann weich nach unten
  const act = $('#ln-heute .is-active');
  if (!act) return;
  const unten = innerHeight - 170, r = act.getBoundingClientRect();
  if (r.bottom <= unten || r.top < innerHeight * 0.6) return; // steht schon gut lesbar da: Kopf mit Datum nicht wegschieben
  const ziel = sc.scrollTop + r.bottom - unten + 24;
  if (reducedMotion()) { sc.scrollTop = ziel; return; }
  setTimeout(() => { if (A.screen === 'heute' && sc.scrollTop < 4) sc.scrollTo({ top: ziel, behavior: 'smooth' }); }, 700); // erst landet die Sonne
}
