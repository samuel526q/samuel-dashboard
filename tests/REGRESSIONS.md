# Regressionen: Bugs B1–B30 und ihre Tests

Quelle: `02 Projects/Samuel Dashboard Upgrade/v4/[C] v4 Audit — Features.md` (Abschnitt 2). Stand 09.12.2026.

## So funktionieren die Belegtests

- Jeder Belegtest prüft das **gewünschte** Verhalten. Aufbau: Voraussetzungen normal prüfen → `bugOpen('Bx')` (= `test.fail()`) → gewünschtes Verhalten prüfen.
- Solange der Bug existiert, scheitert der Test nach `bugOpen` → Playwright meldet ihn als bestanden (erwarteter Fehler).
- Scheitert eine **Voraussetzung** (vor `bugOpen`), ist der Test rot. Das heißt: Setup kaputt, nicht Bug behoben.
- **Nach dem Fix** meldet Playwright „expected to fail, but passed“ (rot). Dann die `bugOpen('Bx')`-Zeile löschen. Der Test bleibt als Regressionstest. Hier Status auf „behoben (Datum, Commit)“ setzen.
- **Diagnose:** `BUGS_SHOW=1 npx playwright test bugs` lässt `test.fail` weg und zeigt, woran jeder Belegtest gerade scheitert. Das ist wichtig, wenn ein Fix die Oberfläche ändert: Ein Belegtest kann dann aus dem falschen Grund weiter „erwartet scheitern“ (Knopf weg, Selektor passt nicht mehr).

Dateien: `tests/app/bugs.spec.js` (ohne Service Worker), `tests/app/bugs-sw.spec.js` (mit echtem `sw.js`).

## Tabelle

