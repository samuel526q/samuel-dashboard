// Samuel · App v4.1 „Orb und Tageslinie“ – Einstieg.
// Ein Kontext-Objekt A hält Tag, Inhalte (cfg_*), Speicher (store) und den aktuellen Screen.
// Screens rendern HTML-Strings und reagieren über data-act (ein Klick-Handler für alles).
import { loadContent, resolveContent, problems, CACHE_PREFIX } from './core/content.js';
import { createStore } from './core/store.js';
import { logicalDay, phaseOf, shift, lastDays, mondayOf, range } from './core/day.js';
import * as R from './features/routine.js';
import { $, haptic, reducedMotion, glowRun, animate } from './ui/dom.js';
import { rahmen } from './ui/rahmen.js';
import { initZeilen, zeichne } from './ui/zeile.js';
import * as Start from './screens/start.js';
import * as Heute from './screens/heute.js';
import * as Workout from './screens/workout.js';
import * as Koerper from './screens/koerper.js';
import * as Kanaele from './screens/kanaele.js';
import * as Settings from './screens/settings.js';

const VERSION = 'v4.1';
const q = new URLSearchParams(location.search);

// Testmodus: simulierte Safe Areas (?sa=59,34 → Dynamic Island + Home-Leiste) und Graustufen (?gray=1)
if (q.has('sa')) {
  const [t, b] = q.get('sa').split(',').map(Number);
  const s = document.documentElement.style;
  s.setProperty('--sat', `${t || 0}px`); s.setProperty('--sab', `${b || 0}px`);
  document.body.classList.add('sim-safe');
}
if (q.get('gray') === '1') document.documentElement.style.filter = 'grayscale(1)';

export const getCfg = () => ({ url: (localStorage.getItem('sb_url') || '').trim().replace(/\/+$/, ''), key: (localStorage.getItem('sb_key') || '').trim() });

const SCREENS = { start: Start, heute: Heute, todos: Heute.Todos, workout: Workout, koerper: Koerper, kanaele: Kanaele, settings: Settings };
/** Reihenfolge beim Wischen (Runde 4: keine Tab-Leiste mehr, Navigation über das Sternbild). */
const ORDER = ['heute', 'workout', 'koerper', 'todos', 'kanaele'];

export const A = {
  version: VERSION, tag: logicalDay(), screen: null, content: {}, res: null, store: null, loadError: null,
  ui: { open: {}, closed: {}, hist: false }, actions: {}, inputs: {}, ready: false, dirty: false,
  getCfg,
};
window.__app = { ready: false, A, version: VERSION };

// ── Tagesdaten ──────────────────────────────────────────────────────────────────────
/** Alle Keys, die Start/Heute brauchen: Tageslog, Reha, Woche (Workout des Tages), 14 Tage (Streak). */
export function dayKeys(tag) {
  const ks = new Set([`log_${tag}`, `reha_${tag}`, 'reha_tracks', 'reha_xp', `top3_${shift(tag, 1)}`, 'todo_haken', 'kanal_haken', 'consistency', 'wo_state', 'wo_records']);
  for (const d of new Set([...range(mondayOf(tag), tag), ...lastDays(tag, 14)])) { ks.add(`wkt_${d}`); ks.add(`wo_session_${d}`); ks.add(`log_${d}`); }
  return [...ks];
}
A.keys = new Set();
A.phase = () => phaseOf(new Date(), A.content.settings && A.content.settings.phasen);
A.log = (tag = A.tag) => R.normLog(A.store.get(`log_${tag}`));
A.setLog = (fn, opts) => A.store.set(`log_${A.tag}`, fn(A.log()), opts);
/** Für heute gewähltes Workout (Warteschlange): nur dieses Gerät, nur heute. */
A.woWahl = () => { try { const w = JSON.parse(localStorage.getItem('v4_wowahl') || 'null'); return w && w.tag === A.tag ? w.id : null; } catch { return null; } };
A.setWoWahl = id => { if (id) localStorage.setItem('v4_wowahl', JSON.stringify({ tag: A.tag, id })); else localStorage.removeItem('v4_wowahl'); };
A.workoutsDone = d => R.workoutsDoneOn(A.store.get(`wkt_${d}`), A.store.get(`wo_session_${d}`), A.content.workouts);
A.model = () => {
  const c = A.content, done = {};
  for (const d of new Set([...lastDays(A.tag, 14), ...range(mondayOf(A.tag), A.tag)])) done[d] = A.workoutsDone(d);
  return R.dayModel({ routines: c.routines, supplements: c.supplements, settings: c.settings, plan: c.plan, workouts: c.workouts,
    log: A.store.get(`log_${A.tag}`), reha: A.store.get(`reha_${A.tag}`), top3Next: A.store.get(`top3_${shift(A.tag, 1)}`),
    workoutsDone: done, tag: A.tag, phase: A.phase(), woWahl: A.woWahl() });
};
A.streak = () => {
  const cons = A.store.get('consistency') || {};
  const days = lastDays(A.tag, 14).map(d => ({ tag: d, counts: R.dayCounts({ log: A.store.get(`log_${d}`), routines: A.content.routines, consistency: cons[d], workoutDone: A.workoutsDone(d).length > 0 }) }));
  return { n: R.streakOf(days), days };
};
/** Weitere Keys nachladen (z. B. Reha-Verlauf). Wirft nie; false = nicht geladen. */
A.loadMore = async keys => {
  const neu = keys.filter(k => !A.keys.has(k));
  if (!neu.length) return true;
  try { await A.store.load(neu); neu.forEach(k => A.keys.add(k)); return true; }
  catch { A.store.fromCache(neu); return false; }
};

