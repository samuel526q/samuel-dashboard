// Test-Helfer für die App-Tests (Playwright). Keine Abhängigkeiten außer @playwright/test.
//
// Grundregeln:
// - Jede Seite bekommt die Fake-Supabase (tests/fake-supabase.mjs) VOR page.goto. Nie die echte Supabase.
// - Uhr: page.clock wird installiert und sofort pausiert. Date.now() steht still, App-Timer
//   (Debounce 600 ms, finishWorkout 1,6 s, Halten 320 ms …) laufen nur über page.clock.runFor/fastForward/pauseAt.
// - CDN (Chart.js, Google Fonts) wird lokal gestubbt → kein Internet nötig, deterministisch.
// - „Fertig geladen“ = Heute-Panel offen (letzter Schritt von init) + Netz ruhig (keine offenen Requests an die Fake-Supabase).
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { FakeSupabase, installFakeSupabase, playwrightHandler, FAKE_URL } from './fake-supabase.mjs';

export { FakeSupabase, FAKE_URL };

// ── Fixtures (synthetisch; Pläne = Code-Defaults DEFAULT_PLAN / REHA_LIB) ──────────────
const fx = name => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));
export const WO_PLAN = fx('wo_plan.json');
export const REHA_PLAN = fx('reha_plan.json');
/** App-Inhalte (cfg_*), synthetisch und zusammen gültig. Mit Verwaltungsfeldern wie vom Sync-Dienst geschrieben. */
export const CONTENT_NAMES = ['settings', 'supplements', 'exercises', 'workouts', 'plan', 'routines', 'reha'];
export const CONTENT = Object.fromEntries(CONTENT_NAMES.map(n => [n,
  { _rev: 1, _updated_by: 'claude', _updated_at: '2026-12-09T08:00:00.000Z', _schema: 1, ...fx(`content/${n}.json`) }]));
/** cfg_*-Rows für baseRows: { cfg_settings: …, … } */
export const cfgRows = (c = CONTENT) => Object.fromEntries(Object.entries(c).map(([n, v]) => [`cfg_${n}`, v]));
export const clone = v => structuredClone(v);

export const DAY = '2026-12-09'; // Mittwoch
const FIXED_TS = '2026-12-01T08:00:00.000Z';

