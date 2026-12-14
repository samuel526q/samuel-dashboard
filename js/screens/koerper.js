// Körper: eine ruhige Linie mit vier Abschnitten – Gesundheit (Bereitschaft, Schlaf, HRV, Puls), Reha (Rang, XP, Tracks,
// Trends), Supplements, Warm-ups. Alles klappt an der Linie auf. Gleiche Daten und Regeln wie die alte Ansicht:
// health_data / heart_rate_timeline (iOS-Kurzbefehl), reha_<tag> / reha_tracks / reha_xp, cfg_supplements, cfg_warmups.
import * as Reha from '../features/reha.js';
import { esc, nb, $, haptic, ringSvg, reducedMotion } from '../ui/dom.js';
import { kurz, shift, ymd, hhmm } from '../core/day.js';
import { sunSvg, rng, hash, lineSig, ring, f } from '../ui/sigil.js';
import { zeile, sektion, markiere } from '../ui/zeile.js';

const ACC = '#ff3b2f';

const TREND_TAGE = 14;

function skeleton() {
  const el = $('#s-koerper');
  if (!el.firstElementChild) el.innerHTML = '<div class="scroll" id="sc-koerper"><div class="line" id="ln-koerper"></div></div>';
}

// ── Gesundheit ──────────────────────────────────────────────────────────────────────
/** Bereitschaft 0–100 aus HRV, Ruhepuls, Schlaf (Gewichte wie bisher). */
export function readiness(d) {
  if (!d) return { score: null, title: 'noch keine daten', hint: '' };
  const parts = [];
  if (d.hrv_ms) parts.push({ w: 0.40, v: Math.max(0, Math.min(1, (d.hrv_ms - 30) / 50)) });
  if (d.rhr_bpm) parts.push({ w: 0.25, v: Math.max(0, Math.min(1, (80 - d.rhr_bpm) / 30)) });
  if (d.sleep_minutes) parts.push({ w: 0.35, v: Math.max(0, Math.min(1, (d.sleep_minutes / 60 - 5) / 3.5)) });
  if (!parts.length) return { score: null, title: 'noch keine daten', hint: '' };
  const w = parts.reduce((s, p) => s + p.w, 0);
  const score = Math.round(parts.reduce((s, p) => s + p.v * p.w, 0) / w * 100);
  if (score >= 80) return { score, title: 'Optimal erholt', hint: 'Heute geht viel.' };
  if (score >= 65) return { score, title: 'Gut bereit', hint: 'Solides Training möglich.' };
  if (score >= 45) return { score, title: 'Okay', hint: 'Eher moderat, Erholung im Blick.' };
  return { score, title: 'Belastet', hint: 'Heute Erholung vor Leistung.' };
}
const dauer = min => `${Math.floor(min / 60)} h ${String(Math.round(min % 60)).padStart(2, '0')} min`;

async function loadHealth(A) {
  const heute = ymd(new Date());
  if (A.ui.health && A.ui.health.am === heute && Date.now() - A.ui.health.t < 10 * 60000) return;
  A.ui.health = { am: heute, t: Date.now(), laedt: true, rows: A.ui.health ? A.ui.health.rows : null, hr: null };
  try {
    const rows = await A.store.table('health_data', 'select=*&order=date.desc&limit=7');
    const d = rows && rows[0];
    let hr = [];
    if (d) hr = await A.store.table('heart_rate_timeline', `select=hour,avg_bpm&date=eq.${encodeURIComponent(d.date)}&order=hour.asc`).catch(() => null);
    A.ui.health = { am: heute, t: Date.now(), rows: rows || [], hr };
  } catch (e) {
    A.ui.health = { am: heute, t: Date.now(), rows: null, fehler: e && e.name === 'NotConnected' ? 'nicht verbunden' : 'nicht erreichbar' };
  }
  A.render(true);
}

