// Sternkarte und Sonnen im Look „Nah dran“ (aus Testbau 08): große Sonne mit rotem Kern, Monde für die anderen Tabs,
// Flug der Sonne zwischen Karte und Tab-Kopf.
import { rng, hash } from './sigil.js';
import { $, $$, reducedMotion } from './dom.js';

var xy = (r, a) => `${(Math.cos(a) * r).toFixed(2)} ${(Math.sin(a) * r).toFixed(2)}`;
var bodies = { workout: [0.19, 0.592, "M-21 1H-10L-5 -9L1 11L7 -15L11 1H21"], koerper: [0.81, 0.592, "M0 -19C-4 -10 -15 -3 -12 6C-7 23 14 17 12 3Q10 -4 0 -19M-7 3Q-7 10 0 11"], todos: [0.27, 0.795, "M-14 -1L-4 10Q4 -4 17 -13"], kanaele: [0.73, 0.795, "M-17 -11H17V11H-17ZM-5 -5L6 0L-5 5Z"] };
var uid = 0;
function sturm(id, ratio, R) {
  const netz = ["", "", ""], fil = ["", "", ""];
  let staub = "";
  for (let k = 0; k < 15; k++) {
    const a = k * Math.PI * 2 / 15 + 0.12 * R(), h = k % 3, l = 51 + R() * 25, sign = k % 4 === 0 ? -1 : 1;
    const v = (r, t = 0) => xy(r, a + sign * (0.39 * r / l + 0.1 * Math.sin(r / 11) + t));
    netz[h] += `M${v(12)}Q${v(26, -0.04)} ${v(l * 0.53, 0.02)}L${v(l * 0.44, -0.09)}L${v(l * 0.76, 0.05)}L${v(l * 0.71, -0.02)}L${v(l)}L${v(l * 0.68, 0.12)}L${v(l * 0.72, 0.16)}Q${v(l * 0.47, 0.11)} ${v(13, 0.3)}`;
    for (let m = 0; m < 3; m++) {
      const r = 22 + m * 9 + R() * 5;
      fil[h] += `M${v(r)}L${v(r + 7, -0.12)}L${v(r + 5, -0.05)}L${v(r + 12, -0.14)}M${v(r + 2)}L${v(r + 8, 0.1)}`;
    }
    staub += `<circle transform="rotate(${k * 24})" cx="${44 + R() * 35}" r="${0.2 + R() * 0.55}"/>`;
  }
  let magma = "", jets = "";
  for (let i = 0; i < 64; i++) {
    const a = i * Math.PI / 32, rad = 15 + R() * 16;
    jets += `M${xy(11, a)}L${xy(rad, a + 0.08)}L${xy(12, a + 0.105)}`;
    const rr = Math.sqrt(R()) * 11;
    magma += `M${xy(rr, a)}l${(R() * 2 - 1).toFixed(2)} ${(R() * 2 - 1).toFixed(2)}`;
  }
  return `<svg class="solar sol sturm" viewBox="-84 -84 168 168" aria-hidden="true" fill="none"><defs><radialGradient id="${id}kern"><stop stop-color="#ff5222"/><stop offset=".26" stop-color="#ff4218"/><stop offset=".62" stop-color="#ff2009"/><stop offset="1" stop-color="#ce0d02"/></radialGradient><radialGradient id="${id}hof"><stop stop-color="#ff2504" stop-opacity=".86"/><stop offset="1" stop-color="#fa1901" stop-opacity="0"/></radialGradient></defs>
 <g fill="#ffe4cb">${staub}</g><g stroke="#dfded8"><g class="mantle"><g class="corona"><path d="${fil[0]}" stroke-width=".45" opacity=".58"/></g></g>
 ${netz.map((d, i) => `<g class="sturmast ast${i}"><path d="${d}" stroke-width="${[0.84, 0.5, 0.68][i]}" stroke="${["#fffdf2", "#92938e", "#c5c6bf"][i]}"/><path d="${fil[i]}" stroke-width=".42" opacity=".77"/></g>`).join("")}
 <circle class="orbit-score" r="70" transform="rotate(-90)" stroke="#ff7951" stroke-width="1.6" pathLength="100" stroke-dasharray="100 100" stroke-dashoffset="${100 - 100 * ratio}"/></g>
 <circle class="sturmlicht" r="36" fill="url(#${id}hof)"/><path d="M-12 -6C-38 -34 -8 -40 -4 -10 M9 8C36 5 35 24 11 13 M-8 9Q-25 34 -20 11" stroke="#ff4322" stroke-width="1.25"/><path d="${jets}" stroke="#ff3914" fill="#f72b0a" stroke-width=".48"/><circle class="rotkern" r="13" fill="url(#${id}kern)"/><path d="${magma}" stroke="#ffab55" stroke-linecap="round" stroke-width=".86" opacity=".55"/></svg>`;
}
export function sonne(kind = "heute", ratio = 0) {
  const id = "n" + ++uid, main = kind === "heute", R = rng(hash(kind));
  let rays = "", flame = "", iris = "", dust = "", fine = "";
  if (main) return sturm(id, ratio, R);
  for (let j = 0; j < 144; j++) {
    const a = j * Math.PI / 72, len = 41 + R() ** 3 * 16 + (j % 12 === 0 ? 15 : 0);
    rays += `M${xy(37 + R() * 3, a)}Q${xy(42, a + 0.05)} ${xy(len, a)}`;
    if (j % 6 === 0) flame += `M${xy(36, a - 0.17)}Q${xy(48, a + 0.12)} ${xy(len + 5, a)}Q${xy(47, a - 0.05)} ${xy(40, a + 0.24)}`;
    if (j % 18 === 0) fine += `M${xy(36, a - 0.42)}Q${xy(42, a)} ${xy(78, a)}Q${xy(41, a)} ${xy(36, a + 0.42)}M${xy(53, a - 0.14)}L${xy(62, a)}L${xy(52, a + 0.14)}`;
    if (j % 3 === 0) iris += `M${xy(5 + R() * 2, a)}L${xy(10 + R() * 3, a + 0.07)}`;
    if (j % 4 === 0) dust += `<circle transform="rotate(${j * 2.5})" cx="${46 + R() * 35}" r="${0.36 + R() * 0.7}"/>`;
  }
  return `<svg class="solar ${main ? "sol" : "luna"}" viewBox="-84 -84 168 168" aria-hidden="true" fill="none"><defs>
 <radialGradient id="${id}a" cx="25%" cy="16%" r="87%"><stop stop-color="#fffbf0"/><stop offset=".25" stop-color="#99999c"/><stop offset=".58" stop-color="#353638"/><stop offset="1" stop-color="#050505"/></radialGradient>
 <radialGradient id="${id}b"><stop stop-color="#fff5db"/><stop offset=".18" stop-color="#ffad66"/><stop offset=".44" stop-color="#ff4222"/><stop offset=".78" stop-color="#b5120a"/><stop offset="1" stop-color="#510401"/></radialGradient>
 <radialGradient id="${id}c"><stop stop-color="#ff2f0a" stop-opacity=".72"/><stop offset="1" stop-color="#fc2400" stop-opacity="0"/></radialGradient></defs>
 <g fill="#f2eadc" opacity=".65">${dust}</g><g stroke="#eae6dc" stroke-linecap="round"><g class="mantle"><g class="corona"><path stroke-width=".58" opacity=".72" d="${rays}"/><path d="${flame}" stroke-width=".65"/></g><path stroke-width=".85" d="${fine}"/></g>
 <circle r="52" stroke-width=".55" opacity=".64" stroke-dasharray=".5 3"/>
 <g transform="rotate(-22)"><ellipse rx="76" ry="14" stroke-width=".63"/><ellipse rx="70" ry="11" stroke-width=".45" opacity=".54"/></g>
 <circle r="35" fill="url(#${id}a)" stroke-width=".5"/><circle r="31.5" cx="2.7" cy="2.5" fill="#040405" stroke-width=".33"/>
 <circle class="orbit-score" r="38" transform="rotate(-90)" stroke-width="2.2" pathLength="100" stroke-dasharray="100 100" stroke-dashoffset="${100 - 100 * ratio}"/>
 <path d="M-71 28 Q-41 27 -22 18 M23 -9L70 -29" stroke-width=".7"/>
 <path d="${bodies[kind][2]}" stroke-width="2.7"/></g></svg>`;
}
function vine(k, j, w, h) {
  const [fx, fy] = bodies[k], x = w * fx, y = h * fy, X = w / 2, Y = h * 0.292, sign = Math.sign(fx - 0.5);
  const tief = fy > 0.7; // untere Monde: die Ranke läuft innen an den oberen vorbei
  const a = tief ? [X + sign * w * 0.03, Y + h * 0.24] : [X + sign * w * 0.16, Y + h * 0.113];
  const b = tief ? [X + sign * w * 0.02, y - h * 0.13] : [x - sign * w * 0.19, y - h * 0.043];
  const d = `M${X} ${Y} C${a} ${b} ${x} ${y}`;
  const point = (t) => [0, 1].map((i) => (1 - t) ** 3 * [X, Y][i] + 3 * (1 - t) ** 2 * t * a[i] + 3 * (1 - t) * t * t * b[i] + t ** 3 * [x, y][i]);
  let th = "";
  for (let n = 0; n < 9; n++) {
    const t = 0.32 + n * 0.068, [u, v] = point(t), [u1, v1] = point(t + 5e-3), angle = Math.atan2(v1 - v, u1 - u) * 180 / Math.PI;
    const side = n % 2 ? -1 : 1, sz = n % 3 === 0 ? 1 : 0.6;
    th += `<path style="--i:${n}" transform="translate(${u} ${v}) rotate(${angle}) scale(${sz} ${side * sz})" d="M0 0Q-5 -2 -15 -11Q-9 -2 5 0M0 0Q11 -2 18 -15Q14 -4 8 -4"/>`;
  }
  return `<g class="branch" data-branch="${k}" style="--j:${j}"><path class="track3" pathLength="1" d="${d}"/><path class="thread3" pathLength="1" d="${d}" transform="translate(${sign * 3 || 3} -2)"/><g class="leaves3">${th}</g><path class="comet3" pathLength="1" d="${d}"/></g>`;
}
export function karte(el, A, info, datum, m, esc, streak, hist) {
  const W = Math.min(el.clientWidth || innerWidth, 580), H = Math.max(540, Math.min(el.clientHeight || innerHeight, 950));
  const key = JSON.stringify([W, H, info, datum, m.done, m.total, m.active?.label, A.ui.hist, streak]);
  if (el.dataset.chart === key && $("#atlas", el)) return;
  el.dataset.chart = key;
  A.ui.stern = true;
  const R = rng(731), stars = Array.from({ length: 50 }, (_, i) => `<i${i >= 34 ? ' class="spark3"' : ""} style="left:${R() * 100}%;top:${R() * 100}%;--i:${i % 9};--s:${0.6 + R() * 1.7}px"></i>`).join("");
  const moons = Object.entries(bodies).map(([k, [x, y]], i) => `<button data-act="stern" data-to="${k}" class="moon" style="left:${100 * x}%;top:${100 * y}%;--j:${i};--dx:${(0.5 - x) * W}px;--dy:${(0.292 - y) * H}px" aria-label="${esc(info[k][0])} öffnen"><span class="seed3"><span class="astro">${sonne(k)}</span></span><span class="label3"><b>${esc(info[k][0])}</b><small>${esc(info[k][1])}</small></span></button>`).join("");
  el.innerHTML = `<div class="atlas-scroll"><div id="atlas" style="width:${W}px;height:${H}px;--scale3:${Math.min(W / 390, H / 780, 1.22)}"><div class="dust3">${stars}</div>
 <div class="date3">${esc(datum)}</div><div class="progress3">${m.done} / ${m.total}</div>
 <svg class="links3" viewBox="0 0 ${W} ${H}" aria-hidden="true">${Object.keys(bodies).map((k, i) => vine(k, i, W, H)).join("")}</svg>
 <button id="orb" data-act="orb" aria-label="Heute öffnen. Lang drücken: schlechter Tag"><span class="astro">${sonne("heute", m.ratio)}</span></button>
 <button class="next3" data-act="stern" data-to="heute"><b>heute</b><span>${esc(m.active ? (m.active.type === "workout" && m.active.workoutName ? `Workout · ${m.active.workoutName}` : m.active.label) : m.satz)}</span></button>${moons}
 <button class="set3" data-act="nav" data-to="settings">einstellungen</button>
 <button class="history3" data-act="hist" aria-expanded="${!!A.ui.hist}">${streak}</button>
 ${A.ui.hist ? `<button class="history-sheet3" data-act="hist"><span class="hist-line">${hist}</span><small>14 Tage · Morgen oder Training</small></button>` : ""}</div></div>`;
  const root = $("#atlas", el);
  if (A.ui.chartVisited || A.ui.hist) root.classList.add("recall");
  A.ui.chartVisited = true;
  for (const btn of $$(".moon", root)) {
    const branch = $(`[data-branch=${btn.dataset.to}]`, root);
    for (const name of ["pointerenter", "focus", "pointerdown"]) btn.addEventListener(name, () => branch.classList.add("lit"));
    for (const name of ["pointerleave", "blur", "pointercancel"]) btn.addEventListener(name, () => branch.classList.remove("lit"));
  }
}
export function crown(name) {
  if (!bodies[name]) return;
  const head = $("#s-" + name + " .head-orb");
  if (head && !$(".solar", head)) head.innerHTML = sonne(name);
}
var clear = () => {
};
export function take(prev, name) {
  clear();
  if (reducedMotion() || !prev || prev === "settings" || name === "settings") return;
  const target = name === "start" ? prev : name;
  const node = prev === "start" ? $(name === "heute" ? "#atlas #orb" : `#atlas [data-to=${name}].moon`) : $("#s-" + prev + " .head-orb");
  if (!node || !node.getBoundingClientRect().width) return;
  return { r: node.getBoundingClientRect(), target };
}
export function arrive(t, name) {
  if (!t || reducedMotion()) return;
  const dst = name === "start" ? $(t.target === "heute" ? "#atlas #orb .astro" : `#atlas [data-to=${t.target}].moon .astro`) : $("#s-" + name + " .head-orb");
  if (!dst) return;
  if (name === "start") {
    $("#atlas")?.classList.add("recall");
    $$(".returning").forEach((n) => n.classList.remove("returning"));
    dst.closest("button").classList.add("returning");
  }
  const a = t.r, b = (name === "start" ? dst.closest("button") : dst).getBoundingClientRect();
  if (!b.width || b.bottom < 0 || a.bottom < 0) return;
  const el = document.createElement("div");
  el.className = "transit";
  el.innerHTML = sonne(t.target);
  el.setAttribute("aria-hidden", "true");
  const dx = b.left + b.width / 2 - a.left - a.width / 2, dy = b.top + b.height / 2 - a.top - a.height / 2;
  Object.assign(el.style, { left: a.left + "px", top: a.top + "px", width: a.height + "px", height: a.height + "px", marginLeft: (a.width - a.height) / 2 + "px" });
  document.body.append(el);
  const scale = b.height / a.height;
  dst.style.opacity = "0";
  const anim = el.animate([{ transform: "none" }, { transform: `translate(${dx * 0.51 + (dy < 0 ? 27 : -27)}px,${dy * 0.55 - 12}px) scale(${(1 + scale) * 0.57}) rotate(-14deg)`, offset: 0.52 }, { transform: `translate(${dx}px,${dy}px) scale(${scale})` }], { duration: 540, easing: "cubic-bezier(.34,.02,.15,1)", fill: "both" });
  clear = () => {
    anim.cancel();
    dst.style.opacity = "";
    el.remove();
    clear = () => {
    };
  };
  anim.onfinish = () => {
    if (el.isConnected) clear();
  };
}
