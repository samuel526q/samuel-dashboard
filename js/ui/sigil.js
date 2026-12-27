// Sigil-Generatoren „Notizbuch um Mitternacht“ – portiert aus design-ref/heute-v3.dc.html (renderVals).
// Alles rein: gibt SVG-Pfad-Strings zurück. Geseedeter Zufall, damit Formen stabil bleiben (gleicher Seed = gleiche Form).

/** Park-Miller-RNG wie im Entwurf. */
export const rng = seed => { let s = seed % 2147483647; if (s <= 0) s += 2147483646; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; };
/** Stabiler Seed aus einem Text (Datum, Tab, Routinen-id). */
export const hash = str => { let h = 2166136261; for (const c of String(str)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return (h >>> 0) % 2147483646 + 1; };
export const f = n => n.toFixed(1);
const P2 = (x, y) => f(x) + ' ' + f(y);

/** Voller Kreis als Pfad. */
export const ring = (cx, cy, r) => 'M' + f(cx + r) + ' ' + f(cy) + ' A' + r + ' ' + r + ' 0 1 1 ' + f(cx - r) + ' ' + f(cy) + ' A' + r + ' ' + r + ' 0 1 1 ' + f(cx + r) + ' ' + f(cy) + ' ';

/** Kugelschreiber-Knoten: eine durchgehende, kreisende Kritzel-Linie. */
export function scrib(cx, cy, r, N, R) {
  let d = 'M' + f(cx) + ' ' + f(cy) + ' ';
  let a = R() * 6.283, end = { x: cx, y: cy };
  for (let t = 1; t <= N; t++) {
    a += 0.6 + R() * 0.3;
    const grow = Math.min(1, t / 6);
    const rr = r * grow * (0.45 + 0.55 * Math.abs(Math.sin(t * 0.37 + R() * 0.5)));
    const ox = Math.sin(t * 0.21) * r * 0.22, oy = Math.cos(t * 0.17) * r * 0.22;
    end = { x: cx + ox + rr * Math.cos(a), y: cy + oy + rr * Math.sin(a) };
    d += 'L' + f(end.x) + ' ' + f(end.y) + ' ';
  }
  return { d, end };
}

/** Sigil-Ranke von (x1,y1) nach (x2,y2). Stile: dornen (Standard), sichel, perlen, doppelt. */
export function lineSig(x1, y1, x2, y2, R, sc, style = 'dornen', flach = false) {
  const ang = Math.atan2(y2 - y1, x2 - x1), L = Math.hypot(x2 - x1, y2 - y1);
  // Feste Dichte statt fester Anzahl: etwa ein Dorn alle 18 px (Punkt alle 9 px), Wellen und Amplitude wachsen mit der Strecke
  const N = Math.max(flach ? 4 : 16, 2 * Math.round(L / 18)), waves = Math.max(1, Math.round(L / 140)), ampK = Math.min(2, Math.max(1, Math.sqrt(L / 110)));
  const dx = Math.cos(ang), dy = Math.sin(ang), px = -dy, py = dx, ph = R() * 6;
  const P = (t, amp, phase) => { const w = Math.sin(t * Math.PI * 2 * waves + phase) * amp * ampK * sc * Math.pow(Math.sin(Math.PI * t), waves > 1 ? 0.35 : 1); return [x1 + t * L * dx + w * px, y1 + t * L * dy + w * py]; };
  const pathOf = (amp, phase) => { let d = ''; for (let i = 0; i <= N; i++) { const q = P(i / N, amp, phase); d += (i ? 'L' : 'M') + f(q[0]) + ' ' + f(q[1]) + ' '; } return d; };
  const spine = pathOf(3.5, ph);
  let th = '', red = '';
  const thorn = (b, s, w) => {
    const bx = b[0] + px * s * 1.2, by = b[1] + py * s * 1.2;
    const tx = b[0] + px * s * w - dx * w * 0.9, ty = b[1] + py * s * w - dy * w * 0.9;
    th += 'M' + f(bx - dx * 2) + ' ' + f(by - dy * 2) + ' Q' + f(b[0] + px * s * w * 0.35) + ' ' + f(b[1] + py * s * w * 0.35) + ' ' + f(tx) + ' ' + f(ty) + ' Q' + f(b[0] + px * s * w * 0.5 + dx * w * 0.3) + ' ' + f(b[1] + py * s * w * 0.5 + dy * w * 0.3) + ' ' + f(bx + dx * 2.5) + ' ' + f(by + dy * 2.5) + ' ';
  };
  for (let i = flach ? 1 : 2; i <= N - (flach ? 1 : 2); i += 2) {
    const t = i / N, env = flach ? 1 : Math.pow(Math.sin(Math.PI * t), N > 16 ? 0.25 : 0.7), w = (4 + R() * 6) * env * sc;
    if (w < 1.2) continue;
    const b = P(t, 3.5, ph), s = (i / 2) % 2 ? 1 : -1;
    if (style === 'dornen') { thorn(b, 1, w); thorn(b, -1, w); }
    else if (style === 'sichel') {
      const ax = b[0] + px * s * w * 1.3, ay = b[1] + py * s * w * 1.3;
      const qx = b[0] + px * s * w * 0.6 - dx * w * 1.4, qy = b[1] + py * s * w * 0.6 - dy * w * 1.4;
      th += 'M' + f(b[0]) + ' ' + f(b[1]) + ' Q' + f(ax) + ' ' + f(ay) + ' ' + f(qx) + ' ' + f(qy) + ' Q' + f(b[0] + px * s * w * 0.8 - dx * w * 0.3) + ' ' + f(b[1] + py * s * w * 0.8 - dy * w * 0.3) + ' ' + f(b[0] + px * s * 1.2 + dx * 2) + ' ' + f(b[1] + py * s * 1.2 + dy * 2) + ' ';
    } else if (style === 'perlen') {
      const r = 1.4 + env * 1.6 * sc, cx = b[0] + px * s * (r + 2.2), cy = b[1] + py * s * (r + 2.2);
      th += 'M' + f(cx + r) + ' ' + f(cy) + ' A' + f(r) + ' ' + f(r) + ' 0 1 1 ' + f(cx - r) + ' ' + f(cy) + ' A' + f(r) + ' ' + f(r) + ' 0 1 1 ' + f(cx + r) + ' ' + f(cy) + ' ';
      if (i % 4 === 0) thorn(b, -s, w * 0.6);
    } else if (style === 'doppelt') { if (i % 4 === 0) { thorn(b, 1, w * 0.6); thorn(b, -1, w * 0.6); } }
  }
  if (style === 'doppelt') red = pathOf(5.5, ph + Math.PI);
  const e = P(1, 3.5, ph);
  const tip = 'M' + f(e[0] - px * 1.1) + ' ' + f(e[1] - py * 1.1) + ' L' + f(e[0] + dx * 6 * sc) + ' ' + f(e[1] + dy * 6 * sc) + ' L' + f(e[0] + px * 1.1) + ' ' + f(e[1] + py * 1.1) + ' ';
  return { d: spine + th + (flach ? '' : tip), spine, red };
}

/** Die Sonne (Heute-Punkt): offener Innenring, 12 Strahlen abwechselnd Sigil-Ranke und eingerollter Schnörkel, gepunkteter Außenring. */
export function sun(cx, cy, style = 'dornen', seed = 77) {
  const R = rng(seed);
  let d = ring(cx, cy, 4.5), red = '', curls = '';
  d += 'M' + f(cx + 9.5 * Math.cos(0.4)) + ' ' + f(cy + 9.5 * Math.sin(0.4)) + ' A9.5 9.5 0 1 1 ' + f(cx + 9.5 * Math.cos(5.6)) + ' ' + f(cy + 9.5 * Math.sin(5.6)) + ' ';
  for (let k = 0; k < 12; k++) {
    const a = k * (Math.PI * 2 / 12) + (R() - 0.5) * 0.12;
    const dx = Math.cos(a), dy = Math.sin(a), px = -dy, py = dx;
    if (k % 2 === 0) {
      const L = 17 + R() * 10;
      const g = lineSig(cx + dx * 11, cy + dy * 11, cx + dx * (11 + L), cy + dy * (11 + L), R, 0.55, style);
      d += g.d; red += g.red;
    } else {
      const L = 10 + R() * 7, dir = k % 4 === 1 ? 1 : -1;
      let s = '', ex = 0, ey = 0;
      for (let i = 0; i <= 10; i++) { const tt = i / 10, rr = 11 + tt * L, off = Math.sin(tt * Math.PI) * 3.5 * dir; ex = cx + dx * rr + px * off; ey = cy + dy * rr + py * off; s += (i ? 'L' : 'M') + f(ex) + ' ' + f(ey) + ' '; }
      const ccx = ex + px * dir * 3.2, ccy = ey + py * dir * 3.2, th0 = Math.atan2(ey - ccy, ex - ccx);
      for (let j = 1; j <= 16; j++) { const th = th0 - j * 0.42 * dir, rad = 3.2 * (1 - j / 20); s += 'L' + f(ccx + rad * Math.cos(th)) + ' ' + f(ccy + rad * Math.sin(th)) + ' '; }
      d += s; curls += s;
    }
  }
  return { d, red: red || 'M0 0', curls: curls || 'M0 0', dots: ring(cx, cy, 40) };
}

// ── Eckmotive ─────────────────────────────────────────────────────────────────────────
/** Längliche Motive: dornen, blitz, sichel, ranke. Zeigen von (0,0) nach +y. */
export function sigil(seed, kind, L) {
  const R = rng(seed);
  let s = '', fl = '', red = '';
  const N = 30;
  const amp = kind === 'ranke' ? 9 : kind === 'blitz' ? 0 : 5;
  const pts = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    let x = amp * Math.sin(t * Math.PI * 2.3 + (seed % 5));
    if (kind === 'blitz') x += (i % 2 ? 1 : -1) * (3 + R() * 8) * (1 - t * 0.4);
    pts.push({ x, y: t * L, t });
  }
  const line = off => pts.map((p, i) => (i ? 'L' : 'M') + f(p.x + off * (1 - p.t)) + ' ' + f(p.y)).join(' ') + ' ';
  s += line(1.5) + line(-1.5);
  const e = pts[N];
  fl += 'M' + f(e.x - 1.2) + ' ' + f(e.y) + ' L' + f(e.x) + ' ' + f(e.y + 34) + ' L' + f(e.x + 1.2) + ' ' + f(e.y) + ' Z ';
  const thorn = (p, side, w, h, flip) => {
    const bx = p.x + side * 1.5, by = p.y;
    const tx = p.x + side * w, ty = p.y + (flip ? h : -h);
    fl += 'M' + f(bx) + ' ' + f(by - 2.5) + ' Q' + f(p.x + side * w * 0.35) + ' ' + f(by - (flip ? -h : h) * 0.05) + ' ' + f(tx) + ' ' + f(ty) + ' Q' + f(p.x + side * w * 0.5) + ' ' + f(by + (flip ? -h : h) * 0.3) + ' ' + f(bx) + ' ' + f(by + 3) + ' Z ';
  };
  const hook = (p, side, r) => {
    const sx = p.x + side * 2.5;
    s += 'M' + f(sx) + ' ' + f(p.y) + ' C' + f(sx + side * r * 1.2) + ' ' + f(p.y - r * 0.2) + ' ' + f(sx + side * r * 1.6) + ' ' + f(p.y - r * 1.3) + ' ' + f(sx + side * r * 0.7) + ' ' + f(p.y - r * 1.6) + ' ';
    s += 'M' + f(sx) + ' ' + f(p.y + 2) + ' C' + f(sx + side * r * 1.4) + ' ' + f(p.y + 1) + ' ' + f(sx + side * r * 1.9) + ' ' + f(p.y - r * 1.1) + ' ' + f(sx + side * r * 0.7) + ' ' + f(p.y - r * 1.6) + ' ';
  };
  const rg = (p, r) => { s += ring(p.x, p.y, r); };
  pts.forEach((p, i) => {
    if (i < 2 || i > N - 2) return;
    const env = Math.pow(Math.sin(Math.PI * p.t), 0.7);
    if (kind === 'dornen' && i % 2 === 0) { const w = (9 + R() * 16) * env, h = w * (0.7 + R() * 0.7); thorn(p, 1, w, h, false); thorn(p, -1, w, h, false); }
    if (kind === 'blitz' && i % 4 === 1) { const side = R() < 0.5 ? 1 : -1; const w = (18 + R() * 22) * env; thorn(p, side, w, w * 1.4, R() < 0.3); }
    if (kind === 'sichel') { if (i % 3 === 0) { const r = (5 + R() * 7) * env + 2; hook(p, 1, r); hook(p, -1, r); } if (i % 6 === 4) { const w = 7 * env + 3; thorn(p, 1, w, w, true); thorn(p, -1, w, w, true); } }
    if (kind === 'ranke' && i % 3 === 1) { const w = (6 + R() * 8) * env; thorn(p, 1, w, w * 1.2, false); thorn(p, -1, w, w * 1.2, false); }
  });
  const ringAt = kind === 'sichel' ? [6, 12, 18, 24] : [8, 19];
  ringAt.forEach(k => { rg(pts[k], kind === 'sichel' ? 4.5 : 3.5); fl += 'M' + f(pts[k].x + 9) + ' ' + f(pts[k].y) + ' a1.3 1.3 0 1 0 0.1 0 Z '; });
  if (kind === 'ranke') {
    red = pts.map((p, i) => (i ? 'L' : 'M') + f(-amp * Math.sin(p.t * Math.PI * 2.3 + (seed % 5)) * 1.1) + ' ' + f(p.y)).join(' ');
  } else {
    const a = Math.floor(N * 0.2), b = Math.floor(N * 0.55);
    red = pts.slice(a, b).map((p, i) => (i ? 'L' : 'M') + f(p.x + 3.5 * Math.sin(p.t * 40)) + ' ' + f(p.y)).join(' ');
  }
  return { s, fl, red };
}