// ── Das Belastungs-Siegel: Score im Dornenring (schließt sich bis zum Score), vier Messwerte als Strahlen ──
const NORMAL = { sleep_minutes: 450, hrv_ms: 45, rhr_bpm: 60, steps: 8000 };
/** Persönlicher Normalwert: Mittel der Vortage (bis 6), sonst ein ruhiger Standard. */
const normal = (rows, k) => { const v = (rows || []).slice(1).map(r => +r[k]).filter(x => Number.isFinite(x) && x > 0); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : NORMAL[k]; };
/** Dornige Ranke entlang eines Kreisbogens (von oben im Uhrzeigersinn bis frac). Dornen ~ alle 16 px, rot nach Belastung. */
function dornRing(cx, cy, r, frac, rot, R) {
  const L = Math.max(0.001, frac) * Math.PI * 2 * r, n = Math.max(8, Math.round(L / 4));
  const P = (t, rr) => { const a = -Math.PI / 2 + t * frac * Math.PI * 2; return [cx + rr * Math.cos(a), cy + rr * Math.sin(a), a]; };
  let spine = '', weiss = '', rotP = '';
  for (let i = 0; i <= n; i++) { const t = i / n, w = Math.sin(t * Math.PI * 2 * Math.max(1, Math.round(L / 60))) * 1.2; const [x, y] = P(t, r + w); spine += (i ? 'L' : 'M') + f(x) + ' ' + f(y) + ' '; }
  const k = Math.max(2, Math.round(L / 16));
  for (let j = 1; j < k; j++) {
    const t = j / k, [x, y, a] = P(t, r), s = j % 2 ? 1 : -1, w = 5 + R() * 5;
    const ox = Math.cos(a) * s, oy = Math.sin(a) * s, tx = -Math.sin(a), ty = Math.cos(a);
    const d = `M${f(x - tx * 2)} ${f(y - ty * 2)} Q${f(x + ox * w * .4)} ${f(y + oy * w * .4)} ${f(x + ox * w - tx * w * .7)} ${f(y + oy * w - ty * w * .7)} Q${f(x + ox * w * .5 + tx * w * .2)} ${f(y + oy * w * .5 + ty * w * .2)} ${f(x + tx * 2.5)} ${f(y + ty * 2.5)} `;
    if (R() < rot) rotP += d; else weiss += d;
  }
  const [ex, ey, ea] = P(1, r);
  const tip = `M${f(ex)} ${f(ey)} L${f(ex - Math.sin(ea) * 7)} ${f(ey + Math.cos(ea) * 7)} `;
  return { spine: spine + tip, weiss, rotP, tip: [ex, ey] };
}
function siegelSvg(A, d, rows, r) {
  const W = 320, H = 270, cx = 160, cy = 132, R = rng(hash(`siegel|${d ? d.date : ''}`));
  const score = r.score == null ? 0 : r.score, frac = Math.max(0.02, score / 100), last = Math.max(0, Math.min(1, (100 - score) / 100));
  const ringD = dornRing(cx, cy, 46, frac, last, R);
  const el = Date.now() - (A.ui.siegelT || 0), anim = el < 2400 && !reducedMotion();
  const an = (delay, dur = 1.2) => (anim ? ` class="sg-a" pathLength="1000" style="animation-delay:${((delay * 1000 - el) / 1000).toFixed(2)}s;animation-duration:${dur}s"` : '');
  const strahlen = [
    ['schlaf', 'sleep_minutes', -2.36, v => `${Math.floor(v / 60)} h ${String(Math.round(v % 60)).padStart(2, '0')}`],
    ['hrv', 'hrv_ms', -0.785, v => `${Math.round(v)} ms`],
    ['ruhepuls', 'rhr_bpm', 2.36, v => `${Math.round(v)} bpm`],
    ['schritte', 'steps', 0.785, v => Number(Math.round(v)).toLocaleString('de-DE')],
  ];
  let out = `<defs><radialGradient id="sgG"><stop offset="0" stop-color="${ACC}" stop-opacity="${(0.25 + last * 0.5).toFixed(2)}"/><stop offset=".5" stop-color="${ACC}" stop-opacity="${(0.08 + last * 0.15).toFixed(2)}"/><stop offset="1" stop-color="${ACC}" stop-opacity="0"/></radialGradient>
    <radialGradient id="sgT"><stop offset="0" stop-color="#fff4e8" stop-opacity=".9"/><stop offset=".5" stop-color="#fff4e8" stop-opacity=".2"/><stop offset="1" stop-color="#fff4e8" stop-opacity="0"/></radialGradient></defs>
    ${r.score == null ? '' : `<circle cx="${cx}" cy="${cy}" r="70" fill="url(#sgG)" class="sg-glow"/>`}
    <path d="${ring(cx, cy, 46)}" fill="none" stroke="#3a3a3a" stroke-width="0.7" stroke-dasharray="1 4"/>
    <path d="${ring(cx, cy, 58)}" fill="none" stroke="#262626" stroke-width="0.7" stroke-dasharray="1 6"/>
    <g fill="none" stroke-linecap="round" stroke-linejoin="round">
      <path d="${ringD.spine}" stroke="#ececec" stroke-width="1"${an(0, 1.3)}/>
      <path d="${ringD.weiss}" stroke="#d6d6d6" stroke-width="0.8"${an(0.5, 1.1)}/>
      <path d="${ringD.rotP}" stroke="${ACC}" stroke-width="0.9"${an(0.5, 1.1)}/>`;
  let labels = '';
  strahlen.forEach(([name, k, a, fmt], i) => {
    const v = d ? +d[k] : NaN, hat = Number.isFinite(v) && v > 0;
    const rel = hat ? Math.max(0.35, Math.min(1.6, v / normal(rows, k))) : 0.6;
    const L = 22 + 40 * rel / 1.6 * 1.6, b = 60, dx = Math.cos(a), dy = Math.sin(a);
    const x1 = cx + dx * b, y1 = cy + dy * b, x2 = cx + dx * (b + L), y2 = cy + dy * (b + L);
    if (hat) out += `<path d="${lineSig(x1, y1, x2, y2, rng(hash(`str${k}`)), 0.55, 'dornen').d}" stroke="#e6e6e6" stroke-width="0.8"${an(1 + i * 0.15, 0.9)}/>`;
    else out += `<path d="M${f(x1)} ${f(y1)} L${f(x2)} ${f(y2)}" stroke="#6a6a6a" stroke-width="0.9" stroke-dasharray="1 4"/>`;
    const lx = x2 + dx * 8, ly = y2 + dy * 8, anc = dx < 0 ? 'end' : 'start', oben = dy < 0;
    labels += `<text x="${f(lx)}" y="${f(ly + (oben ? -10 : 6))}" text-anchor="${anc}" class="sg-v${hat ? '' : ' leer'}">${esc(hat ? fmt(v) : 'keine daten')}</text>
      <text x="${f(lx)}" y="${f(ly + (oben ? 4 : 20))}" text-anchor="${anc}" class="sg-l">${name}</text>`;
  });
  out += `</g><circle cx="${f(ringD.tip[0])}" cy="${f(ringD.tip[1])}" r="7" fill="url(#sgT)"/><circle cx="${f(ringD.tip[0])}" cy="${f(ringD.tip[1])}" r="1.4" fill="#fff"/>
    ${r.score == null ? '' : `<text x="${cx}" y="${cy + 10}" text-anchor="middle" class="sg-n">${r.score}</text>`}${labels}`;
  return `<svg class="siegel" viewBox="0 0 ${W} ${H}" role="img" aria-label="Bereitschaft ${r.score == null ? 'unbekannt' : r.score} von 100">${out}</svg>`;
}

