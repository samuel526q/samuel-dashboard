// Prüfung der App-Inhalte (cfg_*). Läuft gleich im Browser (App) und in Node (Sync-Dienst), ohne Abhängigkeiten.
// Inhalte = Daten, die Claude ändert (Routinen, Supplements, Übungen, Workouts, Wochenplan, Reha, Einstellungen).
// Felder mit „_“ am Anfang (nur oberste Ebene) sind Verwaltungsdaten: _rev, _updated_by, _updated_at, _schema, _migriert.
// Fehlertexte sind deutsch und nennen den Pfad, z. B. „workouts[0:lower].bloecke[1].slots[2:squat].ex: Übung „xy“ gibt es nicht“.

/** Reihenfolge beim Hochladen: Ziele von Verweisen zuerst (Übungen vor Workouts, Supplements vor Routinen). */
export const NAMES = ['settings', 'supplements', 'exercises', 'warmups', 'workouts', 'plan', 'routines', 'reha', 'todos', 'kanaele'];
export const LABELS = {
  settings: 'Einstellungen', supplements: 'Supplements', exercises: 'Übungen', workouts: 'Workouts',
  plan: 'Wochenplan', routines: 'Routinen', reha: 'Reha', warmups: 'Warm-ups', todos: 'To-Dos', kanaele: 'Kanäle',
};
/**
 * Schema-Version, die dieser Code versteht. Inhalte tragen `_schema`. Ist `_schema` größer, stammt der Inhalt von einem
 * neueren Stand → App: „App-Update nötig“ (nicht „ungültig“), Dienst: pusht nicht. v4.1 (10.12.2026) = 2.
 * Regel: Ändert sich ein Schema, erst die App deployen, dann die Inhalte pushen.
 */
export const SCHEMA_VERSION = 3; // 3: settings.zuhause, slot.zuhause als Objekt, Equipment „miniband“
/** Wer verweist auf wen (Workout → Übung …). Ändert sich ein Ziel, müssen die Nutzer neu geprüft werden. */
export const REFS = { warmups: ['exercises'], workouts: ['exercises', 'warmups'], plan: ['workouts'], routines: ['supplements', 'exercises'], reha: ['exercises'] };
export const cfgKey = name => `cfg_${name}`;
export const nameOfKey = key => (typeof key === 'string' && key.startsWith('cfg_') && NAMES.includes(key.slice(4))) ? key.slice(4) : null;

export const ZEITEN = ['morgen', 'mittag', 'abend'];
export const WOCHENTAGE = ['mo', 'di', 'mi', 'do', 'fr', 'sa', 'so'];
export const MUSTER = ['squat', 'hinge', 'lunge', 'push', 'pull', 'core', 'plyo', 'iso', 'mobility', 'reha'];
export const EQUIPMENT = ['gym', 'band', 'db', 'kb', 'bw', 'bar', 'miniband'];
export const MODUS = ['hypertrophy', 'strength', 'power', 'iso', 'plyo', 'prehab', 'mobility'];
export const BLOCK_IDS = ['warmup', 'haupt', 'zubehoer', 'isoplyo', 'finisher'];
export const ITEM_TYPES = ['check', 'timer', 'count', 'dose', 'doses', 'flow', 'top3', 'top3_morgen', 'workout', 'mood', 'journal', 'knie'];
/** Reha-Übungs-ids beginnen mit dem Kürzel ihres Tracks (die App leitet den Track daraus ab). */
export const REHA_PREFIX = { ext: 'extension', quad: 'quad', feet: 'feet', flex: 'flexion', hip: 'hip', gait: 'gait' };

const ID = /^[a-z][a-z0-9_]*$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

