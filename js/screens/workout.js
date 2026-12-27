// Workout: das Training als Linie. Erster Knoten Warm-up, dann jede Übung ein Knoten. Die aktive Übung klappt auf:
// Name (Tipp = tauschen), Gewicht, Wiederholungen, Sätze als Punkte, − Satz / + Satz, RIR, Rekord, Notiz, letztes Mal.
// Änderungen im Gym gelten nur heute (wkt_<tag>); der Plan bleibt unverändert und kommt über Claude.
import * as W from '../features/workout.js';
import { esc, haptic, $, reducedMotion } from '../ui/dom.js';
import { hhmm, lastDays } from '../core/day.js';
import { sunSvg, tabSonne } from '../ui/sigil.js';
import { zeile, markiere, sekAus, starteTimer, stoppeTimer, timerLaeuft } from '../ui/zeile.js';
import { naechstes } from '../features/routine.js';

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
  const id = (saved && saved.workout) || (m.wod && m.wod.due ? m.wod.id : null);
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
  if (!c.workouts || !c.exercises) { el.innerHTML = headHtml('Workout', 'inhalte fehlen') + '<p class="empty">Workouts oder Übungen sind nicht geladen. Unter Einstellungen steht, warum.</p>'; return; }
  if (!workout || !wkt) { el.innerHTML = freiHtml(A, wos); return; }
  const n = wkt.uebungen.length;
  const wechselbar = !wkt.fertig && W.satzSumme(wkt) === 0;
  let html = headHtml(esc(workout.name), `${n} übungen · ~${workout.minuten || 60} min`, wkt.fertig ? '' : ortHtml(wkt, saved), wechselbar);
  if (wechselbar && A.ui.woQueue) html += queueHtml(A, workout.id);
  const soll = wkt.uebungen.reduce((a, u) => a + u.zielSaetze, 0), ist = W.satzSumme(wkt);
  if (soll) html += `<div class="training-progress"><span aria-live="polite">${ist} / ${soll} Sätze</span>
    <progress aria-label="Trainingssätze" value="${ist}" max="${soll}"></progress></div>`;
  html += '<div class="wo-rows">';
  // Warm-up: solange es offen ist und noch kein Satz steht, ist es „dran“ (danach die erste Übung)
  const wu = warmupOf(A, workout, wkt);
  const warmAktiv = !!wu && !wkt.fertig && !warmupDone(wkt, wu) && W.satzSumme(wkt) === 0;
  if (wu) html += warmupHtml(A, wkt, wu, warmAktiv);
  const act = wkt.fertig || warmAktiv ? -1 : W.activeIdx(wkt);
  wkt.uebungen.forEach((u, i) => { html += exHtml(A, wkt, u, i, i === act); });
  if (!wkt.fertig) {
    html += `<button class="zr-more" data-act="wo-ins-open" data-at="${n}"><u>+ übung einfügen</u></button>${A.ui.woIns === n ? insertHtml(A, wkt, n) : ''}`;
    html += finishHtml(A, wkt);
  } else html += doneHtml(A, wkt);
  el.innerHTML = html + '</div>';
}

function headHtml(h1, sub, unter = '', wechselbar = false) {
  const t = wechselbar ? `<button class="wo-titel" data-act="wo-queue" aria-expanded="${!!wechselbar}">${h1}</button>` : h1;
  return `<div class="head small wo-head"><button class="head-orb sun-head" data-act="home" aria-label="Zurück zum Sternbild">${tabSonne('workout')}</button><div><h1>${t}</h1><div class="h-sub">${sub}</div>${unter ? `<div class="h-ort">${unter}</div>` : ''}</div></div>`;
}
function ortHtml(wkt, saved) {
  if (saved && W.satzSumme(wkt) > 0) return '';
  return ['gym', 'zuhause'].map(o => `<button class="h-tab${wkt.ort === o ? ' on' : ''}" data-act="wo-ort" data-o="${o}" aria-pressed="${wkt.ort === o}">${o}</button>`).join('<span class="h-sep" aria-hidden="true">/</span>');
}

