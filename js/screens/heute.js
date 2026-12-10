// Heute: die Tageslinie. Nur Routinen hängen an der Linie (Morgen → Tag → Abend), erledigt = gefüllter Punkt,
// die Linie ist bis dorthin hell; offen = Ring auf gestrichelter Linie; jetzt = großer Ring mit Punkt + eine Zeile.
// Alles klappt direkt an der Linie auf (keine Pop-ups). Seitlich wischen → To-Dos.
import { shift, hhmm, minOf, minutesUntil, dauerText } from '../core/day.js';
import * as R from '../features/routine.js';
import * as Reha from '../features/reha.js';
import { esc, haptic, pulse, animate, ringSvg, $, $$, reducedMotion } from '../ui/dom.js';

const PANEL_TYPES = new Set(['doses', 'timer', 'mood', 'knie', 'journal', 'top3_morgen']);
// Eine leise Zeile unter dem aktiven Knoten: was genau zu tun ist
const TIPP = {
  check: 'tippen = erledigt', dose: 'tippen = erledigt', flow: 'tippen = erledigt', timer: 'Timer starten oder Kreis tippen',
  doses: 'einzeln abhaken · Kreis = alle genommen', mood: 'auf die Linie tippen oder ziehen',
  knie: 'durchgehen, unten eintragen', journal: 'ein paar Sätze reichen', top3_morgen: 'drei Punkte für morgen',
};
const TIMER_KEY = 'v4_timer';

// ── Gerüst (einmal), damit Scroll-Positionen beim Neuzeichnen bleiben ───────────────
function skeleton() {
  const el = $('#s-heute');
  if (el.firstElementChild) return;
  el.innerHTML = `<div class="pager" id="pager">
    <section class="pane" id="pane-heute" aria-label="Heute"><div class="scroll" id="sc-heute"><div class="line" id="ln-heute"></div></div></section>
    <section class="pane" id="pane-todos" aria-label="To-Dos"><div class="scroll" id="sc-todos"><div class="line" id="ln-todos"></div></div></section>
  </div>`;
}

export function render(A) {
  skeleton();
  const m = A.model();
  $('#ln-heute').innerHTML = lineHtml(A, m);
  $('#ln-todos').innerHTML = todosHtml(A);
  tick(A);
}

// ── Linie ───────────────────────────────────────────────────────────────────────────
function lineHtml(A, m) {
  const log = A.log();
  const phase = A.phase();
  const head = `<div class="head"><button class="head-orb" data-act="home" aria-label="Zurück zum Orb"></button>
    <div><h1>Heute</h1><div class="h-sub">${m.total ? `${m.done} von ${m.total}` : 'nichts geplant'}</div></div>
    <div class="h-side"><button class="h-tab" data-act="to-todos">To-Dos →</button></div></div>`;
  if (!A.content.routines) return head + `<p class="empty">Routinen sind nicht geladen. Unter Einstellungen steht, warum.</p>`;
  let html = head, prevDone = true;
  m.blocks.forEach((b, bi) => {
    const sichtbar = b.nodes.length || b.id === 'tag';
    if (!sichtbar) return;
    if (bi > 0) {
      const zeit = b.ab ? ` <span class="quiet">ab ${esc(b.ab)}</span>` : '';
      html += `<div class="mark${prevDone ? ' lit' : ''}${b.state === 'now' ? ' now' : ''}">${esc(b.title)}${zeit}</div>`;
    }
    if (b.id === 'tag' && !m.wod.due) {
      const t = m.wod.grund === 'wochenziel' ? 'Training: Wochenziel erreicht' : m.wod.grund === 'pause' ? 'Training: heute Pause' : '';
      if (t) html += `<div class="hint-l${prevDone ? ' lit' : ''}">${t}</div>`;
    }
    b.nodes.forEach(n => {
      html += nodeHtml(A, n, b, prevDone, log);
      prevDone = n.done || n.optional && prevDone;
      if (n.id === 'aufstehen') for (const h of b.hinweise) html += `<div class="hint-l${prevDone ? ' lit' : ''}">${esc(h.text)}</div>`;
    });
    if (b.schlaf) html += bedHtml(A, b, phase);
  });
  html += `<div class="tail${prevDone ? ' lit' : ''}"></div>`;
  return html;
}