// ── Rendern ─────────────────────────────────────────────────────────────────────────
function typing() {
  const a = document.activeElement;
  return a && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && a.type !== 'checkbox')) && a.closest('#app');
}
A.render = (force = false) => {
  if (!A.screen) return;
  if (!force && typing()) { A.dirty = true; return; }
  A.dirty = false;
  try { SCREENS[A.screen].render(A); zeichne($(`#s-${A.screen}`)); }
  catch (e) { console.error('render', A.screen, e); const el = $(`#s-${A.screen}`); if (el) el.insertAdjacentHTML('beforeend', `<p class="empty">Anzeige-Fehler: ${String(e.message).replace(/</g, '&lt;')}</p>`); }
  renderNotes();
};
let soon = null;
A.renderSoon = () => { clearTimeout(soon); soon = setTimeout(() => A.render(), 30); };
document.addEventListener('focusout', () => setTimeout(() => { if (A.dirty && !typing()) A.render(); }, 0));
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (A.screen) zeichne($(`#s-${A.screen}`)); });

/** Seitenpunkte unten: zeigen, wo man beim Wischen ist. */
function renderPunkte() {
  const i = ORDER.indexOf(A.screen), el = $('#punkte'); if (!el) return;
  el.innerHTML = i < 0 ? '' : ORDER.map(o => `<i class="${o === A.screen ? 'on' : ''}"></i>`).join('');
}
function renderNotes() {
  if (!A.store) return;
  const out = [];
  if (!A.store.connected()) out.push({ warn: true, text: 'Nicht verbunden' });
  else if (A.store.error) out.push({ warn: true, text: A.store.pending() ? `${A.store.pending()} nicht gesynct` : 'Sync-Fehler' });
  else if (A.store.pending()) out.push({ warn: false, text: `${A.store.pending()} wird gesynct` });
  else if (A.syncing) out.push({ warn: false, text: 'Sync läuft' });
  if (A.loadError && A.store.connected()) out.push({ warn: true, text: /HTTP 40[13]/.test(A.loadError) ? 'Zugang prüfen (Key)' : 'Offline · letzter Stand' });
  const pr = A.res ? problems(A.res) : [];
  if (pr.some(p => /App-Update/.test(p))) out.push({ warn: true, text: 'App-Update nötig' });
  else if (pr.length) out.push({ warn: true, text: pr.length === 1 ? 'Inhalt prüfen' : `${pr.length} Inhalte prüfen` });
  $('#notes').innerHTML = out.map(n => `<button data-act="nav" data-to="settings" class="${n.warn ? 'warn' : ''}"><i></i>${n.text}</button>`).join('');
}
A.renderNotes = renderNotes;