function vecSpine(o, ox, oy, ang, L, R, opt) {
  const dx = Math.cos(ang), dy = Math.sin(ang), px = -dy, py = dx;
  const N = opt.n || 18, wob = opt.wob ?? 3, rails = opt.rails ?? true, ph = R() * 6;
  const P = (t, off) => { const w = Math.sin(t * Math.PI * 2 + ph) * wob * (1 - t * 0.3); return [ox + t * L * dx + (w + off * (1 - t)) * px, oy + t * L * dy + (w + off * (1 - t)) * py]; };
  const tgt = opt.outline ? 's' : 'fl';
  const pl = off => { let d = ''; for (let i = 0; i <= N; i++) { const q = P(i / N, off); d += (i ? 'L' : 'M') + P2(q[0], q[1]) + ' '; } return d; };
  let spine = '';
  if (rails) { o.s += pl(1.3) + pl(-1.3); } else { spine = pl(0); o.s += spine; }
  const e = P(1, 0), tl = opt.tip ?? 20;
  o[tgt] += 'M' + P2(e[0] - px * 1.2, e[1] - py * 1.2) + ' L' + P2(e[0] + dx * tl, e[1] + dy * tl) + ' L' + P2(e[0] + px * 1.2, e[1] + py * 1.2) + ' Z ';
  const every = opt.every || 3, sc = opt.scale ?? 1;
  for (let i = 2; i < N - 1; i++) {
    if (i % every) continue;
    const t = i / N, env = Math.pow(Math.sin(Math.PI * t), 0.7), w = (5 + R() * 9) * env * sc;
    if (w < 1.5) continue;
    const b = P(t, 0), sides = opt.oneSide ? [R() < 0.5 ? 1 : -1] : [1, -1];
    sides.forEach(s => {
      const bx = b[0] + px * s * 1.3, by = b[1] + py * s * 1.3;
      const tx = b[0] + px * s * w - dx * w * 0.9, ty = b[1] + py * s * w - dy * w * 0.9;
      o[tgt] += 'M' + P2(bx - dx * 2.5, by - dy * 2.5) + ' Q' + P2(b[0] + px * s * w * 0.35 - dx * w * 0.05, b[1] + py * s * w * 0.35 - dy * w * 0.05) + ' ' + P2(tx, ty) + ' Q' + P2(b[0] + px * s * w * 0.5 + dx * w * 0.3, b[1] + py * s * w * 0.5 + dy * w * 0.3) + ' ' + P2(bx + dx * 3, by + dy * 3) + ' Z ';
    });
  }
  return spine;
}
const ringAt = (o, x, y, r) => { o.s += 'M' + P2(x + r, y) + ' A' + r + ' ' + r + ' 0 1 1 ' + P2(x - r, y) + ' A' + r + ' ' + r + ' 0 1 1 ' + P2(x + r, y) + ' '; };
const arcQ = (r, a0, a1) => 'M' + P2(r * Math.cos(a0), r * Math.sin(a0)) + ' A' + f(r) + ' ' + f(r) + ' 0 0 1 ' + P2(r * Math.cos(a1), r * Math.sin(a1)) + ' ';

