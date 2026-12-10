// Kleine DOM-Helfer: Escaping (B24), Haptik, Bewegung. Kein Framework.

/** HTML-Escaping für alles, was aus Daten kommt (Texte, Notizen, To-Dos). */
export const esc = v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
/** Zahl, „×“ und Einheit zusammenhalten (geschützte Leerzeichen): „2 × 12 Min“, „1.500 mg“, „ab Woche 6“. */
export const nb = v => String(v ?? '').replace(/\s×\s/g, '\u00a0×\u00a0').replace(/(\d)\s(?=(Min|min|s|Sek|mg|g|kg|ml|Wdh|x)\b)/g, '$1\u00a0').replace(/(Woche|Level|Satz)\s(?=\d)/g, '$1\u00a0');
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export const reducedMotion = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

// Haptik: Android über vibrate. iOS kennt kein vibrate, gibt aber beim Umschalten eines <input switch> einen Tick (ab iOS 18).
let hx = null;
export function haptic(ms = 14) {
  try {
    if (navigator.vibrate && navigator.vibrate(ms)) return;
    if (!hx) {
      hx = document.createElement('label');
      hx.className = 'sr'; hx.setAttribute('aria-hidden', 'true');
      hx.innerHTML = '<input type="checkbox" switch tabindex="-1">';
      document.body.appendChild(hx);
    }
    hx.click();
  } catch { /* ohne Haptik weiter */ }
}

// ── Glühfaden (v4.1 Variante B) ────────────────────────────────────────────────────────
const lineOf = scrollEl => scrollEl.querySelector('.line') || scrollEl;
// Mitte des Knotens in Koordinaten der Linie (dort hängen Puls und Funken)
const knotY = (scrollEl, nd) => nd.getBoundingClientRect().top - lineOf(scrollEl).getBoundingClientRect().top + 26;
function spawn(scrollEl, cls, y) {
  const p = document.createElement('i'); p.className = cls; p.style.top = `${y}px`; lineOf(scrollEl).appendChild(p);
  setTimeout(() => p.remove(), 1600); return p;
}
/** Punkt erreicht: Knoten glüht kurz auf. */
export function glowHit(nd) {
  const k = nd && nd.querySelector(':scope > .knot i');
  if (!k || reducedMotion() || !k.animate) return;
  k.animate([{ boxShadow: '0 0 0 0 rgba(255,255,255,0)' }, { boxShadow: '0 0 22px 7px rgba(255,255,255,.85), 0 0 0 5px rgba(255,255,255,.25)', offset: .35 },
    { boxShadow: '0 0 0 0 rgba(255,255,255,0)' }], { duration: 900, easing: 'ease-out' });
}
/** Abschluss: Knoten holt aus (zieht sich zurück), rastet schnell ein und explodiert in Licht. */
function snap(scrollEl, nd) {
  const k = nd.querySelector(':scope > .knot i'); const y = knotY(scrollEl, nd);
  if (k && k.animate) k.animate([{ transform: 'scale(1)' }, { transform: 'scale(.55)', offset: .4, easing: 'cubic-bezier(.7,0,1,.6)' },
    { transform: 'scale(1.5)', boxShadow: '0 0 30px 10px rgba(255,255,255,.9)', offset: .62 }, { transform: 'scale(1)', boxShadow: '0 0 8px 2px rgba(255,255,255,.45)' }],
    { duration: 620, easing: 'ease-out' });
  setTimeout(() => {
    const r = spawn(scrollEl, 'burst', y - 7);
    r.animate([{ transform: 'scale(.6)', opacity: 1 }, { transform: 'scale(3.6)', opacity: 0 }], { duration: 650, easing: 'cubic-bezier(.22,1,.36,1)' });
    for (let a = 0; a < 360; a += 45) {
      const s = spawn(scrollEl, 'spark', y - 2);
      s.animate([{ transform: `rotate(${a}deg) translateX(4px)`, opacity: 1 }, { transform: `rotate(${a}deg) translateX(${26 + (a % 90 ? 6 : 0)}px)`, opacity: 0 }],
        { duration: 600, easing: 'cubic-bezier(.22,1,.36,1)' });
    }
  }, 380);
}
/** Glühender Kopf läuft die Linie von y0 nach y1. */
function run(scrollEl, y0, y1, ms) {
  const p = spawn(scrollEl, 'pulse', y0 - 6);
  const a = p.animate([{ transform: 'translateY(0) scale(1.3)', opacity: 1 }, { transform: `translateY(${y1 - y0}px) scale(1)`, opacity: .9, offset: .9 },
    { transform: `translateY(${y1 - y0}px) scale(.6)`, opacity: 0 }], { duration: ms, easing: 'cubic-bezier(.3,.7,.2,1)' });
  a.onfinish = () => p.remove();
}
/** Abschluss eines Knotens: Einrasten + Explosion bei `from`, dann läuft das Licht zum nächsten Knoten `to`, der aufglüht. */
export function pulse(scrollEl, from, to) {
  if (!scrollEl || !from || reducedMotion()) return;
  snap(scrollEl, from);
  const y0 = knotY(scrollEl, from), y1 = to ? knotY(scrollEl, to) : y0 + 40;
  const ms = Math.min(900, 320 + Math.abs(y1 - y0) * 1.3);
  setTimeout(() => { run(scrollEl, y0, y1, ms); if (to) setTimeout(() => glowHit(to), ms * .85); }, 420);
}
/** Tab geöffnet: Licht läuft von oben die gegangene Linie entlang, jeder erreichte Punkt glüht. */
export function glowRun(scrollEl) {
  if (!scrollEl || reducedMotion()) return;
  const nds = [...scrollEl.querySelectorAll('.line > .nd, .line .nd.is-done, .line .nd.is-active')].filter((n, i, a) => a.indexOf(n) === i && n.offsetParent);
  const hit = nds.filter(n => n.matches('.is-done, .is-active, .prev-done'));
  const sichtbar = scrollEl.getBoundingClientRect().bottom - lineOf(scrollEl).getBoundingClientRect().top;
  const lastY = Math.min(hit.length ? knotY(scrollEl, hit[hit.length - 1]) : 0, sichtbar);
  if (lastY < 40) return;
  const ms = Math.min(1400, 450 + lastY * 1.1);
  run(scrollEl, 0, lastY, ms);
  for (const n of hit) { const y = knotY(scrollEl, n); if (y <= lastY + 1) setTimeout(() => glowHit(n), ms * .9 * Math.pow(y / lastY, .8)); }
}
/** Tab-Wechsel: kurz schwarz, der Faden läuft vom unteren Ende der alten Linie hoch zum Anfang der neuen.
 *  dir 1 = Tab rechts daneben (Blick schwenkt nach rechts), -1 = links daneben. */
