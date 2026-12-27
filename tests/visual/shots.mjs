// Screenshots für das Visual Review (iPhone 390×844, simulierte Dynamic Island + Home-Leiste, normal + Graustufen).
// Nie echte Supabase: Fake-Supabase im Browser. Inhalte: synthetische Fixtures oder (--inhalte <ordner>) echte
// App-Inhalte vom Laptop – die Bilder landen dann nur lokal (--out), nie im Repo.
//
//   node tests/visual/shots.mjs --out <ordner> [--inhalte ../app-inhalte] [--nur start,heute]
import { chromium } from '@playwright/test';
import { spawn } from 'node:child_process';
import { readFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { FakeSupabase, installFakeSupabase } from '../fake-supabase.mjs';
import { baseRows, CONTENT_NAMES } from '../helpers.mjs';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const OUT = resolve(arg('out', 'test-results/shots'));
const INHALTE = arg('inhalte', null);
const NUR = (arg('nur', '') || '').split(',').filter(Boolean);
const SEITEN = process.argv.includes('--seiten'); // zusätzlich die ganze Seite in Bildschirm-Schritten
const NURNORMAL = process.argv.includes('--ohne-grau');
const PORT = 8794;
const BASE = `http://127.0.0.1:${PORT}/samuel-dashboard/`;
const DAY = '2026-12-10'; // Donnerstag
const TAG = arg('tag', DAY); // --tag JJJJ-MM-TT: Tag für den Kanäle-Tab mit echten Inhalten
const at = (hhmm, day = DAY) => new Date(`${day}T${hhmm}:00+01:00`);
mkdirSync(OUT, { recursive: true });

function content() {
  if (!INHALTE) return {};
  const out = {};
  for (const n of CONTENT_NAMES) {
    const f = join(INHALTE, `${n}.json`);
    if (existsSync(f)) out[`cfg_${n}`] = JSON.parse(readFileSync(f, 'utf8'));
  }
  return out;
}
const iso = hhmm => at(hhmm).toISOString();
const log = (...ids) => ({ _rev: 1, items: Object.fromEntries(ids.map(([id, t]) => [id, { done: true, t: iso(t) }])) });
const MORGEN_FERTIG = [['aufstehen', '06:02'], ['wasser_salz', '06:05'], ['licht', '06:20'], ['stretching', '06:30'], ['meditation', '06:45']];

const warmDone = async p => { const k = p.locator('#ln-workout .zr[data-z="wu"] > [data-act="wo-warm-all"]'); if (await k.count()) { await k.click(); await p.waitForTimeout(700); } };

const HEALTH = arg('health', null) ? JSON.parse(readFileSync(arg('health'), 'utf8')) : { // --health <json>: echte Werte (nur lokal)
  health_data: [{ date: DAY, hrv_ms: 58, rhr_bpm: 56, sleep_minutes: 442, sleep_deep_minutes: 64, sleep_rem_minutes: 96, sleep_light_minutes: 282, steps: 6420 }],
  heart_rate_timeline: [[0, 54], [1, 52], [2, 51], [3, 50], [4, 52], [5, 55], [6, 61], [7, 72], [8, 78], [9, 70], [10, 74]].map(([hour, avg_bpm]) => ({ date: DAY, hour, avg_bpm })),
};
const tagMinus = n => { const d = new Date(`${DAY}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
const REHA = {
  reha_xp: { _rev: 1, xp: 2640, streak: 5, lastDay: tagMinus(1), badges: ['streak3', 'perfectday', 'quadpop'], days: {} },
  ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`reha_${tagMinus(i + 1)}`, { _rev: 1, items: {}, counters: {}, difficulty: {}, flags: {}, logged: i % 4 !== 3,
    log: i % 4 === 3 ? {} : { quad_pop: ['ja', 'schwach', 'ja', 'nein'][i % 4], ext_trend: ['besser', 'gleich', 'gleich', 'schlechter'][i % 4], pain: [1, 2, 3, 2][i % 4] } }])),
};

const TRACKS2 = { _rev: 3, _v: 1, gates: { physio: false, arzt: false }, lastPromotion: tagMinus(9),
  tracks: Object.fromEntries(['extension', 'quad', 'feet', 'flexion', 'hip', 'gait'].map((id, i) => [id, { level: i < 2 ? 2 : 1, sessions: 3, since: tagMinus(20), demotedAt: null, unlockedBy: null }])),
  history: [{ date: tagMinus(9), track: 'extension', from: 1, to: 2, reason: 'Einheiten erreicht' }, { date: tagMinus(4), track: 'quad', from: 1, to: 2, reason: 'Einheiten erreicht' }] };

const SZENEN = [
  { name: '01-start-morgen', time: '06:10', rows: { [`log_${DAY}`]: log(['aufstehen', '06:02']) } },
  { name: '01b-start-sternbild', time: '06:10', rows: { [`log_${DAY}`]: log(['aufstehen', '06:02']) }, act: async p => { await p.locator('#orb').click(); await p.waitForTimeout(1600); } },
  { name: '02-heute-morgen', time: '06:40', hash: 'heute', rows: { [`log_${DAY}`]: log(['aufstehen', '06:02'], ['wasser_salz', '06:05']) } },
  { name: '03-heute-nach-haken', time: '06:40', hash: 'heute', rows: { [`log_${DAY}`]: log(['aufstehen', '06:02'], ['wasser_salz', '06:05']) },
    act: async p => { await p.locator('#ln-heute .is-active .knot').click(); await p.waitForTimeout(500); } },
  { name: '04-heute-einnahme-teilweise', time: '06:40', hash: 'heute', rows: { [`log_${DAY}`]: log(['aufstehen', '06:02'], ['wasser_salz', '06:05']) },
    act: async p => { await p.locator('#ln-heute .nd[data-id="einnahme_morgen"] .zr-k').first().click(); await p.waitForTimeout(300); } },
  { name: '05-heute-als-naechstes', time: '07:10', hash: 'heute', rows: { [`log_${DAY}`]: { ...log(...MORGEN_FERTIG), items: { ...log(...MORGEN_FERTIG).items, einnahme_morgen: { done: true, t: iso('06:07'), dosen: {} } } } } },
  { name: '06-heute-abend', time: '21:15', hash: 'heute', scroll: true, rows: { [`log_${DAY}`]: { ...log(...MORGEN_FERTIG), items: { ...log(...MORGEN_FERTIG).items, einnahme_morgen: { done: true, t: iso('06:07') }, med_mittag: { done: true, t: iso('12:30') } } } } },
  { name: '07-heute-knie-offen', time: '21:40', hash: 'heute', scroll: true, rows: { [`log_${DAY}`]: { ...log(...MORGEN_FERTIG), mood: { stimmung: 7, energie: 5, t: iso('21:20') }, items: { ...log(...MORGEN_FERTIG).items, einnahme_morgen: { done: true, t: iso('06:07') }, med_mittag: { done: true, t: iso('12:30') } } } } },
  { name: '08-todos', time: '10:00', hash: 'todos' },
  { name: '08b-kanaele', time: '10:00', hash: 'kanaele' },
  { name: '08c-kanaele-offen', time: '10:00', hash: 'kanaele', act: async p => { const d = p.locator('.kn-zelle .kn-m.dran'); await (await d.count() ? d.first() : p.locator('.kn-zelle .kn-m').last()).click(); await p.waitForTimeout(300); } },
  { name: '08d-kanaele-liste', time: '10:00', hash: 'kanaele', act: async p => { await p.locator('.kn-wer').first().click(); await p.waitForTimeout(300); } },
  { name: '08e-kanaele-vorrat', time: '10:00', hash: 'kanaele', act: async p => { await p.locator('[data-act="kn-tab"][data-id="vorrat"]').click(); await p.waitForTimeout(300); } },
  { name: '09-start-schlechter-tag', time: '10:00', rows: { [`log_${DAY}`]: { _rev: 1, items: {}, schlechterTag: true } } },
  { name: '10-einstellungen', time: '10:00', hash: 'settings' },
  { name: '11-start-alles-durch', time: '22:30', rows: { [`log_${DAY}`]: { ...log(...MORGEN_FERTIG), mood: { stimmung: 7, energie: 6, t: iso('21:20') }, journal: 'Guter Tag.', items: { ...log(...MORGEN_FERTIG).items, einnahme_morgen: { done: true, t: iso('06:07') }, med_mittag: { done: true, t: iso('12:30') } } }, [`reha_${DAY}`]: { logged: true, log: {}, items: {} }, [`top3_2026-12-11`]: [{ t: 'Video schneiden', done: false }], [`wkt_${DAY}`]: { _rev: 1, workout: 'x', fertig: true } } },
  { name: '12-workout-warmup', time: '10:00', hash: 'workout' },
  { name: '13-workout-uebung', time: '10:00', hash: 'workout', act: async p => { await warmDone(p); } },
  { name: '14-workout-saetze', time: '10:00', hash: 'workout', act: async p => {
    await warmDone(p); const a = p.locator('#ln-workout .zr.ex.now');
    await a.locator('.main-act').click(); await p.waitForTimeout(150);
    await a.locator('[data-act="wo-rir"][data-r="2"]').click(); await p.waitForTimeout(150);
    await a.locator('[data-act="wo-val"][data-f="kg"][data-d="1"]').click(); await a.locator('.main-act').click(); await p.waitForTimeout(300);
    await p.evaluate(() => { const x = document.querySelector('#ln-workout .zr.ex.now'); if (x) x.scrollIntoView({ block: 'start' }); }); await p.waitForTimeout(200); } },
  { name: '15-workout-tauschen', time: '10:00', hash: 'workout', act: async p => {
    await warmDone(p); await p.locator('#ln-workout .zr.ex.now [data-act="wo-mehr"]').click(); await p.waitForTimeout(150); await p.locator('#ln-workout .zr.ex.open [data-act="wo-swap-open"]').first().click(); await p.waitForTimeout(300);
    await p.evaluate(() => { const x = document.querySelector('#ln-workout .zr.ex.open'); if (x) x.scrollIntoView({ block: 'start' }); }); await p.waitForTimeout(200); } },
  { name: '16-workout-fertig', time: '11:30', hash: 'workout', act: async p => {
    await warmDone(p); await p.locator('#ln-workout .zr.ex.now .main-act').click(); await p.waitForTimeout(150);
    await p.locator('#ln-workout .zr.fin [data-act="wo-finish"]').first().click(); await p.locator('[data-act="wo-finish-ja"]').click(); await p.waitForTimeout(400);
    await p.evaluate(() => { const x = document.querySelector('#sc-workout'); x.scrollTop = x.scrollHeight; }); await p.waitForTimeout(300); } },
  { name: '17-koerper', time: '10:00', hash: 'koerper', tables: HEALTH, rows: REHA },
  { name: '18-koerper-reha', time: '10:00', hash: 'koerper', tables: HEALTH, rows: REHA, act: async p => {
    await p.locator('#ln-koerper [data-act="sek"][data-id="reha"]').click(); await p.waitForTimeout(250); await p.locator('#ln-koerper [data-act="rh-open"]').nth(2).click(); await p.waitForTimeout(250);
    await p.evaluate(() => { const m = document.querySelector('#ln-koerper .sek[data-sek="reha"]'); if (m) m.scrollIntoView({ block: 'start' }); }); await p.waitForTimeout(250); } },
  { name: '19-koerper-trends', time: '10:00', hash: 'koerper', tables: HEALTH, rows: REHA, act: async p => {
    await p.locator('#ln-koerper [data-act="sek"][data-id="reha"]').click(); await p.waitForTimeout(250);
    await p.evaluate(() => { const m = document.querySelector('#ln-koerper .trends'); if (m) m.scrollIntoView({ block: 'center' }); }); await p.waitForTimeout(250); } },
  { name: '20-koerper-warmups', time: '10:00', hash: 'koerper', tables: HEALTH, rows: REHA, act: async p => {
    await p.locator('#ln-koerper [data-act="sek"][data-id="rest"]').click(); await p.waitForTimeout(250);
    await p.locator('#ln-koerper [data-act="wu-open"]').first().click(); await p.waitForTimeout(250);
    await p.locator('#ln-koerper [data-act="wu-step"]').first().click(); await p.waitForTimeout(200);
    await p.evaluate(() => { const m = document.querySelector('#ln-koerper .sek[data-sek="rest"]'); if (m) m.scrollIntoView({ block: 'start' }); }); await p.waitForTimeout(250); } },
  { name: '21-einstellungen-reha', time: '10:00', hash: 'settings', rows: { ...REHA, reha_tracks: TRACKS2 }, act: async p => {
    await p.locator('#ln-settings [data-act="sek"][data-id="reha"]').click(); await p.waitForTimeout(200);
    await p.locator('#ln-settings .zr-k[data-act="rh-gate"][data-g="physio"]').click(); await p.waitForTimeout(200);
    await p.evaluate(() => { const m = [...document.querySelectorAll('#ln-settings .mark')].find(e => /Reha/i.test(e.textContent)); if (m) m.scrollIntoView({ block: 'start' }); }); await p.waitForTimeout(250); } },
];

const server = spawn(process.execPath, ['tests/serve.mjs', String(PORT)], { stdio: 'ignore' });
await new Promise(r => setTimeout(r, 600));
const browser = await chromium.launch({ channel: 'msedge' });
const fehler = [];
try {
  const extra = content();
  for (const s of SZENEN) {
    if (NUR.length && !NUR.some(n => s.name.includes(n))) continue;
    for (const gray of NURNORMAL ? [false] : [false, true]) {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'de-DE', timezoneId: 'Europe/Berlin', serviceWorkers: 'block' });
      const page = await ctx.newPage();
      page.on('pageerror', e => fehler.push(`${s.name}: ${e.message}`));
      page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) fehler.push(`${s.name}: ${m.text()}`); });
      // Schrift echt laden (Space Grotesk von Google Fonts), damit Umbrüche wie am Handy sind
      const rows = { ...extra, ...(s.rows || {}) };
      const fake = new FakeSupabase({ rows: baseRows(rows), tables: s.tables || {} });
      await installFakeSupabase(page, fake);
      await page.clock.install({ time: at(s.time, s.hash === 'kanaele' ? TAG : DAY) });
      await page.goto(`${BASE}?sa=59,34${gray ? '&gray=1' : ''}${s.hash ? `#${s.hash}` : ''}`);
      await page.waitForFunction(() => window.__app && window.__app.ready, null, { timeout: 15000 });
      await page.waitForTimeout(900);
      if (s.act) await s.act(page);
      if (s.hash === 'koerper') await page.waitForTimeout(2200); // Siegel fertig gezeichnet
      if (s.scroll) { await page.evaluate(() => { const a = document.querySelector('#ln-heute .is-active'); if (a) a.scrollIntoView({ block: 'center' }); }); await page.waitForTimeout(300); }
      await page.screenshot({ path: join(OUT, `${s.name}${gray ? '-grau' : ''}.png`) });
      if (SEITEN && !gray) {
        for (let i = 1; i < 8; i++) {
          const weiter = await page.evaluate(i => { const sc = [...document.querySelectorAll('.scroll')].find(e => e.offsetParent); if (!sc) return false; const vor = sc.scrollTop; sc.scrollTop = i * 640; return sc.scrollTop > vor; }, i);
          if (!weiter) break;
          await page.waitForTimeout(450);
          await page.screenshot({ path: join(OUT, `${s.name}-s${i}.png`) });
        }
      }
      await ctx.close();
    }
  }
} finally {
  await browser.close();
  server.kill();
}
console.log(`Screenshots in ${OUT}`);
if (fehler.length) { console.log('FEHLER:'); fehler.forEach(f => console.log('  ' + f)); process.exitCode = 1; }
