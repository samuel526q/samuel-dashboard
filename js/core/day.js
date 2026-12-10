// Zeit und Tag (App). Logischer Tag: Europe/Berlin (Gerätezeit), 00:00–04:59 zählt zum Vortag.
// Gleiche Regel wie sync/lib/day.mjs. Alles rein (ohne DOM) → in Node testbar.

export const TAGESGRENZE = 5;
export const WT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
export const WT_LANG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];

const p2 = n => String(n).padStart(2, '0');
export const ymd = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;

export function logicalDay(now = Date.now(), grenze = TAGESGRENZE) {
  const d = new Date(now);
  if (d.getHours() < grenze) d.setDate(d.getDate() - 1);
  return ymd(d);
}
/** Mittag des Tages als Date (sicher gegen Zeitumstellung). */
export const noon = tag => { const [y, m, d] = tag.split('-').map(Number); return new Date(y, m - 1, d, 12); };
export function shift(tag, n) { const d = noon(tag); d.setDate(d.getDate() + n); return ymd(d); }
/** Montag der Woche (Mo–So) des Tages. */
export function mondayOf(tag) { const d = noon(tag); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return ymd(d); }
/** Tage von a bis b (inklusive), aufsteigend. */
export function range(a, b) { const out = []; for (let t = a; t <= b && out.length < 400; t = shift(t, 1)) out.push(t); return out; }
export const lastDays = (tag, n) => Array.from({ length: n }, (_, i) => shift(tag, -i)); // heute zuerst

export const hhmm = (d = new Date()) => `${p2(d.getHours())}:${p2(d.getMinutes())}`;
export function minOf(s) { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '')); return m ? (+m[1]) * 60 + (+m[2]) : null; }
export function fromMin(n) { n = ((Math.round(n) % 1440) + 1440) % 1440; return `${p2(Math.floor(n / 60))}:${p2(n % 60)}`; }
export const addMin = (s, n) => (minOf(s) == null ? null : fromMin(minOf(s) + n));

/** „Do 10.12.“ */
export function kurz(tag) { const d = noon(tag); return `${WT[d.getDay()]} ${p2(d.getDate())}.${p2(d.getMonth() + 1)}.`; }

export const PHASEN = ['morgen', 'tag', 'abend'];
export const PHASE_LABEL = { morgen: 'Morgen', tag: 'Tag', abend: 'Abend', nacht: 'Nacht' };
/**
 * Tagesabschnitt aus der Uhrzeit. phasen = cfg_settings.phasen ({ morgen, tag, abend } als HH:MM).
 * Vor dem Morgen (00:00–04:59) = „nacht“, gehört aber logisch noch zum Abend des Vortags.
 */
export function phaseOf(now = new Date(), phasen = { morgen: '05:00', tag: '11:00', abend: '20:00' }) {
  const m = now.getHours() * 60 + now.getMinutes();
  const a = minOf(phasen.morgen) ?? 300, t = minOf(phasen.tag) ?? 660, e = minOf(phasen.abend) ?? 1200;
  if (m < a) return 'nacht';
  if (m < t) return 'morgen';
  if (m < e) return 'tag';
  return 'abend';
}
/** Index für Vergleiche: nacht zählt wie abend (gleicher logischer Tag). */
export const phaseIdx = p => (p === 'nacht' ? 2 : Math.max(0, PHASEN.indexOf(p)));

/** Minuten bis zu einer Uhrzeit (über Mitternacht hinweg), negativ wenn vorbei (bis 6 h). */
export function minutesUntil(now, ziel) {
  const z = minOf(ziel); if (z == null) return null;
  let d = z - (now.getHours() * 60 + now.getMinutes());
  if (d < -360) d += 1440;
  return d;
}
export function dauerText(min) {
  if (min == null) return '';
  const a = Math.abs(min), h = Math.floor(a / 60), m = a % 60;
  return h ? `${h} Std${m ? ' ' + m : ''}` : `${m} Min`;
}