function healthHtml(A) {
  const h = A.ui.health;
  if (!h || h.laedt && !h.rows) return { status: 'lädt', body: '<p class="zr-info">lädt …</p>' };
  if (h.fehler) return { status: h.fehler, body: `<p class="zr-info">Gesundheitsdaten ${esc(h.fehler)}. Der letzte Stand kommt, sobald die Verbindung steht.</p>` };
  const d = h.rows[0] || null;
  const r = readiness(d);
  const alt = d && d.date < shift(ymd(new Date()), -1);
  let body = siegelSvg(A, d, h.rows, r);
  body += `<div class="sg-zustand">${esc(r.title.toLowerCase())}</div>${alt || r.hint ? `<div class="sg-hint">${esc(alt ? `letzte werte vom ${kurz(d.date)}` : r.hint)}</div>` : ""}`;
  if (d) body += `<div class="sg-puls"><div class="sg-pl">puls ${d.date === ymd(new Date()) ? 'heute' : esc(kurz(d.date))}</div>${hrHtml(h.hr, d.date === ymd(new Date()))}</div>`;
  return { status: r.score == null ? 'noch keine daten' : `${r.score} · ${r.title.toLowerCase()}`, body };
}
function hrHtml(hr, heute) {
  if (hr == null) return '<p class="zr-info">puls-verlauf nicht erreichbar</p>';
  const pts = (hr || []).filter(x => x && Number.isFinite(+x.avg_bpm) && x.hour >= 0 && x.hour < 24);
  if (!pts.length) return '<p class="zr-info">noch keine daten</p>';
  const vals = pts.map(x => +x.avg_bpm);
  const min = Math.min(...vals), max = Math.max(...vals), avg = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
  const lo = Math.max(30, min - 8), hi = max + 8, R = rng(hash('puls'));
  const X = h => 4 + (h / 23) * 312, Y = v => 62 - ((v - lo) / (hi - lo || 1)) * 54;
  // Kugelschreiber-Linie: zwischen den Stunden leicht zittrig, Lücken unterbrechen sie
  // Lücken bis 2 h werden überbrückt; ein einzelner Wert zwischen großen Lücken wird ein kleiner Punkt
  let d = '', prev = null, punkte = '', lauf = 0;
  const allein = q => { if (q && lauf === 1) punkte += `<circle cx="${f(q.x)}" cy="${f(q.y)}" r="1.6" fill="#e6e6e6"/>`; };
  for (const p of pts) {
    const x = X(p.hour), y = Y(+p.avg_bpm);
    if (!prev || p.hour - prev.h > 2) { allein(prev); d += `M${f(x)} ${f(y)} `; lauf = 1; }
    else { const mx = (prev.x + x) / 2, my = (prev.y + y) / 2 + (R() - 0.5) * 3; d += `Q${f(mx)} ${f(my)} ${f(x)} ${f(y)} `; lauf++; }
    prev = { h: p.hour, x, y };
  }
  allein(prev);
  const now = new Date(), nx = heute ? X(Math.min(23, now.getHours() + now.getMinutes() / 60)) : prev.x;
  return `<div class="sg-hrw"><svg class="sg-hr" viewBox="0 0 320 70" preserveAspectRatio="none" role="img" aria-label="Puls min ${Math.round(min)}, Durchschnitt ${avg}, max ${Math.round(max)}">
      <path d="M4 66 L316 66" stroke="#262626" stroke-width="0.7" stroke-dasharray="1 5" fill="none" vector-effect="non-scaling-stroke"/>
      ${heute ? `<path d="M${f(nx)} 4 L${f(nx)} 66" stroke="#3a3a3a" stroke-width="0.7" stroke-dasharray="1 3" fill="none" vector-effect="non-scaling-stroke"/>` : ''}
      <path d="${d}" fill="none" stroke="#e6e6e6" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>${punkte}</svg>
    <i class="sg-tip" style="left:${(prev.x / 320 * 100).toFixed(1)}%;top:${(prev.y / 70 * 100).toFixed(1)}%"></i></div>
    <div class="sg-mm">min ${Math.round(min)} · ø ${avg} · max ${Math.round(max)}</div>`;
}

