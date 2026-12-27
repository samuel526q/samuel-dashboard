// Gemeinsame Bausteine „Notizbuch um Mitternacht“, Teil 2 (14.12.2026): in jedem Tab gleich.
// - zeile(): die Abhak-Zeile vom Heute-Tab. Knoten an einer Sigil-Linie; antippen → der Dornknoten setzt ein,
//   dann wird dünn durchgestrichen; nochmal antippen = zurücknehmen. Optional Timer (Tap startet, lang drücken = sofort).
// - sektion(): Akkordeon. Pro Tab ist höchstens ein Abschnitt offen, eingeklappt bleibt eine Statuszeile.
// Drei Ebenen: Abschnittstitel (Handschrift groß) · Eintrag (Handschrift) · Detail (Mono klein). Abstände 8/16/24/32.
import { rng, hash, lineSig, wav } from './sigil.js';
import { esc, haptic, reducedMotion } from './dom.js';

const ACC = '#ff3b2f';
const f = n => n.toFixed(1);

// ── Frisch abgehakt → Kritzeln + Durchstreichen animiert ─────────────────────────────
const frisch = new Map();
/** Vor dem Neuzeichnen aufrufen, wenn `key` gerade abgehakt wurde. */
export const markiere = key => frisch.set(String(key), performance.now());
const istFrisch = key => { const t = frisch.get(key); return t != null && performance.now() - t < 1600; };

// ── Timer (nach Wanduhr) ─────────────────────────────────────────────────────────────
const T = { cur: null, iv: null, A: null };
const mmss = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
/** Dauer in Sekunden aus einer Dosis wie „2× 45 s“, „30 s“, „2 Min“. null = kein Timer. */
export function sekAus(dosis, sek) {
  if (Number.isFinite(+sek) && +sek > 0) return +sek;
  const t = String(dosis || '');
  const m = t.match(/(\d+)\s*(?:s|sek)\b/i); if (m) return +m[1];
  const n = t.match(/(\d+)\s*min\b/i); if (n) return +n[1] * 60;
  return null;
}
export const timerRest = key => (T.cur && T.cur.key === key ? Math.max(0, T.cur.dauer - Math.floor((Date.now() - T.cur.start) / 1000)) : null);
export const timerLaeuft = key => !!(T.cur && T.cur.key === key);
export function starteTimer(A, key, sek, fertig) {
  T.cur = { key, start: Date.now(), dauer: sek, fertig }; T.A = A;
  haptic(12); A.render(true); tick();
}
export function stoppeTimer(A) { T.cur = null; clearInterval(T.iv); T.iv = null; if (A) A.render(true); }
function tick() {
  if (!T.cur) { clearInterval(T.iv); T.iv = null; return; }
  const rest = timerRest(T.cur.key);
  if (rest <= 0) {
    const fertig = T.cur.fertig; T.cur = null; clearInterval(T.iv); T.iv = null;
    haptic([60, 40, 60]); fertig(); return;
  }
  for (const el of document.querySelectorAll(`[data-zt="${CSS.escape(T.cur.key)}"]`)) el.textContent = mmss(rest);
  if (!T.iv) T.iv = setInterval(tick, 1000);
}

// ── Zeile ───────────────────────────────────────────────────────────────────────────
const attrs = data => Object.entries(data).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('');
/**
 * key: stabil + eindeutig · act: Aktion beim Antippen (Knoten und Name) · tap: eigene Aktion für den Namen (z. B. aufklappen)
 * hold: Aktion bei langem Drücken · label: Name (Text) · detail: Mono-Zeile (HTML, vom Aufrufer escaped) · body: aufgeklappt
 * teil: angefangen (z. B. erster Satz) → die Ranke reicht bis hierher
 * timer: Dauer in s → während er läuft, zeichnet sich die Linie und die Detailzeile zeigt den Countdown
 */
