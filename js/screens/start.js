// Start (Runde 4): zuerst nur die Sonne mit Fortschrittsring und einem Satz („Licht ist dran.“).
// Tipp auf die Sonne → sie wird kleiner, Dornen-Ranken wachsen zu vier Orbs (Workout, Körper, To-Dos, Kanäle): das Sternbild.
// Tipp auf die Sonne im Sternbild → Heute, Tipp auf einen Orb → sein Tab. Der Orb glüht rot auf, die Ansicht zoomt hinein.
// Langes Drücken → Schlechter-Tag-Modus (nur 1 Mini-Aufgabe + 1 Körper-Ding).
import { kurz, PHASE_LABEL, WT } from '../core/day.js';
import { esc, haptic, ringSvg, animate, $, reducedMotion } from '../ui/dom.js';
import { sunSvg, tabSonne, lineSig, rng, hash, f } from '../ui/sigil.js';
import { readiness } from './koerper.js';
import { kurzstand } from './kanaele.js';

/** Sternbild-Lage relativ zum Screen (Bruchteile von Breite/Höhe), Größe in px. */
const LAGE = { workout: [0.18, 0.655, 78], koerper: [0.82, 0.655, 78], todos: [0.34, 0.87, 62], kanaele: [0.66, 0.87, 62] };
const SONNE_Y = 0.40, SONNE_ZU = 0.62, SONNE_AUF = 150; // Mitte, Größe zu (Anteil Breite, max 260), Größe im Sternbild
export const sonneGroesse = W => Math.min(W * SONNE_ZU, 260);

const KRISE = 'tel:08006553000';

export function render(A) {
  const el = $('#s-start');
  const m = A.model(), log = A.log(), st = A.streak();
  const bad = !!log.schlechterTag;
  const ph = PHASE_LABEL[A.phase()] || '';
  const ring = bad ? 0 : m.ratio;
  const hist = st.days.slice().reverse().map(d => {
    const wd = WT[new Date(`${d.tag}T12:00:00`).getDay()].slice(0, 1);
    return `<span class="hist-d${d.counts ? ' on' : ''}${d.tag === A.tag ? ' heute' : ''}"><i></i>${wd}</span>`;
  }).join('');
  const satz = bad ? 'Heute zählt nur das hier.' : m.satz;
  let sub = bad ? 'Der Rest des Tages ist frei.' : (m.active ? subFor(m.active) : m.sub);
  const streak = st.n > 0 ? `<b>${st.n}</b>${st.n === 1 ? 'Tag' : 'Tage'} in Folge` : 'Heute ist Tag 1';
  const datum = `${kurz(A.tag)}${ph ? ` · ${ph}` : ''}`;
  if (bad) {
    el.innerHTML = `<div class="start-in badday">
      <div class="st-date">${datum}</div>
      <div class="st-mid">
        <button class="orb-btn" id="orb" data-act="orb" aria-label="Schlechter Tag aktiv. Lang drücken beendet ihn">
          ${ringSvg('orb-ring', ring)}<span class="orb sun-orb">${sunSvg()}</span>
        </button>
        <div class="st-satz" id="st-satz">${esc(satz)}</div>
        <div class="st-sub">${esc(sub)}</div>
        ${badDay(A, log)}
      </div>
    </div>`;
    return;
  }
  const W = el.clientWidth || innerWidth, H = el.clientHeight || innerHeight;
  const cx = W / 2, cy = Math.round(H * SONNE_Y), B = sonneGroesse(W), auf = !!A.ui.stern;
  const info = sterninfo(A, m);
  // Ranken von der Sonne zu den Orbs
  let ranken = '';
  Object.entries(LAGE).forEach(([k, [fx, fy, s]], j) => {
    const x = fx * W, y = fy * H, a = Math.atan2(y - cy, x - cx);
    const g = lineSig(cx + Math.cos(a) * (SONNE_AUF / 2 - 6), cy + Math.sin(a) * (SONNE_AUF / 2 - 6), x - Math.cos(a) * (s / 2 + 4), y - Math.sin(a) * (s / 2 + 4), rng(hash(`stern|${k}`)), 0.8, 'dornen');
    ranken += `<path class="st-ranke" pathLength="1000" style="--j:${j}" d="${g.d}"/>`;
  });
  const orbs = Object.entries(LAGE).map(([k, [fx, fy, s]], j) => `<button class="st-sat" data-act="stern" data-to="${k}" style="--j:${j};left:${f(fx * W - s / 2)}px;top:${f(fy * H - s / 2)}px;width:${s}px;height:${s}px" aria-label="${info[k][0]} öffnen"${auf ? '' : ' tabindex="-1"'}>${tabSonne(k, false)}</button>
    <div class="st-lab" style="--j:${j};left:${f(fx * W)}px;top:${f(fy * H + s / 2 + 2)}px"><b>${esc(info[k][0])}</b><span>${esc(info[k][1])}</span></div>`).join('');
  el.innerHTML = `<div class="start-in stern${auf ? ' auf' : ''}" id="stern">
    <div class="st-date">${datum}${auf ? '' : ''}</div>
    <button class="st-set" data-act="nav" data-to="settings"${auf ? '' : ' tabindex="-1"'}>einstellungen</button>
    <svg class="st-ranken" aria-hidden="true" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${ranken}</svg>
    <div class="st-lab st-heute" style="left:${f(cx)}px;top:${f(cy - SONNE_AUF / 2 - 62)}px"><b>heute</b><span>${esc(m.total ? `${m.done} / ${m.total}${m.active ? ` · ${m.active.label}` : ''}` : 'nichts geplant')}</span></div>
    <button class="orb-btn st-sonne" id="orb" data-act="orb" style="left:${f(cx - B / 2)}px;top:${f(cy - B / 2)}px;width:${B}px;height:${B}px;--k:${(SONNE_AUF / B).toFixed(3)}" aria-label="${auf ? 'Heute öffnen' : 'Sternbild öffnen'}. Lang drücken: schlechter Tag">
      ${ringSvg('orb-ring', ring)}<span class="orb sun-orb">${sunSvg()}</span>
    </button>
    ${orbs}
    <div class="st-unter" style="top:${f(cy + B / 2 + 8)}px">
      <div class="st-satz" id="st-satz">${esc(satz)}</div>
      <div class="st-sub">${esc(sub)}</div>
      <button class="st-streak" data-act="hist" aria-expanded="${A.ui.hist}">${streak}</button>
      <div class="hist${A.ui.hist ? ' open' : ''}"><div class="hist-line">${hist}</div><div class="hist-note">14 Tage · gefüllt = Morgen-Kern oder Training geschafft</div></div>
    </div>
  </div>`;
}