/** Breites Motiv „fächer“: Viertelkreis im +x/+y-Quadranten. */
export function fan(seed, R0) {
  const R = rng(seed), o = { s: '', fl: '', red: '' }, n = 7;
  for (let k = 0; k < n; k++) { const a = 0.1 + k * (1.37 / (n - 1)) + (R() - 0.5) * 0.08; vecSpine(o, 0, 0, a, R0 * (0.45 + R() * 0.55), R, { n: 16, wob: 2, every: 2, scale: 0.9 }); }
  [0.3, 0.56].forEach((q, j) => {
    const r = R0 * q;
    o.s += arcQ(r, 0.06, 1.51) + arcQ(r + 3.5, 0.1, 1.47);
    for (let k = 0; k < n; k += 2) { const a = 0.1 + k * (1.37 / (n - 1)); ringAt(o, r * Math.cos(a), r * Math.sin(a), j ? 3 : 4.5); }
  });
  o.red = arcQ(R0 * 0.43, 0.25, 1.2);
  return o;
}
/** Breites Motiv „netz“. */
export function net(seed, R0) {
  const R = rng(seed), o = { s: '', fl: '', red: '' };
  [0.25, 0.5, 0.75, 1].forEach((q, j) => {
    const r = R0 * q;
    o.s += arcQ(r, 0, Math.PI / 2);
    const m = 3 + j * 2;
    for (let k = 1; k < m; k++) {
      const a = k * (Math.PI / 2) / m, bx = r * Math.cos(a), by = r * Math.sin(a), w = (6 + R() * 8) * (1 - j * 0.15), s = k % 2 ? 1 : -1;
      const dx = Math.cos(a), dy = Math.sin(a), px = -dy, py = dx;
      const tx = bx + dx * w * 1.4 + px * s * w * 0.5, ty = by + dy * w * 1.4 + py * s * w * 0.5;
      o.fl += 'M' + P2(bx - px * 2.5, by - py * 2.5) + ' Q' + P2(bx + dx * w * 0.4, by + dy * w * 0.4) + ' ' + P2(tx, ty) + ' Q' + P2(bx + dx * w * 0.3 + px * s * w * 0.5, by + dy * w * 0.3 + py * s * w * 0.5) + ' ' + P2(bx + px * 2.5, by + py * 2.5) + ' Z ';
    }
  });
  [0.35, 0.8, 1.25].forEach(a => { vecSpine(o, 0, 0, a, R0 * 1.1, R, { n: 20, wob: 1.5, every: 5, scale: 0.5, rails: false }); });
  [[0.5, 0.35], [0.75, 0.8], [0.25, 1.25], [1, 0.35]].forEach(([q, a]) => ringAt(o, R0 * q * Math.cos(a), R0 * q * Math.sin(a), 3.5));
  o.red = arcQ(R0 * 0.62, 0.15, 0.9);
  return o;
}
const EMPTY = { s: 'M0 0', fl: 'M0 0', red: 'M0 0' };
export const LANG = ['dornen', 'blitz', 'sichel', 'ranke'];
export const BREIT = ['fächer', 'netz'];
export const SEEDS = { dornen: 41, 'fächer': 12, blitz: 77, netz: 33, sichel: 23, ranke: 58 };
/** e = längliches Motiv (zeigt nach +y), w = breites Motiv (Viertelkreis). Eins von beiden ist leer. */
export const motif = (kind, seed, size) => (kind === 'fächer' ? { e: EMPTY, w: fan(seed, size * 0.8) } : kind === 'netz' ? { e: EMPTY, w: net(seed, size * 0.72) } : { e: sigil(seed, kind, size), w: EMPTY });

