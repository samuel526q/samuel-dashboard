// Körper: eine ruhige Linie mit vier Abschnitten – Gesundheit (Bereitschaft, Schlaf, HRV, Puls), Reha (Rang, XP, Tracks,
// Trends), Supplements, Warm-ups. Alles klappt an der Linie auf. Gleiche Daten und Regeln wie die alte Ansicht:
// health_data / heart_rate_timeline (iOS-Kurzbefehl), reha_<tag> / reha_tracks / reha_xp, cfg_supplements, cfg_warmups.
import * as Reha from '../features/reha.js';
import { esc, nb, $, haptic, ringSvg, reducedMotion } from '../ui/dom.js';
import { kurz, shift, ymd, hhmm } from '../core/day.js';
import { sunSvg, echo } from '../ui/sigil.js';

const TREND_TAGE = 14;

function skeleton() {
  const el = $('#s-koerper');
  if (!el.firstElementChild) el.innerHTML = '<div class="scroll" id="sc-koerper"><div class="line" id="ln-koerper"></div></div>';
}

// ── Gesundheit ──────────────────────────────────────────────────────────────────────
/** Bereitschaft 0–100 aus HRV, Ruhepuls, Schlaf (Gewichte wie bisher). */
export function readiness(d) {
  if (!d) return { score: null, title: 'Keine Daten', hint: 'Kurzbefehl am iPhone ausführen, dann kommen die Werte.' };
  const parts = [];
  if (d.hrv_ms) parts.push({ w: 0.40, v: Math.max(0, Math.min(1, (d.hrv_ms - 30) / 50)) });
  if (d.rhr_bpm) parts.push({ w: 0.25, v: Math.max(0, Math.min(1, (80 - d.rhr_bpm) / 30)) });
  if (d.sleep_minutes) parts.push({ w: 0.35, v: Math.max(0, Math.min(1, (d.sleep_minutes / 60 - 5) / 3.5)) });
  if (!parts.length) return { score: null, title: 'Keine Daten', hint: 'Die Werte kommen gleich.' };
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

function healthHtml(A) {
  const h = A.ui.health;
  let html = mark('Gesundheit', h && h.rows && h.rows[0] ? stand(h.rows[0].date) : '');
  if (!h || h.laedt && !h.rows) return html + para('lädt …');
  if (h.fehler) return html + para(`Gesundheitsdaten ${h.fehler}. Der letzte Stand kommt, sobald die Verbindung steht.`, true);
  const d = h.rows[0] || null;
  const r = readiness(d);
  const alt = d && d.date < shift(ymd(new Date()), -1);
  html += `<div class="nd ko-ready"><span class="knot" aria-hidden="true"><i></i></span><div class="nd-b">
    <div class="ready">${ringSvg('ready-ring', r.score == null ? 0 : r.score / 100, 46)}<b>${r.score == null ? '–' : r.score}</b></div>
    <div class="ready-t"><div class="nd-t">${esc(r.title)}</div><div class="nd-s">${esc(alt ? `Letzte Werte vom ${kurz(d.date)} – Kurzbefehl ausführen.` : r.hint)}</div></div></div></div>`;
  if (!d) return html;
  const vals = [
    ['Schlaf', d.sleep_minutes ? dauer(d.sleep_minutes) : '–'], ['HRV', d.hrv_ms ? `${Math.round(d.hrv_ms)} ms` : '–'],
    ['Ruhepuls', d.rhr_bpm ? `${Math.round(d.rhr_bpm)} bpm` : '–'], ['Schritte', d.steps ? Number(d.steps).toLocaleString('de-DE') : '–'],
  ];
  html += `<div class="para on-line vals">${vals.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('')}</div>`;
  const deep = d.sleep_deep_minutes || 0, rem = d.sleep_rem_minutes || 0, light = d.sleep_light_minutes || 0, sum = deep + rem + light;
  if (sum > 0) {
    const pc = x => (x / sum * 100).toFixed(1);
    html += `<div class="para on-line"><div class="lbl">Schlafphasen</div>
      <div class="phasen" role="img" aria-label="Tief ${Math.round(deep)} min, REM ${Math.round(rem)} min, Leicht ${Math.round(light)} min">
      <i class="p-tief" style="width:${pc(deep)}%"></i><i class="p-rem" style="width:${pc(rem)}%"></i><i class="p-leicht" style="width:${pc(light)}%"></i></div>
      <div class="phasen-l"><span><i class="p-tief"></i>Tief ${Math.round(deep)}&nbsp;min</span><span><i class="p-rem"></i>REM ${Math.round(rem)}&nbsp;min</span><span><i class="p-leicht"></i>Leicht ${Math.round(light)}&nbsp;min</span></div></div>`;
  }
  html += `<div class="para on-line"><div class="lbl">Puls ${d.date === ymd(new Date()) ? 'heute' : kurz(d.date)}</div>${hrHtml(h.hr)}</div>`;
  return html;
}
function hrHtml(hr) {
  if (hr == null) return '<p class="quiet">Puls-Verlauf nicht erreichbar.</p>';
  const pts = (hr || []).filter(x => x && Number.isFinite(+x.avg_bpm) && x.hour >= 0 && x.hour < 24);
  if (!pts.length) return '<p class="quiet">Noch keine Puls-Werte für diesen Tag.</p>';
  const vals = pts.map(x => +x.avg_bpm);
  const min = Math.min(...vals), max = Math.max(...vals), avg = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
  const lo = Math.max(30, min - 8), hi = max + 8;
  const X = h => (h / 23) * 300, Y = v => 70 - ((v - lo) / (hi - lo || 1)) * 64;
  // Lücken (fehlende Stunden) unterbrechen die Linie
  const segs = []; let cur = [];
  pts.forEach((p, i) => { if (i && p.hour - pts[i - 1].hour > 1) { segs.push(cur); cur = []; } cur.push(`${X(p.hour).toFixed(1)},${Y(+p.avg_bpm).toFixed(1)}`); });
  segs.push(cur);
  return `<svg class="hr" viewBox="0 0 300 74" preserveAspectRatio="none" role="img" aria-label="Puls min ${Math.round(min)}, Durchschnitt ${avg}, max ${Math.round(max)}">
      ${[0, 6, 12, 18].map(h => `<line x1="${X(h)}" x2="${X(h)}" y1="0" y2="74" class="hr-g"/>`).join('')}
      ${segs.map(s => (s.length > 1 ? `<polyline points="${s.join(' ')}"/>` : `<circle cx="${s[0].split(',')[0]}" cy="${s[0].split(',')[1]}" r="2"/>`)).join('')}</svg>
    <div class="hr-x"><span>0</span><span>6</span><span>12</span><span>18</span><span>24 Uhr</span></div>
    <div class="vals three"><div><span>min</span><b>${Math.round(min)}</b></div><div><span>Ø</span><b>${avg}</b></div><div><span>max</span><b>${Math.round(max)}</b></div></div>`;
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
  if (!plan) return mark('Reha') + para('Reha-Inhalte sind nicht geladen. Unter Einstellungen steht, warum.', true);
  const wk = Reha.weeksPostOp(A.tag) + 1;
  const { rank, next } = Reha.rankFor(xp.xp || 0);
  const anteil = next ? Math.max(0, Math.min(1, ((xp.xp || 0) - rank.min) / ((next.min - rank.min) || 1))) : 1;
  const heute = Reha.dayXp(plan, tracks, day);
  let html = mark('Reha', `Woche ${wk} nach OP`);
  html += `<div class="para on-line"><div class="rank"><b>${esc(rank.name)}</b><span>${(xp.xp || 0).toLocaleString('de-DE')} XP</span></div>
    <div class="xpbar"><i style="width:${(anteil * 100).toFixed(1)}%"></i></div>
    <div class="quiet">${next ? `noch ${(next.min - (xp.xp || 0)).toLocaleString('de-DE')} bis ${esc(next.name)}` : 'höchster Rang'} · Serie ${xp.streak || 0} ${xp.streak === 1 ? 'Tag' : 'Tage'} · heute ${heute.done} von ${heute.total}</div>
    ${(xp.badges || []).length ? `<div class="badges">${xp.badges.filter(b => Reha.BADGES[b]).map(b => `<span>${esc(Reha.BADGES[b])}</span>`).join('')}</div>` : ''}</div>`;
  // Hinweise (Level hoch, Freigabe nötig, Rückstufung) inline
  (A.ui.rehaNotices || []).forEach((n, i) => {
    const tn = (plan.tracks.find(t => t.id === n.track) || {}).name || n.track;
    const txt = n.type === 'promotion' ? `${tn} → Level ${n.level}. ${n.by === 'leistung' ? 'Über Leistung freigeschaltet, früher als geplant.' : 'Nach Plan freigeschaltet.'}`
      : n.type === 'gate' ? `${tn} → Level ${n.level} bereit. Hol dir die ${n.gate === 'arzt' ? 'Arzt' : 'Physio'}-Freigabe und schalte sie unter Einstellungen frei.`
        : `${tn} → Level ${n.level}. Kein Rückschritt, nur Dosierung.`;
    html += `<div class="para on-line note-l"><p>${esc(txt)}</p><button class="act q" data-act="rh-notice" data-i="${i}">ok</button></div>`;
  });
  if (day.flags.wade || day.flags.fieber) {
    const was = [day.flags.wade && 'Wade warm/rot/hart', day.flags.fieber && 'Fieber'].filter(Boolean).join(' und ');
    html += `<div class="para on-line"><p class="warn-l">${esc(was)} gemeldet: bitte heute ärztlich abklären lassen. Heute nur ruhige Streckung und Ansteuerung, keine Belastung.</p></div>`;
  }
  let prev = false;
  for (const track of plan.tracks) {
    const st = tracks.tracks[track.id] || { level: 1, sessions: 0 };
    const nl = track.levels[st.level];
    const info = nl ? `Level ${st.level} · nächstes: ${st.sessions || 0}/${nl.unlock.reqSessions} Einheiten · ab Woche ${nl.unlock.minWeek}${nl.unlock.gate === 'physio' ? ' · Physio-Freigabe' : nl.unlock.gate === 'arzt' ? ' · Arzt-Freigabe' : ''}`
      : `Level ${st.level} · höchstes Level`;
    html += `<div class="mark sub"><span>${esc(track.name)}</span><span class="quiet">${esc(nb(info))}</span></div>`;
    for (const ex of Reha.levelEx(plan, tracks, track)) { html += rehaExHtml(A, ex, day, prev); prev = exDone(ex, day); }
  }
  html += trendsHtml(A, day);
  const knie = day.logged ? `Knie-Check heute eingetragen${day.ts ? ` · ${hhmm(new Date(day.ts))}` : ''}` : 'Knie-Check heute noch offen';
  html += `<div class="nd${day.logged ? ' is-done keep-s' : ''}"><button class="knot" data-act="rh-knie" aria-label="Zum Knie-Check"><i></i></button>
    <div class="nd-b"><button class="nd-t" data-act="rh-knie">${esc(knie)}</button><div class="nd-s quiet">steht abends auf der Tageslinie${day.logged ? '' : ' · tippen\u00a0=\u00a0hin'}</div></div></div>`;
  return html;
}
const exDone = (ex, day) => (ex.type === 'counter' ? (day.counters[ex.id] || 0) >= ex.target : !!day.items[ex.id]);
function rehaExHtml(A, ex, day, prev) {
  const done = exDone(ex, day);
  const open = !!A.ui.rhOpen && A.ui.rhOpen === ex.id;
  const c = day.counters[ex.id] || 0;
  const t = A.ui.rhTimer && A.ui.rhTimer.id === ex.id ? A.ui.rhTimer : null;
  const right = ex.type === 'counter' ? `${c}/${ex.target}` : '';
  const diff = day.difficulty[ex.id];
  let panel = '';
  if (open) {
    panel = `${ex.how ? `<p class="how">${esc(ex.how)}</p>` : ''}`;
    if (ex.type === 'counter') panel += `<div class="stepper"><button data-act="rh-count" data-id="${esc(ex.id)}" data-d="-1" aria-label="weniger">−</button><span><b>${c}</b> von ${ex.target}</span><button data-act="rh-count" data-id="${esc(ex.id)}" data-d="1" aria-label="mehr">+</button></div>`;
    if (ex.type === 'timer') panel += `<div class="acts"><span class="big-t" data-rh-timer>${t ? mmss(Math.max(0, Math.ceil((t.ende - Date.now()) / 1000))) : mmss(ex.timer)}</span>
      <button class="act" data-act="rh-timer" data-id="${esc(ex.id)}" data-s="${ex.timer}"><u>${t ? 'stoppen' : 'Timer starten'}</u></button></div>`;
    panel += `<div class="lbl">Wie war's?</div><div class="pick">${['leicht', 'passend', 'schwer'].map(v => `<button class="${diff === v ? 'on' : ''}" data-act="rh-diff" data-id="${esc(ex.id)}" data-v="${v}" aria-pressed="${diff === v}">${v}</button>`).join('')}</div>`;
  }
  return `<div class="nd small-nd${done ? ' is-done keep-s' : ''}${prev ? ' prev-done' : ''}${open ? ' open' : ''}" data-id="${esc(ex.id)}">
    <button class="knot" data-act="rh-ex" data-id="${esc(ex.id)}" aria-label="${esc(ex.name)} ${done ? 'zurücknehmen' : 'abhaken'}" aria-pressed="${done}"><i></i></button>
    <div class="nd-b"><button class="nd-t" data-act="rh-open" data-id="${esc(ex.id)}" aria-expanded="${open}">${esc(ex.name)} <span class="dur">· ${esc(nb(ex.dose || ''))}${ex.prio ? ' · wichtig' : ''}</span>${right ? `<span class="tval">${right}</span>` : ''}</button>
    ${diff && !open ? `<div class="nd-s quiet">${esc(diff)}</div>` : ''}
    <div class="panel">${panel}</div></div></div>`;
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
  return `<div class="mark sub"><span>Fortschritt · ${TREND_TAGE} Tage</span><span class="quiet">älter → heute</span></div>
    <div class="para on-line trends">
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
  if (!s) return mark('Supplements') + para('Supplements sind nicht geladen.', true);
  const m = A.model();
  const genommen = {}; // id → [{zeit, done}]
  for (const n of m.nodes) {
    if (n.type === 'doses') for (const x of n.sub || []) (genommen[x.id] = genommen[x.id] || []).push({ zeit: n.zeit, done: x.done });
    if (n.type === 'dose' && n.ref) (genommen[n.ref] = genommen[n.ref] || []).push({ zeit: n.zeit || n.block, done: n.done });
  }
  const aktiv = (s.items || []).filter(x => x.aktiv !== false), pause = (s.items || []).filter(x => x.aktiv === false);
  const zeitL = { morgen: 'morgens', mittag: 'mittags', abend: 'abends', tag: 'tagsüber' };
  let html = mark('Supplements', `${aktiv.length} aktiv`);
  html += '<div class="para on-line supp">';
  for (const x of aktiv) {
    const g = genommen[x.id] || [];
    const n = g.filter(e => e.done).length;
    const status = !g.length ? '' : n === g.length ? 'heute genommen' : `heute ${n}/${g.length}`;
    html += `<div class="supp-r" data-genommen="${n}" data-von="${g.length}"><span class="nm">${esc(x.name)}${x.dosis ? `<small>${esc(nb(x.dosis))}</small>` : ''}</span><span class="r">${esc((x.zeiten || []).map(z => zeitL[z] || z).join(', '))}${status ? `<small>${status}</small>` : ''}</span></div>`;
  }
  if (pause.length) html += `<div class="quiet pause-l">pausiert: ${pause.map(x => esc(x.name)).join(', ')}</div>`;
  return html + '<div class="quiet">Nur Übersicht · abhaken unter Heute</div></div>';
}

// ── Warm-ups ────────────────────────────────────────────────────────────────────────
function warmLog(A) { const l = A.log(); return (l.warmups && typeof l.warmups === 'object') ? l.warmups : {}; }
function warmupsHtml(A) {
  const w = A.content.warmups;
  if (!w) return mark('Warm-ups') + para('Warm-ups sind nicht geladen.', true);
  const wl = warmLog(A);
  let html = mark('Warm-ups', 'tippen = aufklappen');
  let prev = false;
  for (const k of w.kategorien || []) {
    const st = wl[k.id] || {};
    const vid = st.v && k.varianten[st.v] ? st.v : Object.keys(k.varianten)[0];
    const v = k.varianten[vid];
    const n = v.schritte.filter(s => st.done && st.done[s.id]).length;
    const done = n === v.schritte.length;
    const open = A.ui.wuOpen === k.id;
    let panel = '';
    if (open) {
      const vs = Object.keys(k.varianten);
      panel = `${k.notiz ? `<p class="how">${esc(k.notiz)}</p>` : ''}
        ${vs.length > 1 ? `<div class="pick">${vs.map(x => `<button class="${x === vid ? 'on' : ''}" data-act="wu-var" data-k="${esc(k.id)}" data-v="${esc(x)}" aria-pressed="${x === vid}">${esc(x)} · ${k.varianten[x].minuten} Min</button>`).join('')}</div>` : ''}
        <div class="steps">${v.schritte.map(s => `<button class="sub-nd wo-step${st.done && st.done[s.id] ? ' on' : ''}" data-act="wu-step" data-k="${esc(k.id)}" data-id="${esc(s.id)}" aria-pressed="${!!(st.done && st.done[s.id])}"><i></i><span class="nm">${esc(s.name || exName(A, s.ex))}</span><span class="r">${esc(nb(s.dosis || ''))}</span></button>`).join('')}</div>`;
    }
    html += `<div class="nd${done ? ' is-done keep-s' : ''}${prev ? ' prev-done' : ''}${open ? ' open' : ''}${k.entwurf ? ' entwurf' : ''}" data-id="wu-${esc(k.id)}">
      <button class="knot" data-act="wu-all" data-k="${esc(k.id)}" aria-label="${esc(k.titel)} ${done ? 'zurücknehmen' : 'alles erledigt'}" aria-pressed="${done}"><i></i></button>
      <div class="nd-b"><button class="nd-t" data-act="wu-open" data-k="${esc(k.id)}" aria-expanded="${open}">${esc(k.titel)} <span class="dur">· ${v.minuten} Min</span></button>
      <div class="nd-s quiet">${k.entwurf ? '<span class="ent">Entwurf</span>' : ''}${[n && !done ? `${n} von ${v.schritte.length}` : done ? 'heute erledigt' : `${v.schritte.length} Schritte`].filter(Boolean).join(' · ')}</div>
      <div class="panel">${panel}</div></div></div>`;
    prev = done;
  }
  return html;
}
const exName = (A, id) => ((A.content.exercises && A.content.exercises.exercises) || []).find(e => e.id === id)?.name || id;

// ── Bausteine ───────────────────────────────────────────────────────────────────────
const mark = (t, side = '') => `<div class="mark"><span>${esc(t)}</span>${side ? `<span class="quiet">${esc(side)}</span>` : ''}</div>`;
const para = (t, warn = false) => `<div class="para on-line dash">${warn ? `<p class="warn-l">${esc(t)}</p>` : esc(t)}</div>`;
const stand = date => (date === ymd(new Date()) ? 'Stand heute' : `Stand ${kurz(date)}`);

export function render(A) {
  skeleton();
  const wk = Reha.weeksPostOp(A.tag) + 1;
  $('#ln-koerper').innerHTML = `<div class="head small"><span class="head-orb sun-head">${sunSvg()}</span>
      <div><h1>Körper</h1>${echo('Körper')}<div class="h-sub">Gesundheit · Reha · Woche ${wk}</div></div></div>
    ${healthHtml(A)}${rehaHtml(A)}${suppHtml(A)}${warmupsHtml(A)}<div class="tail"></div>`;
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
    setWarm(w => { const e = w[el.dataset.k] = w[el.dataset.k] || {}; e.done = e.done || {}; if (e.done[el.dataset.id]) delete e.done[el.dataset.id]; else e.done[el.dataset.id] = true; });
    haptic(6); A.render(true);
  };
  A.actions['wu-all'] = el => {
    const k = kat(el.dataset.k); if (!k) return;
    setWarm(w => {
      const vid = variante(k, w); const e = w[k.id] = { ...(w[k.id] || {}), v: vid };
      const all = k.varianten[vid].schritte.every(s => e.done && e.done[s.id]);
      e.done = all ? {} : Object.fromEntries(k.varianten[vid].schritte.map(s => [s.id, true]));
    });
    haptic(14); A.render(true);
  };
}
function rehaExById(A, id) {
  for (const t of (A.content.reha && A.content.reha.tracks) || []) for (const l of t.levels) for (const e of l.ex) if (e.id === id) return e;
  return null;
}

export function enter(A) {
  loadHealth(A);
  // Verlauf für die 14-Tage-Trends nachladen (einmal pro Tag)
  if (A.ui.rehaTrendTag !== A.tag) {
    A.ui.rehaTrendTag = A.tag;
    const keys = Array.from({ length: TREND_TAGE }, (_, i) => Reha.KEY(shift(A.tag, i - TREND_TAGE + 1)));
    A.loadMore(keys).then(() => A.render(true)).catch(() => {});
  }
}