// ── Reha ────────────────────────────────────────────────────────────────────────────
function rehaState(A) {
  const plan = A.content.reha;
  const tracks = A.store.get('reha_tracks') && A.store.get('reha_tracks').tracks ? A.store.get('reha_tracks') : Reha.defaultTracks(plan, A.tag);
  const day = Reha.normDay(A.store.get(Reha.KEY(A.tag)));
  const xp = A.store.get('reha_xp') || { xp: 0, streak: 0, badges: [], days: {} };
  return { plan, tracks, day, xp };
}
function rehaHtml(A) {
  const { plan, tracks, day, xp } = rehaState(A);
  if (!plan) return { status: 'nicht geladen', body: '<p class="zr-info">Reha-Inhalte sind nicht geladen. Unter Einstellungen steht, warum.</p>' };
  const wk = Reha.weeksPostOp(A.tag) + 1;
  const { rank, next } = Reha.rankFor(xp.xp || 0);
  const anteil = next ? Math.max(0, Math.min(1, ((xp.xp || 0) - rank.min) / ((next.min - rank.min) || 1))) : 1;
  const heute = Reha.dayXp(plan, tracks, day);
  const status = `woche ${wk} · ${esc(rank.name.toLowerCase())} · ${(xp.xp || 0).toLocaleString('de-DE')} xp`;
  let body = `<div class="rh-rank"><div class="xpbar"><i style="width:${(anteil * 100).toFixed(1)}%"></i></div>
    <div class="zr-d">${next ? `noch ${(next.min - (xp.xp || 0)).toLocaleString('de-DE')} bis ${esc(next.name.toLowerCase())}` : 'höchster rang'} · serie ${xp.streak || 0} · heute ${heute.done}/${heute.total}</div>
    ${(xp.badges || []).length ? `<div class="badges">${xp.badges.filter(b => Reha.BADGES[b]).map(b => `<span>${esc(Reha.BADGES[b])}</span>`).join('')}</div>` : ''}</div>`;
  (A.ui.rehaNotices || []).forEach((n, i) => {
    const tn = (plan.tracks.find(t => t.id === n.track) || {}).name || n.track;
    const txt = n.type === 'promotion' ? `${tn} → Level ${n.level}. ${n.by === 'leistung' ? 'Über Leistung freigeschaltet, früher als geplant.' : 'Nach Plan freigeschaltet.'}`
      : n.type === 'gate' ? `${tn} → Level ${n.level} bereit. Hol dir die ${n.gate === 'arzt' ? 'Arzt' : 'Physio'}-Freigabe und schalte sie unter Einstellungen frei.`
        : `${tn} → Level ${n.level}. Kein Rückschritt, nur Dosierung.`;
    body += `<div class="note-l"><p class="zr-info">${esc(txt)}</p><button class="act q" data-act="rh-notice" data-i="${i}">ok</button></div>`;
  });
  if (day.flags.wade || day.flags.fieber) {
    const was = [day.flags.wade && 'Wade warm/rot/hart', day.flags.fieber && 'Fieber'].filter(Boolean).join(' und ');
    body += `<p class="warn-l">${esc(was)} gemeldet: bitte heute ärztlich abklären lassen. Heute nur ruhige Streckung und Ansteuerung, keine Belastung.</p>`;
  }
  for (const track of plan.tracks) {
    const st = tracks.tracks[track.id] || { level: 1, sessions: 0 };
    const nl = track.levels[st.level];
    const info = nl ? `l${st.level} · ${st.sessions || 0}/${nl.unlock.reqSessions}` : `l${st.level} · max`;
    body += `<div class="rh-track"><span class="rh-tn">${esc(track.name)}</span><span class="zr-d">${esc(nb(info))}</span></div>`;
    for (const ex of Reha.levelEx(plan, tracks, track)) body += rehaExHtml(A, ex, day);
  }
  body += trendsHtml(A, day);
  body += zeile({ key: 'rh|knie', act: 'rh-knie', label: 'Knie-Check', detail: esc(day.logged ? `eingetragen${day.ts ? ` · ${hhmm(new Date(day.ts))}` : ''}` : 'abends auf der tageslinie'), done: day.logged });
  return { status, body };
}
const exDone = (ex, day) => (ex.type === 'counter' ? (day.counters[ex.id] || 0) >= ex.target : !!day.items[ex.id]);
function rehaExHtml(A, ex, day) {
  const done = exDone(ex, day);
  const open = !!A.ui.rhOpen && A.ui.rhOpen === ex.id;
  const c = day.counters[ex.id] || 0;
  const t = A.ui.rhTimer && A.ui.rhTimer.id === ex.id ? A.ui.rhTimer : null;
  const diff = day.difficulty[ex.id];
  let panel = '';
  if (open) {
    panel = `${ex.how ? `<p class="zr-info">${esc(ex.how)}</p>` : ''}`;
    if (ex.type === 'counter') panel += `<div class="stepper"><button data-act="rh-count" data-id="${esc(ex.id)}" data-d="-1" aria-label="weniger">−</button><span><b>${c}</b> von ${ex.target}</span><button data-act="rh-count" data-id="${esc(ex.id)}" data-d="1" aria-label="mehr">+</button></div>`;
    if (ex.type === 'timer') panel += `<div class="acts"><span class="big-t" data-rh-timer>${t ? mmss(Math.max(0, Math.ceil((t.ende - Date.now()) / 1000))) : mmss(ex.timer)}</span>
      <button class="act" data-act="rh-timer" data-id="${esc(ex.id)}" data-s="${ex.timer}"><u>${t ? 'stoppen' : 'timer starten'}</u></button></div>`;
    panel += `<div class="pick">${['leicht', 'passend', 'schwer'].map(v => `<button class="${diff === v ? 'on' : ''}" data-act="rh-diff" data-id="${esc(ex.id)}" data-v="${v}" aria-pressed="${diff === v}">${v}</button>`).join('')}</div>`;
  }
  const det = [nb(ex.dose || ''), ex.type === 'counter' ? `${c}/${ex.target}` : '', ex.prio ? 'wichtig' : '', diff && !open ? diff : ''].filter(Boolean).join(' · ');
  return zeile({ key: `rh|${ex.id}`, act: 'rh-ex', tap: 'rh-open', data: { id: ex.id }, label: ex.name, detail: esc(det), done, open, body: panel });
}
const mmss = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

