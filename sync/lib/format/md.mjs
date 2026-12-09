// Kleine Markdown-Helfer für alle Formatierer.

/** Zahl deutsch: 2.5 → „2,5“. */
export function num(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v ?? '');
  return String(Math.round(n * 100) / 100).replace('.', ',');
}

/** Text für eine Zeile/Tabellenzelle: keine Zeilenumbrüche, keine Pipes. */
export function inline(s) {
  return String(s ?? '').replace(/\r?\n+/g, ' / ').replace(/\|/g, '\\|').trim();
}

/** Mehrzeiliger Text als Zitatblock (mit Einrückung für Listen). */
export function quote(s, indent = '') {
  return String(s ?? '').replace(/\r\n/g, '\n').trim().split('\n').map(l => `${indent}> ${l}`.trimEnd()).join('\n');
}

export function table(head, rows) {
  if (!rows.length) return '';
  return [
    `| ${head.join(' | ')} |`,
    `|${head.map(() => '---').join('|')}|`,
    ...rows.map(r => `| ${r.map(c => inline(c) || '–').join(' | ')} |`),
  ].join('\n');
}

export const isObj = v => v != null && typeof v === 'object' && !Array.isArray(v);