| Bug | Kurzbeschreibung | Test (Datei › Name) | Status |
|---|---|---|---|
| B1 | Fertiges Workout wird 1,6 s nach „Abschließen“ durch eine leere Session des nächsten Splits überschrieben | `bugs.spec.js` › B1: abgeschlossenes Workout bleibt erhalten | behoben 09.12.2026 (I0) |
| B2 | Service Worker beantwortet Supabase-POST offline mit gecachter `index.html` (200) → keine Warteschlange, kein Hinweis | `bugs-sw.spec.js` › B2: offline mit aktivem Service Worker → Schreiben landet in _pending_sync oder scheitert sichtbar | behoben 09.12.2026 (I0) |
| B3 | `TODAY` wird nur beim Laden berechnet; bleibt die App offen, landet am nächsten Morgen alles im Vortag | `bugs.spec.js` › B3: Tageswechsel bei offener App – Haken landet im neuen Tag | behoben 09.12.2026 (I0) |
| B4 | Reha-Rückstufung ohne Sperre: jeder Start bei ≥ 3 Symptomtagen stuft alle Tracks eine Stufe zurück | `bugs.spec.js` › B4: Reha-Rückstufung – zwei App-Starts mit gleicher Symptomlage kosten höchstens 1 Stufe | behoben 09.12.2026 (I0) |
| B5 | Lesefehler + keine lokale Kopie → `DEFAULT_PLAN`, `REHA_LIB`, Level 1, XP 0, `SPRINT_DEFAULT` werden hochgeladen bzw. in die Warteschlange gelegt | `bugs.spec.js` › B5: Lesefehler (HTTP 500) + leerer Speicher → keine Default-Seeds nach Supabase · B5: ohne Netz + leerer Speicher → keine Default-Seeds in der Warteschlange | behoben 09.12.2026 (I0) |
| B6 | Split-Wechsel überschreibt die heutige Session ohne Rückfrage, Zurückwechseln stellt nichts wieder her | `bugs.spec.js` › B6: Split-Wechsel löscht keine geloggten Sätze | behoben 09.12.2026 (I0) |
| B7 | Tabs sind vor dem Datenladen bedienbar; Workout-Tab schreibt dann eine leere Session über die gespeicherte | `bugs.spec.js` › B7: Workout-Tab vor dem Datenladen überschreibt die Session nicht | behoben 09.12.2026 (I0) |
| B8 | Last-Writer-Wins ohne Zeitstempel: Änderungen von Claude in Supabase überschreibt die offene App beim nächsten Speichern | `bugs.spec.js` › B8: Änderung von Claude in Supabase geht beim nächsten Speichern der App nicht verloren | offen |
| B9 | Supplements: Einnahme nach Mitternacht setzt das Datum auf „heute“ → kein Reset am Morgen | `bugs.spec.js` › B9: Supplement 22:00 + 01:00 → am nächsten Morgen um 09:00 wieder verfügbar | behoben 09.12.2026 (I0) |
| B10 | `dbRead` ignoriert HTTP-Fehler (401/500): kein Hinweis, stiller Rückfall auf lokal/Defaults | `bugs.spec.js` › B10: HTTP 401 beim Lesen → sichtbarer Hinweis | behoben 09.12.2026 (I0) |
| B11 | Plan-Wochenleiste um einen Tag verschoben (UTC); „Erledigt“ wächst endlos; To-do ohne `date` lässt das Panel hängen | `bugs.spec.js` › B11: Plan-Wochenleiste zeigt ein To-do am richtigen Wochentag (nur Verschiebung; Plan-Tab entfällt in v4 → Test dann mit dem Tab löschen) | offen |
| B12 | Gym-Streak zählt nur Kalendertage → beim 3-Tage-Plan immer 1 | kein Test (Feature entfällt in v4, Checkpoint 1) | offen |
| B13 | Null-Tag-Banner ignoriert Workout, Mobility, Reha | `bugs.spec.js` › B13: Kein Null-Tag-Banner, wenn gestern Workout, Mobility und Reha erledigt wurden | offen |
| B14 | Checklisten speichern den Index statt einer ID (`r_`, `evening_`, `h75`, `heute.body`) | kein Test (Datenmodell; wird in I2/I3 mit der Index→ID-Migration getestet) | offen |
| B15 | Timer zählen Ticks statt Uhrzeit → pausieren bei gesperrtem iPhone, Reload setzt zurück | `bugs.spec.js` › B15: Reha-Timer läuft weiter, während JS pausiert (gesperrtes iPhone) (Deep-Work- und Hauptprojekt-Timer haben dieselbe Ursache) | offen |
| B16 | `planOk` reicht ein passender Split → fehlende Splits ergeben still leere Sessions; analog `reha_plan` mit weniger Levels | kein Test (gewünschtes Verhalten noch offen: Inhalts-Validator kommt in I2, dort testen) | offen |
| B17 | „Workout abschließen“ geht auch ohne Sätze (Rotation springt, `consistency.wo = true`) | `bugs.spec.js` › B17: Abschließen ohne Sätze ist nicht möglich | behoben 09.12.2026 (I0) |
| B18 | SW cacht jede Supabase-GET-Antwort (auch Fehler), Cache wächst unbegrenzt; `cache.put(POST)` wirft | `bugs-sw.spec.js` › B18: Service Worker cacht keine Supabase-Antworten | behoben 09.12.2026 (I0) |
| B19 | Jeder Knie-Check-Tipp lädt die 13 Vortage neu (13 Requests) | `bugs.spec.js` › B19: Knie-Check-Tipp lädt die 13 Vortage nicht neu | offen |
| B20 | Geteilter Debounce-Timer für Top 3 heute/morgen verliert Eingaben; 600-ms-Debounces gehen beim Schließen verloren | `bugs.spec.js` › B20: Schnelle Eingabe in zwei Top-3-Felder verliert nichts (nur geteilter Timer; „App direkt geschlossen“ ist nicht deterministisch testbar) | offen |
| B21 | PR-Pokal 🏆 erscheint nie (Rekord wird vor dem Rendern gesetzt, Vergleich `>`) | `bugs.spec.js` › B21: PR-Pokal erscheint bei neuem Rekord | offen |
| B22 | Gesundheit: Datum in UTC, kein `r.ok`, neueste Zeile egal wie alt | kein Test (gewünschte Tagesgrenze für Health-Daten nicht festgelegt; im Winter weicht das UTC-Datum nur 01:00–04:59 vom logischen Tag ab) | offen |
| B23 | `weeksPostOp` mischt UTC und lokale Zeit | kein Test (laut Audit harmlos) | offen |
| B24 | HTML wird nicht escaped (To-dos, Übungsnamen, Reha-Texte, IDs in `onclick`) | `bugs.spec.js` › B24: Übungsnamen aus dem Plan werden als Text angezeigt (kein HTML) | offen |
| B25 | `init` ohne `try/catch`: kaputtes JSON in localStorage blockiert den ganzen Start | `bugs.spec.js` › B25: kaputtes JSON in localStorage blockiert den Start nicht | offen |
| B26 | localStorage spiegelt jeden Tages-Key für immer → Speicherlimit, `QuotaExceeded` bricht `upsert` ab | kein Test (Speicherlimit nicht sinnvoll und schnell simulierbar) | offen |
| B27 | Chart.js wird synchron im `<head>` vom CDN geladen und blockiert den ersten Render | kein Test (Tests stubben das CDN; Ladezeit nicht deterministisch messbar) | offen |
| B28 | `upsert` ohne Verbindung legt nichts in die Warteschlange → vor dem Verbinden Geschriebenes erreicht Supabase nie | `bugs.spec.js` › B28: Vor dem Verbinden Geschriebenes erreicht Supabase nach dem Verbinden | offen |
| B29 | `abendMood` setzt `energy = mood` (überflüssiges Feld) | kein Test (Datenmodell; `mood_` wird in I3 vom Tageslog ersetzt) | offen |
| B30 | Inhalte widersprechen sich (Wasser 2 L ↔ 4 L, 75 Hard „kein Unterkörper“, feste Lagerhinweise) | kein Test (Inhalt, kein Verhalten; Phase 4) | offen |