function trendsHtml(A, day) {
  const tage = Array.from({ length: TREND_TAGE }, (_, i) => shift(A.tag, i - TREND_TAGE + 1));
  const data = tage.map(t => (t === A.tag ? day : Reha.normDay(A.store.get(Reha.KEY(t)))));
  const row = (feld, stufen) => data.map((d, i) => {
    const v = d && d.log && d.log[feld];
    const k = stufen[v] ?? 'leer';
    return `<i class="tr-${k}" title="${kurz(tage[i])}: ${esc(v || 'kein Eintrag')}"></i>`;
  }).join('');
  const logged = data.filter(d => d && d.logged);
  const warn = logged.length >= 10 && !logged.some(d => d.log.ext_trend === 'besser');
  return `<div class="rh-track"><span class="rh-tn">fortschritt</span><span class="zr-d">${TREND_TAGE} tage · älter → heute</span></div>
    <div class="trends">
      <div class="tr-l">Quad-Pop</div><div class="tr">${row('quad_pop', { ja: 'hoch', schwach: 'mitte', nein: 'tief' })}</div>
      <div class="tr-l">Streckung</div><div class="tr">${row('ext_trend', { besser: 'hoch', gleich: 'mitte', schlechter: 'tief' })}</div>
      <div class="tr-l">Schmerz · höher = mehr</div><div class="tr">${data.map((d, i) => { const p = d && d.log && Number.isFinite(d.log.pain) ? d.log.pain : null; return `<i class="tr-pain" style="--h:${p == null ? 0 : 3 + p * 2.2}px" title="${kurz(tage[i])}: ${p == null ? 'kein Eintrag' : `${p}/10`}"></i>`; }).join('')}</div>
      <div class="quiet tr-key">Quad-Pop und Streckung: groß = gut · klein = mittel · Ring = schlecht · Strich = kein Eintrag</div>
      ${warn ? '<p class="warn-l">Seit zwei Wochen kein Fortschritt in der Streckung – beim Arzt ansprechen (Stichwort Cyclops-Läsion).</p>' : ''}
    </div>`;
}