// ── Mini-Schema ──────────────────────────────────────────────────
const str = (o = {}) => ({ k: 'str', ...o });
const int = (o = {}) => ({ k: 'int', ...o });
const num = (o = {}) => ({ k: 'num', ...o });
const bool = () => ({ k: 'bool' });
const arr = (of, o = {}) => ({ k: 'arr', of, ...o });
const obj = (props, o = {}) => ({ k: 'obj', props, ...o });
const map = (of, o = {}) => ({ k: 'map', of, ...o });
const custom = fn => ({ k: 'custom', fn });
const opt = s => ({ ...s, opt: true });
const nullable = s => ({ ...s, nullable: true });
const id = () => str({ re: ID, hint: 'klein, a–z, 0–9, _' });
const hhmm = () => str({ re: HHMM, hint: 'HH:MM' });
const text = () => str({ min: 1 });

const isPlain = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const show = v => typeof v === 'string' ? `„${v}“` : JSON.stringify(v);

function check(spec, v, path, errs) {
  if (v === undefined) { if (!spec.opt) errs.push(`${path}: fehlt`); return; }
  if (v === null) { if (!spec.nullable) errs.push(`${path}: darf nicht leer (null) sein`); return; }
  switch (spec.k) {
    case 'str':
      if (typeof v !== 'string') return errs.push(`${path}: muss Text sein, ist ${show(v)}`);
      if (spec.min && v.trim().length < spec.min) return errs.push(`${path}: darf nicht leer sein`);
      if (spec.re && !spec.re.test(v)) return errs.push(`${path}: ${show(v)} hat das falsche Format (${spec.hint})`);
      if (spec.enum && !spec.enum.includes(v)) return errs.push(`${path}: ${show(v)} ist nicht erlaubt (erlaubt: ${spec.enum.join(', ')})`);
      return;
    case 'int': case 'num':
      if (typeof v !== 'number' || !Number.isFinite(v) || (spec.k === 'int' && !Number.isInteger(v))) {
        return errs.push(`${path}: muss eine ${spec.k === 'int' ? 'ganze ' : ''}Zahl sein, ist ${show(v)}`);
      }
      if (spec.min != null && v < spec.min) return errs.push(`${path}: ${v} ist zu klein (mind. ${spec.min})`);
      if (spec.max != null && v > spec.max) return errs.push(`${path}: ${v} ist zu groß (max. ${spec.max})`);
      return;
    case 'bool':
      if (typeof v !== 'boolean') errs.push(`${path}: muss true oder false sein, ist ${show(v)}`);
      return;
    case 'arr':
      if (!Array.isArray(v)) return errs.push(`${path}: muss eine Liste sein`);
      if (spec.min && v.length < spec.min) return errs.push(`${path}: braucht mindestens ${spec.min} Eintrag${spec.min > 1 ? 'e' : ''}`);
      v.forEach((x, i) => check(spec.of, x, `${path}[${i}${isPlain(x) && typeof x.id === 'string' ? ':' + x.id : ''}]`, errs));
      return;
    case 'obj':
      if (!isPlain(v)) return errs.push(`${path}: muss ein Objekt { … } sein`);
      for (const [k, s] of Object.entries(spec.props)) check(s, v[k], path ? `${path}.${k}` : k, errs);
      for (const k of Object.keys(v)) {
        if (k in spec.props) continue;
        if (spec.meta && k.startsWith('_')) continue;
        errs.push(`${path ? path + '.' : ''}${k}: unbekanntes Feld (Tippfehler?)`);
      }
      return;
    case 'map':
      if (!isPlain(v)) return errs.push(`${path}: muss ein Objekt { … } sein`);
      if (spec.min && Object.keys(v).length < spec.min) return errs.push(`${path}: braucht mindestens ${spec.min} Eintrag`);
      for (const [k, x] of Object.entries(v)) {
        if (spec.keyRe && !spec.keyRe.test(k)) errs.push(`${path}.${k}: Name hat das falsche Format (klein, a–z, 0–9, _)`);
        check(spec.of, x, `${path}.${k}`, errs);
      }
      return;
    case 'custom': { const e = spec.fn(v); if (e) errs.push(`${path}: ${e}`); return; }
  }
}

