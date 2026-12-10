// Einstellungen: Verbindung, Inhalte & Sync, Status, Neu laden. Leise Linie statt Karten.
import { NAMES, LABELS, problems, heartbeatInfo, ago } from '../core/content.js';
import { kurz } from '../core/day.js';
import { esc, $ } from '../ui/dom.js';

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
    <div class="head small"><span class="head-orb knot-head"></span><div><h1>Einstellungen</h1><div class="h-sub">App ${esc(A.version)} · ${esc(kurz(A.tag))}</div></div></div>
    <div class="mark lit">Verbindung</div>
    <div class="para on-line">
      ${verbunden ? `Verbunden mit Supabase${A.loadError ? ` · <b>offline</b> (${esc(A.loadError)}), letzter Stand aktiv` : ''}.` : 'Noch nicht verbunden. URL und Key aus deinem Supabase-Projekt eintragen.'}
      <input class="field" id="set-url" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://….supabase.co" value="${esc(cfg.url)}" aria-label="Supabase-URL">
      <input class="field" id="set-key" type="password" autocomplete="off" spellcheck="false" placeholder="anon key" value="${esc(cfg.key)}" aria-label="Supabase-Key">
      <div class="acts"><button class="act" data-act="set-save"><u>speichern und neu laden</u></button></div>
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
    <div class="mark lit">Übergang</div>
    <div class="para on-line">Bis Workout und Körper fertig umgebaut sind, gibt es die bisherige App noch hier:
      <div class="acts"><a class="act q" href="alt.html"><u>bisherige Ansicht öffnen</u></a></div></div>
    <div class="tail"></div>`;
}

export function init(A) {
  A.actions['set-save'] = () => {
    const url = $('#set-url').value.trim(), key = $('#set-key').value.trim();
    if (url) localStorage.setItem('sb_url', url); else localStorage.removeItem('sb_url');
    if (key) localStorage.setItem('sb_key', key); else localStorage.removeItem('sb_key');
    location.reload();
  };
  A.actions['set-sync'] = async () => { await A.store.flush(); await A.refresh(); };
  A.actions['set-reload'] = async () => {
    try { const r = await navigator.serviceWorker?.getRegistration(); await r?.update(); } catch { /* egal */ }
    location.reload();
  };
}
