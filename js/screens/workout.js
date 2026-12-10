// Workout (I3: Platzhalter). Die Workout-Linie kommt in I4; bis dahin läuft das Training in der bisherigen Ansicht.
import { esc, $, reducedMotion } from '../ui/dom.js';

export function render(A) {
  const el = $('#s-workout');
  if (!el.firstElementChild) el.innerHTML = '<div class="scroll" id="sc-workout"><div class="line" id="ln-workout"></div></div>';
  const m = A.model();
  const w = m.wod && m.wod.workout;
  $('#ln-workout').innerHTML = `<div class="head small"><span class="head-orb knot-head"></span>
    <div><h1>${w ? esc(w.name) : 'Workout'}</h1><div class="h-sub">${w && w.minuten ? `ca. ${w.minuten} Min` : 'heute frei'}</div></div></div>
    <div class="para on-line dash">Die neue Workout-Linie wird gerade gebaut. Bis dahin trainierst du in der bisherigen Ansicht.<br><a class="act" href="alt.html"><u>bisherige Ansicht öffnen</u></a></div><div class="tail"></div>`;
}
export function enter(A, prev, anim) {
  const l = $('#ln-workout');
  if (anim === 'bend' && l && !reducedMotion()) { l.classList.remove('reveal'); void l.offsetWidth; l.classList.add('reveal'); }
}
