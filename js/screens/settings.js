// Einstellungen: Verbindung, Inhalte & Sync, Status, Neu laden. Leise Linie statt Karten.
import { NAMES, LABELS, problems, heartbeatInfo, ago } from '../core/content.js';
import { kurz, shift } from '../core/day.js';
import * as Reha from '../features/reha.js';
import { esc, $ } from '../ui/dom.js';
import { sunSvg, tabSonne } from '../ui/sigil.js';
import { zeile, sektion } from '../ui/zeile.js';
import { WAHL, aktuell, setze } from '../ui/look.js';

function skeleton() {
  const el = $('#s-settings');
  if (!el.firstElementChild) el.innerHTML = '<div class="scroll" id="sc-settings"><div class="line" id="ln-settings"></div></div>';
}

export function render(A) {
  skeleton();
  const cfg = A.getCfg(), res = A.res || { status: {} };
  const verbunden = !!(cfg.url && cfg.key);
  const pr = A.res ? problems(A.res) : [];
  const hb = heartbeatInfo(res.heartbeat);
  // Statuszeile: Name (Handschrift) + eine Mono-Detailzeile; leiser Ring = ok, roter Ring = braucht Aufmerksamkeit
  const row = (ok, text, r = '') => `<div class="set-z${ok ? '' : ' warn'}"><span class="set-k"></span><div><div class="set-n">${text}</div>${r ? `<div class="zr-d">${r}</div>` : ''}</div></div>`;
  const inhalte = NAMES.map(n => {
    const s = res.status[n] || { quelle: 'fehlt' };
    const quelle = s.quelle === 'server' ? '' : s.quelle === 'cache' ? 'gespeicherter stand' : 'fehlt';
    const wer = s.by ? `${s.by === 'claude' ? 'claude' : esc(s.by)}${s.at ? `, ${ago(s.at)}` : ''}` : '';
    return row(s.quelle === 'server', esc(LABELS[n] || n), [s.text ? esc(s.text) : '', quelle, s.rev != null ? `rev ${s.rev}` : '', wer].filter(Boolean).join(' · '));
  }).join('');
  const pend = A.store ? A.store.pending() : 0;
  const syncOk = !pend && !(A.store && A.store.error);
  A.ui.sekDef = A.ui.sekDef || {}; A.ui.sekDef.settings = verbunden ? null : 'verbindung';
  const verb = `<p class="zr-info">${verbunden ? `verbunden mit supabase${A.loadError ? ` · offline (${esc(A.loadError)}), letzter stand aktiv` : ''}` : 'noch nicht verbunden'}</p>
      <div class="lbl">supabase-url</div>
      <input class="field" id="set-url" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://….supabase.co" value="${esc(cfg.url)}" aria-label="Supabase-URL">
      <div class="lbl">schlüssel (anon key)</div>
      <input class="field" id="set-key" type="password" autocomplete="off" spellcheck="false" placeholder="anon key" value="${esc(cfg.key)}" aria-label="Supabase-Key">
      <button class="zr-more" data-act="set-save"><u>speichern und neu laden</u></button>`;
  const inh = `${inhalte}${row(!hb.warn, esc(hb.text))}${pr.map(p => `<p class="warn-l">${esc(p)}</p>`).join('')}`;
  const sync = `${row(syncOk, pend ? `${pend} änderung${pend === 1 ? '' : 'en'} warten` : 'alles gesynct')}
      ${A.store && A.store.error ? `<p class="warn-l">${esc(A.store.error)}</p>` : ''}
      <button class="zr-more" data-act="set-sync"><u>jetzt syncen</u></button><button class="zr-more" data-act="set-reload"><u>neu laden</u></button>`;
  const aus = Object.entries(WAHL).map(([k, w]) => `<div class="lbl">${w.titel}</div><div class="pick" role="group">${Object.entries(w.werte).map(([v, l]) => `<button class="${aktuell(k) === v ? 'on' : ''}" data-act="set-look" data-k="${k}" data-v="${v}" aria-pressed="${aktuell(k) === v}">${l}</button>`).join('')}</div>`).join('');
  const rh = rehaHtml(A);
  $('#ln-settings').innerHTML = `
    <div class="head small"><button class="head-orb sun-head" data-act="home" aria-label="Zurück zum Sternbild">${tabSonne('settings')}</button><div><h1>einstellungen</h1><div class="h-sub">app ${esc(A.version)} · ${esc(kurz(A.tag))}</div></div></div>
    ${sektion(A, 'settings', { id: 'verbindung', titel: 'verbindung', status: verbunden ? (A.loadError ? 'offline' : 'verbunden') : 'nicht verbunden', body: verb, def: A.ui.sekDef.settings })}
    ${sektion(A, 'settings', { id: 'aussehen', titel: 'aussehen', status: WAHL.look.werte[aktuell('look')], body: aus, def: A.ui.sekDef.settings })}
    ${sektion(A, 'settings', { id: 'inhalte', titel: 'inhalte', status: pr.length ? `${pr.length} prüfen` : 'alle gültig', body: inh, def: A.ui.sekDef.settings })}
    ${sektion(A, 'settings', { id: 'sync', titel: 'sync', status: pend ? `${pend} warten` : 'alles gesynct', body: sync, def: A.ui.sekDef.settings })}
    ${rh ? sektion(A, 'settings', { id: 'reha', titel: 'reha', status: rh.status, body: rh.body, def: A.ui.sekDef.settings }) : ''}
    <div class="tail"></div>`;
}