export function zeile({ key, act, tap = null, hold = null, data = {}, label, detail = '', done = false, teil = false, now = false, open = false, body = '', timer = null, cls = '' }) {
  const d = attrs(data), lauf = timerLaeuft(key), rest = lauf ? timerRest(key) : null;
  const det = lauf ? `<span class="zr-tm" data-zt="${esc(key)}">${mmss(rest)}</span>` : detail;
  // Halten = sofort erledigt, überall: ohne eigene hold-Aktion die Abhak-Aktion (wenn der Name etwas anderes tut)
  const h = hold || (!done && !timer && tap && tap !== act ? act : null);
  const hd = h ? ` data-hold="${h}"` : '';
  return `<div class="zr${done ? ' done' : ''}${teil && !done ? ' teil' : ''}${now ? ' now' : ''}${open ? ' open' : ''}${lauf ? ' tm' : ''}${cls ? ` ${cls}` : ''}" data-z="${esc(key)}"${lauf ? ` data-tdur="${T.cur.dauer}" data-tstart="${T.cur.start}"` : ''}>
    <svg class="zr-ln" aria-hidden="true"></svg>
    <button class="zr-k" data-act="${act}"${d}${hd} aria-label="${esc(label)} ${done ? 'zurücknehmen' : timer ? 'Timer starten' : 'abhaken'}" aria-pressed="${done}"></button>
    <div class="zr-b"><button class="zr-t" data-act="${tap || act}"${d}${hd}${tap ? ` aria-expanded="${open}"` : ''}><span class="zr-l">${esc(label)}</span></button>
      ${det ? `<div class="zr-d">${det}</div>` : ''}${open && body ? `<div class="zr-p">${body}</div>` : ''}</div></div>`;
}

/** Linie, Knoten und Durchstreichen aller Zeilen in `root` (nur was sich geändert hat).
 *  Linien-Logik wie auf Heute: Die Ranke einer Liste existiert nur bis zum letzten erreichten Punkt (erledigt oder
 *  angefangen, Klasse `teil`). Davor ist nichts. Wird ein Punkt erreicht, zieht der Stift Stück für Stück zum Knoten,
 *  eine Glut blitzt an der Spitze, dann wird gekritzelt und durchgestrichen. Jede Zeile trägt ihr Stück der Ranke
 *  (Knoten → nächste Zeile, oben → Knoten); die Stücke sind flach gezeichnet und passen nahtlos aneinander. */