// ── Schemas ──────────────────────────────────────────────────────
const REPS = obj({ min: int({ min: 1, max: 100 }), max: int({ min: 1, max: 100 }) });
const DAYS = custom(v => {
  if (['daily', 'training', 'rest'].includes(v)) return null;
  if (Array.isArray(v) && v.length && v.every(d => WOCHENTAGE.includes(d))) return null;
  return `${show(v)} ist nicht erlaubt (daily, training, rest oder Liste aus ${WOCHENTAGE.join(', ')})`;
});

const SCHRITTE = arr(obj({ id: id(), ex: opt(id()), name: opt(text()), dosis: opt(str()), sek: opt(int({ min: 1, max: 3600 })) }), { min: 1 });
/** Zuhause-Variante eines Slots: Übungs-id oder { ex?, saetze?, reps?, sek?, proSeite?, kg?, notiz? } (fehlt ex → gleiche Übung). */
const ZUHAUSE_OBJ = obj({
  ex: opt(id()), saetze: opt(int({ min: 1, max: 10 })), reps: opt(nullable(REPS)), sek: opt(int({ min: 1, max: 3600 })),
  proSeite: opt(bool()), kg: opt(num({ min: 0, max: 500 })), notiz: opt(str()),
});
const ZUHAUSE = custom(v => {
  if (typeof v === 'string') return ID.test(v) ? null : `${show(v)} hat das falsche Format (klein, a–z, 0–9, _)`;
  const e = []; check(ZUHAUSE_OBJ, v, '', e); return e.length ? e.join('; ') : null;
});
const VARIANTEN = map(obj({ minuten: int({ min: 1, max: 120 }), schritte: SCHRITTE }), { keyRe: ID, min: 1 });

const KONTO = () => str({ re: /^[\p{L}\p{N}._-]+$/u, hint: 'Kontoname ohne @' });
const TAG = custom(v => (typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v) ? null : `${show(v)} ist kein Datum (JJJJ-MM-TT)`));

