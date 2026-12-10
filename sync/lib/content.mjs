// Inhalte als Daten (I2): Abgleich <contentDir>/<name>.json ↔ Supabase cfg_<name>.
// Besitzer-Regel: cfg_* schreibt nur dieser Dienst, immer mit Versionsprüfung (_rev). Die App liest nur.
// Ein Durchlauf: lesen (Dateien, Supabase, letzter Zustand) → einordnen → prüfen (gemeinsamer Validator) → ausführen.
// Konfliktregel: Datei UND Supabase seit dem letzten Abgleich geändert → Supabase gewinnt, Dateiversion nach _konflikte/.
// Vor jedem Überschreiben liegt die alte Version in _versionen/ (max. 20 je Inhalt).
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { NAMES, LABELS, SCHEMA_VERSION, REFS, cfgKey, validate, stripMeta, stableStringify, describe } from '../../js/core/validate.js';
import { createClient, KonfliktError, SupabaseError } from './supabase.mjs';
import { loadSecrets } from './config.mjs';
import { writeAtomic, readJson } from './fsutil.mjs';
import { Status, einzeilig } from './status.mjs';
import { berlinParts } from './day.mjs';

export const NOTICE_KEY = 'sync_notice';
export const STATE_FILE = 'content-state.json';
export const MAX_VERSIONEN = 20;
const VERWALTUNG = ['_rev', '_updated_by', '_updated_at', '_schema']; // setzt der Dienst bei jedem Push neu
/** Wer verweist auf wen (wie die Regeln in js/core/validate.js). Ziele stehen in NAMES immer vorher. */
const VERWEISE = REFS; // Liste lebt im Validator (eine Stelle für App und Dienst)
const MAX_DURCHLAEUFE = 3; // Konflikt beim Schreiben → neu laden und neu einordnen, höchstens so oft
const DATEI_RE = new RegExp(`^(${NAMES.join('|')})\\.json$`, 'i');
const AKTIV = new Set(['angelegt', 'hochgeladen', 'geholt', 'aktualisiert', 'konflikt']);

const isPlain = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const pad = n => String(n).padStart(2, '0');
const label = n => LABELS[n] || n;
const nurMeta = d => (isPlain(d) ? Object.fromEntries(Object.entries(d).filter(([k]) => k.startsWith('_'))) : {});
const kurzFehler = (f, max = 3) => `${f.slice(0, max).join(' · ')}${f.length > max ? ` (+${f.length - max} weitere)` : ''}`;

/** sha256 über den Inhalt ohne Verwaltungsfelder, Schlüssel sortiert → gleicher Inhalt = gleicher Hash. */
export const hashOf = data => crypto.createHash('sha256').update(stableStringify(stripMeta(data))).digest('hex');
/** Hübsch formatiert, Zeilenende am Schluss. */
export const alsText = obj => JSON.stringify(obj, null, 2) + '\n';
export const dateiPfad = (cfg, n) => path.join(cfg.contentDir, `${n}.json`);

/** Verwaltungsfelder oben, dann übrige _-Felder (z. B. _migriert), dann der Inhalt in seiner Reihenfolge. */
export function ordne(meta, inhalt) {
  const out = {};
  for (const k of VERWALTUNG) if (meta[k] !== undefined) out[k] = meta[k];
  for (const [k, v] of Object.entries(meta)) if (!(k in out)) out[k] = v;
  for (const [k, v] of Object.entries(isPlain(inhalt) ? inhalt : {})) if (!k.startsWith('_')) out[k] = v;
  return out;
}

// ── Lesen ────────────────────────────────────────────────────────
async function leseDatei(file) {
  let text;
  try { text = await fs.readFile(file, 'utf8'); } catch (e) {
    if (e.code === 'ENOENT') return { fehlt: true };
    return { fehler: `Datei nicht lesbar (${e.code || einzeilig(e.message)})` }; // z. B. gerade gesperrt → nächster Lauf
  }
  try {
    const data = JSON.parse(text.replace(/^﻿/, ''));
    return { text, data, hash: hashOf(data) };
  } catch (e) {
    return { text, kaputt: `kein gültiges JSON (${einzeilig(e.message)})` };
  }
}