## Kandidaten (beim Testen aufgefallen, noch ohne Bug-Nummer im Audit)

| # | Beobachtung | Test |
|---|---|---|
| N1 | Mood-Slider schreibt bei **jedem** `input`-Event sofort (kein Debounce). Beim Ziehen gehen mehrere POSTs parallel raus; kommen sie in anderer Reihenfolge an, bleibt ein Zwischenwert gespeichert. | keiner (Reihenfolge im Netz nicht deterministisch) |
| N2 | `finishWorkout` schreibt erst **nach** mehreren Netz-`await`s in die Zwischenablage. iOS verlangt dafür eine frische Nutzergeste → das Kopieren scheitert dort vermutlich still, die Anzeige sagt trotzdem „Log kopiert“. Verdacht, in Edge nicht prüfbar. | keiner |
| N3 | Endlose CSS-Animationen (Nebel mit großen Radial-Gradients, „atmender“ Orb und Zurück-Knopf). Ohne GPU kosten sie viel CPU (Testlaufzeit −40 %, wenn abgeschaltet); am iPhone wohl Akku. Die Tests schalten sie per Init-Script ab. | keiner |

## Charakterisierungstests (was heute funktioniert und in v4 bleiben muss)

`tabs.spec.js` (jeder Tab, Gesundheit, Navigation) · `heute.spec.js` (Routine, Top 3, morgen, Sprint, schlechter Tag, Null-Tag) · `abend.spec.js` · `reha.spec.js` (Abhaken, Zähler, XP, Knie-Check, Streak) · `workout.spec.js` (Session, Satz-Sheet, Abschließen + Progression, Mobility, Consistency) · `settings.spec.js` · `tracking.spec.js` (Supplements) · `tag.spec.js` (04:59/05:00/00:30) · `sync.spec.js` (Warteschlange ohne SW, Server gewinnt beim Laden).
Wenn v4 Keys oder Oberfläche bewusst ändert (z. B. `wo_plan` → `wo_state`, Tabs → Tag/Training/Körper), werden diese Tests angepasst. Das Verhalten dahinter bleibt.

## Review-Auflagen nach I0 (Regressionstests)

| ID | Kurzbeschreibung | Test | Status |
|---|---|---|---|
| S1 | Warteschlange wurde erst nach dem Laden hochgeladen → Anzeige zeigte alten Server-Stand | `robust.spec.js` › S1 | behoben 09.12.2026 |
| S2 | Fehler nach dem Laden (z. B. kaputter reha_plan) ließ alle Tabs leer | `robust.spec.js` › S2 | behoben 09.12.2026 |
| S3 | Nach Lesefehler ohne lokale Kopie schrieben Nutzeraktionen Default-Objekte (auch über die Warteschlange) | `robust.spec.js` › S3 | behoben 09.12.2026 |
| S5 | Fehltipp auf „Workout abschließen“ war endgültig → Rückfrage | `workout.spec.js`/`bugs.spec.js` (Dialog wird bestätigt) | behoben 09.12.2026 |