/** Beschriftung der Orbs im Sternbild. */
function sterninfo(A, m) {
  const wod = m.wod || {}, w = wod.workout;
  const wo = !wod.due ? (wod.grund === 'wochenziel' ? 'wochenziel erreicht' : 'heute pause')
    : wod.done ? 'erledigt' : w ? `${String(w.name || '').split(/\s+[·–-]\s+/)[0].toLowerCase()}${w.minuten ? ` · ${w.minuten} min` : ''}` : '';
  const hd = A.ui.health && A.ui.health.rows && A.ui.health.rows[0], rd = readiness(hd);
  const kp = rd.score != null ? `${rd.score} · ${rd.title.toLowerCase()}` : 'gesundheit · reha';
  const td = A.content.todos, haken = (A.store.get('todo_haken') || {}).items || {};
  const offen = td ? (td.items || []).filter(x => !(haken[x.id] && !haken[x.id].rueckgaengig)).length : null;
  return { workout: ['workout', wo], koerper: ['körper', kp], todos: ['to-dos', offen == null ? '' : `${offen} offen`], kanaele: ['kanäle', kurzstand(A)] };
}

function subFor(n) {
  if (n.type === 'workout') return `${n.workoutInfo && n.workoutInfo.minuten ? `ca. ${n.workoutInfo.minuten} Min · ` : ''}`.replace(/ · $/, '');
  return [n.dauer || (n.minuten ? `${n.minuten} Min` : '')].filter(Boolean).join(' · ');
}

function badDay(A, log) {
  const items = (A.content.routines && A.content.routines.schlechterTag && A.content.routines.schlechterTag.items) || [];
  const mini = log.mini || { t: '', done: false };
  const k = log.koerper || {};
  const row = (on, act, id, label) => `<button class="sub-nd${on ? ' on' : ''}" data-act="${act}" data-id="${id}"><i></i>${esc(label)}</button>`;
  return `<div class="bad-l">
    <div class="lbl">1 Mini-Aufgabe · max. 10 Min</div>
    <div class="sub-nd${mini.done ? ' on' : ''}"><button class="bd-k" data-act="bd-mini" aria-label="Mini-Aufgabe erledigt"><i></i></button>
      <input class="in3" data-in="bd-mini" maxlength="120" placeholder="z. B. eine Mail beantworten" value="${esc(mini.t)}"></div>
    <div class="lbl">1 Körper-Ding</div>
    ${items.map(i => row(!!k[i.id], 'bd-body', i.id, i.label.replace(/^\p{Extended_Pictographic}️?\s*/u, ''))).join('')}
    <div class="lbl">Wenn's dunkel wird</div>
    <a class="act" href="${KRISE}"><u>Krisendienst Bayern · 0800 655 3000</u></a>
    <div class="quiet bd-note">rund um die Uhr, kostenlos, auch einfach zum Reden</div>
    <button class="act q" data-act="bd-off">Zurück zum normalen Tag</button>
  </div>`;
}

