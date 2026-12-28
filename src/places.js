// Wild – Posti: la mappa dei posti da vedere, con elenco diviso per tipo.
import L from 'leaflet';
import { doc, setDoc, updateDoc, deleteDoc, writeBatch, serverTimestamp } from 'firebase/firestore';
import { initExplore, exploreToggle, exploreActive, commonsPhotos } from './explore.js';
import { readTakeout } from './gimport.js';

let C = null; // dipendenze passate da app.js
export function initPlaces(ctx) { C = ctx; }

export const CATS = [
  ['escursioni', '⛰️', 'Escursioni', '#3CCB8E'],
  ['belli', '🌄', 'Posti belli', '#F5B544'],
  ['foto', '📷', 'Da fotografare', '#5B8CFF'],
  ['altro', '📍', 'Altro', '#F4987C'],
];
const cat = (k) => CATS.find((c) => c[0] === k) || CATS[3];
const LAYERS = {
  mappa: ['Mappa', 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }],
  satellite: ['Satellite', 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, attribution: '© Esri' }],
  montagna: ['Montagna', 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { maxZoom: 17, attribution: '© OpenTopoMap, © OpenStreetMap' }],
};
const imgUrl = (id) => `/img/${C.S.user.uid}/${id}`;
export const streetViewUrl = (p) => `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${p.lat},${p.lng}`;
export const mapsUrl = (p) => `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`;

// ---------------------------------------------------------------- la mappa (una sola, che si sposta tra le pagine)
const M = { wrap: null, map: null, tiles: null, pins: null, me: null, temp: null, big: false, adding: false, layer: localStorage.getItem('wild-map-layer') || 'mappa', centeredOn: null, fitted: false };

function buildMap() {
  const wrap = document.createElement('div');
  wrap.className = 'map-wrap';
  wrap.innerHTML = `
    <div class="map-el"></div>
    <button class="map-cover" data-a="pl-big" aria-label="Apri la mappa grande"><span>⤢ Apri la mappa</span></button>
    <div class="map-top">
      <div class="row">
        <button class="icon-btn map-btn" data-a="pl-small" aria-label="Chiudi la mappa grande">✕</button>
        <form class="grow map-search" data-f="pl-search" role="search">
          <label class="sr" for="pl-q">Cerca un posto</label>
          <input class="field" id="pl-q" name="q" placeholder="Cerca un posto, una montagna…" autocomplete="off" enterkeyhint="search">
        </form>
      </div>
      <div class="map-results" id="pl-results"></div>
      <div class="row">
        <div class="seg seg3 map-layers grow" role="group" aria-label="Tipo di mappa">
          ${Object.entries(LAYERS).map(([k, l]) => `<button type="button" data-a="pl-layer" data-v="${k}">${l[0]}</button>`).join('')}
        </div>
        <button class="map-btn ex-toggle" data-a="pl-explore" aria-label="Mostra le foto dei posti">📸<span>Foto</span></button>
      </div>
      <p class="ex-badge" id="ex-badge"></p>
    </div>
    <div class="ex-panel" id="ex-panel"></div>
    <p class="map-hint" id="pl-hint"></p>
    <div class="map-bottom">
      <button class="btn ghost map-btn" data-a="pl-me">📍 Dove sono</button>
      <button class="btn map-add" data-a="pl-add">+ Aggiungi un posto</button>
    </div>`;
  const map = L.map(wrap.querySelector('.map-el'), { zoomControl: false, attributionControl: true, worldCopyJump: true });
  map.attributionControl.setPrefix(false);
  const saved = JSON.parse(localStorage.getItem('wild-map-view') || 'null');
  if (saved) { map.setView([saved.lat, saved.lng], saved.z); M.fitted = true; } else map.setView([42.5, 12.5], 5);
  M.pins = L.layerGroup().addTo(map);
  map.on('moveend', () => { if (!M.big) return; const c = map.getCenter(); localStorage.setItem('wild-map-view', JSON.stringify({ lat: c.lat, lng: c.lng, z: map.getZoom() })); });
  map.on('click', (e) => {
    if (!M.big || !M.adding) return;
    setAdding(false);
    startNew(e.latlng.lat, e.latlng.lng, '');
  });
  map.on('locationfound', (e) => {
    if (M.me) M.me.remove();
    M.me = L.circleMarker(e.latlng, { radius: 8, color: '#fff', weight: 3, fillColor: '#3B82F6', fillOpacity: 1 }).addTo(map);
    map.setView(e.latlng, Math.max(map.getZoom(), 13));
  });
  map.on('locationerror', () => C.toast('Non riesco a trovare dove sei'));
  M.wrap = wrap; M.map = map;
  setLayer(M.layer);
  initExplore(map, wrap, C, (it) => startNew(it.lat, it.lng, it.title, { cover: it.img, note: it.kind === 'wiki' ? it.text : '' }));
}

