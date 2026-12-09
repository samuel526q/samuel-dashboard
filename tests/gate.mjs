// Gate vor jedem Push: komplette Suite 3× hintereinander grün (Flake-Check).
// Aufruf: npm run gate
import { spawnSync } from 'node:child_process';

const RUNS = +(process.env.GATE_RUNS || 3);
for (let i = 1; i <= RUNS; i++) {
  console.log(`\n══ Gate-Lauf ${i}/${RUNS} ══`);
  const r = spawnSync('npm', ['test'], { stdio: 'inherit', shell: true });
  if (r.status !== 0) { console.error(`\n✗ Gate rot in Lauf ${i}. Nicht pushen.`); process.exit(1); }
}
console.log(`\n✓ Gate grün: ${RUNS}× hintereinander.`);