const SCHEMAS = {
  settings: obj({
    aufstehen: hhmm(), tagesgrenze: int({ min: 0, max: 12 }), zeitzone: text(), schlafZiel: opt(hhmm()),
    phasen: obj({ morgen: hhmm(), tag: hhmm(), abend: hhmm() }),
    zuhause: opt(obj({ equipment: arr(str({ enum: EQUIPMENT }), { min: 1 }), kgMax: opt(num({ min: 0, max: 100 })), notiz: opt(str()) })),
  }, { meta: true }),

  supplements: obj({
    items: arr(obj({
      id: id(), name: text(), dosis: opt(str()), kind: str({ enum: ['medication', 'supplement'] }),
      zeiten: arr(str({ enum: ZEITEN }), { min: 1 }), max: opt(int({ min: 1, max: 10 })), cutoff: opt(hhmm()),
      aktiv: bool(), emoji: opt(str()), notiz: opt(str()),
    })),
  }, { meta: true }),

  exercises: obj({
    exercises: arr(obj({
      id: id(), name: text(), muster: str({ enum: MUSTER }), muskeln: arr(text()),
      equipment: arr(str({ enum: EQUIPMENT }), { min: 1 }), modus: str({ enum: MODUS }),
      knie: str({ enum: ['low', 'med', 'high'] }),
      vorgabe: obj({
        saetze: int({ min: 1, max: 10 }), reps: nullable(REPS), sek: opt(int({ min: 1, max: 3600 })),
        proSeite: opt(bool()), pause: opt(int({ min: 0, max: 600 })), tempo: opt(str()),
      }),
      progression: str({ enum: ['double', 'keine', 'zeit'] }),
      cues: opt(arr(text())), alternativen: opt(arr(id())), notiz: opt(str()),
      legacy: opt(obj({ ids: opt(arr(text())), namen: opt(arr(text())) })),
    }), { min: 1 }),
  }, { meta: true }),

  workouts: obj({
    workouts: arr(obj({
      id: id(), name: text(), fokus: opt(str()), minuten: int({ min: 10, max: 180 }), notiz: opt(str()), warmup: opt(id()),
      bloecke: arr(obj({
        id: str({ enum: BLOCK_IDS }),
        slots: arr(obj({
          id: id(), ex: id(), saetze: int({ min: 1, max: 10 }), reps: nullable(REPS), sek: opt(int({ min: 1, max: 3600 })),
          proSeite: opt(bool()), kg: opt(num({ min: 0, max: 500 })), prio: int({ min: 1, max: 3 }),
          zuhause: opt(ZUHAUSE), notiz: opt(str()),
        }), { min: 1 }),
      }), { min: 1 }),
    }), { min: 1 }),
  }, { meta: true }),

  plan: obj({
    wochenziel: int({ min: 1, max: 7 }), reihenfolge: arr(id(), { min: 1 }),
    ort: str({ enum: ['gym', 'zuhause'] }), notiz: opt(str()), entwurf: opt(bool()),
  }, { meta: true }),

  routines: obj({
    blocks: arr(obj({
      id: id(), title: text(), phase: str({ enum: ['morgen', 'tag', 'abend'] }), ab: opt(hhmm()), bis: opt(hhmm()),
      schlaf: opt(bool()), // v4.1: Bedtime-Anzeige am Ende des Blocks (Ziel aus settings.schlafZiel)
      // v4.1: leise Hinweise ohne Knoten, z. B. { id: "koffein", text: "Koffein ab {zeit}", nachAufstehen: 90 }
      hinweise: opt(arr(obj({ id: id(), text: text(), nachAufstehen: opt(int({ min: 0, max: 600 })), bis: opt(hhmm()) }))),
      items: arr(obj({
        id: id(), type: str({ enum: ITEM_TYPES }), label: opt(text()), hint: opt(str()), emoji: opt(str()),
        core: opt(bool()), minuten: opt(int({ min: 1, max: 240 })), ziel: opt(int({ min: 1, max: 50 })),
        ref: opt(id()), zeit: opt(str({ enum: ZEITEN })), days: opt(DAYS),
        dauer: opt(str()), optional: opt(bool()), // v4.1: „2–5 Min“ neben dem Knoten · optional = zählt nicht für den Ring
      })),
    }), { min: 1 }),
    flows: opt(arr(obj({ id: id(), title: text(), varianten: VARIANTEN }))),
    schlechterTag: opt(obj({ items: arr(obj({ id: id(), label: text() }), { min: 1 }) })),
  }, { meta: true }),

  // v4.1: Warm-up-Bibliothek (Körper → Warm-ups, Workout → erster Knoten). entwurf = noch nicht mit Samuel abgestimmt.
  warmups: obj({
    kategorien: arr(obj({
      id: id(), titel: text(), entwurf: opt(bool()), notiz: opt(str()), varianten: VARIANTEN,
    }), { min: 1 }),
  }, { meta: true }),

  // v4.1: offene To-Dos aus „[C] To-Do Liste.md“ (schreibt nur der Sync-Dienst). Haken der App stehen in todo_haken.
  todos: obj({
    quelle: opt(str()),
    items: arr(obj({ id: str({ re: /^t_[a-z0-9]{6,16}$/, hint: 't_ + Kurz-Hash' }), text: text(), gruppe: opt(str()), heute: opt(bool()) })),
  }, { meta: true }),

  // Kanäle und Posting-Plan aus „Code/kanal-werkzeug/kanaele.json“ (schreibt nur der Sync-Dienst). „ist oben“ der App steht in kanal_haken.
  kanaele: obj({
    stand: opt(str()),
    kanaele: arr(obj({
      id: id(), name: text(), sprache: opt(str()), tiktok: opt(KONTO()), youtube: opt(KONTO()), naechster: opt(str()), offen: opt(arr(text())),
      bild: opt(str({ re: /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/, hint: 'data:image/…' })),
    }), { min: 1 }),
    beitraege: arr(obj({
      id: str({ re: /^k_[a-z0-9]{6,16}$/, hint: 'k_ + Kurz-Hash' }), kanal: id(), plattform: str({ enum: ['TikTok', 'YouTube', 'Instagram'] }), titel: text(),
      status: str({ enum: ['idee', 'bau', 'urteil', 'fertig', 'online'] }), tag: opt(TAG), zeit: opt(hhmm()), vorschlag: opt(bool()),
      link: opt(str({ re: /^https:\/\/\S+$/, hint: 'https://…' })), braucht: opt(str()), hinweis: opt(str()), haken_t: opt(str()), texte: opt(map(text())),
    })),
  }, { meta: true }),

  reha: obj({
    schmerzBremse: int({ min: 1, max: 4 }), // Leitplanke 7: ab 4/10 bremsen – Inhalt darf nur strenger machen
    tracks: arr(obj({
      id: id(), icon: str(), name: text(), crit: str(),
      levels: arr(obj({
        unlock: obj({
          minWeek: int({ min: 0, max: 104 }), stdWeek: int({ min: 0, max: 104 }),
          gate: str({ enum: ['none', 'physio', 'arzt'] }), reqSessions: int({ min: 0, max: 500 }),
        }),
        ex: arr(obj({
          id: str({ re: /^[a-z]+_\d+_\d+$/, hint: '<kürzel>_<level>_<nr>, z. B. ext_1_2' }), name: text(), dose: str(),
          prio: bool(), type: str({ enum: ['check', 'timer', 'counter'] }), timer: opt(int({ min: 1, max: 7200 })),
          target: opt(int({ min: 1, max: 20 })), how: str(), poolId: opt(id()),
        }), { min: 1 }),
      }), { min: 1 }),
    }), { min: 1 }),
  }, { meta: true }),
};