// ── Supplements ─────────────────────────────────────────────────────────────────────
function suppHtml(A) {
  const s = A.content.supplements;
  if (!s) return '<p class="zr-info">Supplements sind nicht geladen.</p>';
  const m = A.model();
  const genommen = {};
  for (const n of m.nodes) {
    if (n.type === 'doses') for (const x of n.sub || []) (genommen[x.id] = genommen[x.id] || []).push({ zeit: n.zeit, done: x.done });
    if (n.type === 'dose' && n.ref) (genommen[n.ref] = genommen[n.ref] || []).push({ zeit: n.zeit || n.block, done: n.done });
  }
  const aktiv = (s.items || []).filter(x => x.aktiv !== false), pause = (s.items || []).filter(x => x.aktiv === false);
  const zeitL = { morgen: 'morgens', mittag: 'mittags', abend: 'abends', tag: 'tagsüber' };
  let html = '<div class="rh-track"><span class="rh-tn">supplements</span><span class="zr-d">abhaken unter heute</span></div><div class="supp">';
  for (const x of aktiv) {
    const g = genommen[x.id] || [], n = g.filter(e => e.done).length;
    const status = !g.length ? '' : n === g.length ? 'genommen' : `${n}/${g.length}`;
    html += `<div class="supp-r" data-genommen="${n}" data-von="${g.length}"><span class="nm">${esc(x.name)}</span><span class="r">${esc([x.dosis ? nb(x.dosis) : '', (x.zeiten || []).map(z => zeitL[z] || z).join(', '), status].filter(Boolean).join(' · '))}</span></div>`;
  }
  if (pause.length) html += `<div class="zr-d pause-l">pausiert: ${pause.map(x => esc(x.name)).join(', ')}</div>`;
  return html + '</div>';
}

// ── Warm-ups ────────────────────────────────────────────────────────────────────────
function warmLog(A) { const l = A.log(); return (l.warmups && typeof l.warmups === 'object') ? l.warmups : {}; }
function warmupsHtml(A) {
  const w = A.content.warmups;
  if (!w) return '<p class="zr-info">Warm-ups sind nicht geladen.</p>';
  const wl = warmLog(A);
  let html = '<div class="rh-track"><span class="rh-tn">warm-ups</span></div>';
  for (const k of w.kategorien || []) {
    const st = wl[k.id] || {};
    const vid = st.v && k.varianten[st.v] ? st.v : Object.keys(k.varianten)[0];
    const v = k.varianten[vid];
    const n = v.schritte.filter(s => st.done && st.done[s.id]).length, done = n === v.schritte.length;
    const open = A.ui.wuOpen === k.id;
    let panel = '';
    if (open) {
      const vs = Object.keys(k.varianten);
      panel = `${vs.length > 1 ? `<div class="pick">${vs.map(x => `<button class="${x === vid ? 'on' : ''}" data-act="wu-var" data-k="${esc(k.id)}" data-v="${esc(x)}" aria-pressed="${x === vid}">${esc(x)} · ${k.varianten[x].minuten} min</button>`).join('')}</div>` : ''}`
        + v.schritte.map(s => zeile({ key: `wu|${k.id}|${s.id}`, act: 'wu-step', data: { k: k.id, id: s.id }, label: s.name || exName(A, s.ex), detail: esc(nb(s.dosis || '')), done: !!(st.done && st.done[s.id]) })).join('');
    }
    html += zeile({ key: `rt|${k.id}`, act: 'wu-all', tap: 'wu-open', data: { k: k.id }, label: k.titel, detail: esc(`${v.minuten} min · ${n}/${v.schritte.length}${k.entwurf ? ' · entwurf' : ''}`), done, open, body: panel });
  }
  return html;
}
const exName = (A, id) => ((A.content.exercises && A.content.exercises.exercises) || []).find(e => e.id === id)?.name || id;

