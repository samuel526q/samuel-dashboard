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

/** Kurzer Lichtpuls, der vom Knoten `from` die Linie entlang zum Knoten `to` läuft. */
export function pulse(scrollEl, from, to) {
  if (!scrollEl || !from || reducedMotion()) return;
  const base = scrollEl.getBoundingClientRect();
  const y0 = from.getBoundingClientRect().top - base.top + scrollEl.scrollTop + 22;
  const y1 = to ? to.getBoundingClientRect().top - base.top + scrollEl.scrollTop + 22 : y0 + 40;
  const p = document.createElement('i');
  p.className = 'pulse';
  p.style.top = `${y0 - 5}px`;
  const line = scrollEl.querySelector('.line') || scrollEl;
  line.appendChild(p);
  const a = p.animate([{ transform: 'translateY(0) scale(1.4)', opacity: 1 }, { transform: `translateY(${y1 - y0}px) scale(.7)`, opacity: 0.1 }],
    { duration: Math.min(700, 260 + Math.abs(y1 - y0) * 1.2), easing: 'cubic-bezier(.22,1,.36,1)' });
  a.onfinish = () => p.remove();
  setTimeout(() => p.remove(), 1200);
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