/** Zeitpunkt in Europe/Berlin. Alle Testtage liegen im Dezember → MEZ (+01:00). */
export function at(day, hhmm = '10:00') { return new Date(`${day}T${hhmm}:00+01:00`); }
/** Kalendertag ± n Tage (JJJJ-MM-TT). */
export function shiftDay(day, n) { const d = new Date(`${day}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

export function rehaTracks({ level = 1, since = '2026-11-01', sessions = 0, gates = { physio: false, arzt: false } } = {}) {
  const tracks = {};
  for (const t of REHA_PLAN.tracks) tracks[t.id] = { level, sessions, since, demotedAt: null, unlockedBy: null };
  return { _v: 1, tracks, gates: { ...gates }, lastPromotion: null, history: [] };
}
export function rehaDay({ log = {}, items = {}, counters = {}, difficulty = {}, logged = true, flags = {} } = {}) {
  return { items, counters, difficulty, ext_rounds: 0, log, flags, logged, ts: logged ? FIXED_TS : null };
}
/** Workout-Session wie initWorkoutSession sie anlegt; sets = { <Übungsindex>: [Satz, …] }. */
export function woSession(split = 'Lower', sets = {}, extra = {}) {
  return {
    split,
    exercises: WO_PLAN[split].map((ex, i) => ({ planId: ex.id, name: ex.name, targetKg: ex.kg, targetSets: ex.sets, targetReps: ex.reps, bw: !!ex.bw, setCount: ex.sets, sets: sets[i] || [], note: '', sessionMod: null })),
    sessionNote: '',
    ...extra,
  };
}
export const SPRINT = { title: 'Test-Sprint', ms: [
  { id: 'm1', d: '2026-12-06', t: 'Meilenstein A' },
  { id: 'm2', d: '2026-12-20', t: 'Meilenstein B' },
  { id: 'm3', d: '2026-12-31', t: 'Review' }], done: { m1: true } };

/**
 * Vollständiger, gültiger Grundstand: Die App findet alles vor und muss nichts seeden.
 * extra: { key: value } ergänzt/überschreibt; value === undefined entfernt den Key.
 */
export function baseRows(extra = {}) {
  const state = {
    wo_plan: clone(WO_PLAN), wo_current: 'Lower', wo_last: 'Upper', wo_records: {},
    reha_plan: clone(REHA_PLAN), reha_tracks: rehaTracks(), reha_xp: { xp: 0, streak: 0, lastDay: null, badges: [], days: {} },
    sprint: clone(SPRINT), wake_time: '09:00', consistency: {}, all_todos: [],
    ...cfgRows(), // I2: Inhalte liegen vor (Stand nach dem ersten Push des Sync-Dienstes)
  };
  for (const [k, v] of Object.entries(extra)) { if (v === undefined) delete state[k]; else state[k] = clone(v); }
  return Object.entries(state).map(([key, value]) => ({ key, value, updated_at: FIXED_TS }));
}
export function makeFake({ rows, tables } = {}) {
  return new FakeSupabase({ rows: baseRows(rows || {}), tables });
}

// ── Belegtests ───────────────────────────────────────────────────────────────────────
/**
 * Markiert ab dieser Stelle: Bug offen → der Test MUSS scheitern (test.fail). Vorher geprüfte Voraussetzungen
 * scheitern dagegen normal (rot). Nach dem Fix meldet Playwright „expected to fail, but passed“ → Aufruf löschen.
 * Diagnose: BUGS_SHOW=1 npx playwright test bugs → test.fail wird ausgelassen, man sieht, WORAN jeder Belegtest scheitert.
 */
export function bugOpen(id) {
  if (process.env.BUGS_SHOW) return;
  test.fail(true, `${id} offen – siehe tests/REGRESSIONS.md. Nach dem Fix diesen bugOpen-Aufruf löschen.`);
}

// ── Netz + Fehler beobachten ─────────────────────────────────────────────────────────
// In-Page-Zähler (Init-Script, reine Test-Instrumentierung): zählt fetch-Aufrufe an die Fake-Supabase
// synchron beim Aufruf. Playwrights 'request'-Events kommen unter Last verspätet in Node an → dafür unbrauchbar.
const NET_PROBE = base => {
  if (window.__sb) return;
  const orig = window.fetch.bind(window);
  const st = window.__sb = { open: 0, seq: 0 };
  const settle = () => { st.open--; st.seq++; };
  window.fetch = function (input, init) {
    const url = typeof input === 'string' ? input : (input && input.url) || '';
    if (!String(url).startsWith(base)) return orig(input, init);
    st.open++; st.seq++;
    const p = orig(input, init);
    p.then(settle, settle);
    return p;
  };
};
export async function installNetProbe(target) { await target.addInitScript(NET_PROBE, FAKE_URL); }

// CSS-Animationen/Transitions aus: Die App hat endlose Animationen (Nebel, „atmender“ Orb/Zurück-Knopf).
// Ohne GPU kosten die in 4 parallelen Browsern viel CPU, und animierte Knöpfe werden für Playwright nie „stable“.
// Keine App-Logik hängt an transitionend/animationend (geprüft) → reine Test-Instrumentierung.
const NO_ANIM = () => {
  const add = () => {
    if (document.getElementById('__test-no-anim')) return;
    const s = document.createElement('style');
    s.id = '__test-no-anim';
    s.textContent = '*,*::before,*::after{animation:none!important;transition:none!important}';
    (document.head || document.documentElement).appendChild(s);
  };
  if (document.documentElement) add(); else document.addEventListener('readystatechange', add, { once: true });
};
export async function disableAnimations(target) { await target.addInitScript(NO_ANIM); }

/**
 * Wartet, bis kein Supabase-fetch offen ist und sich `ms` lang nichts mehr getan hat.
 * Ketten in der App laufen über Promises (nicht über Timer) → das Fenster überbrückt die Lücken dazwischen.
 */
export async function waitQuiet(page, ms = 200) {
  let lastSeq = -1, since = Date.now();
  await expect.poll(async () => {
    let s;
    try { s = await page.evaluate(() => (window.__sb ? { open: window.__sb.open, seq: window.__sb.seq } : { open: 0, seq: 0 })); }
    catch { lastSeq = -1; since = Date.now(); return false; } // Seite navigiert gerade
    if (s.open > 0 || s.seq !== lastSeq) { lastSeq = s.seq; since = Date.now(); return false; }
    return Date.now() - since >= ms;
  }, { intervals: [40], timeout: 15_000, message: 'Netz zur Fake-Supabase wird nicht ruhig' }).toBe(true);
}

/** Protokolliert Requests an die Fake-Supabase aus Sicht des Browsers (auch abgebrochene, die die Fake nie sieht). */
export function trackNetwork(target) {
  const st = { reqs: [], failed: [] };
  const mine = r => r.url().startsWith(FAKE_URL);
  target.on('request', r => { if (mine(r)) st.reqs.push({ method: r.method(), url: decodeURIComponent(r.url()), body: r.postData() }); });
  target.on('requestfailed', r => { if (mine(r)) st.failed.push({ method: r.method(), url: decodeURIComponent(r.url()) }); });
  return st;
}
/** pageerror + Konsolenfehler. openTab() verschluckt Render-Fehler und loggt nur „panel render“ → das zählt hier mit. */
export function trackErrors(page) {
  const errors = [];
  page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`console: ${m.text()}`); });
  return errors;
}

// ── CDN-Stubs ────────────────────────────────────────────────────────────────────────
const CHART_STUB = 'window.__charts=[];window.Chart=class{constructor(el,cfg){this.cfg=cfg;window.__charts.push(cfg);}destroy(){}};';
export async function stubCdn(target) {
  await target.route('https://cdnjs.cloudflare.com/**', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: CHART_STUB }));
  await target.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, r => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
}

// ── App starten ──────────────────────────────────────────────────────────────────────
/**
 * Startet die App mit Fake-Supabase und pausierter Uhr.
 * @param opts.fake      eigene FakeSupabase (sonst makeFake({ rows }))
 * @param opts.rows      Zusatz-/Override-Keys für baseRows
 * @param opts.tables    weitere Tabellen (health_data, heart_rate_timeline)
 * @param opts.now       Startzeit (Date); sonst at(day, time)
 * @param opts.connect   false = keine Zugangsdaten in localStorage (Route bleibt aktiv)
 * @param opts.local     { key: string } einmalig in localStorage vor dem ersten Laden
 * @param opts.ready     false = nicht auf das Ende von init warten
 * @param opts.hold      true = alle Supabase-Antworten zurückhalten, bis app.release() aufgerufen wird
 * @param opts.context   Routen/Init-Scripts auf den BrowserContext statt auf die Seite legen
 *                       (nötig mit Service Worker: page.route sieht SW-Requests nicht)
 */
export async function openApp(page, { fake, rows, tables, day = DAY, time = '10:00', now, connect = true, local, ready = true, hold = false, context } = {}) {
  fake = fake || makeFake({ rows, tables });
  now = now || at(day, time);
  const target = context || page;
  await stubCdn(target);
  if (connect) await installFakeSupabase(target, fake);
  else await target.route(`${FAKE_URL}/rest/v1/**`, playwrightHandler(fake));
  let release = () => {};
  if (hold) { // später registrierte Route greift zuerst → hält an, dann weiter an die Fake (fallback)
    const gate = new Promise(r => { release = r; });
    await target.route(`${FAKE_URL}/rest/v1/**`, async route => { await gate; await route.fallback(); });
  }
  if (local) {
    await target.addInitScript(entries => {
      if (sessionStorage.getItem('__seeded')) return;
      for (const [k, v] of Object.entries(entries)) localStorage.setItem(k, v);
      sessionStorage.setItem('__seeded', '1');
    }, local);
  }
  await installNetProbe(target);
  await disableAnimations(target);
  const net = trackNetwork(target);
  const errors = trackErrors(page);
  // install etwas früher, sonst ist „now“ beim pauseAt schon Vergangenheit (Uhr läuft zwischen den Aufrufen weiter)
  await page.clock.install({ time: new Date(now.getTime() - 10_000) });
  await page.clock.pauseAt(now);
  await page.goto('./');
  const app = new App(page, fake, net, errors);
  app.release = release;
  if (ready) await app.ready();
  return app;
}

export class App {
  constructor(page, fake, net, errors) { Object.assign(this, { page, fake, net, errors }); }
  /**
   * Ende von init abwarten: Daten geladen (DATA_READY), ein Panel offen, kein Tageswechsel-Reload ausstehend
   * (TODAY === logicalDay()), dann Netz ruhig. Fehler beim Auswerten (Seite lädt gerade neu) zählen als „noch nicht“.
   */
  async ready() {
    await expect.poll(() => this.page.evaluate(() =>
      DATA_READY === true && TODAY === logicalDay() && !!document.querySelector('.jw-panel.open')
    ).catch(() => false), { timeout: 15_000, message: 'App wird nicht fertig (DATA_READY/Tag/Panel)' }).toBe(true);
    await waitQuiet(this.page);
  }
  quiet(ms) { return waitQuiet(this.page, ms); }
  /** GET-Requests, die bei der Fake-Supabase angekommen sind (Query dekodiert), gefiltert per RegExp. */
  gets(re = /./) { return this.fake.requests.filter(r => r.method === 'GET' && re.test(decodeURIComponent(r.query))); }
  async tab(name) { await openTab(this.page, name); await this.quiet(); }
  /** Neu laden. clearLocal: localStorage leeren (außer Zugangsdaten) → beweist, dass der Stand aus Supabase kommt. */
  async reload({ clearLocal = false } = {}) {
    if (clearLocal) await this.page.evaluate(() => {
      const u = localStorage.getItem('sb_url'), k = localStorage.getItem('sb_key');
      localStorage.clear(); if (u) localStorage.setItem('sb_url', u); if (k) localStorage.setItem('sb_key', k);
    });
    // Die App lädt sich beim Tageswechsel selbst neu (B3). Kommt das dem Test-Reload zuvor, bricht dieser ab – ok.
    await this.page.reload().catch(e => { if (!/ERR_ABORTED|detached|destroyed/i.test(e.message)) throw e; });
    await this.ready();
  }
  ls(key) { return this.page.evaluate(k => { const v = localStorage.getItem(k); return v == null ? null : JSON.parse(v); }, key); }
  /** Alle geschriebenen Werte eines Keys in Reihenfolge (aus den POST-Bodies der Fake-Supabase). */
  writesOf(key) {
    return this.fake.writes().filter(w => w.method === 'POST').flatMap(w => [].concat(w.body || [])).filter(r => r && r.key === key).map(r => r.value);
  }
}

/** Tab öffnen über die vorhandene globale Funktion openTab (wie Tipp auf ein Radial-Orb). */
export async function openTab(page, name) {
  await page.evaluate(n => openTab(n), name);
  await expect(page.locator(`#tab-${name}`)).toHaveClass(/(^|\s)open(\s|$)/);
}

// ── UI-Bausteine ─────────────────────────────────────────────────────────────────────
export const heuteRow = (page, text) => page.locator('#pb-heute .chk', { hasText: text });

/**
 * Satz über das Satz-Sheet loggen (Workout-Tab muss offen sein).
 * plus = Anzahl Tipps auf „+“ beim Gewicht (je +2,5 kg), reps/rir = Chip-Beschriftung.
 */
export async function logSet(page, { ex = 0, set = 0, plus = 0, reps, rir } = {}) {
  await page.locator('#pb-workout .ex-card').nth(ex).locator('.set-tile:not(.add)').nth(set).click();
  const modal = page.locator('#set-modal');
  await expect(modal).toHaveClass(/open/);
  const wButtons = modal.locator('.sm-block').first().locator('.sm-pm button');
  for (let i = 0; i < plus; i++) await wButtons.last().click();
  if (reps != null) await page.locator('#sm-rchips .chip').getByText(String(reps), { exact: true }).click();
  if (rir != null) await page.locator('#sm-rirchips .chip').getByText(String(rir), { exact: true }).click();
  await modal.getByRole('button', { name: 'Speichern' }).click();
  await expect(modal).not.toHaveClass(/open/);
}
export const countSets = session => (session?.exercises || []).reduce((n, e) => n + (e.sets || []).filter(s => s != null).length, 0);