function isOpen(A, n) {
  const o = A.ui.open[n.id];
  if (o !== undefined) return o;
  return !!n.active && PANEL_TYPES.has(n.type);
}

function nodeHtml(A, n, b, prevDone, log) {
  const open = PANEL_TYPES.has(n.type) && isOpen(A, n);
  const cls = ['nd', n.done && 'is-done', n.active && 'is-active', prevDone && 'prev-done', open && 'open',
    b.state === 'later' && !n.done && 'later', n.type === 'workout' && n.active && 'nx'].filter(Boolean).join(' ');
  const e = log.items[n.id] || {};
  const zeit = n.done && e.t ? `<span class="tval">${hhmm(new Date(e.t))}</span>` : '';
  let dur = n.dauer || (n.minuten ? `${n.minuten} Min` : '');
  if (n.type === 'dose') { const s = (A.content.supplements.items || []).find(x => x.id === n.ref); if (s && s.dosis) dur = s.dosis; }
  // „+“ nie am Zeilenende: „Medikament / + Supplements“
  let label = esc(n.label).replace(/ \+ /g, ' +&nbsp;'), sub = '', tipp = '';
  if (n.type === 'workout') {
    const w = n.workoutInfo || {};
    label = n.active ? `→ Workout · ${esc(n.workoutName || '')}` : `Workout · ${esc(n.workoutName || '')}`;
    dur = '';
    const ex = (w.bloecke || []).filter(bl => bl.id !== 'warmup').reduce((a, bl) => a + (bl.slots || []).length, 0);
    const info = `${ex ? `${ex} Übungen · ` : ''}${w.minuten ? `ca. ${w.minuten} Min` : ''}`.replace(/ · $/, '');
    sub = n.done ? 'erledigt' : n.active ? `Als Nächstes · ${info}` : info;
    if (n.active) tipp = 'tippen = Workout öffnen';
  } else if (n.active) {
    tipp = TIPP[n.type] || '';
    sub = n.hint || '';
  } else if (n.type === 'doses' && n.sub && !n.done) {
    const k = n.sub.filter(s => s.done).length;
    if (k) sub = `${k} von ${n.sub.length}`;
  } else if (n.optional && !n.done) sub = n.hint || 'optional';
  const knotLabel = n.type === 'workout' ? `Workout öffnen` : PANEL_TYPES.has(n.type) && n.type !== 'doses' && n.type !== 'timer' ? `${n.label} öffnen` : `${n.label} ${n.done ? 'zurücknehmen' : 'abhaken'}`;
  return `<div class="${cls}" data-id="${esc(n.id)}">
    <button class="knot" data-act="knot" data-id="${esc(n.id)}" aria-label="${esc(knotLabel)}" aria-pressed="${n.done}"><i></i></button>
    <div class="nd-b">
      <button class="nd-t" data-act="tap" data-id="${esc(n.id)}" aria-expanded="${open}">${zeit}${label}${dur ? ` <span class="dur">· ${esc(dur)}</span>` : ''}</button>
      ${sub ? `<div class="nd-s${n.active ? '' : ' quiet'}">${esc(sub)}</div>` : ''}
      ${tipp ? `<div class="nd-s quiet tipp">${esc(tipp)}</div>` : ''}
      ${PANEL_TYPES.has(n.type) ? `<div class="panel">${open ? panelHtml(A, n, log) : ''}</div>` : ''}
    </div></div>`;
}

