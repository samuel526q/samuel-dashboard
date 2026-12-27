// Kanal-Brücke: kanaele.json → App-Inhalt, „ist oben“ aus der App → Quelle. Nur Temp-Ordner, nie die echte Datei.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { kanalLauf, kanalHaken, kanalInhalt, beitragId, berlin, KANAL_DATEI } from '../../sync/lib/kanaele.mjs';
import { validate } from '../../js/core/validate.js';

const DATEN = () => ({
  stand: '2026-12-09 08:00',
  kanaele: [{ id: 'alpha', name: 'Alpha', farbe: '#fff', tiktok: 'alpha', youtube: null, bild: 'bilder/a.jpg', videos: [
    { titel: 'Video 2', cover: '02 Projects/geheim/c.jpg', kommentar: 'Und du?', hinweis: 'Hinweis', plattformen: { TikTok: { video: '02 Projects/geheim/v.mp4', texte: { Text: 'Hallo' } } } }] }],
  beitraege: [
    { kanal: 'alpha', plattform: 'TikTok', titel: 'Folge 1', status: 'online', tag: '2026-12-08', zeit: '18:00', link: 'https://x.test/1' },
    { kanal: 'alpha', plattform: 'TikTok', titel: 'Folge 2', status: 'fertig', tag: '2026-12-09', zeit: null, vorschlag: true, video: 'Video 2' },
  ],
});
const ID2 = beitragId(DATEN().beitraege[1]);
function ordner(daten = DATEN()) {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'kanal-test-')), q = path.join(ws, KANAL_DATEI);
  fs.mkdirSync(path.join(path.dirname(q), 'bilder'), { recursive: true }); fs.mkdirSync(path.join(ws, 'app-inhalte'));
  fs.writeFileSync(path.join(path.dirname(q), 'bilder', 'a.jpg'), 'bild');
  fs.writeFileSync(q, typeof daten === 'string' ? daten : JSON.stringify(daten));
  return { ws, q, cfg: { workspace: ws, contentDir: path.join(ws, 'app-inhalte') }, app: path.join(ws, 'app-inhalte', 'kanaele.json'), weg: () => fs.rmSync(ws, { recursive: true, force: true }) };
}

test('Inhalt für die App: gültig, mit Texten und Bild, ohne Laptop-Pfade', () => {
  const i = kanalInhalt(DATEN(), { 'bilder/a.jpg': 'data:image/jpeg;base64,YmlsZA==' });
  assert.deepEqual(validate('kanaele', i), []);
  assert.deepEqual(i.beitraege[1].texte, { Text: 'Hallo', Kommentar: 'Und du?' });
  assert.doesNotMatch(JSON.stringify(i), /02 Projects|geheim|bilder\//);
});

test('Prüfung meldet unbekannten Kanal, falsches Datum, online ohne Tag und unsichere Links', () => {
  const mit = x => { const d = kanalInhalt(DATEN()); Object.assign(d.beitraege[0], x); return validate('kanaele', d).join(); };
  assert.match(mit({ kanal: 'beta' }), /Kanal „beta“ gibt es nicht/);
  assert.match(mit({ tag: '2026-02-30' }), /kein Datum/);
  assert.match(mit({ tag: undefined }), /online, Folge 1/);
  assert.match(mit({ link: 'javascript:alert(1)' }), /das falsche Format/);
});

test('Haken: online mit Berliner Zeit, zählt einmal, Zurücknehmen stellt den Plan wieder her', () => {
  assert.deepEqual(berlin('2026-12-09T23:30:00.000Z'), { tag: '2026-12-10', zeit: '00:30' });
  const d = DATEN(), b = d.beitraege[1], h1 = { items: { [ID2]: { t: '2026-12-09T23:30:00.000Z' } } };
  assert.deepEqual(kanalHaken(d, h1), ['Folge 2']);
  assert.equal(b.status, 'online'); assert.equal(b.tag, '2026-12-10'); assert.equal(b.vorschlag, undefined);
  b.status = 'urteil'; // Claude korrigiert danach: derselbe Haken darf nicht wieder greifen
  assert.deepEqual(kanalHaken(d, h1), []); assert.equal(b.status, 'urteil');
  b.status = 'online';
  assert.deepEqual(kanalHaken(d, { items: { [ID2]: { t: '2026-12-09T23:40:00.000Z', rueckgaengig: true } } }), ['Folge 2']);
  assert.equal(b.status, 'fertig'); assert.equal(b.tag, '2026-12-09'); assert.equal(b.vorschlag, true); assert.equal(b.vorher, undefined);
});

test('kanalLauf: schreibt Quelle und App-Inhalt, zweiter Lauf ändert nichts, Verwaltungsfelder bleiben', async () => {
  const o = ordner();
  try {
    const h = { items: { [ID2]: { t: '2026-12-09T18:05:00.000Z' } } };
    const r = await kanalLauf(o.cfg, h);
    assert.deepEqual([r.uebernommen, r.inhaltGeaendert, r.beitraege], [['Folge 2'], true, 2]);
    assert.equal(JSON.parse(fs.readFileSync(o.q, 'utf8')).beitraege[1].zeit, '19:05');
    const a = JSON.parse(fs.readFileSync(o.app, 'utf8')); fs.writeFileSync(o.app, JSON.stringify({ ...a, _rev: 7 }));
    const q1 = fs.readFileSync(o.q, 'utf8'), r2 = await kanalLauf(o.cfg, h);
    assert.deepEqual([r2.uebernommen, r2.inhaltGeaendert], [[], false]); assert.equal(fs.readFileSync(o.q, 'utf8'), q1);
    const d = JSON.parse(q1); d.beitraege[0].titel = 'Neu'; fs.writeFileSync(o.q, JSON.stringify(d)); await kanalLauf(o.cfg, h);
    const b = JSON.parse(fs.readFileSync(o.app, 'utf8')); assert.equal(b._rev, 7); assert.equal(b.beitraege[0].titel, 'Neu');
  } finally { o.weg(); }
});

test('kanalLauf: kaputte oder ungültige Quelle → Fehler, nichts geschrieben; fehlende Quelle ist kein Fehler', async () => {
  const falsch = DATEN(); falsch.beitraege[1].status = 'fertg';
  for (const [daten, meldung] of [['{ kaputt', /kein gültiges JSON/], [falsch, /„fertg“ ist nicht erlaubt/]]) {
    const o = ordner(daten), vorher = fs.readFileSync(o.q, 'utf8');
    try {
      assert.match((await kanalLauf(o.cfg, null)).fehler, meldung);
      assert.equal(fs.readFileSync(o.q, 'utf8'), vorher); assert.equal(fs.existsSync(o.app), false);
    } finally { o.weg(); }
  }
  assert.equal((await kanalLauf({ workspace: path.join(os.tmpdir(), 'gibt-es-nicht'), contentDir: os.tmpdir() }, null)).keineDatei, true);
});
