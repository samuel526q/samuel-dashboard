# Regressionen: Bugs B1–B31 und ihre Tests

Quelle: `02 Projects/Samuel Dashboard Upgrade/v4/[C] v4 Audit — Features.md` (Abschnitt 2). Stand 10.12.2026 (v4.1).

> **v4.1:** Die alte Oberfläche (und mit ihr `bugs.spec.js`/`bugs-sw.spec.js`) ist ersetzt. Die Belegtests der v3-App sind entfernt (Git-Historie); jeder Bug ist entweder im neuen Code mit eigenem Test belegt, entfällt mit dem Feature oder ist begründet ohne Test.

## So funktioniert es (v4.1)

- Jeder behobene Bug hat einen Regressionstest, der das **gewünschte** Verhalten prüft. Scheitert er, ist der Bug zurück.
- Die Belegtests mit `bugOpen()` (= erwartetes Scheitern) gab es nur für die alte Oberfläche; sie sind mit der v3-App entfernt (Git-Historie: `tests/app-v3/`).
- Neuer Bug → zuerst ein Test, der ihn zeigt (rot), dann der Fix (grün), dann hier eine Zeile.

Dateien v4.1: `tests/app/*.spec.js` (Oberfläche), `tests/app/sw.spec.js` (mit echtem `sw.js`), `tests/unit/*.test.mjs` (Logik), `tests/sync/*.test.mjs` (Dienst).

## Tabelle