export function faden(dir = 1) {
  if (reducedMotion() || !document.body.animate) return;
  const W = innerWidth, H = innerHeight;
  const rail = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--rail')) || 40;
  const x0 = dir > 0 ? rail : W + rail, x1 = dir > 0 ? W + rail : rail;
  const path = `M${x0},${H + 4} C${x0},${H * .3} ${x1},${H * .7} ${x1},-4`;
  const v = document.createElement('div'); v.className = 'faden';
  v.innerHTML = `<svg width="${2 * W}" height="${H}" viewBox="0 0 ${2 * W} ${H}"><path class="f-b" d="${path}"/><path class="f-g" d="${path}"/></svg>`;
  document.body.appendChild(v);
  const svg = v.firstChild, [base, glow] = svg.querySelectorAll('path'), L = base.getTotalLength();
  base.style.strokeDasharray = L; glow.style.strokeDasharray = `110 ${L}`;
  const ms = 760, e = 'cubic-bezier(.45,0,.2,1)';
  svg.animate([{ transform: `translateX(${dir > 0 ? 0 : -W}px)` }, { transform: `translateX(${dir > 0 ? -W : 0}px)` }], { duration: ms, easing: e, fill: 'forwards' });
  base.animate([{ strokeDashoffset: L }, { strokeDashoffset: 0 }], { duration: ms * .85, easing: e, fill: 'forwards' });
  glow.animate([{ strokeDashoffset: 110 }, { strokeDashoffset: -L }], { duration: ms, easing: e, fill: 'forwards' });
  v.animate([{ opacity: 1 }, { opacity: 1, offset: .78 }, { opacity: 0 }], { duration: ms + 140, easing: 'ease-in', fill: 'forwards' });
  setTimeout(() => v.remove(), ms + 200);
}

/** Wartet auf eine Web-Animation (oder sofort, wenn Bewegung reduziert ist). */
export function animate(el, frames, opts) {
  if (!el || reducedMotion() || !el.animate) return Promise.resolve();
  return new Promise(res => { const a = el.animate(frames, opts); a.onfinish = res; a.oncancel = res; setTimeout(res, (opts.duration || 300) + 200); });
}

/** Ring-Kreis (SVG) für Orb und Bettzeit. ratio 0..1 */
export function ringSvg(cls, ratio, r = 48.5) {
  const c = 2 * Math.PI * r;
  const off = c * (1 - Math.max(0, Math.min(1, ratio)));
  return `<svg class="${cls}" viewBox="0 0 100 100" aria-hidden="true"><circle class="trk" cx="50" cy="50" r="${r}"/>` +
    `<circle class="prg" cx="50" cy="50" r="${r}" stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${off.toFixed(2)}"${ratio <= 0 ? ' style="opacity:0"' : ''}/></svg>`;
}
