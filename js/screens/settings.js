// Einstellungen: Verbindung, Inhalte & Sync, Status, Neu laden. Leise Linie statt Karten.
import { NAMES, LABELS, problems, heartbeatInfo, ago } from '../core/content.js';
import { kurz, shift } from '../core/day.js';
import * as Reha from '../features/reha.js';
import { esc, $ } from '../ui/dom.js';
import { sunSvg, echo } from '../ui/sigil.js';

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
  const row = (on, text, r = '') => `<div class="set-row${on ? ' on' : ' off'}">${text}${r ? `<small>${r}</small>` : ''}</div>`;
  const inhalte = NAMES.map(n => {
    const s = res.status[n] || { quelle: 'fehlt' };
    const quelle = s.quelle === 'server' ? '' : s.quelle === 'cache' ? 'gespeicherter Stand' : 'fehlt';
    const wer = s.by ? `${s.by === 'claude' ? 'Claude' : esc(s.by)}${s.at ? `, ${ago(s.at)}` : ''}` : '';
    return row(s.quelle === 'server', `${esc(LABELS[n] || n)}${s.text ? ` · ${esc(s.text)}` : ''}`, [quelle, s.rev != null ? `rev ${s.rev}` : '', wer].filter(Boolean).join(' · '));
  }).join('');
  const pend = A.store ? A.store.pending() : 0;
  $('#ln-settings').innerHTML = `
    <div class="head small"><span class="head-orb sun-head">${sunSvg()}</span><div><h1>Einstellungen</h1>${echo('Einstellungen')}<div class="h-sub">App ${esc(A.version)} · ${esc(kurz(A.tag))}</div></div></div>
    <div class="mark lit">Verbindung</div>
    <div class="para on-line">
      ${verbunden ? `Verbunden mit Supabase${A.loadError ? ` · <b>offline</b> (${esc(A.loadError)}), letzter Stand aktiv` : ''}.` : 'Noch nicht verbunden. URL und Key aus deinem Supabase-Projekt eintragen.'}
      <div class="lbl">Supabase-URL</div>
      <input class="field" id="set-url" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://….supabase.co" value="${esc(cfg.url)}" aria-label="Supabase-URL">
      <div class="lbl">Schlüssel (anon key)</div>
      <input class="field" id="set-key" type="password" autocomplete="off" spellcheck="false" placeholder="anon key" value="${esc(cfg.key)}" aria-label="Supabase-Key">
      <div class="acts"><button class="act go" data-act="set-save">→ speichern und neu laden</button></div>
    </div>
    <div class="mark lit">Inhalte & Sync</div>
    <div class="para on-line">
      ${inhalte}
      ${row(!hb.warn, esc(hb.text))}
      ${pr.length ? pr.map(p => `<p class="warn-l">${esc(p)}</p>`).join('') : '<p class="quiet">Alle Inhalte gültig.</p>'}
      <p class="quiet">Inhalte (Routinen, Übungen, Plan, To-Dos) pflegt Claude am Laptop. Die App liest sie nur.</p>
    </div>
    <div class="mark lit">Status</div>
    <div class="para on-line">
      ${row(!pend && !(A.store && A.store.error), pend ? `${pend} Änderung${pend === 1 ? '' : 'en'} warten auf Sync` : 'Alles gesynct')}
      ${A.store && A.store.error ? `<p class="warn-l">${esc(A.store.error)}</p>` : ''}
      <div class="acts"><button class="act" data-act="set-sync"><u>jetzt syncen</u></button><button class="act" data-act="set-reload"><u>neu laden</u></button></div>
    </div>
    ${rehaHtml(A)}
    <div class="tail"></div>`;
}

// Reha: Freigaben von Physio/Arzt und manuelle Rückstufung (wie bisher unter Einstellungen), Verlauf der Level-Wechsel
function rehaHtml(A) {
  const plan = A.content.reha;
  if (!plan) return '';
  const tr = A.store.get('reha_tracks') && A.store.get('reha_tracks').tracks ? A.store.get('reha_tracks') : Reha.defaultTracks(plan, A.tag);
  const g = tr.gates || {};
  const ask = A.ui.rhDemote;
  const tracks = plan.tracks.map(t => {
    const st = tr.tracks[t.id] || { level: 1 };
    return `<div class="set-row plain"><span>${esc(t.name)} <small>Level ${st.level}${st.demotedAt ? ` · zurückgestuft ${esc(kurz(st.demotedAt))}` : ''}</small></span>
      ${st.level > 1 ? (ask === t.id ? `<span><button class="act" data-act="rh-demote-ja" data-t="${esc(t.id)}"><u>ja, Level ${st.level - 1}</u></button> <button class="act q" data-act="rh-demote" data-t="">nein</button></span>`
        : `<button class="act q" data-act="rh-demote" data-t="${esc(t.id)}">Level runter</button>`) : ''}</div>`;
  }).join('');
  const hist = (tr.history || []).slice(-5).reverse().map(h => `<div class="quiet">${esc(kurz(h.date || A.tag))} · ${esc((plan.tracks.find(t => t.id === h.track) || {}).name || h.track)} ${h.from} → ${h.to}${h.reason ? ` · ${esc(h.reason)}` : ''}</div>`).join('');
  const gate = (k, name) => A.ui.rhGate === k
    ? `<div class="sub-nd ask"><i></i>${name} jetzt erteilen? Danach kann sofort ein Level frei werden.</div><div class="acts"><button class="act" data-act="rh-gate-ja" data-g="${k}"><u>ja, erteilen</u></button><button class="act q" data-act="rh-gate-nein">nein</button></div>`
    : `<button class="sub-nd${g[k] ? ' on' : ''}" data-act="rh-gate" data-g="${k}" aria-pressed="${!!g[k]}"><i></i>${name}<span class="r">${g[k] ? 'erteilt' : 'tippen\u00a0=\u00a0erteilen'}</span></button>`;
  return `<div class="mark lit">Reha</div>
    <div class="para on-line">
      <div class="lbl">Freigaben</div>${gate('physio', 'Physio-Freigabe')}${gate('arzt', 'Arzt-Freigabe')}
      <div class="lbl">Level je Track</div>${tracks}
      ${plan.tracks.some(t => ((tr.tracks[t.id] || {}).level || 1) > 1) ? '' : '<div class="quiet">Level runter geht ab Level 2.</div>'}
      <div class="lbl">Zuletzt geändert</div>${hist || '<div class="quiet">Noch keine Level-Wechsel.</div>'}
      <p class="quiet">Schmerzbremse: über ${Reha.bremse(plan)}/10 geht kein Level hoch.</p>
    </div>`;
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