| Bug | Kurzbeschreibung | Test (Datei › Name) | Status |
|---|---|---|---|
| B1 | Fertiges Workout wird 1,6 s nach „Abschließen“ durch eine leere Session des nächsten Splits überschrieben | `bugs.spec.js` › B1: abgeschlossenes Workout bleibt erhalten | behoben 09.12.2026 (I0) |
| B2 | Service Worker beantwortet Supabase-POST offline mit gecachter `index.html` (200) → keine Warteschlange, kein Hinweis | `sw.spec.js` › B2 (v4.1: Haken bleibt in `v4_queue`, Hinweis sichtbar) | behoben (I0), v4.1 neu belegt |
| B3 | `TODAY` wird nur beim Laden berechnet; bleibt die App offen, landet am nächsten Morgen alles im Vortag | `bugs.spec.js` › B3: Tageswechsel bei offener App – Haken landet im neuen Tag | behoben 09.12.2026 (I0) |
| B4 | Reha-Rückstufung ohne Sperre: jeder Start bei ≥ 3 Symptomtagen stuft alle Tracks eine Stufe zurück | `bugs.spec.js` › B4: Reha-Rückstufung – zwei App-Starts mit gleicher Symptomlage kosten höchstens 1 Stufe | behoben 09.12.2026 (I0) |
| B5 | Lesefehler + keine lokale Kopie → `DEFAULT_PLAN`, `REHA_LIB`, Level 1, XP 0, `SPRINT_DEFAULT` werden hochgeladen bzw. in die Warteschlange gelegt | `bugs.spec.js` › B5: Lesefehler (HTTP 500) + leerer Speicher → keine Default-Seeds nach Supabase · B5: ohne Netz + leerer Speicher → keine Default-Seeds in der Warteschlange | behoben 09.12.2026 (I0) |
| B6 | Split-Wechsel überschreibt die heutige Session ohne Rückfrage, Zurückwechseln stellt nichts wieder her | `bugs.spec.js` › B6: Split-Wechsel löscht keine geloggten Sätze | behoben 09.12.2026 (I0) |
| B7 | Tabs sind vor dem Datenladen bedienbar; Workout-Tab schreibt dann eine leere Session über die gespeicherte | `bugs.spec.js` › B7: Workout-Tab vor dem Datenladen überschreibt die Session nicht | behoben 09.12.2026 (I0) |
| B8 | Last-Writer-Wins ohne Zeitstempel: Änderungen von Claude in Supabase überschreibt die offene App beim nächsten Speichern | `tests/unit/app-core.test.mjs` › B8 (Schreiben mit `_rev`, Konflikt → zusammenführen) | behoben 10.12.2026 (I3) |
| B9 | Supplements: Einnahme nach Mitternacht setzt das Datum auf „heute“ → kein Reset am Morgen | `bugs.spec.js` › B9: Supplement 22:00 + 01:00 → am nächsten Morgen um 09:00 wieder verfügbar | behoben 09.12.2026 (I0) |
| B10 | `dbRead` ignoriert HTTP-Fehler (401/500): kein Hinweis, stiller Rückfall auf lokal/Defaults | `bugs.spec.js` › B10: HTTP 401 beim Lesen → sichtbarer Hinweis | behoben 09.12.2026 (I0) |
| B11 | Plan-Wochenleiste um einen Tag verschoben (UTC); „Erledigt“ wächst endlos; To-do ohne `date` lässt das Panel hängen | kein Test (Plan-Tab mit Wochenleiste entfällt in v4.1) | entfällt (v4.1) |
| B12 | Gym-Streak zählt nur Kalendertage → beim 3-Tage-Plan immer 1 | kein Test (Feature „Gym-Streak“ entfällt in v4) | entfällt (v4) |
| B13 | Null-Tag-Banner ignoriert Workout, Mobility, Reha | kein Test (Null-Tag-Banner entfällt in v4.1; Serie steht im Orb) | entfällt (v4.1) |
| B14 | Checklisten speichern den Index statt einer ID (`r_`, `evening_`, `h75`, `heute.body`) | `heute.spec.js` › Abhaken → log_<tag> (Haken nach Item-id) | behoben 10.12.2026 (I3) |
| B15 | Timer zählen Ticks statt Uhrzeit → pausieren bei gesperrtem iPhone, Reload setzt zurück | `heute.spec.js` › B15: Meditation-Timer läuft nach Wanduhr | behoben 10.12.2026 (I3) |
| B16 | `planOk` reicht ein passender Split → fehlende Splits ergeben still leere Sessions; analog `reha_plan` mit weniger Levels | `tests/sync/validate.test.mjs` (Validator prüft Bezüge Workout ↔ Übungen ↔ Plan) | behoben (I2) |
| B17 | „Workout abschließen“ geht auch ohne Sätze (Rotation springt, `consistency.wo = true`) | `bugs.spec.js` › B17: Abschließen ohne Sätze ist nicht möglich | behoben 09.12.2026 (I0) |
| B18 | SW cacht jede Supabase-GET-Antwort (auch Fehler), Cache wächst unbegrenzt; `cache.put(POST)` wirft | `sw.js` › B18 in `sw.spec.js` (App-Module gecacht, keine Supabase-Antworten) | behoben (I0), v4.1 neu belegt |
| B19 | Jeder Knie-Check-Tipp lädt die 13 Vortage neu (13 Requests) | `heute.spec.js` › B19: zweiter Knie-Check-Tipp lädt die Vortage nicht noch einmal | behoben 10.12.2026 (I3) |
| B20 | Geteilter Debounce-Timer für Top 3 heute/morgen verliert Eingaben; 600-ms-Debounces gehen beim Schließen verloren | `tests/unit/app-core.test.mjs` (Warteschlange je Key, Arrays per Merge) + `heute.spec.js` › 3 Punkte | behoben 10.12.2026 (I3) |
| B21 | PR-Pokal 🏆 erscheint nie (Rekord wird vor dem Rendern gesetzt, Vergleich `>`) | `workout.spec.js` › B21 + `tests/unit/workout.test.mjs` › B21 | behoben 10.12.2026 (I4) |
| B22 | Gesundheit: Datum in UTC, kein `r.ok`, neueste Zeile egal wie alt | `koerper.spec.js` › B22: alte Gesundheitswerte werden als alt markiert | behoben 10.12.2026 (I5) |
| B23 | `weeksPostOp` mischt UTC und lokale Zeit | kein Test (v4.1 rechnet beide Daten als lokalen Mittag, `reha.js`) | behoben 10.12.2026 (I3) |
| B24 | HTML wird nicht escaped (To-dos, Übungsnamen, Reha-Texte, IDs in `onclick`) | `daten.spec.js` › To-Do mit HTML im Text wird als Text angezeigt (alle Texte laufen über `esc`) | behoben 10.12.2026 (I3) |
| B25 | `init` ohne `try/catch`: kaputtes JSON in localStorage blockiert den ganzen Start | `tests/unit/app-core.test.mjs` › B25 (kaputtes JSON in localStorage) | behoben 10.12.2026 (I3) |
| B26 | localStorage spiegelt jeden Tages-Key für immer → Speicherlimit, `QuotaExceeded` bricht `upsert` ab | kein Test (v4.1 cacht nur geladene Keys und räumt alte Tage auf: `store.pruneCache`) | behoben 10.12.2026 (I3) |
| B27 | Chart.js wird synchron im `<head>` vom CDN geladen und blockiert den ersten Render | kein Test (v4.1 lädt kein Chart.js mehr; Puls-Kurve ist ein SVG) | behoben 10.12.2026 (I5) |
| B28 | `upsert` ohne Verbindung legt nichts in die Warteschlange → vor dem Verbinden Geschriebenes erreicht Supabase nie | `daten.spec.js` › S1/B28 | behoben 10.12.2026 (I3) |
| B29 | `abendMood` setzt `energy = mood` (überflüssiges Feld) | kein Test (v4.1 speichert `log_<tag>.mood = { stimmung, energie }` getrennt) | behoben 10.12.2026 (I3) |
| B30 | Inhalte widersprechen sich (Wasser 2 L ↔ 4 L, 75 Hard „kein Unterkörper“, feste Lagerhinweise) | kein Test (Inhalt; Wasser und 75 Hard sind in v4.1 raus, Routinen kommen aus `cfg_routines`) | entfällt (v4.1) |
| B31 | Start wartet auf Netz: boot() lud Warteschlange, Inhalte und Tagesdaten nacheinander (je 10 s Timeout), SW war network-first, Schrift blockierte → bei schwachem Netz ~40 s weißer Screen | `start.spec.js` › B31 (×3) · `sw.spec.js` › B31 · `npm run gate` prüft CACHE-Bump | behoben 11.12.2026 |