export async function leseDateien(cfg) {
  const out = {};
  for (const n of NAMES) out[n] = await leseDatei(dateiPfad(cfg, n));
  return out;
}

function remoteInfo(row) {
  if (!row) return null;
  const v = row.value;
  if (!isPlain(v)) return { objekt: false, value: v, rev: null };
  // _rev fehlt → null (PATCH prüft dann „ohne _rev“). _rev vorhanden, aber keine ganze Zahl ≥ 1 → nicht anfassen.
  const revOk = v._rev === undefined || (Number.isInteger(v._rev) && v._rev >= 1);
  return { objekt: revOk, revKaputt: !revOk, value: v, rev: Number.isInteger(v._rev) ? v._rev : null, hash: hashOf(v) };
}

export async function ladeZustand(cfg) {
  const s = await readJson(path.join(cfg.stateDir, STATE_FILE));
  return {
    version: 1,
    inhalte: isPlain(s?.inhalte) ? s.inhalte : {},
    hinweise: Array.isArray(s?.hinweise) ? s.hinweise.filter(isPlain) : [],
    letzterLauf: s?.letzterLauf ?? null,
  };
}

const speichereZustand = (cfg, z) => writeAtomic(path.join(cfg.stateDir, STATE_FILE), alsText(z));

// ── Einordnen und Prüfen (reine Funktionen) ──────────────────────
/**
 * Was ist mit einem Inhalt zu tun? Vergleich über den Hash des letzten Abgleichs (`zustand`).
 * nichts · holen (Datei fehlt) · neu (nur Datei) · gleich · hochladen (nur Datei geändert)
 * aktualisieren (nur Supabase geändert) · konflikt (beide geändert oder kein Zustand und verschieden) · fehler
 */
export function einordnen(datei, remote, zustand) {
  if (datei.fehler) return 'fehler';
  if (remote && !remote.objekt) return 'fehler';
  if (datei.fehlt) return remote ? 'holen' : 'nichts';
  if (!remote) return 'neu';
  if (datei.hash && datei.hash === remote.hash) return 'gleich';
  if (!zustand?.hash) return 'konflikt';
  const dateiNeu = datei.hash !== zustand.hash; // kaputte Datei hat keinen Hash → gilt als geändert
  const remoteNeu = remote.hash !== zustand.hash;
  if (dateiNeu && remoteNeu) return 'konflikt';
  return remoteNeu ? 'aktualisieren' : 'hochladen';
}

const PUSH = new Set(['neu', 'hochladen']);

/**
 * Prüft, was hochgeladen werden darf. `eff` = Stand, der nach diesem Lauf in Supabase gilt
 * (gültige Datei, sonst der bisherige Supabase-Stand). Verweise werden gegen `eff` geprüft:
 * - vorwärts: Workout → unbekannte Übung sperrt nur die Workouts-Datei.
 * - rückwärts: Würde eine geänderte Datei (z. B. Übung gelöscht) einen bleibenden Supabase-Stand
 *   ungültig machen, der vorher gültig war, wird die geänderte Datei gesperrt.
 */
export function planen(info) {
  const live = {};
  for (const n of NAMES) if (info[n].remote?.objekt) live[n] = info[n].remote.value;
  const gesperrt = {};
  let eff, quelle, ungueltig;
  for (let runde = 0; runde <= NAMES.length; runde++) {
    eff = {}; quelle = {}; ungueltig = {};
    for (const n of NAMES) {
      const x = info[n];
      if (PUSH.has(x.aktion)) {
        const f = x.datei.kaputt ? [x.datei.kaputt] : gesperrt[n] || validate(n, x.datei.data, eff);
        if (!f.length) { eff[n] = x.datei.data; quelle[n] = 'datei'; continue; }
        ungueltig[n] = f;
      }
      if (n in live) { eff[n] = live[n]; quelle[n] = 'supabase'; }
    }
    let neu = false;
    for (const [d, ziele] of Object.entries(VERWEISE)) {
      if (quelle[d] !== 'supabase') continue;
      const jetzt = validate(d, eff[d], eff);
      if (!jetzt.length || validate(d, eff[d], live).length) continue; // war schon vorher ungültig → nicht durch diese Änderung
      for (const z of ziele) {
        if (quelle[z] !== 'datei' || gesperrt[z]) continue;
        gesperrt[z] = [`Änderung würde ${label(d)} ungültig machen: ${kurzFehler(jetzt, 1)}`];
        neu = true;
      }
    }
    if (!neu) break;
  }
  // Was aus Supabase gilt (bzw. in die Datei kommt), aber selbst ungültig ist → nur melden.
  const supabaseUngueltig = {};
  for (const n of NAMES) {
    if (quelle[n] !== 'supabase' || ungueltig[n]) continue;
    const f = validate(n, eff[n], eff);
    if (f.length) supabaseUngueltig[n] = f;
  }
  return { eff, quelle, ungueltig, supabaseUngueltig };
}