export function init(A) {
  // Langes Drücken auf den Orb (ohne Pop-up, ohne Kontextmenü)
  let t = null, long = false;
  const root = $('#s-start');
  root.addEventListener('pointerdown', ev => {
    if (!ev.target.closest('#orb')) return;
    long = false; clearTimeout(t);
    t = setTimeout(() => { long = true; toggleBad(A); }, 650);
  });
  const cancel = () => clearTimeout(t);
  root.addEventListener('pointerup', cancel); root.addEventListener('pointercancel', cancel); root.addEventListener('pointerleave', cancel);
  root.addEventListener('contextmenu', ev => { if (ev.target.closest('#orb')) ev.preventDefault(); });

  A.actions.orb = () => {
    if (long) { long = false; return; }
    if (A.log().schlechterTag) return;   // am schlechten Tag bleibt es beim Minimum
    haptic(10);
    if (!A.ui.stern) return aufklappen(A);
    zoomStart(A, 'heute');
  };
  A.actions.stern = el => { if (!A.ui.stern) return; haptic(10); zoomStart(A, el.dataset.to); };
  A.actions.hist = () => { A.ui.hist = !A.ui.hist; A.render(true); };
  A.actions['bd-mini'] = () => { A.setLog(l => ({ ...l, mini: { t: (l.mini && l.mini.t) || '', done: !(l.mini && l.mini.done) } })); haptic(18); A.render(true); };
  A.inputs['bd-mini'] = el => A.setLog(l => ({ ...l, mini: { ...(l.mini || { done: false }), t: el.value } }), { soon: 800 });
  A.actions['bd-body'] = el => { const id = el.dataset.id; A.setLog(l => ({ ...l, koerper: { ...(l.koerper || {}), [id]: !(l.koerper || {})[id] } })); haptic(18); A.render(true); };
  A.actions['bd-off'] = () => toggleBad(A);
}

function toggleBad(A) {
  A.setLog(l => ({ ...l, schlechterTag: !l.schlechterTag }));
  haptic(30);
  A.render(true);
}

/** Sternbild aufklappen: die Sonne schrumpft, Ranken wachsen, Orbs erscheinen (CSS-Übergänge über .auf). */
function aufklappen(A) {
  A.ui.stern = true;
  const st = $('#stern');
  if (st) { st.classList.add('auf'); st.querySelectorAll('.st-sat, .st-set').forEach(b => b.removeAttribute('tabindex')); }
  setTimeout(() => { if (A.screen === 'start') A.render(true); }, reducedMotion() ? 0 : 1300);
}

/** Tipp auf einen Orb: er glüht rot auf, dann zoomt die Ansicht hinein (A.go → leave). */
function zoomStart(A, to) {
  const o = to === 'heute' ? $('#s-start .st-sonne .orb') : $(`#s-start .st-sat[data-to="${to}"]`);
  if (o) o.classList.add('glueht');
  A.ui.zoomVon = to;
  A.go(to, { anim: 'zoom' });
}

/** Übergang Sternbild → Tab: Das Sternbild wächst um den Orb herum und verblasst; eine Kopie des Orbs fliegt
 *  (in app.js) an den Kopf des Tabs. */
export async function leave(A, to, anim) {
  if (anim !== 'zoom') return;
  const st = $('#stern'), id = A.ui.zoomVon;
  const o = id === 'heute' ? $('#s-start .st-sonne .orb') : $(`#s-start .st-sat[data-to="${id}"]`);
  if (!st || !o) return;
  const r = o.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
  const fly = document.createElement('div');
  fly.className = 'fly-orb sun-orb'; fly.innerHTML = tabSonne(id === 'heute' ? 'heute' : id, true);
  Object.assign(fly.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  document.body.appendChild(fly);
  A.ui.fly = fly; A.ui.zoomPunkt = [x, y];
  o.style.visibility = 'hidden';
  await animate(st, [{ transform: 'none', opacity: 1 }, { transform: `translate(${x}px,${y}px) scale(3.4) translate(${-x}px,${-y}px)`, opacity: 0 }],
    { duration: 520, easing: 'cubic-bezier(.6,0,.2,1)', fill: 'forwards' });
}

/** Zurück aus einem Tab: das Sternbild kommt aus der Tiefe zurück (vom Orb, aus dem man kam). */
export function enter(A, prev, anim) {
  if (anim !== 'home') return;
  const st = $('#stern'); if (!st) return;
  const id = A.ui.zoomVon || prev;
  const o = id === 'heute' ? $('#s-start .st-sonne') : $(`#s-start .st-sat[data-to="${id}"]`);
  const r = o ? o.getBoundingClientRect() : { left: innerWidth / 2, top: innerHeight * SONNE_Y, width: 0, height: 0 };
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  animate(st, [{ transform: `translate(${x}px,${y}px) scale(3.4) translate(${-x}px,${-y}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }],
    { duration: 560, easing: 'cubic-bezier(.6,0,.2,1)' });
}

/** Beim Zurückkommen ist das Sternbild schon offen (ohne Aufklapp-Animation). */
export function prepare(A, prev, anim) { if (anim === 'home' || (prev && prev !== 'start')) A.ui.stern = true; }