/** Warteschlange: alle Workout-Typen, am längsten her zuerst. Ein Tap übernimmt die Wahl für heute. */
function reihe(A) {
  const c = A.content, wos = (c.workouts && c.workouts.workouts) || [];
  const plan = (c.plan && c.plan.reihenfolge) || [];
  const ids = [...plan, ...wos.map(w => w.id).filter(id => !plan.includes(id))];
  const done = {}; for (const d of lastDays(A.tag, 14)) done[d] = A.workoutsDone(d);
  const zuletzt = id => Object.keys(done).filter(t => t < A.tag && done[t].includes(id)).sort().pop() || null;
  const out = []; let rest = [...ids];
  while (rest.length) { const id = naechstes(rest, done, A.tag); out.push({ id, w: wos.find(w => w.id === id), zuletzt: zuletzt(id) }); rest = rest.filter(x => x !== id); }
  return out.filter(x => x.w);
}
function queueHtml(A, aktuell) {
  const vor = t => { if (!t) return 'länger her'; const d = Math.round((new Date(`${A.tag}T12:00:00`) - new Date(`${t}T12:00:00`)) / 864e5); return d === 1 ? 'gestern' : `vor ${d} tagen`; };
  return `<div class="wo-queue">${reihe(A).map((x, i) => `<button class="wo-q${x.id === aktuell ? ' on' : ''}" data-act="wo-wahl" data-id="${esc(x.id)}" aria-pressed="${x.id === aktuell}">
    <span class="wo-qn">${esc(x.w.name)}</span><span class="wo-qd">${i === 0 ? 'vorschlag · ' : ''}${vor(x.zuletzt)}</span></button>`).join('')}</div>`;
}

function freiHtml(A, wos) {
  const m = A.model();
  const grund = m.wod.grund === 'wochenziel' ? 'wochenziel erreicht' : m.wod.grund === 'pause' ? 'heute pause' : 'heute kein workout';
  return headHtml('Workout', grund) + queueHtml(A, null);
}

// ── Warm-up ─────────────────────────────────────────────────────────────────────────
function warmupOf(A, workout, wkt) { return W.warmupSteps(workout, A.content.warmups, (wkt && wkt.ort) || 'gym', { exercises: A.content.exercises, equipment: W.homeEquipment(A.content.settings) }); }
const warmupDone = (wkt, wu) => wu.schritte.every(s => wkt.warmup.done[s.id]);
function stepName(A, s) { return s.name || W.exName(A.content.exercises, s.ex); }
const dosisKurz = s => String(s.dosis || (s.sek ? `${s.sek} s` : '')).split(', ')[0];
const dosisRest = s => [String(s.dosis || '').split(', ').slice(1).join(', '), s.notiz || ''].filter(Boolean).join(' · ');
function warmupHtml(A, wkt, wu, aktiv) {
  const done = warmupDone(wkt, wu);
  const open = A.ui.woWarm ?? aktiv;
  const k = wu.schritte.filter(x => wkt.warmup.done[x.id]).length;
  let body = '';
  if (open) {
    const info = [wu.titel, wu.entwurf ? 'entwurf' : '', wu.notiz].filter(Boolean).join(' · ');
    body = (A.ui.woWarmInfo ? `<p class="zr-info">${esc(info)}</p>` : `<button class="zr-more" data-act="wo-warm-info"><u>notiz</u></button>`)
      + wu.schritte.map(x => {
        const d = !!wkt.warmup.done[x.id], sek = sekAus(x.dosis, x.sek);
        const det = [dosisKurz(x), dosisRest(x)].filter(Boolean).join(' · ');
        return zeile({ key: `wu|${x.id}`, act: 'wo-step', hold: sek && !d ? 'wo-step-sofort' : null, data: { id: x.id }, label: stepName(A, x), detail: esc(det), done: d, timer: sek });
      }).join('');
  }
  return zeile({ key: 'wu', act: 'wo-warm-all', tap: 'wo-warm', label: 'Warm-up', detail: esc(`${wu.minuten} min · ${k}/${wu.schritte.length}`), done, now: aktiv, open, body });
}

