// App-Rahmen „Notizbuch um Mitternacht“: Eckmotive (breiten sich beim Betreten eines Tabs einmal aus wie Wasser im Tuch),
// Sigil-Ranke beim Tab-Wechsel und die Trennlinie mit Ring über der Tab-Leiste.
// Animiert wird nur transform/opacity. Keine SVG-Filter.
import { rng, hash, motif, blob, lineSig, wav, ring, LANG, BREIT, SEEDS } from './sigil.js';
import { reducedMotion } from './dom.js';

export const ACC = '#ff3b2f';
const NS = 'http://www.w3.org/2000/svg';
let seq = 0, frame = null, last = null;
/** Volle physische Höhe: iOS meldet in der Home-Bildschirm-App innerHeight manchmal ohne den Streifen unter dem Home-Indikator.
 *  Die Motive sollen bis an den echten Displayrand reichen, also im Hochformat die Bildschirmhöhe nehmen. */
const lvh = () => {
  const d = document.createElement('div');
  d.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:100vh;height:100lvh;visibility:hidden;pointer-events:none';
  document.body.appendChild(d); const h = d.getBoundingClientRect().height; d.remove(); return h;
};
export const fullH = () => {
  const sa = navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
  return Math.ceil(Math.max(innerHeight, document.documentElement.clientHeight, lvh(), sa && innerWidth < innerHeight ? screen.height : 0));
};

/** Drei Tiefenschichten eines Motivs (Tunnel-Effekt). red = rote Ader nur in der vordersten Schicht. */
function layers(m, op, red) {
  const one = (sc, o, w, col, withRed) => `<g${sc !== 1 ? ` transform="scale(${sc})"` : ''} opacity="${o}"><path d="${m.s}" fill="none" stroke="${col}" stroke-width="${w}"/><path d="${m.fl}" fill="${col}"/>${withRed ? `<path d="${m.red}" fill="none" stroke="${ACC}" stroke-width="0.9" stroke-opacity="0.75"/>` : ''}</g>`;
  return one(0.55, op[0], 1.4, '#cfcfcf') + one(0.76, op[1], 1.1, '#cfcfcf') + one(1, op[2], 0.8, '#d6d6d6', red);
}

/** Motivwahl: jeden Tag anders, aber stabil (Seed aus Datum + Tab). Immer ein längliches und ein breites. */
function pick(tag, tab) {
  const R = rng(hash(`${tag}|${tab}`));
  const lang = LANG[Math.floor(R() * LANG.length)], breit = BREIT[Math.floor(R() * BREIT.length)];
  const off = Math.floor(R() * 5), langOben = R() < 0.6;
  const [kT, kB] = langOben ? [lang, breit] : [breit, lang];
  return { T: motif(kT, SEEDS[kT] + off, 215), B: motif(kB, SEEDS[kB] + 7 + off, 175), sT: 5 + off, sB: 9 + off };
}

