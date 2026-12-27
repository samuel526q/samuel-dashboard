// Kanäle: Posting-Plan als Raster (Kanäle × Tage), Kanalübersicht und Vorrat. Inhalte: cfg_kanaele (pflegt Claude).
// Die App schreibt nur „ist oben“ nach kanal_haken; der Sync-Dienst trägt es in die Quelle ein (haken_t = schon übernommen).
// Bedeutung über Form: gefüllt = online · Ring = fest geplant · gestrichelt = Vorschlag · roter Ring = heute dran.
import { WT, noon, shift, ymd, logicalDay, kurz } from '../core/day.js';
import { esc, haptic, $ } from '../ui/dom.js';
import { tabSonne } from '../ui/sigil.js';

const ANSICHTEN = [['plan', 'plan'], ['kanaele', 'kanäle'], ['vorrat', 'vorrat']];
const ART = { fertig: 'video fertig', urteil: 'wartet auf dich', idee: 'noch nicht gebaut', bau: 'im bau' };
const HOCHLADEN = { YouTube: 'https://studio.youtube.com/', TikTok: 'https://www.tiktok.com/tiktokstudio/upload', Instagram: 'https://www.instagram.com/' };
const nachZeit = (a, b) => ((a.tag || '9') + (a.zeit || '99')).localeCompare((b.tag || '9') + (b.zeit || '99'));

/** Uploads mit eingerechneten App-Haken: `on` = online, `tipp` = zuletzt in der App abgehakt (ISO) oder null. */
export function uploads(A) {
  const haken = (A.store.get('kanal_haken') || {}).items || {};
  return ((A.content.kanaele && A.content.kanaele.beitraege) || []).map(b => {
    const h = haken[b.id], neu = !!(h && h.t && h.t > (b.haken_t || ''));
    const on = neu ? !h.rueckgaengig : b.status === 'online';
    const tipp = on ? (neu ? h.t : b.haken_t || null) : null;
    return { ...b, plan: b.tag, tag: neu && on && b.status !== 'online' ? ymd(new Date(h.t)) : b.tag, on, tipp };
  });
}
const istDran = (A, b) => !b.on && b.tag === A.tag;
/** Zeile unter dem Orb im Sternbild. */
export function kurzstand(A) {
  const bs = uploads(A);
  if (!bs.length) return '';
  const n = bs.filter(b => istDran(A, b)).length;
  if (n) return `${n} heute dran`;
  const nx = bs.filter(b => !b.on && b.tag > A.tag).sort(nachZeit)[0];
  return nx ? `nächster ${kurz(nx.tag)}` : 'nichts geplant';
}

const form = (A, b) => (b.on ? 'on' : istDran(A, b) ? 'dran' : b.vorschlag ? 'vor' : '');
const marke = (A, b) => `<span class="kn-m ${form(A, b)}">${esc(b.plattform[0])}</span>`;
const bild = k => `<span class="kn-ava">${k.bild ? `<img src="${esc(k.bild)}" alt="">` : `<b>${esc(k.name[0])}</b>`}${/_de$/.test(k.id) ? '<i>de</i>' : ''}</span>`;
const link = (url, t) => `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(t)}</a>`;
const titel = t => `<h2 class="kn-sek">${t}</h2>`;

function raster(A, ks, bs) {
  const tage = Array.from({ length: 10 }, (_, i) => shift(A.tag, i - 2)), jetzt = t => (t === A.tag ? ' jetzt' : '');
  const punkt = b => `<button class="kn-m ${form(A, b)}" data-act="kn-zu" data-id="${esc(b.id)}" aria-label="${esc(`${b.titel}, ${b.plattform}, ${kurz(b.tag)}${b.on ? ', online' : ''}`)}">${esc(b.plattform[0])}</button>`;
  return `<div class="kn-raster"><span></span>${tage.map(t => `<div class="kn-tag${jetzt(t)}">${WT[noon(t).getDay()]}<b>${noon(t).getDate()}</b></div>`).join('')}
    ${ks.map(k => `<button class="kn-wer" data-act="kn-kanal" data-id="${esc(k.id)}" aria-label="${esc(k.name)}">${bild(k)}</button>${tage.map(t => `<div class="kn-zelle${jetzt(t)}">${bs.filter(b => b.kanal === k.id && b.tag === t).sort((a, b) => b.on - a.on || nachZeit(a, b)).map(punkt).join('')}</div>`).join('')}`).join('')}</div>
    <p class="kn-leg"><span><i class="kn-m on"></i>online</span><span><i class="kn-m"></i>fest</span><span><i class="kn-m vor"></i>vorschlag</span><span><i class="kn-m dran"></i>heute dran</span><span>t tiktok · y youtube</span></p>`;
}

