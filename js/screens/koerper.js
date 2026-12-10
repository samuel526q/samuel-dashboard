// Körper (I3: Platzhalter). Gesundheit, Reha, Trends, Supplements und Warm-ups kommen in I5.
import { $ } from '../ui/dom.js';

export function render() {
  const el = $('#s-koerper');
  if (!el.firstElementChild) el.innerHTML = '<div class="scroll" id="sc-koerper"><div class="line" id="ln-koerper"></div></div>';
  $('#ln-koerper').innerHTML = `<div class="head small"><span class="head-orb knot-head"></span>
    <div><h1>Körper</h1><div class="h-sub">Gesundheit · Reha · Warm-ups</div></div></div>
    <div class="para on-line dash">Wird gerade neu gebaut. Alle Körper-Funktionen findest du bis dahin in der bisherigen Ansicht.<br><a class="act" href="alt.html"><u>bisherige Ansicht öffnen</u></a></div><div class="tail"></div>`;
}
