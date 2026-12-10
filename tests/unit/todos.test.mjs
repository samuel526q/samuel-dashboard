// To-Do-Brücke (Sync-Dienst): Liste lesen, App-Haken übertragen, todos.json erzeugen. Nur Temp-Ordner, nie die echte Liste.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseTodos, hakenAnwenden, todoLauf, todoId, TODO_FILE } from '../../sync/lib/todos.mjs';
import { validate } from '../../js/core/validate.js';

const LISTE = `# To-Do Liste

## 🔥 Heute
- [ ] **Script** schreiben (hinzugefügt 09.12.)
- [ ] Bewerbung abschicken

## Projekte
### 🎬 YouTube
- [ ] Thumbnail testen
- [x] Kanal anlegen ✅ 01.12.

## 🅿️ Parkplatz
- [ ] Musik-Idee
`;

test('Liste lesen: offene Punkte mit Gruppe/Heute, Erledigtes und Parkplatz fehlen, ids stabil und gültig', () => {
  const it = parseTodos(LISTE);
  assert.deepEqual(it.map(x => x.text), ['Script schreiben', 'Bewerbung abschicken', 'Thumbnail testen']);
  assert.equal(it[0].heute, true);
  assert.equal(it[2].gruppe, 'YouTube');
  assert.equal(it[0].id, todoId('Script schreiben'));
  assert.deepEqual(parseTodos(LISTE).map(x => x.id), it.map(x => x.id), 'gleiche ids bei erneutem Lesen');
  assert.deepEqual(validate('todos', { items: it.map(({ id, text, gruppe, heute }) => ({ id, text, gruppe, heute })) }), []);
});

test('App-Haken übertragen: Zeile wird [x] mit Datum; zurückgenommene Haken bleiben offen; Fremdes unverändert', () => {
  const [a, b] = parseTodos(LISTE);
  const r = hakenAnwenden(LISTE, { [a.id]: { t: 'x', tag: '2026-12-10', text: a.text }, [b.id]: { rueckgaengig: true } }, '2026-12-10');
  assert.deepEqual(r.uebertragen, [a.id]);
  assert.match(r.text, /- \[x\] \*\*Script\*\* schreiben \(hinzugefügt 09\.12\.\) ✅ 10\.12\. \(App\)/);
  assert.match(r.text, /- \[ \] Bewerbung abschicken/);
  assert.equal(r.text.split('\n').length, LISTE.split('\n').length);
});

test('todoLauf: schreibt Liste + todos.json; zweiter Lauf ändert nichts; fehlende Liste ist kein Fehler', async () => {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'todo-test-'));
  try {
    const cfg = { workspace: ws, contentDir: path.join(ws, 'app-inhalte') };
    fs.mkdirSync(cfg.contentDir);
    assert.equal((await todoLauf(cfg, null, { tag: '2026-12-10' })).keineListe, true);
    fs.writeFileSync(path.join(ws, TODO_FILE), LISTE);
    const id = parseTodos(LISTE)[1].id;
    const r1 = await todoLauf(cfg, { items: { [id]: { t: 'x', tag: '2026-12-10', text: 'Bewerbung abschicken' } } }, { tag: '2026-12-10' });
    assert.deepEqual(r1.uebertragen, [id]);
    assert.equal(r1.offen, 2);
    const json = JSON.parse(fs.readFileSync(path.join(cfg.contentDir, 'todos.json'), 'utf8'));
    assert.equal(json._schema, 2);
    assert.equal(json.items.length, 2);
    const r2 = await todoLauf(cfg, { items: { [id]: { t: 'x', tag: '2026-12-10', text: 'Bewerbung abschicken' } } }, { tag: '2026-12-10' });
    assert.equal(r2.listeGeaendert, false);
    assert.equal(r2.inhaltGeaendert, false);
    assert.deepEqual(r2.fehlt, [id], 'schon übertragen → nur gemeldet, nicht doppelt');
  } finally { fs.rmSync(ws, { recursive: true, force: true }); }
});