const META = obj({
  _rev: opt(int({ min: 1 })), _updated_by: opt(text()), _updated_at: opt(text()), _schema: opt(int({ min: 1 })), _migriert: opt(text()),
});

// ── Inhaltliche Regeln (eindeutige ids, Verweise) ────────────────
const idsOf = list => new Set((Array.isArray(list) ? list : []).map(x => x && x.id).filter(Boolean));
function unique(list, path, errs, what) {
  const seen = new Set();
  (Array.isArray(list) ? list : []).forEach((x, i) => {
    if (!x || typeof x.id !== 'string') return;
    if (seen.has(x.id)) errs.push(`${path}[${i}:${x.id}]: ${what}-id „${x.id}“ kommt doppelt vor`);
    seen.add(x.id);
  });
}

const RULES = {
  kanaele(d, ctx, errs) {
    unique(d.kanaele, 'kanaele', errs, 'Kanal'); unique(d.beitraege, 'beitraege', errs, 'Upload');
    const ids = idsOf(d.kanaele);
    d.beitraege.forEach((b, i) => {
      if (!ids.has(b.kanal)) errs.push(`beitraege[${i}].kanal: Kanal „${b.kanal}“ gibt es nicht (${b.titel})`);
      if (b.status === 'online' && !b.tag) errs.push(`beitraege[${i}].tag: fehlt (online, ${b.titel})`);
    });
  },

  supplements(d, ctx, errs) { unique(d.items, 'items', errs, 'Supplement'); },

  exercises(d, ctx, errs) {
    const list = d.exercises || [];
    unique(list, 'exercises', errs, 'Übungs');
    const ids = idsOf(list);
    list.forEach((e, i) => {
      const p = `exercises[${i}:${e.id}]`;
      const r = e.vorgabe && e.vorgabe.reps;
      if (r && r.min > r.max) errs.push(`${p}.vorgabe.reps: min (${r.min}) ist größer als max (${r.max})`);
      (e.alternativen || []).forEach(a => {
        if (a === e.id) errs.push(`${p}.alternativen: verweist auf sich selbst`);
        else if (!ids.has(a)) errs.push(`${p}.alternativen: Übung „${a}“ gibt es nicht`);
      });
    });
  },

  warmups(d, ctx, errs) {
    const list = d.kategorien || [];
    unique(list, 'kategorien', errs, 'Warm-up');
    const ex = ctx.exercises ? idsOf(ctx.exercises.exercises) : null;
    list.forEach((k, ki) => Object.entries(k.varianten || {}).forEach(([vn, v]) => {
      const steps = (v && v.schritte) || [];
      unique(steps, `kategorien[${ki}:${k.id}].varianten.${vn}.schritte`, errs, 'Schritt');
      steps.forEach((s, si) => {
        const p = `kategorien[${ki}:${k.id}].varianten.${vn}.schritte[${si}:${s.id}]`;
        if (!s.ex && !s.name) errs.push(`${p}: braucht „ex“ (Übungs-id) oder „name“`);
        if (s.ex && ex && !ex.has(s.ex)) errs.push(`${p}.ex: Übung „${s.ex}“ gibt es nicht`);
      });
    }));
  },

  todos(d, ctx, errs) { unique(d.items, 'items', errs, 'To-Do'); },

  workouts(d, ctx, errs) {
    const list = d.workouts || [];
    unique(list, 'workouts', errs, 'Workout');
    const ex = ctx.exercises ? idsOf(ctx.exercises.exercises) : null;
    const wu = ctx.warmups ? idsOf(ctx.warmups.kategorien) : null;
    list.forEach((w, wi) => { if (w.warmup && wu && !wu.has(w.warmup)) errs.push(`workouts[${wi}:${w.id}].warmup: Warm-up „${w.warmup}“ gibt es nicht`); });
    list.forEach((w, wi) => {
      const slots = (w.bloecke || []).flatMap(b => b.slots || []);
      unique(slots, `workouts[${wi}:${w.id}].slots`, errs, 'Slot');
      (w.bloecke || []).forEach((b, bi) => (b.slots || []).forEach((s, si) => {
        const p = `workouts[${wi}:${w.id}].bloecke[${bi}].slots[${si}:${s.id}]`;
        if (s.reps && s.reps.min > s.reps.max) errs.push(`${p}.reps: min (${s.reps.min}) ist größer als max (${s.reps.max})`);
        if (ex && !ex.has(s.ex)) errs.push(`${p}.ex: Übung „${s.ex}“ gibt es nicht in den Übungen`);
        const zid = typeof s.zuhause === 'string' ? s.zuhause : s.zuhause && s.zuhause.ex;
        if (ex && zid && !ex.has(zid)) errs.push(`${p}.zuhause: Übung „${zid}“ gibt es nicht in den Übungen`);
        if (s.zuhause && s.zuhause.reps && s.zuhause.reps.min > s.zuhause.reps.max) errs.push(`${p}.zuhause.reps: min ist größer als max`);
      }));
    });
  },

  plan(d, ctx, errs) {
    const w = ctx.workouts ? idsOf(ctx.workouts.workouts) : null;
    (d.reihenfolge || []).forEach((x, i) => { if (w && !w.has(x)) errs.push(`reihenfolge[${i}]: Workout „${x}“ gibt es nicht`); });
  },

  routines(d, ctx, errs) {
    const blocks = d.blocks || [];
    unique(blocks, 'blocks', errs, 'Block');
    unique(blocks.flatMap(b => b.items || []), 'items', errs, 'Item');
    unique(d.flows, 'flows', errs, 'Flow');
    blocks.forEach((b, bi) => unique(b.hinweise, `blocks[${bi}:${b.id}].hinweise`, errs, 'Hinweis'));
    const flows = idsOf(d.flows);
    const supps = ctx.supplements ? idsOf(ctx.supplements.items) : null;
    const ex = ctx.exercises ? idsOf(ctx.exercises.exercises) : null;
    blocks.forEach((b, bi) => (b.items || []).forEach((it, ii) => {
      const p = `blocks[${bi}:${b.id}].items[${ii}:${it.id}]`;
      const need = (f, why) => { if (it[f] == null) errs.push(`${p}.${f}: fehlt (${why})`); };
      if (['check', 'timer', 'count'].includes(it.type)) need('label', `Typ ${it.type}`);
      if (it.type === 'timer') need('minuten', 'Typ timer');
      if (it.type === 'count') need('ziel', 'Typ count');
      if (it.type === 'dose' || it.type === 'doses') need('zeit', `Typ ${it.type}`);
      if (it.type === 'dose') { need('ref', 'Typ dose → Supplement-id'); if (it.ref && supps && !supps.has(it.ref)) errs.push(`${p}.ref: Supplement „${it.ref}“ gibt es nicht`); }
      if (it.type === 'flow') { need('ref', 'Typ flow → Flow-id'); if (it.ref && !flows.has(it.ref)) errs.push(`${p}.ref: Flow „${it.ref}“ gibt es nicht`); }
    }));
    (d.flows || []).forEach((f, fi) => Object.entries(f.varianten || {}).forEach(([vn, v]) => {
      const steps = (v && v.schritte) || [];
      unique(steps, `flows[${fi}:${f.id}].varianten.${vn}.schritte`, errs, 'Schritt');
      steps.forEach((s, si) => {
        const p = `flows[${fi}:${f.id}].varianten.${vn}.schritte[${si}:${s.id}]`;
        if (!s.ex && !s.name) errs.push(`${p}: braucht „ex“ (Übungs-id) oder „name“`);
        if (s.ex && ex && !ex.has(s.ex)) errs.push(`${p}.ex: Übung „${s.ex}“ gibt es nicht`);
      });
    }));
  },

  reha(d, ctx, errs) {
    const tracks = d.tracks || [];
    unique(tracks, 'tracks', errs, 'Track');
    const all = tracks.flatMap(t => (t.levels || []).flatMap(l => l.ex || []));
    unique(all, 'ex', errs, 'Reha-Übungs');
    const ex = ctx.exercises ? idsOf(ctx.exercises.exercises) : null;
    tracks.forEach((t, ti) => (t.levels || []).forEach((l, li) => (l.ex || []).forEach((e, ei) => {
      const p = `tracks[${ti}:${t.id}].levels[${li}].ex[${ei}:${e.id}]`;
      const pre = String(e.id).split('_')[0];
      if (REHA_PREFIX[pre] !== t.id) errs.push(`${p}.id: Kürzel „${pre}“ passt nicht zum Track „${t.id}“`);
      if (e.type === 'timer' && e.timer == null) errs.push(`${p}.timer: fehlt (Typ timer, Sekunden)`);
      if (e.type === 'counter' && e.target == null) errs.push(`${p}.target: fehlt (Typ counter)`);
      if (e.poolId && ex && !ex.has(e.poolId)) errs.push(`${p}.poolId: Übung „${e.poolId}“ gibt es nicht`);
    })));
  },
};