// ── Übung ───────────────────────────────────────────────────────────────────────────
function exHtml(A, wkt, u, i, active) {
  const ex = W.exById(A.content.exercises, u.ex) || { name: u.ex };
  const n = W.logged(u), done = n >= u.zielSaetze;
  const open = A.ui.woOpen === i || (A.ui.woOpen == null && active);
  const ziel = `${u.zielSaetze} × ${W.repsText(u.reps, u.sek)}${u.proSeite ? '/seite' : ''}${u.kg ? ` · ${fmtKg(u.kg)} kg` : ''}`;
  const tags = [u.getauscht ? `statt ${W.exName(A.content.exercises, u.getauscht)}` : '', u.eingefuegt ? 'eingefügt' : ''].filter(Boolean).join(' · ');
  const pr = u.saetze.some(s => s && s.pr);
  const aus = wkt.fertig && n === 0;
  const det = `${aus ? 'ausgelassen · ' : n && !done ? `${n}/${u.zielSaetze} · ` : ''}${ziel}${tags ? ` · ${tags}` : ''}${pr ? ' · rekord' : ''}`;
  let body = '';
  if (open) body = `${u.hinweis ? (A.ui.woInfo === i ? `<p class="zr-info">${esc(u.hinweis)}</p>` : `<button class="zr-more" data-act="wo-info" data-i="${i}"><u>notiz</u></button>`) : ''}${panelHtml(A, wkt, u, i)}`;
  // Zeit-Übung: Knoten startet den Timer; lang drücken trägt den Satz sofort ein
  const zeit = !!u.sek && !done && !wkt.fertig;
  return zeile({ key: `ex|${i}|${u.ex}`, act: zeit ? 'wo-timer' : 'wo-open', tap: 'wo-open', hold: !done && !wkt.fertig ? 'wo-log' : null, data: { i }, label: ex.name, detail: esc(det), done, teil: n > 0 || aus, now: active, open, body, timer: zeit ? u.sek : null, cls: `ex${aus ? ' skipped' : ''}` });
}
const saetze = n => `${n} ${n === 1 ? 'Satz' : 'Sätze'}`;
const fmtKg = kg => String(Math.round(kg * 100) / 100).replace('.', ',');