// Reha: Freigaben von Physio/Arzt und manuelle Rückstufung (wie bisher unter Einstellungen), Verlauf der Level-Wechsel
function rehaHtml(A) {
  const plan = A.content.reha;
  if (!plan) return null;
  const tr = A.store.get('reha_tracks') && A.store.get('reha_tracks').tracks ? A.store.get('reha_tracks') : Reha.defaultTracks(plan, A.tag);
  const g = tr.gates || {};
  const ask = A.ui.rhDemote;
  const tracks = plan.tracks.map(t => {
    const st = tr.tracks[t.id] || { level: 1 };
    const body = ask === t.id ? `<button class="zr-more" data-act="rh-demote-ja" data-t="${esc(t.id)}"><u>ja, level ${st.level - 1}</u></button><button class="zr-more" data-act="rh-demote" data-t="">nein</button>` : '';
    return `<div class="set-z${ask === t.id ? ' open' : ''}"><span class="set-k"></span><div><div class="set-n">${esc(t.name)}</div><div class="zr-d">level ${st.level}${st.demotedAt ? ` · zurückgestuft ${esc(kurz(st.demotedAt))}` : ''}${st.level > 1 && ask !== t.id ? ` · <button class="set-a" data-act="rh-demote" data-t="${esc(t.id)}">level runter</button>` : ''}</div>${body}</div></div>`;
  }).join('');
  const hist = (tr.history || []).slice(-5).reverse().map(h => `<div class="zr-d">${esc(kurz(h.date || A.tag))} · ${esc((plan.tracks.find(t => t.id === h.track) || {}).name || h.track)} ${h.from} → ${h.to}${h.reason ? ` · ${esc(h.reason)}` : ''}</div>`).join('');
  const gate = (k, name) => zeile({ key: `gate|${k}`, act: 'rh-gate', data: { g: k }, label: name, detail: g[k] ? 'erteilt' : '', done: !!g[k], open: A.ui.rhGate === k,
    body: `<button class="zr-more" data-act="rh-gate-ja" data-g="${k}"><u>ja, erteilen</u></button><button class="zr-more" data-act="rh-gate-nein">nein</button>` });
  return { status: `${['physio', 'arzt'].filter(k => g[k]).length}/2 freigaben`, body: `${gate('physio', 'physio-freigabe')}${gate('arzt', 'arzt-freigabe')}
      <div class="lbl">level je track</div>${tracks}
      <div class="lbl">zuletzt geändert</div>${hist || '<div class="zr-d">noch keine level-wechsel</div>'}
      <div class="zr-d">schmerzbremse: über ${Reha.bremse(plan)}/10 kein level hoch</div>` };
}