function setLayer(k) {
  if (!LAYERS[k]) k = 'mappa';
  M.layer = k; localStorage.setItem('wild-map-layer', k);
  if (M.tiles) M.tiles.remove();
  const [, url, opt] = LAYERS[k];
  M.tiles = L.tileLayer(url, opt).addTo(M.map);
  M.wrap.querySelectorAll('[data-a=pl-layer]').forEach((b) => b.classList.toggle('on', b.dataset.v === k));
}
function setAdding(on) {
  M.adding = on;
  M.wrap.classList.toggle('adding', on);
  const h = M.wrap.querySelector('#pl-hint');
  h.textContent = on ? 'Tocca la mappa nel punto dove vuoi mettere il posto' : '';
  const b = M.wrap.querySelector('.map-add');
  b.textContent = on ? 'Annulla' : '+ Aggiungi un posto';
}
function setBig(on) {
  M.big = on;
  document.body.classList.toggle('map-big', on);
  M.wrap.classList.toggle('big', on);
  const m = M.map;
  const fn = on ? 'enable' : 'disable';
  [m.dragging, m.touchZoom, m.doubleClickZoom, m.scrollWheelZoom, m.boxZoom, m.keyboard].forEach((h) => h && h[fn]());
  if (!on) { setAdding(false); clearResults(); if (M.temp) { M.temp.remove(); M.temp = null; } }
  exploreActive(on);
  setTimeout(() => m.invalidateSize(), 30);
}

function pinIcon(p) {
  const c = cat(p.cat);
  return L.divIcon({ className: 'pin-wrap', html: `<span class="pin ${p.visited ? 'visited' : ''}" style="--c:${c[3]}"><i>${c[1]}</i></span>`, iconSize: [34, 34], iconAnchor: [17, 34], popupAnchor: [0, -30] });
}
function syncPins() {
  M.pins.clearLayers();
  for (const p of C.S.places) {
    if (typeof p.lat !== 'number') continue;
    L.marker([p.lat, p.lng], { icon: pinIcon(p), title: p.name }).addTo(M.pins)
      .bindPopup(`<div class="pin-pop"><b>${C.esc(p.name)}</b><span>${cat(p.cat)[2]}${p.visited ? ' · visto ✓' : ''}</span><button class="btn" data-a="pl-open" data-id="${p.id}">Apri</button></div>`);
  }
}

// Dopo ogni disegno della pagina rimetto la mappa al suo posto.
export function placesAfterRender() {
  const slot = document.getElementById('map-slot');
  if (!slot) { if (M.big) setBig(false); return; }
  if (!M.map) { buildMap(); setBig(false); }
  if (M.wrap.parentElement !== slot) slot.appendChild(M.wrap);
  syncPins();
  const p = C.ui.place && C.S.places.find((x) => x.id === C.ui.place);
  if (p && M.centeredOn !== p.id) { M.map.setView([p.lat, p.lng], 13); M.centeredOn = p.id; }
  if (!p) M.centeredOn = null;
  if (!p && !M.fitted && C.S.places.length) {
    M.fitted = true;
    M.map.fitBounds(L.latLngBounds(C.S.places.map((x) => [x.lat, x.lng])).pad(0.3), { maxZoom: 11 });
  }
  setTimeout(() => M.map.invalidateSize(), 0);
}