/** Ausbreitungsform „Wasser im Tuch“: unregelmäßiger Einheits-Blob um (cx,cy), wird per scale() aufgezogen. */
export function blob(cx, cy, seed) {
  const Rb = rng(seed), p1 = Rb() * 6, p2 = Rb() * 6; let d = ''; const n = 56;
  for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2; const r = 1 + 0.16 * Math.sin(5 * a + p1) + 0.09 * Math.sin(11 * a + p2) + (Rb() - 0.5) * 0.08; d += (k ? 'L' : 'M') + (cx + r * Math.cos(a)).toFixed(4) + ' ' + (cy + r * Math.sin(a)).toFixed(4) + ' '; }
  return d + 'Z';
}

/** Zittrige, angedeutete Trennlinie. */
export function wav(x1, x2, y, amp, R) {
  let d = ''; const n = 14;
  for (let i = 0; i <= n; i++) { const x = x1 + (x2 - x1) * i / n; const yy = y + Math.sin(i * 0.9 + R() * 0.8) * amp + (R() - 0.5) * 0.8; d += (i ? 'L' : 'M') + f(x) + ' ' + f(yy) + ' '; }
  return d;
}

/** Kugelschreiber-Häkchen (Kopf rechts): n Stück, die ersten k hell. */
export function ticks(n, k, R, gap = 9) {
  let done = 'M0 0 ', open = 'M0 0 ';
  for (let i = 0; i < n; i++) { const x = 3 + i * gap; const tk = 'M' + f(x) + ' 11 Q' + f(x + 1.5) + ' 5 ' + f(x + 4 + R()) + ' 1 '; if (i < k) done += tk; else open += tk; }
  return { done, open, w: 3 + n * gap + 2 };
}