function zeile(A, b, gross) {
  const k = A.content.kanaele.kanaele.find(x => x.id === b.kanal), auf = A.ui.kn.auf === b.id, kop = A.ui.kn.kopiert;
  const knopf = (act, t, d = '', cls = '') => `<button class="${cls}" data-act="${act}" data-id="${esc(b.id)}"${d}>${esc(t)}</button>`;
  const tun = b.on
    ? (b.link ? link(b.link, 'video ansehen') : '') + (b.tipp ? knopf('kn-oben', 'doch nicht oben') : '')
    : (b.status === 'fertig' ? link(HOCHLADEN[b.plattform], `${b.plattform} öffnen`) : '')
      + Object.keys(b.texte || {}).map(n => { const da = kop === `${b.id}|${n}`; return knopf('kn-kop', da ? `${n} ist kopiert` : `${n} kopieren`, ` data-n="${esc(n)}"`); }).join('')
      + knopf('kn-oben', 'ist oben', '', 'haupt');
  const zeit = [gross ? '' : b.tag ? kurz(b.tag) : 'offen', b.on ? '' : b.zeit].filter(Boolean).map(esc).join('<br>');
  return `<div class="kn-z${gross ? ' gross' : ''}${b.on ? ' fertig' : ''}" id="kn-${esc(b.id)}">
    <button class="kn-k" data-act="kn-auf" data-id="${esc(b.id)}" aria-expanded="${auf}">${marke(A, b)}<span class="kn-n"><b>${esc(b.titel)}</b><small>${esc(k ? k.name : b.kanal)} · ${b.on ? 'online' : ART[b.status] || ''}</small></span><span class="kn-r">${zeit}</span></button>
    ${auf ? `<div class="kn-b">${b.vorschlag && b.tag && !b.on ? '<p class="leise">der termin ist ein vorschlag von claude</p>' : ''}${b.braucht && !b.on ? `<p><span class="leise">braucht:</span> ${esc(b.braucht)}</p>` : ''}${b.hinweis && !b.on ? `<p>${esc(b.hinweis)}</p>` : ''}${kop === 'fehler' ? '<p>kopieren ging gerade nicht</p>' : ''}<div class="kn-tun">${tun}</div></div>` : ''}</div>`;
}
const liste = (A, name, l, gross) => (l.length ? titel(name) + l.map(b => zeile(A, b, gross)).join('') : '');

const SICHT = {
  plan(A, ks, bs) {
    const heute = bs.filter(b => (b.on ? b.tipp && logicalDay(Date.parse(b.tipp)) === A.tag : b.tag === A.tag)).sort((a, b) => a.on - b.on || nachZeit(a, b));
    const offen = bs.filter(b => !b.on && b.tag).sort(nachZeit);
    return raster(A, ks, bs) + (heute.length ? liste(A, 'heute', heute, true) : `${titel('heute')}<p class="kn-leer">nichts geplant</p>`)
      + liste(A, 'war früher geplant', offen.filter(b => b.tag < A.tag)) + liste(A, 'als nächstes', offen.filter(b => b.tag > A.tag));
  },
  kanaele(A, ks, bs) {
    return ks.map(k => {
      const v = bs.filter(b => b.kanal === k.id), on = v.filter(b => b.on).sort(nachZeit).reverse(), nx = v.filter(b => !b.on && b.tag >= A.tag).sort(nachZeit)[0], auf = A.ui.kn.kanal === k.id;
      return `<div class="kn-z" id="kn-${esc(k.id)}"><button class="kn-k" data-act="kn-kanal" data-id="${esc(k.id)}" aria-expanded="${auf}">${bild(k)}<span class="kn-n"><b>${esc(k.name)}</b><small>${on.length} online · ${nx ? `nächster ${esc(kurz(nx.tag))}` : 'nichts geplant'}</small></span></button>
      ${auf ? `<div class="kn-b">${k.naechster ? `<p><span class="leise">nächster schritt:</span> ${esc(k.naechster)}</p>` : ''}${k.offen && k.offen.length ? `<p><span class="leise">fehlt noch:</span> ${esc(k.offen.join(', '))}</p>` : ''}
        <div class="kn-tun">${k.tiktok ? link(`https://www.tiktok.com/@${k.tiktok}`, 'tiktok') : ''}${k.youtube ? link(`https://www.youtube.com/@${k.youtube}`, 'youtube') : ''}</div>
        <ul class="kn-li">${on.map(b => `<li>${marke(A, b)}<span class="t">${b.link ? link(b.link, b.titel) : esc(b.titel)}</span><span>${esc(kurz(b.tag))}</span></li>`).join('')}</ul></div>` : ''}</div>`;
    }).join('');
  },
  vorrat(A, ks, bs) {
    const w = s => bs.filter(b => !b.on && b.status === s).sort(nachZeit);
    return liste(A, 'fertig, kann raus', w('fertig')) + liste(A, 'wartet auf dich', w('urteil')) + liste(A, 'im bau', w('bau')) + liste(A, 'noch nicht gebaut', w('idee')) || '<p class="kn-leer">nichts im vorrat</p>';
  },
};