// ── API ──────────────────────────────────────────────────────────
/** Präfix der Fehlermeldung, wenn ein Inhalt neuer ist als dieser Code (App-Update bzw. Dienst-Neustart nötig). */
export const NEUER_SCHEMA = 'Neueres Schema';
export const istNeueresSchema = fehler => Array.isArray(fehler) && fehler.length === 1 && String(fehler[0]).startsWith(NEUER_SCHEMA);
/**
 * Prüft einen Inhalt. `ctx` = andere Inhalte ({ exercises, workouts, supplements }) für Verweise;
 * fehlt ein Ziel in ctx, wird der Verweis nicht geprüft. Gibt eine Liste deutscher Fehlertexte zurück (leer = gültig).
 */
export function validate(name, data, ctx = {}) {
  if (!SCHEMAS[name]) return [`unbekannter Inhalt „${name}“ (erlaubt: ${NAMES.join(', ')})`];
  const errs = [];
  if (isPlain(data) && Number.isInteger(data._schema) && data._schema > SCHEMA_VERSION) {
    return [`${NEUER_SCHEMA}: Inhalt hat Schema ${data._schema}, dieser Stand kennt nur bis ${SCHEMA_VERSION}`];
  }
  check(SCHEMAS[name], data, '', errs);
  if (!isPlain(data)) return errs;
  const meta = {};
  for (const k of Object.keys(data)) if (k.startsWith('_') && k in META.props) meta[k] = data[k];
  check(META, meta, '', errs);
  if (!errs.length) RULES[name]?.(data, ctx, errs);
  return errs.map(e => e.replace(/^\./, ''));
}