async function analysiere(cfg, client, zustand) {
  const rows = await client.getMany([...NAMES.map(cfgKey), NOTICE_KEY]);
  const dateien = await leseDateien(cfg);
  const info = {};
  for (const n of NAMES) {
    const datei = dateien[n];
    const remote = remoteInfo(rows.get(cfgKey(n)));
    const z = isPlain(zustand.inhalte[n]) ? zustand.inhalte[n] : null;
    const aktion = einordnen(datei, remote, z);
    const fehlerText = datei.fehler ? `${label(n)}: ${datei.fehler}`
      : remote?.revKaputt ? `${label(n)}: ${cfgKey(n)} in Supabase hat keine gültige _rev (${JSON.stringify(remote.value._rev)}) – bitte prüfen`
        : remote && !remote.objekt ? `${label(n)}: ${cfgKey(n)} in Supabase ist kein Objekt – bitte prüfen` : null;
    info[n] = { datei, remote, zustand: z, aktion, fehlerText };
  }
  return { info, plan: planen(info), notice: rows.get(NOTICE_KEY)?.value ?? null };
}

// ── Dateien schreiben ────────────────────────────────────────────
/** Schreibt nur, wenn die Datei seit dem Lesen unverändert ist. Sonst hat gerade jemand gespeichert → 'geaendert'. */
async function schreibeSicher(file, text, erwartet) {
  let jetzt = null;
  try { jetzt = await fs.readFile(file, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (jetzt !== (erwartet ?? null)) return 'geaendert';
  if (jetzt === text) return 'gleich';
  await writeAtomic(file, text);
  return 'geschrieben';
}

/** Löscht die ältesten Versionen (niedrigste rev), bis höchstens `max` je Inhalt übrig sind. */
export async function versionenAufraeumen(dir, n, max = MAX_VERSIONEN) {
  const re = new RegExp(`^${n}-r(\\d+)\\.json$`);
  let files;
  try { files = await fs.readdir(dir); } catch { return []; }
  const liste = files.map(f => [f, re.exec(f)]).filter(([, m]) => m).map(([f, m]) => ({ f, rev: +m[1] })).sort((a, b) => a.rev - b.rev);
  const weg = liste.slice(0, Math.max(0, liste.length - max));
  for (const v of weg) await fs.rm(path.join(dir, v.f), { force: true });
  return weg.map(v => v.f);
}

async function sichereVersion(cfg, n, rev, text) {
  const dir = path.join(cfg.contentDir, '_versionen');
  const name = `${n}-r${rev ?? 0}.json`;
  await writeAtomic(path.join(dir, name), text);
  await versionenAufraeumen(dir, n);
  return `_versionen/${name}`;
}

async function sichereKonflikt(cfg, n, text, now) {
  const dir = path.join(cfg.contentDir, '_konflikte');
  const p = berlinParts(now);
  const stamp = `${p.year}${pad(p.month)}${pad(p.day)}-${pad(p.hour)}${pad(p.minute)}${pad(p.second)}`;
  let name = `${n}-${stamp}.json`;
  for (let i = 2; fsSync.existsSync(path.join(dir, name)); i++) name = `${n}-${stamp}-${i}.json`;
  await writeAtomic(path.join(dir, name), text ?? '');
  return `_konflikte/${name}`;
}

// ── Ausführen ────────────────────────────────────────────────────
/** Ein Inhalt. Rückgabe 'nochmal' = neu laden und neu einordnen (Datei oder Supabase hat sich gerade geändert). */
async function bearbeite(n, x, plan, c) {
  const { cfg, client, zustand } = c;
  const file = dateiPfad(cfg, n);
  const key = cfgKey(n);
  const at = c.now().toISOString();
  const merke = (rev, hash) => { zustand.inhalte[n] = { rev, hash, at }; };

  switch (x.aktion) {
    case 'nichts': return c.setze(n, { ergebnis: 'nichts' });
    case 'fehler': return c.setze(n, { ergebnis: 'fehler', text: x.fehlerText });

    case 'gleich': { // Inhalt gleich → nur Zustand und Verwaltungsfelder in der Datei angleichen
      merke(x.remote.rev, x.remote.hash);
      const meta = { ...nurMeta(x.datei.data), ...nurMeta(x.remote.value) };
      if (stableStringify(meta) !== stableStringify(nurMeta(x.datei.data))) {
        const w = await schreibeSicher(file, alsText(ordne(meta, x.datei.data)), x.datei.text);
        if (w === 'geaendert') return 'nochmal';
        if (w === 'geschrieben') c.dateien++;
      }
      return c.setze(n, { ergebnis: 'synchron', rev: x.remote.rev });
    }

    case 'neu': case 'hochladen': {
      if (plan.ungueltig[n]) return c.setze(n, { ergebnis: 'ungueltig', fehler: plan.ungueltig[n], rev: x.remote?.rev ?? null });
      if (c.mode === 'pull') return c.setze(n, { ergebnis: 'lokal', rev: x.remote?.rev ?? null });
      const alt = x.remote?.rev ?? null;
      const rev = x.aktion === 'neu' ? 1 : (alt ?? 0) + 1;
      let version = null;
      if (x.aktion === 'hochladen') version = await sichereVersion(cfg, n, alt, alsText(ordne(nurMeta(x.remote.value), x.remote.value)));
      const value = ordne({ ...nurMeta(x.datei.data), _rev: rev, _updated_by: 'claude', _updated_at: at, _schema: SCHEMA_VERSION }, x.datei.data);
      if (x.aktion === 'neu') await client.insertNew(key, value, at);
      else await client.patchIfRev(key, value, alt, at);
      c.supabase++;
      merke(rev, x.datei.hash);
      c.setze(n, { ergebnis: x.aktion === 'neu' ? 'angelegt' : 'hochgeladen', rev, revAlt: alt, sicherung: version });
      c.status.log(x.aktion === 'neu' ? `Inhalt neu in Supabase: ${label(n)} (rev 1)` : `Inhalt hochgeladen: ${label(n)} rev ${alt ?? '–'} → ${rev} (Vorversion: ${version})`, c.now());
      const w = await schreibeSicher(file, alsText(value), x.datei.text); // Verwaltungsfelder zurück in die Datei
      if (w === 'geschrieben') c.dateien++;
      return w === 'geaendert' ? 'nochmal' : undefined;
    }

    case 'holen': case 'aktualisieren': case 'konflikt': {
      let sicherung = null;
      if (x.aktion === 'aktualisieren') sicherung = await sichereVersion(cfg, n, x.zustand?.rev ?? null, x.datei.text);
      if (x.aktion === 'konflikt') sicherung = await sichereKonflikt(cfg, n, x.datei.text, c.now());
      const w = await schreibeSicher(file, alsText(ordne(nurMeta(x.remote.value), x.remote.value)), x.datei.text);
      if (w === 'geaendert') return 'nochmal';
      if (w === 'geschrieben') c.dateien++;
      merke(x.remote.rev, x.remote.hash);
      const rev = x.remote.rev;
      if (x.aktion === 'konflikt') {
        const text = `${label(n)}: Datei und Supabase beide geändert – Supabase gilt (rev ${rev ?? '–'}), Dateiversion gesichert: ${sicherung}`;
        c.ereignisse.push({ name: n, art: 'konflikt', text });
        c.status.log(`KONFLIKT ${text}`, c.now());
        return c.setze(n, { ergebnis: 'konflikt', rev, sicherung });
      }
      c.status.log(x.aktion === 'holen' ? `Inhalt aus Supabase angelegt: ${label(n)} (rev ${rev ?? '–'})`
        : `Inhalt aus Supabase übernommen: ${label(n)} (rev ${rev ?? '–'}), alte Datei: ${sicherung}`, c.now());
      return c.setze(n, { ergebnis: x.aktion === 'holen' ? 'geholt' : 'aktualisiert', rev, sicherung });
    }
  }
  return undefined;
}

async function durchlauf(c) {
  const a = await analysiere(c.cfg, c.client, c.zustand);
  for (const n of NAMES) {
    let r;
    try { r = await bearbeite(n, a.info[n], a.plan, c); } catch (e) {
      if (e instanceof KonfliktError) return { ...a, nochmal: true, bei: n }; // nichts überschrieben → neu laden
      if (e instanceof SupabaseError) throw e;                                // Netz/Server → ganzer Lauf später nochmal
      c.setze(n, { ergebnis: 'fehler', text: `${label(n)}: ${einzeilig(e?.message || e)}` }); // Dateifehler → nur dieser Inhalt
      continue;
    }
    if (r === 'nochmal') return { ...a, nochmal: true, bei: n };
  }
  return { ...a, nochmal: false };
}

/** Hinweise mit Zeitpunkt. Gleicher Hinweis wie zuletzt behält seine Zeit; Konflikte bleiben `keepMs` sichtbar. */
function mitZeit(neu, alt, jetzt, keepMs) {
  const sig = e => `${e.name}|${e.art}|${e.text}`;
  const vorher = new Map(alt.map(e => [sig(e), e.at]));
  const iso = jetzt.toISOString();
  const out = neu.map(e => ({ name: e.name, art: e.art, text: e.text, at: vorher.get(sig(e)) || iso }));
  for (const e of alt) {
    if (e.art !== 'konflikt' || out.some(o => sig(o) === sig(e))) continue;
    if (jetzt.getTime() - Date.parse(e.at) < keepMs) out.push({ name: e.name, art: e.art, text: e.text, at: e.at });
  }
  const pos = n => NAMES.indexOf(n);
  return out.sort((a, b) => pos(a.name) - pos(b.name) || String(a.at).localeCompare(String(b.at)));
}

/**
 * Ein Abgleich-Durchlauf über alle Inhalte (CLI `push`, Dienst `watch`). `mode: 'pull'` lädt nichts hoch.
 * Schreibt Zustand (stateDir/content-state.json), Status (inhalt:<name>) und – nur bei Änderung – sync_notice.
 * Wirft nur bei fehlendem Zugang (ConfigError); alles andere steht in `error` bzw. `namen`.
 */
export async function syncContent(cfg, { now = () => new Date(), client = null, status = null, mode = 'push', signal = null } = {}) {
  if (typeof now !== 'function') { const fest = now; now = () => fest; }
  client ||= createClient({ ...loadSecrets(cfg), timeoutMs: cfg.timeoutMs });
  const eigenerStatus = !status;
  status ||= await Status.load(cfg);
  const zustand = await ladeZustand(cfg);
  const c = {
    cfg, client, zustand, mode, now, status, erg: {}, ereignisse: [], supabase: 0, dateien: 0,
    setze(n, r) { // Ergebnis eines späteren Durchlaufs („synchron“) verdeckt nicht, was vorher passiert ist
      if (this.erg[n] && AKTIV.has(this.erg[n].ergebnis) && !AKTIV.has(r.ergebnis)) return;
      this.erg[n] = r;
    },
  };
  let error = null, wiederholen = false, hinweise = zustand.hinweise, neu = [], noticeGeschrieben = false;
  try {
    let a;
    for (let i = 1; i <= MAX_DURCHLAEUFE; i++) {
      a = await durchlauf(c);
      if (!a.nochmal) break;
      if (i === MAX_DURCHLAEUFE) {
        c.setze(a.bei, { ergebnis: 'fehler', text: `${label(a.bei)}: Konflikt nach ${i} Versuchen nicht aufgelöst (Supabase-Stand ändert sich gerade oder ist nicht lesbar) – nächster Lauf versucht es erneut` });
        wiederholen = true;
      }
    }
    for (const n of NAMES) {
      const r = c.erg[n];
      if (r?.ergebnis === 'ungueltig') neu.push({ name: n, art: 'ungueltig', text: `${label(n)} (${n}.json) ungültig, nicht hochgeladen: ${kurzFehler(r.fehler)}` });
      else if (r?.ergebnis === 'fehler') neu.push({ name: n, art: 'fehler', text: r.text });
      else if (a.plan.supabaseUngueltig[n]) neu.push({ name: n, art: 'ungueltig', text: `${label(n)}: Stand in Supabase ungültig: ${kurzFehler(a.plan.supabaseUngueltig[n])}` });
    }
    neu.push(...c.ereignisse);
    const t = now();
    hinweise = mitZeit(neu, zustand.hinweise, t, cfg.noticeKeepMs);
    const remote = Array.isArray(a.notice?.eintraege) ? a.notice.eintraege : null;
    const gleich = remote ? stableStringify(remote) === stableStringify(hinweise) : hinweise.length === 0;
    if (!gleich) {
      await client.upsert(NOTICE_KEY, { at: t.toISOString(), eintraege: hinweise }, t.toISOString());
      c.supabase++; noticeGeschrieben = true;
    }
    zustand.hinweise = hinweise;
    for (const n of NAMES) {
      const h = hinweise.find(e => e.name === n && e.art !== 'konflikt');
      if (h) status.error(`inhalt:${n}`, h.text, t); else status.ok(`inhalt:${n}`, t);
    }
    status.ok('inhalte', t);
    // Review I2 S3: Datei kurz gesperrt (EBUSY …) oder Schreiben gescheitert → beim nächsten Tick erneut, nicht erst in 60 Min
    if (NAMES.some(n => c.erg[n]?.ergebnis === 'fehler')) wiederholen = true;
  } catch (e) {
    error = einzeilig(e?.message || e);
    wiederholen = true;
    if (!signal?.aborted) status.error('inhalte', `Inhalts-Abgleich: ${error}`, now());
  }
  const t = now();
  zustand.letzterLauf = t.toISOString();
  try { await speichereZustand(cfg, zustand); } catch (e) {
    if (!error) error = `Zustand nicht gespeichert: ${einzeilig(e.message)}`;
    wiederholen = true;
  }
  status.data.inhalte = {
    stand: t.toISOString(),
    namen: Object.fromEntries(NAMES.filter(n => c.erg[n]).map(n => [n, { ergebnis: c.erg[n].ergebnis, rev: c.erg[n].rev ?? null }])),
    hinweise,
  };
  if (eigenerStatus) await status.save(t).catch(() => {});
  return {
    ok: !error && neu.length === 0, error, wiederholen, mode, namen: c.erg, hinweise,
    schreibzugriffe: { supabase: c.supabase, dateien: c.dateien }, noticeGeschrieben,
  };
}

// ── Nur lesen: validate · diff · status ──────────────────────────
/** Prüft nur die Dateien (kein Netz). Verweise gegen die anderen gültigen Dateien. */
export async function pruefeDateien(cfg) {
  let ordner = false;
  try { ordner = fsSync.statSync(cfg.contentDir).isDirectory(); } catch { /* fehlt */ }
  const dateien = await leseDateien(cfg);
  const ctx = {}, namen = {};
  for (const n of NAMES) {
    const d = dateien[n];
    if (d.fehlt) { namen[n] = { stand: 'fehlt' }; continue; }
    const f = d.fehler ? [d.fehler] : d.kaputt ? [d.kaputt] : validate(n, d.data, ctx);
    if (f.length) namen[n] = { stand: 'ungueltig', fehler: f };
    else { namen[n] = { stand: 'ok', beschreibung: describe(n, d.data) }; ctx[n] = d.data; }
  }
  const ungueltig = NAMES.filter(n => namen[n].stand === 'ungueltig');
  return { ordner, namen, dateien, ungueltig, ok: ordner && ungueltig.length === 0 };
}

/** Je Inhalt: synchron · Datei geändert · Supabase neuer · beide geändert · ungültig · fehlt (· Fehler). Schreibt nichts. */
export async function diffContent(cfg, { client = null } = {}) {
  client ||= createClient({ ...loadSecrets(cfg), timeoutMs: cfg.timeoutMs });
  const { info, plan } = await analysiere(cfg, client, await ladeZustand(cfg));
  return NAMES.map(n => {
    const x = info[n];
    const rev = x.remote?.rev ?? null;
    const r = t => (t == null ? '–' : t);
    switch (x.aktion) {
      case 'nichts': return { name: n, stand: 'fehlt', text: 'weder Datei noch in Supabase' };
      case 'fehler': return { name: n, stand: 'Fehler', text: x.fehlerText };
      case 'holen': return { name: n, stand: 'Supabase neuer', text: `Datei fehlt, Supabase hat rev ${r(rev)}` };
      case 'aktualisieren': return { name: n, stand: 'Supabase neuer', text: `Supabase rev ${r(rev)}, Datei unverändert seit rev ${r(x.zustand?.rev)}` };
      case 'konflikt': return { name: n, stand: 'beide geändert', text: `${x.zustand ? 'seit dem letzten Abgleich' : 'noch nie abgeglichen und verschieden'} → Supabase gewinnt (rev ${r(rev)}), Datei wird nach _konflikte/ gesichert` };
      case 'neu': case 'hochladen':
        if (plan.ungueltig[n]) return { name: n, stand: 'ungültig', text: 'wird nicht hochgeladen', fehler: plan.ungueltig[n] };
        return { name: n, stand: 'Datei geändert', text: x.aktion === 'neu' ? 'noch nicht in Supabase' : `Supabase rev ${r(rev)} → push lädt rev ${(rev ?? 0) + 1} hoch` };
      default:
        if (plan.supabaseUngueltig[n]) return { name: n, stand: 'ungültig', text: `synchron (rev ${r(rev)}), aber der Stand ist ungültig`, fehler: plan.supabaseUngueltig[n] };
        return { name: n, stand: 'synchron', text: `rev ${r(rev)}` };
    }
  });
}

/** Für `status`: nur lokal (Dateien + Zustand des letzten Abgleichs), kein Netz. */
export async function lokalerStand(cfg) {
  const z = await ladeZustand(cfg);
  const p = await pruefeDateien(cfg);
  const namen = {};
  for (const n of NAMES) {
    const d = p.dateien[n], s = isPlain(z.inhalte[n]) ? z.inhalte[n] : null, v = p.namen[n];
    let zustand;
    if (d.fehlt) zustand = s ? 'Datei fehlt (nächster Abgleich holt sie aus Supabase)' : 'fehlt';
    else if (v.stand === 'ungueltig') zustand = `ungültig (${v.fehler.length} Fehler, Details: validate)`;
    else if (!s) zustand = 'noch nie abgeglichen';
    else if (d.hash === s.hash) zustand = 'wie beim letzten Abgleich';
    else zustand = 'Datei geändert seit dem letzten Abgleich';
    namen[n] = { rev: s?.rev ?? null, zustand };
  }
  return { ordner: p.ordner, namen, hinweise: z.hinweise, letzterLauf: z.letzterLauf };
}

// ── Rollback der Migration ───────────────────────────────────────
/**
 * Löscht cfg_*-Keys aus der Migration: nur mit `_migriert` und `_rev === 1`; seitdem geänderte nur mit `force`.
 * Ohne `confirm` nur Vorschau. Vor jedem Löschen liegt der Supabase-Stand in _versionen/.
 */
export async function rollbackContent(cfg, { confirm = false, force = false, client = null, now = () => new Date() } = {}) {
  client ||= createClient({ ...loadSecrets(cfg), timeoutMs: cfg.timeoutMs });
  const rows = await client.getMany(NAMES.map(cfgKey));
  const liste = NAMES.map(n => {
    const key = cfgKey(n), row = rows.get(key);
    if (!row) return { name: n, key, aktion: 'fehlt' };
    const v = row.value;
    const rev = isPlain(v) && Number.isInteger(v._rev) ? v._rev : null;
    const migriert = isPlain(v) && v._migriert != null ? String(v._migriert) : null;
    return { name: n, key, rev, migriert, value: v, aktion: !migriert ? 'bleibt' : rev === 1 ? 'loeschen' : 'force' };
  });
  if (!confirm) return { vorschau: true, liste };
  const ziele = liste.filter(x => x.aktion === 'loeschen' || (x.aktion === 'force' && force));
  if (ziele.length) await fs.mkdir(cfg.contentDir).catch(e => { if (e.code !== 'EEXIST') throw e; }); // für die Sicherung
  const zustand = await ladeZustand(cfg);
  const status = await Status.load(cfg);
  try {
    for (const x of ziele) {
      x.sicherung = await sichereVersion(cfg, x.name, x.rev, alsText(x.value)); // erst sichern, dann löschen
      const anzahl = await client.deleteKey(x.key, { rev: x.rev });
      x.ergebnis = anzahl > 0 ? 'geloescht' : 'unveraendert';
      if (anzahl > 0) { delete zustand.inhalte[x.name]; status.log(`Rollback: ${x.key} gelöscht (rev ${x.rev ?? '–'}, Sicherung ${x.sicherung})`, now()); }
    }
  } finally {
    await speichereZustand(cfg, zustand).catch(() => {});
    await status.save(now()).catch(() => {});
  }
  return { vorschau: false, liste };
}

// ── Dauerbetrieb: Ordner beobachten, entprellt abgleichen ───────
/**
 * Steuert den Inhalts-Abgleich im Dienst. Läufe nie parallel; kommt während eines Laufs ein Anstoß,
 * folgt genau ein weiterer. Fehler landen im Status (Kanal „inhalte“), nie als Absturz.
 */
export function createContentRunner(cfg, { client, status, now = () => new Date(), signal = null } = {}) {
  let watcher = null, timer = null, laeuft = null, nochmal = false, stopped = false;
  const runner = {
    offen: true, // true → beim nächsten Abgleich-Tick laufen (Start, nach Fehlern)
    letztes: null,
    lauf(grund, { speichern = false } = {}) {
      if (stopped) return Promise.resolve();
      if (laeuft) { nochmal = true; return laeuft; }
      laeuft = (async () => {
        do {
          nochmal = false;
          try {
            const r = await syncContent(cfg, { client, status, now, signal });
            runner.offen = !!r.wiederholen;
            runner.letztes = { ...r, grund };
          } catch (e) {
            if (!signal?.aborted) status.error('inhalte', `Inhalts-Abgleich: ${e?.message || e}`, now());
            runner.offen = true;
          }
          runner.beobachte();
          if (speichern) await status.save(now()).catch(() => {});
        } while (nochmal && !stopped);
      })().finally(() => { laeuft = null; });
      return laeuft;
    },
    /** Datei geändert → nach `contentDebounceMs` ohne weitere Änderung ein Lauf. */
    anstossen() {
      if (stopped) return;
      clearTimeout(timer);
      timer = setTimeout(() => { timer = null; runner.lauf('Datei geändert', { speichern: true }); }, cfg.contentDebounceMs);
    },
    /** fs.watch einrichten, sobald der Ordner existiert (wird bei jedem Tick erneut versucht). */
    beobachte() {
      if (watcher || stopped) return;
      try { if (!fsSync.statSync(cfg.contentDir).isDirectory()) return; } catch { return; }
      try {
        const w = fsSync.watch(cfg.contentDir, { persistent: false }, (ev, name) => {
          if (name && !DATEI_RE.test(String(name))) return; // _versionen/, _konflikte/, Temp-Dateien
          runner.anstossen();
        });
        w.on('error', () => { try { w.close(); } catch { /* schon zu */ } if (watcher === w) watcher = null; });
        watcher = w;
      } catch { watcher = null; }
    },
    get beobachtet() { return !!watcher; },
    async stop() {
      stopped = true;
      clearTimeout(timer); timer = null;
      if (watcher) { try { watcher.close(); } catch { /* schon zu */ } watcher = null; }
      if (laeuft) await laeuft.catch(() => {});
    },
  };
  return runner;
}