/** NEU: dünne Rand-Ranke, wächst aus dem rechten Rand (x = W) nach unten von y0 bis y1.
 *  Bleibt rechts von xMin (dort endet der Text): Sichelhaken nach links nur so weit, wie Platz ist. */
export function edgeVine(W, y0, y1, xMin, R) {
  const xs = W - 13, L = Math.max(40, y1 - y0), N = Math.max(10, Math.round(L / 14)), ph = R() * 6;
  const pts = [];
  for (let i = 0; i <= N; i++) { const t = i / N; pts.push({ t, x: xs + Math.sin(t * Math.PI * 2 * (L / 300) + ph) * 2.4 * (1 - t * 0.5), y: y0 + t * L }); }
  // Einstieg: aus dem Displayrand hereingebogen
  let s = 'M' + P2(W + 3, y0 - 38) + ' C' + P2(W - 1, y0 - 22) + ' ' + P2(pts[0].x + 3, y0 - 12) + ' ' + P2(pts[0].x, y0) + ' ';
  s += pts.slice(1).map(p => 'L' + P2(p.x, p.y)).join(' ') + ' ';
  // zweite, feine Schiene im oberen Drittel (wie die Doppel-Linien der Sigils)
  s += pts.slice(0, Math.round(N * 0.35)).map((p, i) => (i ? 'L' : 'M') + P2(p.x + 1.6 * (1 - p.t * 2.8), p.y)).join(' ') + ' ';
  const room = Math.max(0, xs - 2 - xMin - 6);
  const hook = (p, side, r) => {
    const sx = p.x + side * 1.4;
    s += 'M' + P2(sx, p.y) + ' C' + P2(sx + side * r * 1.2, p.y - r * 0.2) + ' ' + P2(sx + side * r * 1.6, p.y - r * 1.3) + ' ' + P2(sx + side * r * 0.7, p.y - r * 1.6) + ' ';
  };
  const marks = [0.16, 0.34, 0.55, 0.74].map(q => q + (R() - 0.5) * 0.06);
  marks.forEach((q, j) => {
    const p = pts[Math.round(q * N)], side = j % 2 ? 1 : -1;
    const r = side > 0 ? Math.min(6.5, (W - 2 - p.x) / 1.7) : Math.min(7 + R() * 2, room / 1.7);
    if (r >= 3) hook(p, side, r);
  });
  // kleine Dornen zwischen den Haken
  for (let i = 3; i < N - 2; i += 4) {
    const p = pts[i], side = i % 8 === 3 ? -1 : 1, w = Math.min(4 + R() * 2, side < 0 ? room : 8);
    if (w < 2) continue;
    s += 'M' + P2(p.x, p.y - 2) + ' Q' + P2(p.x + side * w * 0.4, p.y - 1) + ' ' + P2(p.x + side * w, p.y - w * 0.9) + ' ';
  }
  const rp = pts[Math.round(N * 0.45)];
  s += ring(rp.x, rp.y, 3.2);
  // feine Spitze
  const e = pts[N];
  s += 'M' + P2(e.x - 0.9, e.y) + ' L' + P2(e.x, e.y + 24) + ' L' + P2(e.x + 0.9, e.y) + ' ';
  return { d: s, y0: y0 - 38, y1: e.y + 24 };
}