// ── Timer für Zeit-Übungen: läuft über zeile.js (Wanduhr); läuft er ab, wird der Satz mit dieser Dauer eingetragen.
function timerHtml(A, u, i, v) {
  if (!u.sek) return '';
  const an = timerLaeuft(`ex|${i}|${u.ex}`);
  return `<div class="acts"><button class="act" data-act="wo-timer" data-i="${i}"><u>${an ? 'timer abbrechen' : `timer ${v.reps} s`}</u></button></div>`;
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
  const rir = last ? `<div class="rir"><div class="lbl">Satz ${u.saetze.length} · Reserve (RIR)</div><div class="rir-r">${['0', '1', '2', '3', '4+'].map(r => `<button class="${last.rir === r ? 'on' : ''}" data-act="wo-rir" data-i="${i}" data-k="${u.saetze.length - 1}" data-r="${r}" aria-pressed="${last.rir === r}" aria-label="${r} Wiederholungen in Reserve"><b>${r}</b><i></i></button>`).join('')}</div></div>` : '';
  const einheit = u.sek ? 's' : 'Wdh';
  const mehr = A.ui.woMehr === i;
  const notizOffen = mehr || (u.notiz || '').trim();
  // Zuerst, was gerade dran ist (Satz, Gewicht, Wdh., Eintragen), darunter der Verlauf
  return `<div class="training-focus">
    <div class="training-current">${n < u.zielSaetze ? `Satz ${n + 1} von ${u.zielSaetze}` : 'Zusatzsatz'}</div>
    <div class="training-values">
    <div class="stepper"><button data-act="wo-val" data-i="${i}" data-f="kg" data-d="-1" aria-label="Gewicht weniger">−</button><span><b>${fmtKg(v.kg)}</b> kg</span><button data-act="wo-val" data-i="${i}" data-f="kg" data-d="1" aria-label="Gewicht mehr">+</button></div>
    <div class="stepper"><button data-act="wo-val" data-i="${i}" data-f="reps" data-d="-1" aria-label="${einheit} weniger">−</button><span><b>${v.reps}</b> ${einheit}</span><button data-act="wo-val" data-i="${i}" data-f="reps" data-d="1" aria-label="${einheit} mehr">+</button></div>
    </div>
    ${timerHtml(A, u, i, v)}
    <button class="main-act" data-act="wo-log" data-i="${i}">Satz ${n + 1} eintragen</button>
    </div>
    ${rir}
    <div class="dots-row"><div class="dots">${dots}</div>
      <div class="satz-pm"><button data-act="wo-minus" data-i="${i}" aria-label="Satz weniger">−</button><span>Satz</span><button data-act="wo-plus" data-i="${i}" aria-label="Satz mehr">+</button></div></div>
    ${sets}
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

function finishHtml(A, wkt) {
  const n = W.satzSumme(wkt);
  const ask = !!A.ui.woFinish;
  const body = n ? `<p class="zr-info">${saetze(n)}. Danach steht das Training fest und die Ziele für nächstes Mal werden berechnet.</p>
      <div class="acts"><button class="act" data-act="wo-finish-ja"><u>ja, abschließen</u></button><button class="act q" data-act="wo-finish-nein">noch nicht</button></div>`
    : '<p class="zr-info">Noch keine Sätze, nichts abzuschließen.</p>';
  return zeile({ key: 'fin', act: 'wo-finish', label: 'Workout abschließen', detail: esc(n ? `${saetze(n)} eingetragen` : 'noch keine sätze'), open: ask, body, cls: 'fin' });
}
function doneHtml(A, wkt) {
  const ch = (wkt.progression || []).filter(c => c.type === 'up');
  const body = ch.length ? ch.map(c => `<div class="set-l">${esc(W.exName(A.content.exercises, c.ex))} → ${fmtKg(c.kg)}&nbsp;kg</div>`).join('') : '';
  return zeile({ key: 'fertig', act: 'wo-noop', label: `Abgeschlossen${wkt.fertigAt ? ` · ${hhmm(new Date(wkt.fertigAt))}` : ''}`, detail: esc(`${saetze(W.satzSumme(wkt))}${ch.length ? ' · nächstes mal mehr:' : ''}`), done: true, open: !!ch.length, body, cls: 'fin' });
}

// ── Aktionen ────────────────────────────────────────────────────────────────────────
export function init(A) {
  const get = () => current(A);
  const upd = (fn, opts) => { const { wkt } = get(); if (!wkt) return; save(A, fn(wkt), opts); A.render(true); };
  // Warteschlange: Titel antippen → Liste; Tap übernimmt die Wahl für heute (der Plan bleibt, nur die Reihenfolge ändert sich)
  A.actions['wo-queue'] = () => { A.ui.woQueue = !A.ui.woQueue; haptic(6); A.render(true); };
  A.actions['wo-wahl'] = el => {
    const id = el.dataset.id, { saved, wkt } = get();
    if (saved && wkt && W.satzSumme(wkt) > 0) return;
    const vorschlag = A.setWoWahl(null) || A.model().wod; // ohne Wahl: was die Rotation vorschlägt
    A.setWoWahl(vorschlag && vorschlag.id === id ? null : id);
    if (saved && wkt && wkt.workout !== id) {
      const w = ((A.content.workouts && A.content.workouts.workouts) || []).find(x => x.id === id);
      if (w) save(A, W.planSession(w, { ort: wkt.ort, state: A.store.get(W.STATE) }));
    }
    A.ui.woQueue = false; A.ui.woOpen = null; A.ui.woWarm = null; haptic(12); A.render(true);
  };
  A.actions['wo-noop'] = () => {};
  A.actions['wo-info'] = el => { A.ui.woInfo = +el.dataset.i; A.render(true); };
  A.actions['wo-warm-info'] = () => { A.ui.woWarmInfo = true; A.render(true); };
  A.actions['wo-ort'] = el => {
    const { workout, saved } = get(); const o = el.dataset.o;
    A.ui.woOrt = o;
    if (saved && workout) save(A, { ...W.planSession(workout, { ort: o, state: A.store.get(W.STATE) }), warmup: W.normWkt(A.store.get(W.KEY(A.tag))).warmup });
    A.render(true);
  };
  A.actions['wo-open'] = el => { const i = +el.dataset.i; A.ui.woOpen = A.ui.woOpen === i ? -1 : i; if (A.ui.woOpen >= 0) A.ui.woWarm = false; A.ui.woSwap = null; A.ui.woIns = null; A.ui.woVal = null; A.ui.woMehr = null; A.render(true); };
  A.actions['wo-warm'] = () => { const { wkt, workout } = get(); const wu = warmupOf(A, workout, wkt); const open = A.ui.woWarm ?? (wu && !warmupDone(wkt, wu) && W.satzSumme(wkt) === 0); A.ui.woWarm = !open; if (A.ui.woWarm) A.ui.woOpen = -1; A.render(true); };
  // Warm-up-Schritt: Tippen hakt ab (Zeit-Schritt: startet den Timer, nach Ablauf abgehakt), lang drücken = sofort
  const stepSet = (id, an) => { if (an) markiere(`wu|${id}`); upd(w => { const x = structuredClone(w); if (an) x.warmup.done[id] = true; else delete x.warmup.done[id]; return x; }); if (an) haptic(14); };
  A.actions['wo-step'] = el => {
    const id = el.dataset.id, { wkt, workout } = get(); if (!wkt) return;
    if (wkt.warmup.done[id]) return stepSet(id, false);
    const wu = warmupOf(A, workout, wkt), x = wu && wu.schritte.find(s => s.id === id), sek = x && sekAus(x.dosis, x.sek);
    if (!sek) return stepSet(id, true);
    if (timerLaeuft(`wu|${id}`)) return stoppeTimer(A);
    starteTimer(A, `wu|${id}`, sek, () => stepSet(id, true));
  };
  A.actions['wo-step-sofort'] = el => { if (timerLaeuft(`wu|${el.dataset.id}`)) stoppeTimer(); stepSet(el.dataset.id, true); };
  A.actions['wo-warm-all'] = () => upd(w => {
    const wu = warmupOf(A, get().workout, w); const x = structuredClone(w); if (!wu) return x;
    const all = warmupDone(x, wu); wu.schritte.forEach(s => { x.warmup.done[s.id] = !all; });
    if (!all) { A.ui.woWarm = false; A.ui.woOpen = null; haptic(14); markiere('wu'); }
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
    const i = +el.dataset.i; const { wkt } = get(); const u = wkt && wkt.uebungen[i]; if (!u) return;
    const key = `ex|${i}|${u.ex}`;
    if (timerLaeuft(key)) return stoppeTimer(A);
    const v = A.ui.woVal && A.ui.woVal.i === i ? A.ui.woVal : W.vorschlag(u);
    A.ui.woOpen = i;
    starteTimer(A, key, v.reps, () => A.actions['wo-log']({ dataset: { i: String(i) } }, { sek: v.reps }));
  };
  A.actions['wo-log'] = (el, ev) => {
    const i = +el.dataset.i; const { wkt } = get(); const u = wkt.uebungen[i];
    if (timerLaeuft(`ex|${i}|${u.ex}`)) stoppeTimer();
    let v = A.ui.woVal && A.ui.woVal.i === i ? A.ui.woVal : W.vorschlag(u);
    if (ev && ev.sek) v = { ...v, reps: ev.sek };
    const w = W.logSet(wkt, i, v, A.store.get(W.STATE));
    save(A, w); A.ui.woVal = null; haptic(18);
    const fertig = W.logged(w.uebungen[i]) >= w.uebungen[i].zielSaetze;
    if (fertig) { A.ui.woOpen = null; markiere(`ex|${i}|${u.ex}`); }
    A.render(true);
    if (fertig) {
      const to = document.querySelector('#ln-workout .zr.ex.now') || document.querySelector('#ln-workout .zr.fin');
      if (to) setTimeout(() => to.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'auto' : 'smooth' }), 900);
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

}

export function enter(A, prev, anim) {
  const l = $('#ln-workout');
  if (anim === 'bend' && l && !reducedMotion()) { l.classList.remove('reveal'); void l.offsetWidth; l.classList.add('reveal'); setTimeout(() => l.classList.remove('reveal'), 900); }
  const a = $('#ln-workout .zr.ex.now');
  if (a) { const r = a.getBoundingClientRect(); if (r.bottom > innerHeight - 140) $('#sc-workout').scrollTop += r.top - innerHeight * 0.3; }
}