const LX = 20, KY = 20, SPEED = 0.55; // px pro ms (≈ Tab-Wechsel-Ranke)
const stand = new Map(); // key → zuletzt gezeichnete Abdeckung (0 nichts, 1 bis Knoten, 2 ganz)
export function zeichne(root) {
  if (!root) return;
  const gruppen = new Set();
  for (const el of root.querySelectorAll('.zr')) gruppen.add(el.parentElement);
  const rm = reducedMotion();
  // Erst alles messen, dann zeichnen: sonst rechnet der Browser das Layout für jede Zeile neu
  const listen = [...gruppen].map(par => [...par.children].filter(el => el.classList.contains('zr') && el.offsetParent).map(el => {
    const l = el.querySelector(':scope > .zr-b .zr-l'), done = el.classList.contains('done');
    return { el, l, done, top: el.offsetTop, h: el.offsetHeight, breite: done && l ? l.offsetWidth : 0 };
  }));
  for (const rows of listen) {
    let last = -1;
    rows.forEach(({ el, done }, i) => { if (done || el.classList.contains('teil')) last = i; });
    let t = 0; // laufende Verzögerung in ms innerhalb der Liste
    rows.forEach(({ el, l, done, top, h, breite }, i) => {
      const svg = el.querySelector(':scope > .zr-ln');
      if (!svg) return;
      const key = el.dataset.z, now = el.classList.contains('now');
      const nx = rows[i + 1], yN = nx ? nx.top - top : h;
      const cov = i < last ? 2 : i === last ? 1 : 0;
      const vor = stand.has(key) ? stand.get(key) : cov; stand.set(key, cov);
      const tm = el.dataset.tdur ? `${el.dataset.tstart}` : '';
      const fr = done && istFrisch(key);
      const sig = `${h}|${yN}|${cov}|${+done}|${+now}|${tm}|${+fr}`;
      if (svg.dataset.sig === sig && vor === cov) return;
      svg.dataset.sig = sig;
      svg.setAttribute('width', 40); svg.setAttribute('height', Math.max(h, yN)); svg.setAttribute('viewBox', `0 0 40 ${Math.max(h, yN)}`);
      let out = '';
      // Ranke: oberes Stück (Zeilenanfang → Knoten) nur wenn nicht erste Zeile, unteres Stück (Knoten → nächste Zeile)
      const stueck = (y0, y1, neu) => {
        if (y1 - y0 < 2) return '';
        const dur = Math.max(90, (y1 - y0) / SPEED);
        const an = neu && !rm ? ` class="zr-seg" pathLength="1000" style="animation-duration:${dur.toFixed(0)}ms;animation-delay:${t.toFixed(0)}ms"` : '';
        if (neu && !rm) t += dur;
        const len = y1 - y0, mid = (y0 + y1) / 2;
        return `<path${an} d="M20 ${y0} C${len > 20 ? 11 : 16} ${mid} 26 ${mid} 20 ${y1}" fill="none" stroke="#e6e6e6" stroke-width="1.1"/><path${an} d="M19 ${mid} q-7 -1 -11 -8 q2 7 11 8 M20 ${mid} q9 0 11 -9 q-4 6 -9 6" fill="none" stroke="#d5d0c8" stroke-width=".8"/>`;
      };
      if (cov >= 1 && i > 0) out += stueck(0, KY - 5, vor < 1);
      if (done && i === 0 && el.closest('#ln-todos')) out += `<g class="first-ink">${stueck(0, KY - 5, vor < 1 || fr)}</g>`;
      const ank = t; // Ankunft am Knoten
      if (cov >= 1 && vor < 1 && !rm && i > 0) out += `<circle class="zr-glut" cx="${LX}" cy="${KY - 5}" r="2.2" fill="${ACC}" style="animation-delay:${ank.toFixed(0)}ms"/>`;
      if (cov === 2) out += stueck(KY + 5, yN, vor < 2);
      if (tm) {
        const dauer = +el.dataset.tdur, verg = (Date.now() - +el.dataset.tstart) / 1000;
        const g = lineSig(LX, KY + 5, LX, h - 4, rng(hash(`t${key}`)), 1, 'dornen', true);
        out += `<path class="zr-tz" pathLength="1000" d="${g.spine}" fill="none" stroke="${ACC}" stroke-width="1.1" stroke-linecap="round" style="animation-duration:${dauer}s;animation-delay:-${verg.toFixed(1)}s"/>`;
      }
      // Knoten: Haken (erledigt), Stern mit rotem Kern (jetzt / Timer), sonst kleiner Ring
      const anim = done && !rm && (fr || cov > vor);
      const aktiv = now || !!tm;
      const zeichen = done ? '<path class="seal3" fill="none" pathLength="1" d="M14 20L19 25Q25 16 31 12" stroke-width="1.7"/>'
        : aktiv ? '<path d="M20 3Q20 19 36 20Q20 20 20 37Q19 21 4 20Q19 19 20 3" fill="#faf2e7"/><circle cx="20" cy="20" r="3" stroke="none" fill="#ff493b"/>' : '';
      out += `<g class="seed-knot3${anim ? ' fresh3' : ''}" style="--arrival:${ank}ms" stroke="${done || aktiv ? '#e7e1d7' : '#9d9993'}" fill="#050506" stroke-linecap="round" stroke-linejoin="round"><circle cx="20" cy="20" r="${done || aktiv ? 10 : 5.5}" pathLength="1"/>${zeichen}</g>`;
      svg.innerHTML = out;
      // Durchstreichen, sobald der Knoten gekritzelt ist
      const alt = l && l.querySelector('.hb-strike');
      if (alt) alt.remove();
      if (done && l) {
        const sw = Math.round(breite + 8), Ri = rng(hash(key) + 5);
        const d = `M2 ${f(16 + Ri() * 2)} C${f(sw * 0.3)} ${f(13 + Ri() * 3)} ${f(sw * 0.6)} ${f(18 + Ri() * 3)} ${sw - 2} ${f(15 + Ri() * 2)}`;
        l.insertAdjacentHTML('beforeend', `<svg class="hb-strike${anim ? ' anim' : ''}" aria-hidden="true" width="${sw}" height="30" viewBox="0 0 ${sw} 30"${anim ? ` style="--d:${((ank + 400) / 1000).toFixed(2)}s"` : ''}><path pathLength="100" d="${d}"/></svg>`);
      }
    });
  }
}