// ── Navigation ──────────────────────────────────────────────────────────────────────
// anim: 'zoom' (aus dem Sternbild in einen Tab) · 'home' (Kopf-Orb → zurück ins Sternbild) · 'swipe' (Nachbar-Tab)
//       'fade' (z. B. Einstellungen) · 'bend' (Heute → Workout über den Workout-Knoten)
A.go = async (name, { anim = null, dir = 0 } = {}) => {
  if (!SCREENS[name]) name = 'start';
  const prev = A.screen;
  if (prev === name && prev) return;
  const rm = reducedMotion();
  if (anim && SCREENS[prev] && SCREENS[prev].leave && !rm) await SCREENS[prev].leave(A, name, anim);
  else if (anim === 'home' && prev && prev !== 'start' && !rm) await animate($(`#s-${prev}`), [{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: 'ease-in', fill: 'forwards' });
  const schieben = anim === 'swipe' && prev && prev !== 'start' && name !== 'start' && !rm;
  if (laufend) laufend();
  for (const s of Object.keys(SCREENS)) { const el = $(`#s-${s}`); el.classList.toggle('on', s === name || (schieben && s === prev)); el.getAnimations().forEach(a => a.cancel()); }
  A.screen = name;
  if (history.replaceState) history.replaceState(null, '', name === 'start' ? location.pathname + location.search : `#${name}`);
  // Neuer Tab: Ecken breiten sich einmal aus (Motiv aus Datum + Tab), Screen bereitet sein Einzeichnen vor
  if (prev !== name) { rahmen(A.tag, name); if (SCREENS[name].prepare) SCREENS[name].prepare(A, prev, anim); }
  A.render(true);
  renderPunkte();
  if (schieben) schiebe($(`#s-${prev}`), $(`#s-${name}`), dir || (ORDER.indexOf(name) < ORDER.indexOf(prev) ? -1 : 1));
  if ((anim === 'zoom' || anim === 'fade') && name !== 'start') landen(name);
  if (SCREENS[name].enter) SCREENS[name].enter(A, prev, anim);
  if (schieben && name !== 'heute') setTimeout(() => glowRun(document.querySelector(`#s-${name} .scroll`)), 520);
};

/** Nach dem Hineinzoomen: der fliegende Orb landet am Kopf des Tabs, der Inhalt kommt aus der Tiefe. */
function landen(name) {
  const scr = $(`#s-${name}`), fly = A.ui.fly; A.ui.fly = null;
  if (reducedMotion()) { if (fly) fly.remove(); return; }
  scr.animate([{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: 460, delay: 60, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'backwards' });
  if (!fly) return;
  const ho = scr.querySelector('.head-orb'), r = fly.getBoundingClientRect();
  if (!ho || !r.width) { animate(fly, [{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' }).then(() => fly.remove()); return; }
  const t = ho.getBoundingClientRect(), sc = (t.width || 56) / r.width;
  const tx = t.left + t.width / 2 - (r.left + r.width / 2 * sc), ty = t.top + t.height / 2 - (r.top + r.height / 2 * sc);
  ho.style.visibility = 'hidden';
  animate(fly, [{ transform: 'none' }, { transform: `translate(${tx}px,${ty}px) scale(${sc})` }], { duration: 480, easing: 'cubic-bezier(.6,0,.2,1)', fill: 'forwards' })
    .then(() => { ho.style.visibility = ''; return animate(fly, [{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' }); })
    .then(() => fly.remove());
}

/** Wischen: alter Tab gleitet weg und verblasst, der neue kommt von der Seite. */
let laufend = null;
function schiebe(alt, neu, dir) {
  const W = innerWidth, e = 'cubic-bezier(.6,0,.2,1)';
  alt.classList.add('sw'); neu.classList.add('sw');
  const a = alt.animate([{ transform: 'none', opacity: 1 }, { transform: `translateX(${-dir * W * 0.3}px)`, opacity: 0 }], { duration: 440, easing: e, fill: 'forwards' });
  neu.animate([{ transform: `translateX(${dir * W * 0.3}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 480, easing: e, fill: 'backwards' });
  const fertig = () => {
    if (laufend !== fertig) return; laufend = null; clearTimeout(t);
    a.cancel(); alt.classList.remove('sw'); neu.classList.remove('sw');
    if (alt.id !== `s-${A.screen}`) alt.classList.remove('on');
  };
  const t = setTimeout(fertig, 520);
  laufend = fertig;
}

// ── Wischen links/rechts zwischen den Tabs ────────────────────────────────────────────────
// Touch-Events statt Pointer: Pointer brechen ab, sobald der Browser scrollt. Nicht auf Schiebern, Eingaben, beim Ziehen.
let wisch = null;
document.addEventListener('touchstart', ev => {
  const t = ev.touches[0];
  if (ORDER.indexOf(A.screen) < 0 || ev.touches.length > 1 || ev.target.closest('.slide, input, textarea, select, .stepper, [data-noswipe]')) { wisch = null; return; }
  wisch = { x: t.clientX, y: t.clientY, t: Date.now() };
}, { passive: true });
document.addEventListener('touchend', ev => {
  const s = wisch; wisch = null; const t = ev.changedTouches[0];
  if (!s || !t || ORDER.indexOf(A.screen) < 0 || document.querySelector('.dragging')) return;
  const dx = t.clientX - s.x, dy = t.clientY - s.y;
  if (Date.now() - s.t > 650 || Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 2) return;
  const dir = dx < 0 ? 1 : -1; // nach links wischen = Tab rechts daneben
  const to = ORDER[ORDER.indexOf(A.screen) + dir];
  if (!to) return;
  haptic(10); A.go(to, { anim: 'swipe', dir });
}, { passive: true });

// Ein Klick-Handler für die ganze App (data-act → A.actions)
document.addEventListener('click', ev => {
  const el = ev.target.closest('[data-act]');
  if (!el || !A.ready) return;
  const fn = A.actions[el.dataset.act];
  if (fn) { ev.preventDefault(); fn(el, ev); }
});
document.addEventListener('input', ev => {
  const el = ev.target.closest('[data-in]');
  if (!el || !A.ready) return;
  const fn = A.inputs[el.dataset.in];
  if (fn) fn(el, ev);
});
A.actions.nav = el => {
  const to = el.dataset.to;
  haptic(8);
  A.go(to, { anim: ORDER.includes(to) && ORDER.includes(A.screen) ? 'swipe' : 'fade' });
};
/** Kopf-Orb in jedem Tab: zurück ins Sternbild. */
A.actions.home = () => { haptic(8); A.go('start', { anim: 'home' }); };

// ── Start ───────────────────────────────────────────────────────────────────────────
async function refresh() {
  if (logicalDay() !== A.tag) { location.reload(); return; }
  if (!A.store.connected() || A.syncing) return;
  await A.store.flush();
  try { await A.store.load([...A.keys]); A.loadError = null; } catch (e) { A.loadError = e.message; }
  A.res = await loadContent(getCfg()); A.content = A.res.content;
  A.render();
}
A.refresh = refresh;

/** Gibt es einen lokalen Stand (Tagesdaten-Cache + gespeicherte Inhalte)? Dann startet die App sofort damit (B31). */
function hasLocal() {
  try {
    const c = JSON.parse(localStorage.getItem('v4_cache') || 'null');
    if (!c || !Object.keys(c).length) return false;
    for (let i = 0; i < localStorage.length; i++) if (localStorage.key(i).startsWith(CACHE_PREFIX)) return true;
  } catch { /* kaputt → wie erster Start */ }
  return false;
}
/** Sync in fester Reihenfolge. S1: Was noch wartet, geht zuerst raus – danach Inhalte + Tagesdaten parallel laden. */
async function sync(keys) {
  try { await A.store.flushLegacy(); } catch { /* bleibt liegen */ }
  await A.store.flush();
  const [res, err] = await Promise.all([
    loadContent(getCfg()),
    A.store.load(keys).then(() => null, e => { A.store.fromCache(keys); return e.message; }),
  ]);
  A.res = res; A.content = res.content; A.loadError = err;
}

async function boot() {
  A.store = createStore({ getCfg, onChange: () => A.renderSoon(), onStatus: () => renderNotes() });
  const keys = dayKeys(A.tag);
  // B31: Mit lokalem Stand sofort rendern, Sync danach im Hintergrund. Erster Start wartet auf die Daten (B7).
  const lokal = A.store.connected() && hasLocal();
  if (lokal) {
    A.res = resolveContent(null, { loadError: null }); A.content = A.res.content;
    A.store.fromCache(keys);
    A.syncing = true;
  } else if (A.store.connected()) await sync(keys);
  else { A.res = await loadContent(getCfg()); A.content = A.res.content; A.store.fromCache(keys); }
  keys.forEach(k => A.keys.add(k));
  if (!lokal) A.store.pruneCache(keys);
  initZeilen(A);
  for (const s of Object.values(SCREENS)) if (s.init) s.init(A);
  const start = (location.hash || '').slice(1);
  A.ready = true;
  await A.go(SCREENS[start] ? start : 'start');
  window.__app.ready = true;
  if (lokal) {
    sync(keys).catch(e => { A.loadError = e.message; })
      .finally(() => { A.syncing = false; A.store.pruneCache(keys); A.render(); });
  }

  addEventListener('online', () => A.store.flush());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(); else A.store.flush(); });
  setInterval(() => { if (A.store.pending()) A.store.flush(); }, 30_000);
  setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    if (logicalDay() !== A.tag) { location.reload(); return; } // Tageswechsel (B3)
    A.render();
  }, 60_000);
}

// App-Update (B31): Der neue Service Worker lädt seine Version komplett im Hintergrund. Aktiv wird sie erst,
// wenn die App im Hintergrund ist – dann lädt die Seite neu, und beim nächsten Öffnen läuft alles aus der neuen Version.
if ('serviceWorker' in navigator && !q.has('nosw')) {
  navigator.serviceWorker.register('sw.js').then(reg => {
    const hidden = () => document.visibilityState === 'hidden';
    const swap = () => { if (hidden() && reg && reg.waiting && navigator.serviceWorker.controller) reg.waiting.postMessage('aktivieren'); };
    document.addEventListener('visibilitychange', swap);
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      const neu = () => { if (hidden()) location.reload(); };
      if (hidden()) neu(); else document.addEventListener('visibilitychange', neu);
    });
  }).catch(() => {});
}
boot().catch(e => {
  console.error(e);
  document.body.insertAdjacentHTML('beforeend', `<p class="empty" style="position:fixed;top:80px">Start fehlgeschlagen: ${String(e.message).replace(/</g, '&lt;')}</p>`);
});
