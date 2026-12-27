// Start: die Sternkarte. Große Sonne mit rotem Kern (Fortschritt als Ring), Ranken zu Workout, Körper, Aufgaben und Kanälen (ui/atlas.js).
// Tipp auf die Sonne → Heute, Tipp auf einen Mond → sein Tab; die Sonne fliegt an den Kopf des Tabs.
// Langes Drücken → Schlechter-Tag-Modus (nur 1 Mini-Aufgabe + 1 Körper-Ding).
import { kurz, PHASE_LABEL, WT } from '../core/day.js';
import { esc, haptic, ringSvg, $ } from '../ui/dom.js';
import { sunSvg } from '../ui/sigil.js';
import { readiness } from './koerper.js';
import { kurzstand } from './kanaele.js';
import { karte } from '../ui/atlas.js';

const KRISE = 'tel:08006553000';

export function render(A) {
  const el = $('#s-start');
  const m = A.model(), log = A.log(), st = A.streak();
  const bad = !!log.schlechterTag;
  const ph = PHASE_LABEL[A.phase()] || '';
  const hist = st.days.slice().reverse().map(d => {
    const wd = WT[new Date(`${d.tag}T12:00:00`).getDay()].slice(0, 1);
    return `<span class="hist-d${d.counts ? ' on' : ''}${d.tag === A.tag ? ' heute' : ''}"><i></i>${wd}</span>`;
  }).join('');
  const satz = 'Heute zählt nur das hier.', sub = 'Der Rest des Tages ist frei.';
  const streak = st.n > 0 ? `<b>${st.n}</b> ${st.n === 1 ? 'Tag' : 'Tage'} in Folge` : 'Heute ist Tag 1';
  const datum = `${kurz(A.tag)}${ph ? ` · ${ph}` : ''}`;
  if (bad) {
    el.innerHTML = `<div class="start-in badday">
      <div class="st-date">${datum}</div>
      <div class="st-mid">
        <button class="orb-btn" id="orb" data-act="orb" aria-label="Schlechter Tag aktiv. Lang drücken beendet ihn">
          ${ringSvg('orb-ring', 0)}<span class="orb sun-orb">${sunSvg()}</span>
        </button>
        <div class="st-satz" id="st-satz">${esc(satz)}</div>
        <div class="st-sub">${esc(sub)}</div>
        ${badDay(A, log)}
      </div>
    </div>`;
    return;
  }
  karte(el, A, sterninfo(A, m), datum, m, esc, streak, hist);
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
  return { workout: ['workout', wo], koerper: ['körper', kp], todos: ['aufgaben', offen == null ? '' : `${offen} offen`], kanaele: ['kanäle', kurzstand(A)] };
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
    A.go('heute');
  };
  A.actions.stern = el => { haptic(10); A.go(el.dataset.to); };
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