function markup(tag, tab, W, H, still) {
  const id = `r${++seq}`, { T, B, sT, sB } = pick(tag, tab);
  const sp = (origin, delay) => still ? `transform-origin:${origin};transform:scale(340);animation:none` : `transform-origin:${origin};animation-delay:${delay}s`;
  return `<defs><radialGradient id="${id}s"><stop offset="0" stop-color="#fff"/><stop offset="0.78" stop-color="#fff"/><stop offset="1" stop-color="#000"/></radialGradient>
    <mask id="${id}t" maskUnits="userSpaceOnUse" x="-60" y="-60" width="${W + 120}" height="${H + 120}"><path class="r-sp" d="${blob(W, 0, sT)}" fill="url(#${id}s)" style="${sp(`${W}px 0px`, 0.2)}"/></mask>
    <mask id="${id}b" maskUnits="userSpaceOnUse" x="-60" y="-60" width="${W + 120}" height="${H + 120}"><path class="r-sp" d="${blob(0, H, sB)}" fill="url(#${id}s)" style="${sp(`0px ${H}px`, 0.7)}"/></mask></defs>
  <g stroke="#121212" stroke-width="26" stroke-linecap="butt"><line x1="${W + 10}" y1="${H - 184}" x2="${W + 10}" y2="${H - 4}"/><line x1="${W - 68}" y1="${H - 139}" x2="${W + 88}" y2="${H - 49}"/><line x1="${W - 68}" y1="${H - 49}" x2="${W + 88}" y2="${H - 139}"/></g>
  <path d="M${W - 46} 0 A46 46 0 0 0 ${W} 46 M${W - 74} 0 A74 74 0 0 0 ${W} 74 M${W - 108} 0 A108 108 0 0 0 ${W} 108 M${W - 150} 0 A150 150 0 0 0 ${W} 150" fill="none" stroke="#1c1c1c" stroke-width="0.7" stroke-dasharray="1 4"/>
  <path d="M0 ${H - 46} A46 46 0 0 1 46 ${H} M0 ${H - 74} A74 74 0 0 1 74 ${H} M0 ${H - 108} A108 108 0 0 1 108 ${H}" fill="none" stroke="#1c1c1c" stroke-width="0.7" stroke-dasharray="1 4"/>
  <g mask="url(#${id}t)" stroke-linecap="round" stroke-linejoin="round">
    <g transform="translate(${W + 8} -8) rotate(45)">${layers(T.e, [0.14, 0.24, 0.5], true)}</g>
    <g transform="translate(${W} 0) scale(-1 1)">${layers(T.w, [0.14, 0.24, 0.5], true)}</g>
  </g>
  <g mask="url(#${id}b)" stroke-linecap="round" stroke-linejoin="round">
    <g transform="translate(-8 ${H + 8}) rotate(225)">${layers(B.e, [0.12, 0.2, 0.42], false)}</g>
    <g transform="translate(0 ${H}) scale(1 -1)">${layers(B.w, [0.12, 0.2, 0.42], false)}</g>
  </g>`;
}

/** Ecken für Tab `tab` zeigen; breitet sich einmal aus (außer still / reduzierte Bewegung). Das alte Motiv blendet aus. */
export function rahmen(tag, tab, { still = false } = {}) {
  const W = innerWidth, H = fullH();
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'rahmen'); svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('width', W); svg.setAttribute('height', H); svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = markup(tag, tab, W, H, still || reducedMotion());
  const old = frame;
  document.body.insertBefore(svg, document.body.firstChild);
  frame = svg; last = { tag, tab };
  if (old) {
    if (still || reducedMotion() || !old.animate) old.remove();
    else old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 450, easing: 'ease-out', fill: 'forwards' }).onfinish = () => old.remove();
  }
}
let rt = null;
addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (last) rahmen(last.tag, last.tab, { still: true }); }, 150); });