function panelHtml(A, n, log) {
  const e = log.items[n.id] || {};
  switch (n.type) {
    case 'doses': return (n.sub || []).map(s => `<button class="sub-nd${s.done ? ' on' : ''}" data-act="dose" data-id="${esc(n.id)}" data-sid="${esc(s.id)}" aria-pressed="${s.done}"><i></i>${esc(s.label)}<span class="r">${esc(s.dosis)}</span></button>`).join('')
      + (n.sub && n.sub.length ? `<div class="acts"><button class="act" data-act="knot" data-id="${esc(n.id)}"><u>${n.done ? 'alle zurücknehmen' : 'alle genommen'}</u></button></div>` : '<p class="quiet">Keine aktiven Supplements für diese Zeit.</p>');
    case 'timer': {
      const tm = timerOf(A, n.id);
      const rest = tm ? Math.max(0, tm.dauer - Math.floor((Date.now() - tm.start) / 1000)) : (n.minuten || 10) * 60;
      if (n.done && !tm) return `<div class="quiet">erledigt${e.t ? ` um ${hhmm(new Date(e.t))}` : ''} · Kreis tippen nimmt es zurück</div>`;
      return `<div class="big-t" data-timer="${esc(n.id)}">${mmss(rest)}</div><div class="acts">${tm
        ? `<button class="act" data-act="t-stop" data-id="${esc(n.id)}"><u>abbrechen</u></button>`
        : `<button class="act" data-act="t-start" data-id="${esc(n.id)}" data-min="${n.minuten || 10}"><u>starten</u></button>`}</div>`;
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
function todosHtml(A) {
  const td = A.content.todos;
  const haken = (A.store.get('todo_haken') || {}).items || {};
  const items = (td && td.items) || [];
  const isDone = id => !!(haken[id] && !haken[id].rueckgaengig);
  const offen = items.filter(x => !isDone(x.id)).length;
  let html = `<div class="head small"><span class="head-orb knot-head"></span>
    <div><h1>To-Dos</h1><div class="h-sub">${td ? `${offen} offen · aus deiner Liste` : 'noch nicht geladen'}</div></div>
    <div class="h-side"><button class="h-tab" data-act="to-heute">← Heute</button></div></div>`;
  if (!td) return html + `<p class="empty">Die Liste kommt vom Laptop. Sobald der Sync-Dienst läuft oder eine Claude-Session startet, stehen hier deine To-Dos.</p>`;
  const groups = [];
  for (const it of items) {
    const g = it.heute ? 'Heute' : (it.gruppe || 'Weitere');
    let grp = groups.find(x => x.name === g);
    if (!grp) groups.push(grp = { name: g, items: [] });
    grp.items.push(it);
  }
  groups.sort((a, b) => (b.name === 'Heute') - (a.name === 'Heute'));
  let prev = true, aktiv = null;
  for (const g of groups) for (const it of g.items) if (!aktiv && !isDone(it.id)) aktiv = it.id;
  for (const g of groups) {
    html += `<div class="todo-g">${esc(g.name)}</div>`;
    prev = false;
    for (const it of g.items) {
      const d = isDone(it.id);
      const act = it.id === aktiv, voll = act || A.ui.todoOpen === it.id;
      const kurzText = anzeige(it.text);
      html += `<div class="nd${d ? ' is-done keep-s' : ''}${act ? ' is-active' : ''}${prev ? ' prev-done' : ''}" data-id="${esc(it.id)}">
        <button class="knot" data-act="todo" data-id="${esc(it.id)}" aria-label="${esc(it.text)} ${d ? 'zurücknehmen' : 'abhaken'}" aria-pressed="${d}"><i></i></button>
        <div class="nd-b"><button class="nd-t todo-t${voll ? '' : ' clamp'}" data-act="todo-open" data-id="${esc(it.id)}" aria-expanded="${voll}" title="${esc(it.text)}">${esc(voll ? it.text : kurzText)}</button>
        ${act && !d ? '<div class="nd-s quiet tipp">Kreis = erledigt · Text = ganz lesen</div>' : ''}
        ${d ? '<div class="nd-s">wird in die Liste übertragen</div>' : ''}</div></div>`;
      prev = d;
    }
  }
  html += `<div class="tail"></div><p class="foot">Abgehakt wird beim nächsten Claude-Kontakt in „To-Do Liste“ übertragen. Was Claude abhakt, verschwindet hier.</p>`;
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

/** Nach dem Abhaken: Puls läuft zum nächsten offenen Knoten; ist alles durch, zieht sich die Linie in den Orb zurück. */
function afterCheck(A, id, wasDone) {
  A.render(true);
  const m = A.model();
  const n = m.nodes.find(x => x.id === id);
  if (!n || wasDone || !n.done) return;
  haptic(16);
  const from = document.querySelector(`#ln-heute .nd[data-id="${CSS.escape(id)}"]`);
  const to = m.active ? document.querySelector(`#ln-heute .nd[data-id="${CSS.escape(m.active.id)}"]`) : null;
  pulse($('#sc-heute'), from, to);
  if (m.allDone) setTimeout(() => { if (A.screen === 'heute') A.go('start', { anim: 'home' }); }, 900);
}

export function init(A) {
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
    A.setLog(l => R.toggleDose(l, n.id, el.dataset.sid, (n.sub || []).map(s => s.id)));
    haptic(10);
    afterCheck(A, n.id, was);
  };
  A.actions['t-start'] = el => {
    localStorage.setItem(TIMER_KEY, JSON.stringify({ id: el.dataset.id, tag: A.tag, start: Date.now(), dauer: (+el.dataset.min || 10) * 60 }));
    haptic(12); A.render(true);
  };
  A.actions['t-stop'] = () => { localStorage.removeItem(TIMER_KEY); A.render(true); };
  A.actions.home = () => A.go('start', { anim: 'home' });
  A.actions['to-todos'] = () => { const p = $('#pager'); p.scrollTo({ left: p.clientWidth, behavior: reducedMotion() ? 'auto' : 'smooth' }); };
  A.actions['to-heute'] = () => { const p = $('#pager'); p.scrollTo({ left: 0, behavior: reducedMotion() ? 'auto' : 'smooth' }); };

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
    if (!(cur && !cur.rueckgaengig)) haptic(14);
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
export function enter(A, prev, anim) {
  const line = $('#ln-heute');
  $('#pager').scrollLeft = 0;
  const sc = $('#sc-heute');
  if (anim === 'open') {
    sc.scrollTop = 0;
    if (!reducedMotion()) { line.classList.remove('reveal'); void line.offsetWidth; line.classList.add('reveal'); setTimeout(() => line.classList.remove('reveal'), 900); }
    const fly = A.ui.fly; A.ui.fly = null;
    if (fly) animate(fly, [{ opacity: 1 }, { opacity: 0 }], { duration: 220, delay: 80, fill: 'forwards' }).then(() => fly.remove());
  } else if (!reducedMotion() && prev && prev !== 'heute') animate(line, [{ opacity: 0 }, { opacity: 1 }], { duration: 280 });
  // aktiven Knoten in Sicht holen (abends liegt er weiter unten)
  const act = $('#ln-heute .is-active');
  if (act) { const r = act.getBoundingClientRect(); if (r.bottom > innerHeight - 140) sc.scrollTop += r.top - innerHeight * 0.35; }
}

export async function leave(A, to, anim) {
  const line = $('#ln-heute');
  if (anim === 'home') {
    line.classList.add('retract');
    await new Promise(r => setTimeout(r, 560));
    line.classList.remove('retract');
    return;
  }
  if (anim === 'bend') {
    // Die Linie biegt am Workout-Knoten seitlich ab und gleitet weg
    const k = $('#ln-heute .nx .knot');
    const r = k ? k.getBoundingClientRect() : { left: 18, top: innerHeight / 2, width: 44 };
    const x = r.left + r.width / 2, y = r.top + 22;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'bend');
    svg.innerHTML = `<path d="M ${x} ${y} C ${x} ${y + 60}, ${x + 40} ${y + 90}, ${innerWidth + 40} ${y + 90}"/>`;
    document.body.appendChild(svg);
    const p = svg.querySelector('path'), len = p.getTotalLength();
    p.style.strokeDasharray = len; p.style.strokeDashoffset = len;
    animate(line, [{ transform: 'none', opacity: 1 }, { transform: 'translateX(-18%)', opacity: 0 }], { duration: 420, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'forwards' });
    await animate(p, [{ strokeDashoffset: len }, { strokeDashoffset: 0 }], { duration: 420, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'forwards' });
    svg.remove();
    line.getAnimations().forEach(a => a.cancel());
  }
}