export function init(A) {
  const tracks = () => structuredClone(A.store.get('reha_tracks') && A.store.get('reha_tracks').tracks ? A.store.get('reha_tracks') : Reha.defaultTracks(A.content.reha, A.tag));
  // Freigabe erteilen nur mit Rückfrage (kann sofort ein Level freigeben); zurücknehmen direkt
  A.actions['rh-gate'] = el => {
    const cur = tracks().gates || {};
    if (!cur[el.dataset.g]) { A.ui.rhGate = el.dataset.g; A.render(true); return; }
    const tr = tracks(); tr.gates[el.dataset.g] = false; A.store.set('reha_tracks', tr); A.render(true);
  };
  A.actions['rh-gate-nein'] = () => { A.ui.rhGate = null; A.render(true); };
  A.actions['rh-gate-ja'] = el => {
    A.ui.rhGate = null;
    const tr = tracks(); tr.gates = tr.gates || { physio: false, arzt: false };
    tr.gates[el.dataset.g] = true;
    // Freigabe erteilt → gleich prüfen, ob ein Level jetzt frei ist (gleiche Regel wie nach dem Knie-Check)
    const tage = Array.from({ length: 14 }, (_, i) => shift(A.tag, i - 13));
    const chron = tage.map(t => ({ tag: t, data: A.store.get(Reha.KEY(t)) || null }));
    if (tr.gates[el.dataset.g] && chron.every(c => A.store.known(Reha.KEY(c.tag)))) A.ui.rehaNotices = Reha.evaluate(A.content.reha, tr, chron, A.tag).concat(A.ui.rehaNotices || []);
    A.store.set('reha_tracks', tr); A.render(true);
  };
  A.actions['rh-demote'] = el => { A.ui.rhDemote = el.dataset.t || null; A.render(true); };
  A.actions['rh-demote-ja'] = el => {
    const tr = tracks(); const st = tr.tracks[el.dataset.t]; A.ui.rhDemote = null;
    if (st && st.level > 1) {
      st.level--; st.sessions = 0; st.demotedAt = A.tag;
      (tr.history = tr.history || []).push({ date: A.tag, track: el.dataset.t, from: st.level + 1, to: st.level, reason: 'manuell' });
      A.store.set('reha_tracks', tr);
    }
    A.render(true);
  };
  A.actions['set-look'] = el => { setze(el.dataset.k, el.dataset.v); A.render(true); };
  A.actions['set-save'] = () => {
    const url = $('#set-url').value.trim(), key = $('#set-key').value.trim();
    if (url) localStorage.setItem('sb_url', url); else localStorage.removeItem('sb_url');
    if (key) localStorage.setItem('sb_key', key); else localStorage.removeItem('sb_key');
    location.reload();
  };
  A.actions['set-sync'] = async () => { await A.store.flush(); await A.refresh(); };
  A.actions['set-reload'] = async () => {
    // Neue Version komplett laden lassen, dann gezielt aktivieren (der SW wartet sonst bis zum nächsten Start)
    try {
      const r = await navigator.serviceWorker?.getRegistration();
      if (r) {
        await r.update();
        const w = r.installing;
        if (w) await new Promise(ok => { w.addEventListener('statechange', () => { if (w.state !== 'installing') ok(); }); setTimeout(ok, 15_000); });
        if (r.waiting) {
          const da = new Promise(ok => { navigator.serviceWorker.addEventListener('controllerchange', ok, { once: true }); setTimeout(ok, 5_000); });
          r.waiting.postMessage('aktivieren'); await da;
        }
      }
    } catch { /* egal */ }
    location.reload();
  };
}