// ── Tab-Wechsel: eine Sigil-Ranke zieht quer über den Screen, hinter ihr wechselt der Tab ───────────
let running = null, curEl = null;
/** dir 1 = Tab rechts daneben (Ranke zieht von rechts nach links), -1 = links daneben. */
export function wechsel(oldEl, newEl, dir = 1) {
  curEl = newEl;
  if (running) running();
  if (reducedMotion() || !oldEl || !newEl || oldEl === newEl || !newEl.animate) return;
  const W = innerWidth, ms = 700, e = 'cubic-bezier(.45,0,.2,1)';
  oldEl.classList.add('on', 'sw'); newEl.classList.add('sw');
  const x0 = dir > 0 ? W : 0, x1 = dir > 0 ? 0 : W;
  const anims = [];
  // Fenster-Trick: äußere Box wandert, Inhalt wandert gegen → der sichtbare Ausschnitt wächst/schrumpft, der Inhalt steht still.
  const win = (box, a, b) => {
    anims.push(box.animate([{ transform: `translateX(${a}px)` }, { transform: `translateX(${b}px)` }], { duration: ms, easing: e, fill: 'both' }));
    for (const c of box.children) anims.push(c.animate([{ transform: `translateX(${-a}px)` }, { transform: `translateX(${-b}px)` }], { duration: ms, easing: e, fill: 'both' }));
  };
  if (dir > 0) { win(newEl, x0, x1); win(oldEl, x0 - W, x1 - W); } else { win(newEl, x0 - W, x1 - W); win(oldEl, x0, x1); }
  const R = rng(hash(`wechsel|${Date.now() >> 12}`)), HH = fullH();
  // Volle Sigil-Ranke: dichte Dornen (Dichte nach Länge), dazu eine Sichel-Schiene, zwei Ringe, glühende Spitze unten
  const yE = Math.round(HH * 0.86), g = lineSig(0, -40, 0, yE, R, 1.6, 'dornen'), g2 = lineSig(5, -20, -4, HH - 30, R, 1.25, 'sichel');
  const yR = [0.28, 0.63].map(q => Math.round(HH * q)), yG = Math.round(HH * 0.46);
  const v = document.createElementNS(NS, 'svg');
  v.setAttribute('class', 'wechsel'); v.setAttribute('aria-hidden', 'true');
  v.setAttribute('width', 80); v.setAttribute('height', HH + 40); v.setAttribute('viewBox', `-40 0 80 ${HH + 40}`);
  v.innerHTML = `<defs><radialGradient id="wg${seq}"><stop offset="0" stop-color="${ACC}" stop-opacity=".6"/><stop offset=".45" stop-color="${ACC}" stop-opacity=".2"/><stop offset="1" stop-color="${ACC}" stop-opacity="0"/></radialGradient>
      <radialGradient id="wt${seq}"><stop offset="0" stop-color="#fff4e8" stop-opacity=".9"/><stop offset=".5" stop-color="#fff4e8" stop-opacity=".25"/><stop offset="1" stop-color="#fff4e8" stop-opacity="0"/></radialGradient></defs>
    <g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${g2.d}" stroke="#9a9a9a" stroke-width="0.7" opacity=".6"/><path d="${g.d}" stroke="#ececec" stroke-width="0.95"/>
    ${yR.map(y => `<path d="${ring(0, y, 4)}" stroke="#e6e6e6" stroke-width="0.8"/>`).join('')}</g>
    <circle cx="0" cy="${yG}" r="16" fill="url(#wg${seq})"/><circle cx="0" cy="${yG}" r="1.8" fill="${ACC}"/>
    <circle cx="0" cy="${yE + 10}" r="15" fill="url(#wt${seq})"/><circle cx="0" cy="${yE + 10}" r="1.7" fill="#fff"/>`;
  document.body.appendChild(v);
  anims.push(v.animate([{ transform: `translateX(${x0 - 40}px)` }, { transform: `translateX(${x1 - 40}px)` }], { duration: ms, easing: e, fill: 'both' }));
  anims.push(v.animate([{ opacity: 0 }, { opacity: 1, offset: 0.12 }, { opacity: 1, offset: 0.66 }, { opacity: 0 }], { duration: ms + 320, easing: 'ease-out', fill: 'both' }));
  const done = () => {
    clearTimeout(t); running = null;
    anims.forEach(a => a.cancel()); v.remove();
    oldEl.classList.remove('sw'); newEl.classList.remove('sw');
    if (oldEl !== curEl) oldEl.classList.remove('on');
  };
  const t = setTimeout(done, ms + 340);
  running = done;
}

// ── Trennlinie mit Ring über der Tab-Leiste ─────────────────────────────────────────────
let divCache = { W: 0, svg: '' };
export function navDivider() {
  const W = innerWidth;
  if (divCache.W !== W) {
    const R = rng(4711), m = W / 2;
    const d = wav(34, m - 13, 6, 1.1, R) + ring(m, 6, 2.4) + wav(m + 10, W - 34, 6, 1.1, R);
    divCache = { W, svg: `<svg class="nav-div" aria-hidden="true" width="${W}" height="12" viewBox="0 0 ${W} 12"><path d="${d}" fill="none" stroke="#3e3e3e" stroke-width="0.8" stroke-linecap="round"/></svg>` };
  }
  return divCache.svg;
}
/** Wellige Unterstreichung des aktiven Tabs. */
export const welle = '<svg class="welle" aria-hidden="true" viewBox="0 0 44 8" preserveAspectRatio="none"><path d="M1 4 C8 1 12 7 20 4 S34 2 43 5" fill="none" stroke="#e6e6e6" stroke-width="0.7" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>';
