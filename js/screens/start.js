// Start: schwarz, ein silbriger atmender Orb mit dünnem Fortschrittsring und einem Satz („Licht ist dran.“).
// Tipp auf den Orb → Orb gleitet nach links oben, wird klein und zieht die Tageslinie nach unten.
// Langes Drücken → Schlechter-Tag-Modus (nur 1 Mini-Aufgabe + 1 Körper-Ding).
import { kurz, PHASE_LABEL, WT } from '../core/day.js';
import { esc, haptic, ringSvg, animate, $ } from '../ui/dom.js';
import { sunSvg } from '../ui/sigil.js';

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
  el.innerHTML = `<div class="start-in${bad ? ' badday' : ''}">
    <div class="st-date">${kurz(A.tag)}${ph ? ` · ${ph}` : ''}</div>
    <div class="st-mid">
      <button class="orb-btn" id="orb" data-act="orb" aria-label="${bad ? 'Schlechter Tag aktiv. Lang drücken beendet ihn' : 'Tag öffnen. Lang drücken: schlechter Tag'}">
        ${ringSvg('orb-ring', ring)}<span class="orb sun-orb">${sunSvg()}</span>
      </button>
      <div class="st-satz" id="st-satz">${esc(satz)}</div>
      <div class="st-sub">${esc(sub)}</div>
      ${bad ? badDay(A, log) : `<button class="st-streak" data-act="hist" aria-expanded="${A.ui.hist}">${streak}</button>
      <div class="hist${A.ui.hist ? ' open' : ''}"><div class="hist-line">${hist}</div><div class="hist-note">14 Tage · gefüllt = Morgen-Kern oder Training geschafft</div></div>`}
    </div>
  </div>`;
}

function subFor(n) {
  if (n.type === 'workout') return `${n.workoutInfo && n.workoutInfo.minuten ? `ca. ${n.workoutInfo.minuten} Min · ` : ''}Orb antippen öffnet den Tag`;
  return [n.dauer || (n.minuten ? `${n.minuten} Min` : ''), 'Orb antippen öffnet den Tag'].filter(Boolean).join(' · ');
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
    A.go('heute', { anim: 'open' });
  };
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

/** Übergang Orb → Linie: der Orb fliegt an den Kopf der Linie und schrumpft. */
export async function leave(A, to, anim) {
  if (to !== 'heute' || anim !== 'open') return;
  const orb = $('#s-start .orb');
  if (!orb) return;
  const r = orb.getBoundingClientRect();
  const fly = document.createElement('div');
  fly.className = 'fly-orb sun-orb'; fly.innerHTML = sunSvg();
  Object.assign(fly.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  document.body.appendChild(fly);
  A.ui.fly = fly;
  const cs = getComputedStyle(document.documentElement);
  const sat = parseFloat(cs.getPropertyValue('--sat')) || 0;
  const tx = 12 - r.left, ty = sat + 18 + 8 - r.top, s = 56 / r.width;
  animate($('#s-start .start-in'), [{ opacity: 1 }, { opacity: 0 }], { duration: 260, fill: 'forwards' });
  await animate(fly, [{ transform: 'translate(0,0) scale(1)' }, { transform: `translate(${tx}px,${ty}px) scale(${s})` }], { duration: 520, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'forwards' });
}