export function render(A) {
  const el = $('#s-kanaele'), kn = A.ui.kn, d = A.content.kanaele;
  if (!el.firstElementChild) el.innerHTML = '<div class="scroll" id="sc-kanaele"><div class="line" id="ln-kanaele"></div></div>';
  const kopf = `<div class="head small"><button class="head-orb sun-head" data-act="home" aria-label="Zurück zum Sternbild">${tabSonne('kanaele')}</button><div><h1>kanäle</h1><div class="h-sub">${d ? esc(kurzstand(A)) : 'noch keine daten'}</div></div></div>`;
  $('#ln-kanaele').innerHTML = kopf + (d ? `<div class="kn"><div class="kn-tabs" role="tablist">${ANSICHTEN.map(([id, t]) => `<button role="tab" data-act="kn-tab" data-id="${id}" aria-selected="${kn.sicht === id}">${t}</button>`).join('')}</div>${SICHT[kn.sicht](A, d.kanaele, uploads(A))}</div>` : '<p class="empty">noch keine daten</p>') + '<div class="tail"></div>';
}

export function init(A) {
  A.ui.kn = { sicht: 'plan', auf: null, kanal: null, kopiert: null };
  const kn = A.ui.kn;
  const zeige = id => { A.render(true); const z = document.getElementById(`kn-${id}`); if (z) z.scrollIntoView({ block: 'center' }); };
  A.actions['kn-tab'] = el => { kn.sicht = el.dataset.id; kn.auf = null; haptic(6); A.render(true); };
  A.actions['kn-auf'] = el => { const id = el.dataset.id; kn.auf = kn.auf === id ? null : id; kn.kopiert = null; A.render(true); };
  A.actions['kn-kanal'] = el => {
    const id = el.dataset.id, da = kn.sicht === 'kanaele';
    kn.kanal = da && kn.kanal === id ? null : id; kn.sicht = 'kanaele';
    if (da) A.render(true); else zeige(id);
  };
  // Punkt im Raster: offener Upload klappt im Plan auf, ein älterer Online-Upload führt zu seinem Kanal
  A.actions['kn-zu'] = el => {
    const b = uploads(A).find(x => x.id === el.dataset.id); if (!b) return;
    if (b.on && !(b.tipp && logicalDay(Date.parse(b.tipp)) === A.tag)) { kn.sicht = 'kanaele'; kn.kanal = b.kanal; return zeige(b.kanal); }
    kn.auf = b.id; zeige(b.id);
  };
  A.actions['kn-oben'] = el => {
    const b = uploads(A).find(x => x.id === el.dataset.id); if (!b) return;
    const h = A.store.get('kanal_haken') || {}, t = new Date().toISOString();
    A.store.set('kanal_haken', { ...h, items: { ...(h.items || {}), [b.id]: { t, titel: b.titel, ...(b.on ? { rueckgaengig: true } : {}) } } });
    if (!b.on) haptic(18);
    A.render(true);
  };
  A.actions['kn-kop'] = async el => {
    const b = uploads(A).find(x => x.id === el.dataset.id), n = el.dataset.n; if (!b || !b.texte || !b.texte[n]) return;
    try { await navigator.clipboard.writeText(b.texte[n]); kn.kopiert = `${b.id}|${n}`; haptic(10); } catch { kn.kopiert = 'fehler'; }
    A.render(true);
  };
}
