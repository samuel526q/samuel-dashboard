// Drei-Wege-Zusammenführung für App-Daten (Fix B8: Last-Writer-Wins).
// base = Stand, auf dem die lokale Änderung aufbaut · local = lokale Änderung · remote = aktueller Server-Stand.
// Regel: Was nur eine Seite geändert hat, gewinnt. Ändern beide dasselbe Feld unterschiedlich, gewinnt lokal
// (die Hand am Handy ist die frischere Absicht). Objekte werden feldweise, gleich lange Listen elementweise zusammengeführt.
// `_rev` (oberste Ebene) wird nie zusammengeführt – die Version vergibt der Speicher.

export const isPlain = v => v !== null && typeof v === 'object' && !Array.isArray(v);

export function deepEqual(a, b) {
  if (a === b) return true;
  if (a == null || b == null) return a == b && a === b;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => deepEqual(x, b[i]));
  if (isPlain(a)) {
    if (!isPlain(b)) return false;
    const ka = Object.keys(a).filter(k => a[k] !== undefined), kb = Object.keys(b).filter(k => b[k] !== undefined);
    return ka.length === kb.length && ka.every(k => deepEqual(a[k], b[k]));
  }
  return false;
}
const ohneRev = v => { if (!isPlain(v) || !('_rev' in v)) return v; const { _rev, ...r } = v; return r; };
export const sameValue = (a, b) => deepEqual(ohneRev(a), ohneRev(b));
export const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

export function merge3(base, local, remote, top = true) {
  const eq = top ? sameValue : deepEqual;
  if (eq(local, base)) return clone(remote);
  if (eq(remote, base) || eq(remote, local)) return clone(local);
  if (isPlain(local) && isPlain(remote)) {
    const b = isPlain(base) ? base : {};
    const out = {};
    for (const k of new Set([...Object.keys(local), ...Object.keys(remote)])) {
      if (top && k === '_rev') continue;
      const m = merge3(b[k], local[k], remote[k], false);
      if (m !== undefined) out[k] = m;
    }
    return out;
  }
  if (Array.isArray(local) && Array.isArray(remote) && local.length === remote.length && (!Array.isArray(base) || base.length === local.length)) {
    return local.map((x, i) => merge3(Array.isArray(base) ? base[i] : undefined, x, remote[i], false));
  }
  return clone(local);
}