// ── Bausteine ───────────────────────────────────────────────────────────────────────
// Handgezeichneter Rahmen ums Reha-Fenster (Kugelschreiber, leicht überzeichnete Ecken)
const FENSTER = '<svg class="fenster" aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none"><path d="M-1 1.8 C30 .9 70 1.6 101 .8 M99.2 -1 C99.8 30 98.9 70 99.5 101 M101 98.6 C70 99.4 30 98.5 -1 99.2 M.7 101 C1.3 70 .4 30 1.1 -1" /></svg>';

export function render(A) {
  skeleton();
  A.ui.sekDef = A.ui.sekDef || {}; A.ui.sekDef.koerper = 'gesundheit';
  const g = healthHtml(A), r = rehaHtml(A);
  const supp = (A.content.supplements && A.content.supplements.items || []).filter(x => x.aktiv !== false).length;
  $('#ln-koerper').innerHTML = `<div class="head small"><span class="head-orb sun-head">${sunSvg()}</span>
      <div><h1>Körper</h1></div></div>
    ${sektion(A, 'koerper', { id: 'gesundheit', titel: 'gesundheit', status: g.status, body: g.body, def: 'gesundheit' })}
    ${sektion(A, 'koerper', { id: 'reha', titel: 'reha', status: r.status, body: r.body, def: 'gesundheit', cls: 'reha-fenster' }).replace('<section class="sek', `<section class="sek`).replace(/(<section[^>]*>)/, `$1${FENSTER}`)}
    ${sektion(A, 'koerper', { id: 'rest', titel: 'rest', status: `${supp} supplements · warm-ups`, body: suppHtml(A) + warmupsHtml(A), def: 'gesundheit' })}<div class="tail"></div>`;
}

export function init(A) {
  const st = () => rehaState(A);
  const save = (day, tracks0) => {
    const { plan } = st();
    const tracks = structuredClone(tracks0);
    A.store.set(Reha.KEY(A.tag), day);
    A.store.set('reha_xp', Reha.nextXp(A.store.get('reha_xp'), A.tag, day, plan, tracks));
    return tracks;
  };
  A.actions['rh-ex'] = el => {
    const { day, tracks } = st(); const id = el.dataset.id;
    const ex = rehaExById(A, id); if (!ex) return;
    const tr = structuredClone(tracks);
    if (ex.type === 'counter') { const c = day.counters[id] || 0; day.counters[id] = c >= ex.target ? 0 : c + 1; if (day.counters[id] > 0 && Reha.bumpSession(tr, id, A.tag)) A.store.set('reha_tracks', tr); }
    else if (day.items[id]) delete day.items[id];
    else { day.items[id] = true; if (Reha.bumpSession(tr, id, A.tag)) A.store.set('reha_tracks', tr); }
    if (exDone(ex, day)) markiere(`rh|${id}`);
    save(day, tr); haptic(exDone(ex, day) ? 18 : 8); A.render(true);
  };
  A.actions['rh-open'] = el => { A.ui.rhOpen = A.ui.rhOpen === el.dataset.id ? null : el.dataset.id; A.render(true); };
  A.actions['rh-count'] = el => {
    const { day, tracks } = st(); const id = el.dataset.id; const ex = rehaExById(A, id); if (!ex) return;
    const tr = structuredClone(tracks);
    day.counters[id] = Math.max(0, Math.min(ex.target, (day.counters[id] || 0) + +el.dataset.d));
    if (day.counters[id] > 0 && Reha.bumpSession(tr, id, A.tag)) A.store.set('reha_tracks', tr);
    save(day, tr); haptic(8); A.render(true);
  };
  A.actions['rh-diff'] = el => { const { day, tracks } = st(); const id = el.dataset.id; day.difficulty[id] = day.difficulty[id] === el.dataset.v ? null : el.dataset.v; save(day, tracks); A.render(true); };
  A.actions['rh-notice'] = el => { (A.ui.rehaNotices || []).splice(+el.dataset.i, 1); A.render(true); };
  A.actions['rh-knie'] = () => { A.ui.open.knie = true; A.go('heute'); setTimeout(() => { const k = document.querySelector('#ln-heute .nd[data-id="knie"]'); if (k) k.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' }); }, 60); };
  // Reha-Timer: läuft nach Wanduhr; am Ende = erledigt
  let tick = null;
  A.actions['rh-timer'] = el => {
    const id = el.dataset.id;
    if (A.ui.rhTimer && A.ui.rhTimer.id === id) { A.ui.rhTimer = null; clearInterval(tick); A.render(true); return; }
    A.ui.rhTimer = { id, ende: Date.now() + (+el.dataset.s) * 1000 };
    clearInterval(tick);
    tick = setInterval(() => {
      const t = A.ui.rhTimer; if (!t) { clearInterval(tick); return; }
      const rest = Math.ceil((t.ende - Date.now()) / 1000);
      const f = document.querySelector('#ln-koerper [data-rh-timer]'); if (f) f.textContent = mmss(Math.max(0, rest));
      if (rest <= 0) {
        clearInterval(tick); A.ui.rhTimer = null;
        const { day, tracks } = st(); const tr = structuredClone(tracks);
        day.items[id] = true; if (Reha.bumpSession(tr, id, A.tag)) A.store.set('reha_tracks', tr);
        save(day, tr); haptic([60, 40, 60]); A.render(true);
      }
    }, 1000);
    A.render(true);
  };
  // Warm-ups
  const setWarm = fn => A.setLog(l => { const x = structuredClone(l); x.warmups = x.warmups && typeof x.warmups === 'object' ? x.warmups : {}; fn(x.warmups); return x; });
  const kat = id => ((A.content.warmups && A.content.warmups.kategorien) || []).find(k => k.id === id);
  const variante = (k, wl) => (wl[k.id] && k.varianten[wl[k.id].v] ? wl[k.id].v : Object.keys(k.varianten)[0]);
  A.actions['wu-open'] = el => { A.ui.wuOpen = A.ui.wuOpen === el.dataset.k ? null : el.dataset.k; A.render(true); };
  A.actions['wu-var'] = el => { setWarm(w => { w[el.dataset.k] = { ...(w[el.dataset.k] || {}), v: el.dataset.v }; }); A.render(true); };
  A.actions['wu-step'] = el => {
    setWarm(w => { const e = w[el.dataset.k] = w[el.dataset.k] || {}; e.done = e.done || {}; if (e.done[el.dataset.id]) delete e.done[el.dataset.id]; else { e.done[el.dataset.id] = true; markiere(`wu|${el.dataset.k}|${el.dataset.id}`); } });
    haptic(6); A.render(true);
  };
  A.actions['wu-all'] = el => {
    const k = kat(el.dataset.k); if (!k) return;
    setWarm(w => {
      const vid = variante(k, w); const e = w[k.id] = { ...(w[k.id] || {}), v: vid };
      const all = k.varianten[vid].schritte.every(s => e.done && e.done[s.id]);
      e.done = all ? {} : Object.fromEntries(k.varianten[vid].schritte.map(s => [s.id, true]));
      if (!all) markiere(`rt|${k.id}`);
    });
    haptic(14); A.render(true);
  };
}
function rehaExById(A, id) {
  for (const t of (A.content.reha && A.content.reha.tracks) || []) for (const l of t.levels) for (const e of l.ex) if (e.id === id) return e;
  return null;
}

export function enter(A) {
  A.ui.siegelT = Date.now(); // Siegel zeichnet sich beim Öffnen einmal auf
  loadHealth(A);
  // Verlauf für die 14-Tage-Trends nachladen (einmal pro Tag)
  if (A.ui.rehaTrendTag !== A.tag) {
    A.ui.rehaTrendTag = A.tag;
    const keys = Array.from({ length: TREND_TAGE }, (_, i) => Reha.KEY(shift(A.tag, i - TREND_TAGE + 1)));
    A.loadMore(keys).then(() => A.render(true)).catch(() => {});
  }
}