// ---------------------------------------------------------------- ricerca (OpenStreetMap)
function clearResults() { const r = M.wrap && M.wrap.querySelector('#pl-results'); if (r) r.innerHTML = ''; }
let lastResults = [];
async function search(q) {
  const box = M.wrap.querySelector('#pl-results');
  box.innerHTML = '<p class="hint">Cerco…</p>';
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&accept-language=it&q=${encodeURIComponent(q)}`);
    lastResults = await r.json();
  } catch (_) { lastResults = []; box.innerHTML = '<p class="hint">Serve internet per cercare.</p>'; return; }
  box.innerHTML = lastResults.length ? lastResults.map((x, i) => `<button class="map-res" data-a="pl-res" data-v="${i}"><b>${C.esc(x.name || x.display_name.split(',')[0])}</b><span>${C.esc(x.display_name)}</span></button>`).join('')
    : '<p class="hint">Nessun risultato. Prova con un altro nome, oppure tocca “+ Aggiungi” e scegli il punto sulla mappa.</p>';
}

// ---------------------------------------------------------------- pagine
function viewList() {
  const { esc, S } = C;
  const n = S.places.length;
  const seen = S.places.filter((p) => p.visited).length;
  return `
  <header><p class="eyebrow">Area creativa</p><h1>Posti</h1>
    <p class="lead">I posti che vuoi vedere, fotografare e le escursioni da fare.${n ? ` ${n} ${n === 1 ? 'posto' : 'posti'}, ${seen} già ${seen === 1 ? 'visto' : 'visti'}.` : ''}</p></header>
  <div id="map-slot" class="map-slot"></div>
  <div class="row">
    <button class="btn grow" data-a="pl-new">+ Nuovo posto</button>
    <button class="btn ghost grow" data-a="pl-explore-open">📸 Esplora</button>
  </div>
  <button class="btn ghost" data-a="pl-import">⬇️ Importa da Google Maps</button>
  ${CATS.map(([k, emo, label, color]) => {
    const list = S.places.filter((p) => (cat(p.cat)[0]) === k).sort((a, b) => (a.visited ? 1 : 0) - (b.visited ? 1 : 0) || (b.createdMs || 0) - (a.createdMs || 0));
    if (!list.length) return '';
    return `<section class="section">
      <div class="section-head"><h2 style="color:${color}">${emo} ${label.toUpperCase()}</h2><small>${list.length}</small></div>
      ${list.map((p) => { const th = coverOf(p); return `<button class="card entry place-row ${p.visited ? 'done' : ''}" data-a="pl-open" data-id="${p.id}">
        ${th ? `<img class="pl-th" src="${esc(th)}" alt="" loading="lazy">` : `<span class="pl-th none" style="--c:${color}">${emo}</span>`}
        <span class="pl-tx">
        <p class="title" style="font-weight:600">${esc(p.name)}${p.visited ? ' <span class="pos">✓</span>' : ''}</p>
        ${p.note ? `<p class="note-sub">${esc(p.note.split('\n')[0].slice(0, 90))}</p>` : ''}
        ${(p.photos || []).length ? `<p class="hint">📷 ${(p.photos || []).length} foto</p>` : ''}
        </span>
      </button>`; }).join('')}
    </section>`;
  }).join('')}
  ${n ? '' : '<p class="empty">Ancora nessun posto. Tocca “+ Nuovo posto”, cercalo o toccalo sulla mappa.</p>'}`;
}

function viewPlace() {
  const { esc } = C;
  const p = C.S.places.find((x) => x.id === C.ui.place);
  if (!p) { C.ui.place = null; return viewList(); }
  const c = cat(p.cat);
  return `
  <header class="head">
    <button class="btn ghost" data-a="pl-close" style="height:40px;padding:0 14px;font-size:14px">← Posti</button>
    <button class="icon-btn" data-a="pl-edit" aria-label="Modifica il posto">${C.ICON.gear}</button>
  </header>
  <div><p class="eyebrow" style="color:${c[3]}">${c[1]} ${c[2]}</p><h1 style="margin-top:6px">${esc(p.name)}</h1></div>
  ${coverOf(p) ? `<button class="pl-cover" data-a="pl-photo" data-v="${esc(coverOf(p))}" aria-label="Apri la foto"><img src="${esc(coverOf(p))}" alt=""></button>` : ''}
  <div id="map-slot" class="map-slot small"></div>
  <div class="row">
    <a class="btn grow sv-btn" href="${streetViewUrl(p)}" target="_blank" rel="noopener">🌐 Street View</a>
    <a class="btn ghost grow" href="${mapsUrl(p)}" target="_blank" rel="noopener">🗺️ Google Maps</a>
  </div>
  <button class="btn ${p.visited ? 'ghost' : ''}" data-a="pl-visited" style="${p.visited ? '' : 'background:rgba(60,203,142,.15);color:#6EDCBE;border:1px solid rgba(60,203,142,.5)'}">${p.visited ? 'Segna come da vedere' : '✓ Ci sono stato'}</button>
  ${p.note ? `<div class="card"><span class="eyebrow">📝 Note</span><p style="margin:0;white-space:pre-wrap;line-height:1.5">${esc(p.note)}</p></div>` : ''}
  <div class="card">
    <div class="kv"><span class="eyebrow">📷 Le tue foto</span><span class="hint">${(p.photos || []).length || ''}</span></div>
    ${(p.photos || []).length ? `<div class="pl-photos">${p.photos.map((id) => `<button data-a="pl-photo" data-v="${id}" aria-label="Apri la foto"><img src="${imgUrl(id)}" alt="" loading="lazy"></button>`).join('')}</div>` : '<p class="hint">Foto di riferimento o quelle che fai quando ci vai.</p>'}
    <label class="btn ghost" for="pl-file" style="display:flex;align-items:center;justify-content:center">+ Aggiungi foto</label>
    <input id="pl-file" type="file" accept="image/*" multiple hidden>
  </div>
  <div class="card">
    <span class="eyebrow">🌍 Com’è questo posto</span>
    ${webPhotosHtml(p)}
  </div>`;
}

// La foto principale: la tua prima foto, altrimenti quella presa dal web quando l'hai salvato
function coverOf(p) { return (p.photos || []).length ? imgUrl(p.photos[0]) : (p.cover || ''); }

// Foto dal web vicino al posto (Wikimedia Commons), tenute in memoria
const WEB = new Map();
function webPhotosHtml(p) {
  const key = `${p.id}:${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;
  const w = WEB.get(key);
  if (!w) {
    WEB.set(key, { loading: true });
    commonsPhotos({ lat: p.lat, lng: p.lng, radius: 2000, limit: 30 })
      .then((list) => WEB.set(key, { list }), () => WEB.set(key, { err: true }))
      .then(() => { if (C.ui.place === p.id) C.render(); });
    return '<p class="hint">Cerco le foto di questo posto…</p>';
  }
  if (w.loading) return '<p class="hint">Cerco le foto di questo posto…</p>';
  if (w.err) return '<p class="hint">Serve internet per vedere le foto.</p>';
  if (!w.list.length) return '<p class="hint">Non ho trovato foto qui intorno. Prova con Street View.</p>';
  w.list.forEach((x) => WEBITEMS.set(x.id, x));
  return `<div class="pl-photos">${w.list.map((x) => `<button data-a="pl-web" data-v="${x.id}" aria-label="Apri la foto"><img src="${x.thumb}" alt="" loading="lazy"></button>`).join('')}</div>
    <p class="hint">Foto da Wikimedia Commons, scattate entro 2 km.</p>`;
}
const WEBITEMS = new Map();

export function viewPlaces() { return C.ui.place ? viewPlace() : viewList(); }

// ---------------------------------------------------------------- aggiungere e modificare
function startNew(lat, lng, name, extra = {}) {
  if (M.temp) M.temp.remove();
  M.temp = L.marker([lat, lng], { icon: pinIcon({ cat: 'altro' }) }).addTo(M.map);
  C.openSheet({ type: 'place', id: null, lat, lng, name, cat: 'belli', note: extra.note || '', cover: extra.cover || '' });
}

function importSheet() {
  return `<div class="panel">
    <h2>Importa da Google Maps</h2>
    <p class="hint" style="font-size:14px">Google non lascia leggere i posti salvati direttamente, ma ti fa scaricare un file con tutti i tuoi posti. Wild lo legge e li mette sulla mappa.</p>
    <ol class="steps">
      <li>Apri <a href="https://takeout.google.com/" target="_blank" rel="noopener">takeout.google.com</a> (accedi con il tuo account Google).</li>
      <li>Tocca <b>Deseleziona tutto</b>, poi spunta solo <b>Salvati</b> e <b>Maps (I tuoi luoghi)</b>.</li>
      <li>Scendi in fondo, tocca <b>Passaggio successivo</b> e poi <b>Crea esportazione</b>.</li>
      <li>Dopo qualche minuto ti arriva un’email da Google: tocca <b>Scarica</b>. Il file finisce in <b>File → Download</b>.</li>
      <li>Torna qui, tocca il pulsante sotto e scegli il file scaricato (quello che finisce con <b>.zip</b>).</li>
    </ol>
    <label class="btn" for="pl-import-file" style="display:flex;align-items:center;justify-content:center">Scegli il file di Google</label>
    <input id="pl-import-file" type="file" accept=".zip,.csv,.json,.geojson,application/zip,text/csv,application/json" hidden>
    <p class="hint" id="pl-import-status"></p>
    <button class="btn ghost" type="button" data-a="close">Chiudi</button>
  </div>`;
}

const near = (a, b) => Math.abs(a.lat - b.lat) < 0.2 && Math.abs(a.lng - b.lng) < 0.2; // stesso nome entro ~20 km
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let importing = false;
async function runImport(file) {
  if (importing) return;
  const st = () => document.getElementById('pl-import-status');
  const say = (t) => { const e = st(); if (e) e.textContent = t; };
  importing = true;
  try {
    say('Leggo il file…');
    let list;
    try { list = await readTakeout(file); } catch (e) { console.warn(e); say('Non riesco a leggere questo file. Scegli il file .zip che ti ha mandato Google.'); return; }
    if (!list.length) { say('In questo file non ho trovato posti salvati. Controlla di aver scelto “Salvati” e “Maps (I tuoi luoghi)”.'); return; }
    const todo = list.filter((x) => !(typeof x.lat === 'number' && !Number.isNaN(x.lat)));
    let n = 0; const lost = [];
    for (const x of todo) {
      n++;
      say(`Trovati ${list.length} posti. Cerco la posizione di quelli senza coordinate: ${n} di ${todo.length}…`);
      try {
        const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=it&q=${encodeURIComponent(x.name)}`);
        const j = await r.json();
        if (j[0]) { x.lat = Number(j[0].lat); x.lng = Number(j[0].lon); } else lost.push(x.name);
      } catch (_) { lost.push(x.name); }
      await sleep(1100); // il servizio chiede al massimo una ricerca al secondo
    }
    const fresh = [];
    for (const x of list) {
      if (typeof x.lat !== 'number' || Number.isNaN(x.lat)) continue;
      const dup = [...C.S.places, ...fresh].some((p) => p.name.trim().toLowerCase() === x.name.trim().toLowerCase() && near(p, x));
      if (!dup) fresh.push(x);
    }
    for (let i = 0; i < fresh.length; i += 400) {
      const batch = writeBatch(C.db);
      for (const x of fresh.slice(i, i + 400)) {
        const note = [x.note, x.list ? `Da Google Maps · lista “${x.list}”` : ''].filter(Boolean).join('\n');
        batch.set(doc(C.col('places')), { name: x.name.slice(0, 100), cat: x.cat, note: note.slice(0, 2000), lat: x.lat, lng: x.lng, cover: '', photos: [], visited: false, google: x.url || '', createdMs: Date.now(), updatedMs: Date.now(), createdAt: serverTimestamp() });
      }
      await batch.commit();
    }
    M.fitted = false; C.render();
    const skip = list.length - fresh.length - lost.length;
    say(`Fatto! Aggiunti ${fresh.length} posti.${skip > 0 ? ` ${skip} c’erano già.` : ''}${lost.length ? ` Non ho trovato dove sono: ${lost.slice(0, 8).join(', ')}${lost.length > 8 ? '…' : ''}.` : ''}`);
    C.toast(`Importati ${fresh.length} posti`);
  } finally { importing = false; }
}
document.addEventListener('change', (e) => { if (e.target.id === 'pl-import-file' && e.target.files[0]) { runImport(e.target.files[0]); e.target.value = ''; } });

export function placeSheet(s) {
  if (s.type === 'pl-import') return importSheet();
  if (s.type !== 'place') return null;
  const { esc } = C;
  return `<form class="panel" data-f="place">
    <h2>${s.id ? 'Modifica posto' : 'Nuovo posto'}</h2>
    ${s.cover ? `<img class="pl-cover-sm" src="${esc(s.cover)}" alt="">` : ''}
    <div><label class="lbl" for="pl-name">Nome</label><input class="field" id="pl-name" name="name" value="${esc(s.name)}" required maxlength="100" autocomplete="off" placeholder="Es. Lago di Braies"></div>
    <div><span class="lbl">Tipo</span><div class="seg pl-cats" role="group" aria-label="Tipo di posto">
      ${CATS.map(([k, emo, label]) => `<button type="button" data-a="pl-cat" data-v="${k}" class="${s.cat === k ? 'on' : ''}">${emo} ${label}</button>`).join('')}
    </div></div>
    <div><label class="lbl" for="pl-note">Note (facoltative)</label><textarea class="field" id="pl-note" name="note" rows="3" maxlength="2000" placeholder="Periodo migliore, sentiero, a che ora andare per la luce…">${esc(s.note)}</textarea></div>
    <button class="btn" type="submit">${s.id ? 'Salva' : 'Aggiungi'}</button>
    ${s.id ? '<button class="btn ghost" type="button" data-a="pl-move">Sposta il punto sulla mappa</button><button class="btn danger" type="button" data-a="pl-del">Elimina posto</button>' : ''}
    <button class="btn ghost" type="button" data-a="close">Annulla</button>
  </form>`;
}

export async function placeSubmit(kind, f) {
  const { ui, S } = C;
  if (kind === 'pl-search') {
    const q = f.q.value.trim();
    if (q) { f.q.blur(); await search(q); }
    return true;
  }
  if (kind !== 'place') return false;
  const name = f.name.value.trim();
  if (!name) return true;
  const s = ui.sheet;
  const data = { name, cat: s.cat, note: f.note.value.trim(), updatedMs: Date.now() };
  C.closeSheet();
  if (M.temp) { M.temp.remove(); M.temp = null; }
  if (s.id) { await updateDoc(C.ref('places', s.id), data); return true; }
  const r = doc(C.col('places'));
  const full = { ...data, lat: s.lat, lng: s.lng, cover: s.cover || '', photos: [], visited: false, createdMs: Date.now(), createdAt: serverTimestamp() };
  S.places.push({ id: r.id, ...full });
  C.render();
  C.toast('Posto aggiunto');
  await setDoc(r, full);
  return true;
}

// Chiudendo il foglio senza salvare tolgo il segnaposto provvisorio.
export function placeSheetClosed() { if (M.temp) { M.temp.remove(); M.temp = null; } }

async function addPhotos(files) {
  const p = C.S.places.find((x) => x.id === C.ui.place);
  files = files.filter((f) => f && f.type.startsWith('image/'));
  if (!p || !files.length) return;
  if (!navigator.onLine) { C.toast('Serve internet per aggiungere foto'); return; }
  C.toast(files.length > 1 ? `Carico ${files.length} foto…` : 'Carico la foto…');
  const ids = [];
  for (const f of files) {
    try {
      const { blob } = await C.prepareImage(f);
      const token = await C.auth.currentUser.getIdToken();
      const res = await fetch('/api/img', { method: 'POST', headers: { 'Content-Type': 'image/jpeg', Authorization: `Bearer ${token}` }, body: blob });
      if (!res.ok) throw new Error(`upload ${res.status}`);
      ids.push((await res.json()).id);
    } catch (e) { console.warn(e); C.toast('Una foto non si è caricata'); }
  }
  if (!ids.length) return;
  const photos = [...(p.photos || []), ...ids];
  p.photos = photos; C.render();
  await updateDoc(C.ref('places', p.id), { photos, updatedMs: Date.now() });
}
document.addEventListener('change', (e) => { if (e.target.id === 'pl-file') { addPhotos([...e.target.files]); e.target.value = ''; } });

function showPhoto(id, web) {
  const box = document.createElement('div');
  box.className = 'lightbox';
  const ext = /^https?:/.test(id);
  box.innerHTML = web ? `<img src="${C.esc(web.img)}" alt=""><p class="ex-title" style="text-align:center">${C.esc(web.title)}</p><p class="ex-credit" style="text-align:center">Foto: ${C.esc(web.credit)}</p><div class="row"><button class="btn ghost grow" data-lb="close">Chiudi</button><button class="btn grow" data-lb="cover">Usa come copertina</button></div>`
    : `<img src="${ext ? C.esc(id) : imgUrl(id)}" alt=""><div class="row"><button class="btn ghost grow" data-lb="close">Chiudi</button>${ext ? '' : '<button class="btn danger grow" data-lb="del">Elimina foto</button>'}</div>`;
  box.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-lb]');
    if (!a && (e.target.tagName === 'IMG' || e.target.tagName === 'P')) return;
    if (a && a.dataset.lb === 'cover' && web) {
      const p = C.S.places.find((x) => x.id === C.ui.place);
      if (p) { p.cover = web.img; C.render(); await updateDoc(C.ref('places', p.id), { cover: web.img }); C.toast('Copertina cambiata'); }
    }
    if (a && a.dataset.lb === 'del') {
      if (!confirm('Eliminare questa foto?')) return;
      const p = C.S.places.find((x) => x.id === C.ui.place);
      if (p) {
        p.photos = (p.photos || []).filter((x) => x !== id);
        C.render();
        await updateDoc(C.ref('places', p.id), { photos: p.photos });
        C.api('/api/img/delete', { ids: [id] }).catch(() => {});
      }
    }
    box.remove();
  });
  document.body.appendChild(box);
}

export async function placesAction(a, v, el) {
  const { ui, S } = C;
  const place = () => S.places.find((x) => x.id === ui.place);
  switch (a) {
    case 'pl-big': setBig(true); return true;
    case 'pl-small': setBig(false); return true;
    case 'pl-layer': setLayer(v); return true;
    case 'pl-me': M.map.locate({ setView: false, enableHighAccuracy: true }); return true;
    case 'pl-add': setAdding(!M.adding); return true;
    case 'pl-new': setBig(true); setAdding(true); setTimeout(() => { const q = document.getElementById('pl-q'); if (q && !('ontouchstart' in window)) q.focus(); }, 60); return true;
    case 'pl-res': {
      const x = lastResults[Number(v)]; if (!x) return true;
      const lat = Number(x.lat); const lng = Number(x.lon);
      clearResults(); setAdding(false);
      M.map.setView([lat, lng], 13);
      startNew(lat, lng, x.name || x.display_name.split(',')[0]);
      return true;
    }
    case 'pl-open': M.map && M.map.closePopup(); if (M.big) setBig(false); ui.place = el.dataset.id; C.render(); scrollTo(0, 0); return true;
    case 'pl-close': ui.place = null; C.render(); scrollTo(0, 0); return true;
    case 'pl-cat': { const f = document.querySelector('form[data-f="place"]'); if (f) { ui.sheet.name = f.name.value; ui.sheet.note = f.note.value; } ui.sheet.cat = v; C.renderSheet(); return true; }
    case 'pl-edit': { const p = place(); if (p) C.openSheet({ type: 'place', id: p.id, name: p.name, cat: cat(p.cat)[0], note: p.note || '' }); return true; }
    case 'pl-visited': { const p = place(); if (!p) return true; p.visited = !p.visited; C.render(); await updateDoc(C.ref('places', p.id), { visited: p.visited }); return true; }
    case 'pl-photo': showPhoto(v); return true;
    case 'pl-web': { const x = WEBITEMS.get(v); if (x) showPhoto(x.img, x); return true; }
    case 'pl-explore': exploreToggle(); return true;
    case 'pl-explore-open': setBig(true); if (M.map.getZoom() < 12) C.toast('Avvicinati su una zona per vedere le foto'); return true;
    case 'pl-import': C.openSheet({ type: 'pl-import' }); return true;
    case 'pl-move': {
      const p = place(); if (!p) return true;
      C.closeSheet(); setBig(true);
      M.map.setView([p.lat, p.lng], Math.max(M.map.getZoom(), 13));
      M.wrap.querySelector('#pl-hint').textContent = 'Tocca la mappa nel nuovo punto';
      M.map.once('click', async (e) => {
        M.wrap.querySelector('#pl-hint').textContent = '';
        p.lat = e.latlng.lat; p.lng = e.latlng.lng; M.centeredOn = null;
        setBig(false); C.render();
        await updateDoc(C.ref('places', p.id), { lat: p.lat, lng: p.lng });
        C.toast('Punto spostato');
      });
      return true;
    }
    case 'pl-del': {
      const p = S.places.find((x) => x.id === ui.sheet.id); if (!p) return true;
      if (!confirm(`Eliminare “${p.name}”?`)) return true;
      C.closeSheet(); ui.place = null;
      S.places = S.places.filter((x) => x.id !== p.id);
      C.render();
      await deleteDoc(C.ref('places', p.id));
      if ((p.photos || []).length) C.api('/api/img/delete', { ids: p.photos }).catch(() => {});
      C.toast('Posto eliminato');
      return true;
    }
    default: return false;
  }
}
export const mapIsBig = () => M.big;
