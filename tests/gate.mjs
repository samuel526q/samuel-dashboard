// Gate vor jedem Push: SW-Versionscheck, dann komplette Suite 3× hintereinander grün (Flake-Check).
// Aufruf: npm run gate
import { spawnSync, execSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';

// ── B31: Service-Worker-Version ────────────────────────────────────────────────────────
// sw.js liefert App-Dateien cache-first. Ändert sich js/, css/ oder index.html ohne neues CACHE,
// bekommt das Handy die Änderung nie. Vergleich mit dem gepushten Stand (Upstream), sonst mit HEAD.
const git = cmd => execSync(`git ${cmd}`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const cacheOf = src => (src.match(/const CACHE = '([^']+)'/) || [])[1];
function swCheck() {
  let base;
  try { base = git('rev-parse --verify @{u}'); } catch { base = 'HEAD'; }
  const changed = [...git(`diff --name-only ${base} -- js css index.html`).split('\n'),
    ...git('ls-files --others --exclude-standard -- js css').split('\n')].filter(Boolean);
  const sw = readFileSync('sw.js', 'utf8');
  const fehler = [];
  if (changed.length) {
    let alt = null;
    try { alt = cacheOf(git(`show ${base}:sw.js`)); } catch { /* sw.js neu */ }
    if (alt && alt === cacheOf(sw)) fehler.push(`App-Dateien geändert (${changed.join(', ')}), aber CACHE in sw.js ist noch '${alt}' → hochzählen.`);
  }
  const walk = d => readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(`${d}/${e.name}`) : e.name.endsWith('.js') ? [`${d}/${e.name}`] : []);
  for (const f of walk('js')) if (!sw.includes(`'${f}'`)) fehler.push(`${f} fehlt in sw.js ASSETS.`);
  return fehler;
}
const swFehler = swCheck();
if (swFehler.length) { console.error('✗ Gate rot (Service Worker):\n  ' + swFehler.join('\n  ')); process.exit(1); }
console.log('✓ SW-Version passt zu den App-Dateien.');
if (process.argv.includes('--nur-sw')) process.exit(0);

const RUNS = +(process.env.GATE_RUNS || 3);
for (let i = 1; i <= RUNS; i++) {
  console.log(`\n══ Gate-Lauf ${i}/${RUNS} ══`);
  const r = spawnSync('npm', ['test'], { stdio: 'inherit', shell: true });
  if (r.status !== 0) { console.error(`\n✗ Gate rot in Lauf ${i}. Nicht pushen.`); process.exit(1); }
}
console.log(`\n✓ Gate grün: ${RUNS}× hintereinander.`);