/** Prüft alle vorhandenen Inhalte gemeinsam (inkl. Verweise untereinander). `contents` = { name: daten | undefined }. */
export function validateAll(contents) {
  const fehler = {};
  for (const n of NAMES) if (contents[n] !== undefined) fehler[n] = validate(n, contents[n], contents);
  return { ok: Object.values(fehler).every(f => !f.length), fehler };
}

/** Kopie ohne Verwaltungsfelder (_rev, _updated_at …) auf oberster Ebene. */
export function stripMeta(data) {
  if (!isPlain(data)) return data;
  const out = {};
  for (const [k, v] of Object.entries(data)) if (!k.startsWith('_')) out[k] = v;
  return out;
}

/** JSON mit sortierten Objekt-Schlüsseln → gleicher Inhalt = gleicher Text (für Vergleiche und Hashes). */
export function stableStringify(v) {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  if (isPlain(v)) return `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${stableStringify(v[k])}`).join(',')}}`;
  return JSON.stringify(v === undefined ? null : v);
}

/** Gleicher Inhalt, Verwaltungsfelder egal? */
export const sameContent = (a, b) => stableStringify(stripMeta(a)) === stableStringify(stripMeta(b));

/** Kurzbeschreibung für Settings und Status, z. B. „27 Übungen“. */
export function describe(name, d) {
  if (!isPlain(d)) return '–';
  const n = (x, one, many) => `${(x || []).length} ${(x || []).length === 1 ? one : many}`;
  switch (name) {
    case 'settings': return `Aufstehen ${d.aufstehen || '?'}`;
    case 'supplements': return `${(d.items || []).filter(i => i.aktiv).length} aktiv · ${n(d.items, 'Eintrag', 'Einträge')}`;
    case 'exercises': return n(d.exercises, 'Übung', 'Übungen');
    case 'workouts': return n(d.workouts, 'Workout', 'Workouts');
    case 'plan': return `${d.entwurf ? 'Entwurf · ' : ''}${d.wochenziel}×/Woche · ${(d.reihenfolge || []).join(' → ')}`;
    case 'routines': return `${n(d.blocks, 'Block', 'Blöcke')} · ${(d.blocks || []).reduce((a, b) => a + (b.items || []).length, 0)} Items`;
    case 'reha': return `${n(d.tracks, 'Track', 'Tracks')} · Schmerzbremse ab ${d.schmerzBremse}/10`;
    case 'warmups': return n(d.kategorien, 'Kategorie', 'Kategorien');
    case 'todos': return `${(d.items || []).length} offen`;
    case 'kanaele': return `${n(d.kanaele, 'Kanal', 'Kanäle')} · ${(d.beitraege || []).filter(b => b.status === 'online').length} online`;
    default: return '';
  }
}
