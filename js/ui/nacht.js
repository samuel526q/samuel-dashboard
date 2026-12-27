// Bewegung und Bausteine im Look „Nah dran“ (aus Testbau 08): Leiste unten, Kopf von Heute, Ranke, Wischen und Ziehen.
import { rng, hash, lineSig } from './sigil.js';
import { $, $$, reducedMotion } from './dom.js';
import { sonne } from './atlas.js';

var soft = "cubic-bezier(.18,.76,.22,1)";
var spring = "cubic-bezier(.16,.88,.26,1.22)";
function play(el, frames, duration, delay = 0, easing = soft) {
  if (!el || reducedMotion()) return;
  return el.animate(frames, { duration, delay, easing, fill: "backwards" });
}
function sky() {
  return sonne("heute");
}
var glyphs = { heute: "M12 1V5 M12 19V23 M1 12H5 M19 12H23 M5 5L7 7 M17 17L19 19 M5 19L7 17 M17 7L19 5 M12 6Q23 12 12 18Q1 12 12 6 M11 12h2", workout: "M2 14L7 15L11 4L13 20L17 9L22 10 M3 9L2 17 M22 7L21 15", koerper: "M12 2C10 8 4 9 5 15C6 24 20 23 19 14Q18 10 12 2 M12 10Q7 17 13 17", todos: "M3 8L6 11L13 3 M11 10L21 9 M4 17L6 20L10 15 M13 18L21 17", kanaele: "M3 6L21 5L20 18L4 19Z M10 9L15 12L10 15Z" };
var order = Object.keys(glyphs);
var names = ["heute", "workout", "körper", "aufgaben", "kanäle"];
export function dock(A) {
  let nav = $("#dock");
  if (!nav) {
    nav = document.createElement("nav");
    nav.id = "dock";
    nav.setAttribute("aria-label", "Bereiche");
    nav.innerHTML = `<div class="dockpath"><i></i></div>` + order.map((n, i) => `<button data-act="nav" data-to="${n}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${glyphs[n]}"/></svg>${names[i]}</button>`).join("");
    document.body.append(nav);
  }
  nav.hidden = !order.includes(A.screen) && A.screen !== "start";
  nav.classList.toggle("mapdock", A.screen === "start" && A.atlas);
  const i = order.indexOf(A.screen);
  nav.style.setProperty("--pos", Math.max(i, 0));
  $(".dockpath", nav).style.opacity = i < 0 ? "0" : "1";
  for (const el of $$("button", nav)) {
    const active = el.dataset.to === A.screen;
    el.setAttribute("aria-current", active ? "page" : "false");
    if (active) play($("svg", el), [{ transform: "translateY(4px) scale(.8)" }, { transform: "translateY(-4px) rotate(8deg)", offset: 0.46 }, { transform: "none" }], 420);
  }
}
export function header(root, A, m) {
  let head = $(".dayhead", root);
  if (!head) {
    head = document.createElement("header");
    head.className = "dayhead";
    const date = (new Date(A.tag + "T12:00:00")).toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "long" });
    head.innerHTML = `<button class="head-orb" id="eclipse" data-act="home" aria-label="Sternbild öffnen"><span class="tide">${sky()}</span></button><div class="headline"><time>${date}</time><h1>heute</h1><button class="count2" data-act="focus-jetzt" aria-label="Zum nächsten Schritt"><span class="h-sub"></span><i></i><b>↓</b></button></div>`;
    root.insertBefore(head, $("#hb-body", root));
    const offset = Math.min(root.clientWidth * 0.32, 100);
    play($(".tide", head), [{ transform: `translate(${offset}px,52px) scale(1.33) rotate(-29deg)`, opacity: 0.2 }, { transform: "translate(-4px,-3px) scale(.96) rotate(2deg)", offset: 0.74, opacity: 1 }, { transform: "none" }], 780);
    play($(".headline h1", head), [{ clipPath: "inset(0 100% 0 -18px)" }, { clipPath: "inset(-20px -20px -20px -18px)" }], 580, 130);
    A.actions["focus-jetzt"] = () => {
      const row = $(".hb-row.is-active");
      if (!row) return;
      const s = $("#sc-heute");
      s.scrollTo({ top: s.scrollTop + row.getBoundingClientRect().top - innerHeight * 0.33, behavior: reducedMotion() ? "auto" : "smooth" });
      pulse($(".knot", row));
    };
  }
  const score = $(".orbit-score", head);
  if (score.dataset.n === String(m.done) && score.dataset.total === String(m.total)) return;
  const change = score.dataset.n !== void 0;
  score.dataset.n = m.done;
  score.dataset.total = m.total;
  score.style.strokeDashoffset = 100 - 100 * m.done / Math.max(1, m.total);
  const count = $(".count2 span", head);
  count.textContent = !m.total ? "nichts geplant" : m.allDone ? "geschafft" : `${m.done} / ${m.total}`;
  $(".count2 i", head).innerHTML = Array.from({ length: m.total }, (_, i) => `<u class="${i < m.done ? "marked" : ""}"></u>`).join("");
  if (change) {
    play(count, [{ transform: "translateY(6px)", opacity: 0.3 }, { transform: "none", opacity: 1 }], 280, 120, spring);
    play($(".tide", head), [{ transform: "scale(.95)" }, { transform: "scale(1.07) rotate(3deg)", offset: 0.42 }, { transform: "none" }], 520);
  }
}
function pulse(el) {
  if (!el || reducedMotion()) return;
  const welle = document.createElement("i");
  welle.className = "tapwave";
  el.append(welle);
  const a = play(welle, [{ transform: "scale(.35)", opacity: 1 }, { transform: "scale(2.45)", opacity: 0 }], 520);
  if (a) a.onfinish = () => welle.remove();
}
var check = `<svg aria-hidden="true" viewBox="0 0 42 42" fill="none"><path class="ring2" d="M22 10C36 11 35 33 20 32C6 32 7 11 22 10Q29 9 32 17" pathLength="1"/><path class="tick2" pathLength="1" d="M14 20L20 26Q25 16 33 12"/><path class="star2" d="M21 1Q22 20 39 21Q22 21 21 41Q20 21 3 21Q20 20 21 1"/><circle class="pupil" cx="21" cy="21" r="3.1"/></svg>`;
var strike = `<svg class="strike2" viewBox="0 0 120 18" preserveAspectRatio="none" aria-hidden="true"><path pathLength="1" d="M1 12L19 9L25 10L63 8L72 9L119 6"/><path class="zacke" pathLength="1" d="M3 12L13 5L10 11L24 15L19 10M90 8L100 3L97 7L111 12L106 7L119 4"/></svg>`;
export function stamp(rows) {
  for (const row of rows) {
    const btn = $(".knot", row);
    btn.innerHTML = check;
    if (row.classList.contains("is-done")) $(".hb-l", row).insertAdjacentHTML("beforeend", strike);
  }
}
export function before(root) {
  const boxes = new Map();
  for (const el of $$(".hb-row,.hb-blk", root)) boxes.set(el.dataset.id, { y: el.offsetTop, done: el.classList.contains("is-done"), active: el.classList.contains("is-active") });
  return boxes;
}
export function trace(old) {
  const root = $("#ln-heute");
  if (!root || !root.offsetParent) return;
  const svg = $("#hb-svg"), list = $(".hb-list", root);
  if (!list) return;
  const rows = $$(".hb-row,.hb-blk", list), top = list.offsetTop + $("#hb-body", root).offsetTop;
  const pts = rows.map((el) => ({ el, id: el.dataset.id, y: el.offsetTop, done: el.classList.contains("is-done"), active: el.classList.contains("is-active") }));
  const width = root.clientWidth, height = root.offsetHeight, orb = $("#eclipse", root), origin = orb.offsetTop + orb.offsetHeight * 0.82 + $(".dayhead", root).offsetTop;
  const key = [width, height, origin, top, ...pts.map((p) => p.id + ":" + p.y + ":" + p.done)].join("|");
  if (!old && svg.dataset.geometry === key) return;
  svg.dataset.geometry = key;
  let prev = origin, x = 70, parts = "", delay = 0;
  const paths = [];
  for (const p of pts) {
    if (!p.done) continue;
    const y = top + p.y + 23;
    const dx = 49, mid = prev + (y - prev) * 0.65;
    const d = `M${x} ${prev}Q${x - 4} ${mid - 6} ${dx + 2} ${mid}l-4 -1L${dx} ${y}`;
    const grow = old && !old.get(p.id)?.done;
    const thorns = `M${dx} ${y - 12}l-7 -9 4 2 -10 -14 12 10 -2 -5 5 9 M${dx} ${y - 18}l13 -14 -5 9 9 -5 -12 12 1 -5 -6 9`;
    parts += `<g class="trail" data-to="${p.id}"><path d="${d}" pathLength="1" class="spine"/><path d="${thorns}" class="thorns"/><path class="frond" pathLength="1" d="M${dx} ${y - 9}l-3 -18 5 4 -8 -21 10 14 5 -11 -4 16 6 -4 -11 20"/></g>`;
    paths.push({ p, grow, delay });
    if (grow) delay += 135;
    prev = y;
    x = dx;
  }
  svg.setAttribute("width", width);
  svg.setAttribute("height", height);
  svg.innerHTML = parts;
  paths.forEach(({ p, grow, delay: spaet }, i) => {
    if (!grow) return;
    const g = svg.children[i];
    if (old?.has(p.id)) burst($(".knot", p.el), spaet + 210);
    play($(".spine", g), [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], 275, spaet, "ease-in-out");
    play($(".frond", g), [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], 260, spaet + 135);
    play($(".thorns", g), [{ opacity: 0 }, { opacity: 1 }], 155, spaet + 180);
    play($(".ring2", p.el), [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], 190, spaet + 230);
    play($(".tick2", p.el), [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], 160, spaet + 320);
    play($(".strike2 .zacke", p.el), [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], 240, spaet + 480);
    play($(".strike2 path", p.el), [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], 245, spaet + 370);
    play($(".knot svg", p.el), [{ transform: "scale(.84)" }, { transform: "scale(1.22) rotate(-8deg)", offset: 0.5 }, { transform: "none" }], 365, spaet + 190);
  });
  if (!old) return;
  pts.forEach(({ el, y, id: id, active, done }, i) => {
    const war = old.get(id), dy = war ? war.y - y : 12;
    if (Math.abs(dy) > 1 || !war) play(el, [{ transform: `translateY(${Math.max(-120, Math.min(120, dy))}px)`, opacity: war ? 1 : 0.15 }, { transform: "none", opacity: 1 }], war ? 350 : 400, war ? 0 : Math.min(i * 34, 195));
    if (active && !war?.active) play($(".knot svg", el), [{ transform: "scale(.38) rotate(-55deg)" }, { transform: "scale(1.16) rotate(8deg)", offset: 0.68 }, { transform: "none" }], 480, war ? 180 : 80);
    if (!done && war?.done) play($(".knot svg", el), [{ transform: "rotate(26deg) scale(1.15)" }, { transform: "rotate(-14deg) scale(.86)" }, { transform: "none" }], 340);
  });
}
var stop;
var drop = 0;
export function finish() {
  if (stop) stop();
}
export function cross(from, to, dir) {
  finish();
  const w = innerWidth, h = innerHeight, x = drop;
  drop = 0;
  from.style.transform = "";
  from.style.opacity = "";
  if (reducedMotion()) {
    from.classList.remove("on");
    return;
  }
  const path = lineSig(23, -5, 23, h + 15, rng(hash(to.id)), 0.91, "dornen", true);
  const ribbon = document.createElement("div");
  ribbon.className = "inkflight";
  ribbon.innerHTML = `<svg width="50" height="${h}" fill="none"><path d="${path.d}" stroke="#d7d4ca" stroke-width=".92"/><path d="${path.spine}" transform="translate(4 -4)" stroke="#aaa7a2" stroke-width=".5"/><circle cx="23" cy="${h * 0.45}" r="2.7" fill="var(--ink)"/></svg>`;
  document.body.appendChild(ribbon);
  const t = dir > 0 ? w : 0;
  from.style.pointerEvents = "none";
  const a = play(from, [{ transform: `translateX(${x}px)`, opacity: 1 }, { transform: `translateX(${x - dir * w * 0.37}px) scale(.96)`, opacity: 0 }], 340);
  const b = play(to, [{ transform: `translateX(${dir * w * 0.44 + x * 0.16}px) scale(.98)`, opacity: 0 }, { transform: `translateX(${-dir * 4}px)`, opacity: 1, offset: 0.77 }, { transform: "none" }], 465);
  const c = play(ribbon, [{ transform: `translateX(${t - 23 + x}px)`, opacity: 0 }, { opacity: 1, offset: 0.17 }, { opacity: 0.83, offset: 0.72 }, { transform: `translateX(${w - t - 23}px)`, opacity: 0 }], 490, 0, "cubic-bezier(.36,.03,.13,1)");
  const hide = () => {
    from.classList.remove("on");
    from.style.pointerEvents = "";
  };
  a.onfinish = hide;
  stop = () => {
    a.cancel();
    b.cancel();
    c.cancel();
    ribbon.remove();
    hide();
    stop = null;
  };
  c.onfinish = () => {
    if (ribbon.isConnected) finish();
  };
}
function snap(el, delta) {
  if (!el) return;
  el.style.transform = "";
  if (!delta) return;
  play(el, [{ transform: `translate3d(${delta}px,0,0)` }, { transform: `translate3d(${-delta * 0.08}px,0,0)`, offset: 0.66 }, { transform: "none" }], 360);
}
export function touch(A) {
  let g, button, press;
  const cancel = () => {
    if (!g) return;
    const s = g;
    g = null;
    s.line?.remove();
    s.el?.classList.remove("pulling");
    snap(s.el, s.offset);
  };
  const start = (target, x, y) => {
    cancel();
    if (order.indexOf(A.screen) < 0 || target.closest("#dock, #notes, .slide, input, textarea, select, .stepper, [data-noswipe],.dragging, [contenteditable]")) return;
    const knot = target.closest(".hb-row > .knot");
    const node = knot && A.model().nodes.find((n) => n.id === knot.dataset.id);
    const canPull = knot && ["check", "timer", "dose", "doses", "flow"].includes(node?.type);
    g = { x, y, knot: canPull ? knot : null, screen: A.screen, target, at: performance.now(), offset: 0 };
  };
  const move = (x, y, e) => {
    if (!g) return;
    let dx = x - g.x, dy = y - g.y;
    if (!g.el) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 8) return;
      if (Math.abs(dy) * 1.45 > Math.abs(dx) || g.screen !== A.screen || $(".dragging")) {
        cancel();
        return;
      }
      finish();
      g.el = g.knot && dx > 0 ? g.knot : $("#s-" + A.screen);
      g.el.classList.add("pulling");
      if (g.knot === g.el) {
        const r = g.knot.getBoundingClientRect();
        g.line = document.createElement("div");
        g.line.id = "tether";
        g.line.style.cssText = `left:${r.left + r.width / 2}px;top:${r.top + r.height / 2}px`;
        g.line.innerHTML = `<svg viewBox="0 0 100 20" preserveAspectRatio="none"><path d="M0 10Q30 2 65 11T100 10 M57 10Q63 7 67 1 M35 7L42 15" fill="none" stroke="currentColor"/></svg><span></span>`;
        document.body.append(g.line);
      }
    }
    if (e?.cancelable) e.preventDefault();
    if (g.line) {
      g.offset = Math.max(0, Math.min(dx, 88) + Math.sqrt(Math.max(0, dx - 88)) * 4);
      g.line.style.width = g.offset + "px";
      const yes = dx >= 84;
      if (g.yes !== yes) {
        g.yes = yes;
        g.line.classList.toggle("yes", yes);
        $("span", g.line).textContent = yes ? "loslassen" : g.knot.getAttribute("aria-pressed") === "true" ? "zurück" : "abhaken";
        if (yes) pulse(g.knot);
      }
    } else {
      const edge = !order[order.indexOf(A.screen) - Math.sign(dx)];
      g.offset = (edge ? 0.19 : 0.68) * Math.sign(dx) * Math.min(Math.abs(dx), innerWidth * 0.76);
    }
    g.el.style.transform = `translate3d(${g.offset}px,0,0)`;
  };
  const end = (x, y, e) => {
    if (!g) return;
    const dx = x - g.x, dy = y - g.y;
    if (!g.el && Math.abs(dx) > 65) move(x, y, e);
    if (!g?.el || g.screen !== A.screen) {
      cancel();
      return;
    }
    const s = g;
    g = null;
    s.el.classList.remove("pulling");
    if (e?.cancelable) e.preventDefault();
    if (s.line) {
      s.line.remove();
      if (dx >= 84 && Math.abs(dy) < 70) {
        s.el.style.transform = "";
        A.actions.knot(s.knot);
      } else snap(s.el, s.offset);
      return;
    }
    const dir = dx < 0 ? 1 : -1, next = order[order.indexOf(A.screen) + dir];
    if (next && Math.abs(dx) >= Math.min(70, innerWidth * 0.18) && Math.abs(dx) > Math.abs(dy) * 1.55) {
      drop = s.offset;
      s.el.style.transform = "";
      A.go(next, { anim: "swipe", dir });
    } else snap(s.el, s.offset);
  };
  document.addEventListener("touchstart", (e) => {
    if (e.touches.length !== 1) {
      cancel();
      return;
    }
    const t = e.touches[0];
    start(e.target, t.clientX, t.clientY);
  }, { passive: true });
  document.addEventListener("touchmove", (e) => {
    if (e.touches.length !== 1) return cancel();
    const t = e.touches[0];
    move(t.clientX, t.clientY, e);
  }, { passive: false });
  document.addEventListener("touchend", (e) => {
    const t = e.changedTouches[0];
    if (t) end(t.clientX, t.clientY, e);
  }, { passive: false });
  document.addEventListener("touchcancel", cancel);
  addEventListener("blur", cancel);
  let mouse = false, skip = null;
  document.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    skip = null;
    if (e.pointerType === "mouse") {
      mouse = true;
      start(e.target, e.clientX, e.clientY);
    }
    button = e.target.closest("button:not(:disabled)");
    if (!button || reducedMotion()) return;
    const el = button.closest("#atlas") ? $(".solar,b", button) || null : button.matches(".knot") ? $("svg", button) : button;
    press = play(el, [{ transform: "scale(1)" }, { transform: `scale(${button.matches(".knot,.zr-k,.head-orb") ? 0.79 : 0.955}) rotate(-1deg)` }], 105);
    if (press) press.effect.updateTiming({ fill: "forwards" });
  });
  document.addEventListener("pointermove", (e) => {
    if (mouse && e.pointerType === "mouse") move(e.clientX, e.clientY, e);
  });
  const up = (e) => {
    if (mouse && e.pointerType === "mouse") {
      mouse = false;
      if (g?.el) skip = g.target;
      end(e.clientX, e.clientY, e);
    }
    if (press) {
      press.cancel();
      press = null;
    }
    if (button?.isConnected && !g?.el) {
      const target = button.closest("#atlas") ? $(".solar,b", button) || null : button.matches(".knot") ? $("svg", button) : button;
      play(target, [{ transform: "scale(.94)" }, { transform: "scale(1.034) rotate(1deg)", offset: 0.52 }, { transform: "none" }], 282);
    }
    button = null;
  };
  document.addEventListener("pointerup", up);
  document.addEventListener("pointercancel", (e) => {
    mouse = false;
    up(e);
  });
  document.addEventListener("click", (e) => {
    if (skip && (skip === e.target || e.target.contains(skip) || skip.contains(e.target))) {
      e.preventDefault();
      e.stopImmediatePropagation();
      skip = null;
    }
  }, true);
  let bild = 0;
  document.addEventListener("scroll", (e) => {
    if (e.target.id !== "sc-heute" || bild || reducedMotion()) return;
    bild = requestAnimationFrame(() => {
      bild = 0;
      const orb = $("#eclipse .tide");
      if (!orb) return;
      const y = Math.min(240, Math.max(-55, e.target.scrollTop));
      orb.style.transform = `rotate(${y * 0.11}deg) scale(${1 - y * 65e-5})`;
    });
  }, true);
}
function burst(el, delay = 0) {
  if (reducedMotion() || !el) return;
  const box = document.createElement("span");
  box.className = "inkburst";
  box.setAttribute("aria-hidden", "true");
  el.append(box);
  for (let k = 0; k < 8; k++) {
    const dot = document.createElement("b");
    box.append(dot);
    const a = k * 45 + (k % 2 ? 7 : 0), d = k % 2 ? 22 : 31;
    const anim = play(dot, [{ opacity: 0, transform: `rotate(${a}deg) translateY(-4px) scaleY(.1)` }, { opacity: 0.93, transform: `rotate(${a}deg) translateY(-14px) scaleY(1.4)`, offset: 0.29 }, { opacity: 0, transform: `rotate(${a}deg) translateY(-${d}px) scaleY(.1)` }], 360, delay + k * 6);
    if (k === 7 && anim) anim.onfinish = () => box.remove();
  }
}
export function measure(scr) {
  if (reducedMotion() || !scr || !["s-workout", "s-todos", "s-koerper", "s-kanaele"].includes(scr.id)) return;
  const base = scr.getBoundingClientRect().top;
  const rects = new Map();
  for (const el of $$(".zr[data-z],.sek[data-sek]", scr)) {
    const key = el.dataset.z || "group" + el.dataset.sek;
    rects.set(key, { el, y: el.getBoundingClientRect().top - base, done: el.classList.contains("done") });
  }
  return () => {
    const now = $$(".zr[data-z],.sek[data-sek]", scr).map((el) => ({ el, was: rects.get(el.dataset.z || "group" + el.dataset.sek), y: el.getBoundingClientRect().top - base }));
    for (const { el, was, y } of now) {
      if (was?.el === el || y > innerHeight + 40 || y < -90) continue;
      if (was && !was.done && el.classList.contains("done")) burst($(".zr-k", el), 95);
      if (el.closest(".sek-b")) continue;
      const diff = was ? Math.min(140, Math.max(-140, was.y - y)) : 13;
      if (Math.abs(diff) > 1) play(el, [{ transform: `translateY(${diff}px)`, opacity: was ? 1 : 0.2 }, { transform: "none", opacity: 1 }], 330);
    }
    if (!rects.size) return;
    const active = $(".h-tab[aria-pressed=true]", scr);
    if (active) play(active, [{ opacity: 0.64 }, { opacity: 1 }], 190);
  };
}
