// Wild – Esplora: foto vere dei posti sulla mappa (Wikimedia Commons) e luoghi famosi (Wikipedia).
// Gratis e senza chiavi: sono foto pubblicate con licenza libera.
import L from 'leaflet';

const COMMONS = 'https://commons.wikimedia.org/w/api.php';
const WIKI = 'https://it.wikipedia.org/w/api.php';
const MIN_ZOOM = 12;

const strip = (html) => { const d = document.createElement('div'); d.innerHTML = html || ''; return (d.textContent || '').replace(/\s+/g, ' ').trim(); };
const fileTitle = (t) => t.replace(/^File:/, '').replace(/\.[a-z0-9]{3,4}$/i, '').replace(/_/g, ' ');
const small = (url, w) => url.replace(/\/\d+px-/, `/${w}px-`);

async function getJSON(base, params, signal) {
  const q = new URLSearchParams({ format: 'json', origin: '*', ...params });
  const r = await fetch(`${base}?${q}`, { signal });
  if (!r.ok) throw new Error(`http ${r.status}`);
  return r.json();
}

// Foto con posizione dentro un'area (bbox) o attorno a un punto (raggio in metri)
export async function commonsPhotos({ bbox, lat, lng, radius, limit = 40 }, signal) {
  const geo = bbox ? { ggsbbox: bbox } : { ggscoord: `${lat}|${lng}`, ggsradius: String(radius || 1000) };
  const j = await getJSON(COMMONS, {
    action: 'query', generator: 'geosearch', ggsnamespace: '6', ggslimit: String(limit), ...geo,
    prop: 'imageinfo|coordinates', iiprop: 'url|extmetadata', iiurlwidth: '900', iiextmetadatafilter: 'ObjectName|Artist|ImageDescription|LicenseShortName',
  }, signal);
  return Object.values((j.query && j.query.pages) || {}).map((p) => {
    const ii = (p.imageinfo || [])[0] || {};
    const c = (p.coordinates || [])[0];
    const md = ii.extmetadata || {};
    if (!c || !ii.thumburl || /\.(svg|pdf|tif)$/i.test(p.title)) return null;
    return {
      kind: 'photo', id: `c${p.pageid}`, lat: c.lat, lng: c.lon,
      title: strip(md.ObjectName && md.ObjectName.value) || fileTitle(p.title),
      text: strip(md.ImageDescription && md.ImageDescription.value).slice(0, 300),
      img: ii.thumburl, thumb: small(ii.thumburl, 120),
      credit: `${strip(md.Artist && md.Artist.value) || 'Autore sconosciuto'} · ${strip(md.LicenseShortName && md.LicenseShortName.value) || 'licenza libera'} · Wikimedia Commons`,
      link: ii.descriptionurl,
    };
  }).filter(Boolean);
}

// Luoghi conosciuti con foto e descrizione
async function wikiPlaces(bbox, signal) {
  const j = await getJSON(WIKI, {
    action: 'query', generator: 'geosearch', ggsbbox: bbox, ggslimit: '25',
    prop: 'coordinates|pageimages|extracts', piprop: 'thumbnail', pithumbsize: '900', exintro: '1', explaintext: '1', exsentences: '3', exlimit: '25',
  }, signal);
  return Object.values((j.query && j.query.pages) || {}).map((p) => {
    const c = (p.coordinates || [])[0];
    if (!c || !p.thumbnail) return null;
    return {
      kind: 'wiki', id: `w${p.pageid}`, lat: c.lat, lng: c.lon, title: p.title, text: (p.extract || '').slice(0, 400),
      img: p.thumbnail.source, thumb: small(p.thumbnail.source, 120), credit: 'Wikipedia', link: `https://it.wikipedia.org/?curid=${p.pageid}`,
    };
  }).filter(Boolean);
}

// ---------------------------------------------------------------- sulla mappa
const E = { on: localStorage.getItem('wild-map-explore') !== '0', layer: null, map: null, wrap: null, ctl: null, timer: null, items: new Map(), cur: null, C: null, onSave: null };

export function initExplore(map, wrap, C, onSave) {
  Object.assign(E, { map, wrap, C, onSave, layer: L.layerGroup().addTo(map) });
  map.on('moveend', () => { clearTimeout(E.timer); E.timer = setTimeout(refresh, 450); });
  wrap.querySelector('[data-a=pl-explore]').classList.toggle('on', E.on);
  wrap.addEventListener('click', onPanelClick);
}

export function exploreToggle() {
  E.on = !E.on;
  localStorage.setItem('wild-map-explore', E.on ? '1' : '0');
  E.wrap.querySelector('[data-a=pl-explore]').classList.toggle('on', E.on);
  if (!E.on) { E.layer.clearLayers(); E.items.clear(); setBadge(''); } else refresh();
  E.C.toast(E.on ? 'Foto dei posti accese' : 'Foto dei posti spente');
}
export function exploreActive(big) { if (!big) { closePanel(); setBadge(''); if (E.ctl) E.ctl.abort(); E.layer.clearLayers(); E.items.clear(); } else refresh(); }