// ── Akkordeon ───────────────────────────────────────────────────────────────────────
/** Ist Abschnitt `id` im Tab offen? def = standardmäßig offener Abschnitt. */
export const offen = (A, tab, id, def = null) => ((A.ui.sek || {})[tab] ?? def) === id;
/** fest = immer offen (z. B. Habits), zählt nicht zum Akkordeon. */
export function sektion(A, tab, { id, titel, status = '', body = '', def = null, fest = false, cls = '' }) {
  const o = fest || offen(A, tab, id, def);
  const R = rng(hash(`${tab}|${id}`));
  return `<section class="sek${o ? ' open' : ''}${cls ? ` ${cls}` : ''}" data-sek="${esc(id)}">
    <button class="sek-k"${fest ? ' tabindex="-1"' : ` data-act="sek" data-tab="${esc(tab)}" data-id="${esc(id)}" aria-expanded="${o}"`}>
      <span class="sek-t">${esc(titel)}</span>${status && (!o || fest) ? `<span class="sek-s">${status}</span>` : ''}
      <svg class="sek-w" aria-hidden="true" viewBox="0 0 200 8" preserveAspectRatio="none"><path d="${wav(0, 200, 4, 1.1, R)}"/></svg>
    </button>${o ? `<div class="sek-b">${body}</div>` : ''}</section>`;
}

// ── Einmal beim Start: Akkordeon-Aktion und langes Drücken ───────────────────────────
export function initZeilen(A) {
  A.ui.sek = A.ui.sek || {};
  A.actions.sek = el => {
    const tab = el.dataset.tab, id = el.dataset.id;
    const def = A.ui.sekDef && A.ui.sekDef[tab];
    A.ui.sek[tab] = offen(A, tab, id, def) ? '' : id;
    haptic(6); A.render(true);
  };
  // Langes Drücken (Timer überspringen): nach 480 ms die hold-Aktion, der folgende Klick wird geschluckt
  let t = null, sx = 0, sy = 0, schluck = false;
  document.addEventListener('pointerdown', ev => {
    const el = ev.target.closest('[data-hold]'); if (!el) return;
    sx = ev.clientX; sy = ev.clientY; clearTimeout(t);
    t = setTimeout(() => { t = null; const fn = A.actions[el.dataset.hold]; if (fn) { schluck = true; haptic(24); fn(el); } }, 480);
  });
  const ab = () => { clearTimeout(t); t = null; };
  document.addEventListener('pointermove', ev => { if (t && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 10) ab(); });
  document.addEventListener('pointerup', ab); document.addEventListener('pointercancel', ab);
  document.addEventListener('click', ev => { if (schluck) { schluck = false; ev.stopPropagation(); ev.preventDefault(); } }, true);
  document.addEventListener('contextmenu', ev => { if (ev.target.closest('[data-hold]')) ev.preventDefault(); });
}