/** Die Heute-Sonne als eigenes SVG (Start-Orb, Köpfe aller Tabs) – gleiche Zeichnung wie auf Heute. */
let sunN = 0;
export function sunSvg(cls = '', style = 'dornen', { rot = true, seed = 77 } = {}) {
  const s = sun(50, 50, style, seed), id = 'sg' + (++sunN);
  return `<svg class="${cls}" viewBox="0 0 100 100" aria-hidden="true">` +
    `<defs><radialGradient id="${id}"><stop offset="0" stop-color="#ff3b2f" stop-opacity=".8"/><stop offset=".3" stop-color="#ff3b2f" stop-opacity=".3"/><stop offset="1" stop-color="#ff3b2f" stop-opacity="0"/></radialGradient></defs>` +
    `<circle class="sun-glow" cx="50" cy="50" r="24" fill="url(#${id})"${rot ? '' : ' opacity="0"'}/>` +
    `<g fill="none" stroke-linecap="round" stroke-linejoin="round">` +
    `<path d="${s.dots}" stroke="#5a5a5a" stroke-width="0.7" stroke-dasharray="1 4"/><path d="${s.d}" stroke="#e6e6e6" stroke-width="0.7"/>` +
    `<path d="${s.curls}" stroke="#9a9a9a" stroke-width="0.8"/><path d="${s.red}" stroke="#9a9a9a" stroke-width="0.8"/></g>` +
    `<circle class="sun-kern" cx="50" cy="50" r="2.4" style="fill:${rot ? 'var(--acc)' : '#e6e6e6'}"/><circle cx="50" cy="50" r="0.9" fill="#ffe8e0"/></svg>`;
}