## Kandidaten (beim Testen aufgefallen, noch ohne Bug-Nummer im Audit)

| # | Beobachtung | Test |
|---|---|---|
| N1 | Mood-Slider schreibt bei **jedem** `input`-Event sofort (kein Debounce). Beim Ziehen gehen mehrere POSTs parallel raus; kommen sie in anderer Reihenfolge an, bleibt ein Zwischenwert gespeichert. | keiner (Reihenfolge im Netz nicht deterministisch) |
| N2 | `finishWorkout` schreibt erst **nach** mehreren Netz-`await`s in die Zwischenablage. iOS verlangt dafür eine frische Nutzergeste → das Kopieren scheitert dort vermutlich still, die Anzeige sagt trotzdem „Log kopiert“. Verdacht, in Edge nicht prüfbar. | keiner |
| N3 | Endlose CSS-Animationen (Nebel mit großen Radial-Gradients, „atmender“ Orb und Zurück-Knopf). Ohne GPU kosten sie viel CPU (Testlaufzeit −40 %, wenn abgeschaltet); am iPhone wohl Akku. Die Tests schalten sie per Init-Script ab. | keiner |

> **v4.1:** N1 behoben (die App schreibt gebündelt und je Key nacheinander mit `_rev`; nur der letzte Stand zählt) · N2 entfällt (kein Kopieren mehr, Claude liest den Spiegel des Sync-Dienstes) · N3 entschärft (nur der Orb auf dem Startbildschirm bewegt sich, per `transform`; andere Bildschirme sind ausgeblendet; bei „Bewegung reduzieren“ steht er still).

## Verhaltenstests v4.1 (was funktionieren muss)

`smoke.spec.js` (Start, Orb, Navigation) · `heute.spec.js` (Tageslinie, Abhaken, Einnahmen, Timer, Abend, Knie-Check, To-Dos, schlechter Tag) · `workout.spec.js` (Warm-up, Sätze, RIR, Rekord, Tausch/Einfügen/Weglassen/Umsortieren nur heute, Abschluss + Progression) · `koerper.spec.js` (Gesundheit, Reha, Trends, Supplements, Warm-ups, Einstellungen → Reha) · `daten.spec.js` (Warteschlange, Konflikte, Lesefehler, Escape) · `sw.spec.js` (Service Worker) · `tests/unit/` (Kernlogik: Tag, Store, Routine; To-Dos; Workout) · `tests/sync/` (Sync-Dienst, Validator, Spiegel).

## Review-Auflagen nach I0 (Regressionstests)

| ID | Kurzbeschreibung | Test | Status |
|---|---|---|---|
| S1 | Warteschlange wurde erst nach dem Laden hochgeladen → Anzeige zeigte alten Server-Stand | `robust.spec.js` › S1 | behoben 09.12.2026 |
| S2 | Fehler nach dem Laden (z. B. kaputter reha_plan) ließ alle Tabs leer | `robust.spec.js` › S2 | behoben 09.12.2026 |
| S3 | Nach Lesefehler ohne lokale Kopie schrieben Nutzeraktionen Default-Objekte (auch über die Warteschlange) | `robust.spec.js` › S3 | behoben 09.12.2026 |
| S5 | Fehltipp auf „Workout abschließen“ war endgültig → Rückfrage | `workout.spec.js`/`bugs.spec.js` (Dialog wird bestätigt) | behoben 09.12.2026 |
