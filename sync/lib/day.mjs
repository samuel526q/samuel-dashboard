// Logischer Tag und Zeitformate. Immer Europe/Berlin, egal welche Zeitzone der Rechner hat.
// Regel wie TODAY in der App: 00:00–04:59 zählt zum Vortag.

export const TZ = 'Europe/Berlin';
export const DAY_START_HOUR = 5;

const PARTS = new Intl.DateTimeFormat('de-DE', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
});

export function berlinParts(date = new Date()) {
  const out = {};
  for (const p of PARTS.formatToParts(date)) if (p.type !== 'literal') out[p.type] = +p.value;
  return out; // { year, month, day, hour, minute, second }
}

const pad = n => String(n).padStart(2, '0');

/** Logischer Tag `JJJJ-MM-TT` (Europe/Berlin, < 05:00 = Vortag). */
export function logicalDay(now = new Date()) {
  const p = berlinParts(now);
  const tag = `${p.year}-${pad(p.month)}-${pad(p.day)}`;
  return p.hour < DAY_START_HOUR ? addDays(tag, -1) : tag;
}

/** Reine Kalenderrechnung auf `JJJJ-MM-TT`. */
export function addDays(tag, n) {
  const [y, m, d] = tag.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Ganze Tage zwischen zwei Tags (b − a). */
export function daysBetween(a, b) {
  const t = s => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((t(b) - t(a)) / 86400000);
}

/** Die letzten n logischen Tage, heute zuerst. */
export function lastDays(today, n) {
  return Array.from({ length: n }, (_, i) => addDays(today, -i));
}

export const isTag = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);

const WD = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
/** „Mi 09.12.2026“ */
export function fmtTag(tag, { jahr = true } = {}) {
  const [y, m, d] = tag.split('-').map(Number);
  const wd = WD[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${wd} ${pad(d)}.${pad(m)}.${jahr ? y : ''}`;
}

/** „09.12.2026 15:42“ in Berliner Zeit. */
export function fmtStand(date = new Date()) {
  const p = berlinParts(date);
  return `${pad(p.day)}.${pad(p.month)}.${p.year} ${pad(p.hour)}:${pad(p.minute)}`;
}

/** „09.12.2026 15:42:07“ für Protokollzeilen. */
export function fmtZeit(date = new Date()) {
  const p = berlinParts(date);
  return `${pad(p.day)}.${pad(p.month)}.${p.year} ${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}`;
}

/** „vor 3 Min“ / „vor 2 Std“ / „vor 4 Tagen“ */
export function fmtAlter(iso, now = new Date()) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return 'unbekannt';
  const s = Math.max(0, Math.round((now.getTime() - t) / 1000));
  if (s < 60) return 'gerade eben';
  const min = Math.round(s / 60);
  if (min < 60) return `vor ${min} Min`;
  const h = Math.round(min / 60);
  if (h < 48) return `vor ${h} Std`;
  return `vor ${Math.round(h / 24)} Tagen`;
}