/** Orb je Tab (Stil + Seed wie im Muster). rot = roter Kern mit Glut (ausgewählt / Kopf im Tab). */
export const TAB_SONNE = { heute: ['dornen', 77], workout: ['sichel', 31], koerper: ['blitz', 12], todos: ['ranke', 58], kanaele: ['sichel', 64], settings: ['dornen', 41] };
export const tabSonne = (tab, rot = true, cls = '') => { const [st, seed] = TAB_SONNE[tab] || TAB_SONNE.heute; return sunSvg(cls, st, { rot, seed }); };

/** Abhak-Zeichen „Dornknoten“ (Runde 4): Raute an der Ranke.
 *  offen = feine Raute mit Punkt · jetzt = rote Raute · zu = doppelte Raute, gefüllt, roter Kern, zwei Dornen mit Widerhaken.
 *  anim: frisch abgehakt → Füllung springt auf, Dornen wachsen, der Kern glimmt (Verzögerung del in ms). */
export function dornknoten(x, y, zustand = 'offen', { anim = false, del = 0 } = {}) {
  const raute = (h) => `M${f(x)} ${f(y - h)} L${f(x + h)} ${f(y)} L${f(x)} ${f(y + h)} L${f(x - h)} ${f(y)} Z`;
  if (zustand === 'offen') return `<path d="${raute(5)}" fill="#000" stroke="#6a6a6a" stroke-width="0.9" stroke-linejoin="round"/><circle cx="${f(x)}" cy="${f(y)}" r="0.9" fill="#5a5a5a"/>`;
  if (zustand === 'jetzt') return `<circle class="dk-puls" cx="${f(x)}" cy="${f(y)}" r="9" fill="#ff3b2f" opacity=".14"/><path d="${raute(5.5)}" fill="#000" stroke="#ff3b2f" stroke-width="1.1" stroke-linejoin="round"/><path d="${raute(1.6)}" fill="#ff3b2f"/>`;
  const a = c => (anim ? ` class="${c}" style="animation-delay:${Math.round(del)}ms"` : '');
  const a2 = (c, plus) => (anim ? ` class="${c}" style="animation-delay:${Math.round(del + plus)}ms"` : '');
  const dorn = `M${f(x + 8)} ${f(y)} Q${f(x + 11)} ${f(y - 1)} ${f(x + 14)} ${f(y - 5.5)} M${f(x + 11.2)} ${f(y - 1.9)} L${f(x + 12.6)} ${f(y + 0.4)}`
    + ` M${f(x - 8)} ${f(y)} Q${f(x - 11)} ${f(y + 1)} ${f(x - 14)} ${f(y + 5.5)} M${f(x - 11.2)} ${f(y + 1.9)} L${f(x - 12.6)} ${f(y - 0.4)}`;
  return `<circle${a2('dk-glut', 150)} cx="${f(x)}" cy="${f(y)}" r="10" fill="#ff3b2f" opacity=".16"/>`
    + `<path d="${raute(8.5)}" fill="#000" stroke="#7a7a7a" stroke-width="0.6" stroke-linejoin="round"/>`
    + `<path${a('dk-in')} d="${raute(5.5)}" fill="#ececec"/>`
    + `<path${a2('dk-dorn', 120)} pathLength="100" d="${dorn}" fill="none" stroke="#c4c4c4" stroke-width="0.9" stroke-linecap="round"/>`
    + `<path${a2('dk-in', 200)} d="${raute(1.9)}" fill="#ff3b2f"/>`;
}
export function echo() { return ''; } // Verfeinerung 14.12.: ein Titel pro Tab, kein Echo mehr