function setBadge(t) { const b = E.wrap && E.wrap.querySelector('#ex-badge'); if (b) b.textContent = t; }

async function refresh() {
  if (!E.on || !E.wrap.classList.contains('big')) return;
  if (E.map.getZoom() < MIN_ZOOM) { E.layer.clearLayers(); E.items.clear(); setBadge('Avvicinati per vedere le foto dei posti'); return; }
  const b = E.map.getBounds();
  const bbox = `${b.getNorth()}|${b.getWest()}|${b.getSouth()}|${b.getEast()}`;
  if (E.ctl) E.ctl.abort();
  E.ctl = new AbortController();
  setBadge('Cerco le foto…');
  try {
    const [w, c] = await Promise.all([wikiPlaces(bbox, E.ctl.signal).catch(() => []), commonsPhotos({ bbox, limit: 50 }, E.ctl.signal)]);
    E.layer.clearLayers(); E.items.clear();
    for (const it of [...c, ...w]) {
      E.items.set(it.id, it);
      const icon = L.divIcon({ className: 'ex-wrap', html: `<span class="ex-pin ${it.kind}" data-ex="${it.id}"><img src="${it.thumb}" alt="" loading="lazy"></span>${it.kind === 'wiki' ? `<b class="ex-name">${E.C.esc(it.title)}</b>` : ''}`, iconSize: [44, 44], iconAnchor: [22, 22] });
      L.marker([it.lat, it.lng], { icon, zIndexOffset: it.kind === 'wiki' ? 200 : 0 }).on('click', () => openPanel(it)).addTo(E.layer);
    }
    setBadge(E.items.size ? '' : 'Nessuna foto in questa zona');
  } catch (e) {
    if (e.name !== 'AbortError') setBadge('Serve internet per le foto');
  }
}

// ---------------------------------------------------------------- scheda della foto
function panelHtml(it, more) {
  const { esc } = E.C;
  return `<button class="ex-close" data-ex-a="close" aria-label="Chiudi">✕</button>
    <img class="ex-img" src="${it.img}" alt="">
    <div class="ex-body">
      <p class="ex-title">${esc(it.title)}</p>
      ${it.text ? `<p class="ex-text">${esc(it.text)}</p>` : ''}
      <p class="ex-credit">Foto: ${esc(it.credit)}</p>
      <div class="row">
        <button class="btn grow" data-ex-a="save">⭐ Salva in Wild</button>
        <a class="btn ghost grow" href="https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${it.lat},${it.lng}" target="_blank" rel="noopener">🌐 Street View</a>
      </div>
      <div class="ex-more">${more || '<button class="btn ghost" data-ex-a="more">📷 Altre foto qui intorno</button>'}</div>
    </div>`;
}
function openPanel(it) {
  E.cur = it;
  const p = E.wrap.querySelector('#ex-panel');
  p.innerHTML = panelHtml(it);
  p.classList.add('show');
}
function closePanel() { const p = E.wrap && E.wrap.querySelector('#ex-panel'); if (p) { p.classList.remove('show'); p.innerHTML = ''; } E.cur = null; }
async function onPanelClick(ev) {
  const a = ev.target.closest('[data-ex-a]');
  if (!a || !E.cur) return;
  const it = E.cur;
  const act = a.dataset.exA;
  if (act === 'close') closePanel();
  else if (act === 'save') { closePanel(); E.onSave(it); }
  else if (act === 'more') {
    const box = E.wrap.querySelector('.ex-more');
    box.innerHTML = '<p class="hint">Cerco…</p>';
    try {
      const list = (await commonsPhotos({ lat: it.lat, lng: it.lng, radius: 800, limit: 30 })).filter((x) => x.id !== it.id);
      box.innerHTML = list.length ? `<div class="ex-grid">${list.map((x) => `<button data-ex-a="pick" data-v="${x.id}"><img src="${x.thumb}" alt="" loading="lazy"></button>`).join('')}</div>` : '<p class="hint">Non ci sono altre foto qui.</p>';
      list.forEach((x) => E.items.set(x.id, x));
    } catch (_) { box.innerHTML = '<p class="hint">Serve internet.</p>'; }
  } else if (act === 'pick') {
    const x = E.items.get(a.dataset.v);
    if (x) { const grid = E.wrap.querySelector('.ex-more').innerHTML; openPanel(x); E.wrap.querySelector('.ex-more').innerHTML = grid; E.wrap.querySelector('#ex-panel').scrollTop = 0; }
  }
}
