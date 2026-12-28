// Wild – importa i posti salvati su Google Maps (file scaricato da Google Takeout).
import { unzipSync, strFromU8 } from 'fflate';

// CSV con virgolette (formato di Google Takeout)
export function parseCSV(text) {
  const rows = []; let row = []; let cell = ''; let q = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

// Le coordinate a volte sono già scritte dentro il link di Google Maps
export function coordsFromUrl(url) {
  if (!url) return null;
  const u = decodeURIComponent(url);
  const pats = [/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/, /@(-?\d+\.\d+),(-?\d+\.\d+)/, /[?&](?:q|query|ll|destination)=(-?\d+\.\d+),\s*\+?(-?\d+\.\d+)/, /\/(?:search|place|dir)\/(-?\d+\.\d+),\s*\+?(-?\d+\.\d+)/];
  for (const p of pats) {
    const m = u.match(p);
    if (m) { const lat = Number(m[1]); const lng = Number(m[2]); if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0)) return { lat, lng }; }
  }
  return null;
}

export function catFromList(name) {
  const n = (name || '').toLowerCase();
  if (/escurs|montagn|trek|sentier|hik|vett|rifug|cammin|alpin|cima|monte/.test(n)) return 'escursioni';
  if (/foto|photo|fotograf|scatt/.test(n)) return 'foto';
  return 'belli';
}

// Legge un file (zip, csv o json) e restituisce i posti trovati
export async function readTakeout(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  const files = [];
  if (/\.zip$/i.test(file.name) || (buf[0] === 0x50 && buf[1] === 0x4b)) {
    const all = unzipSync(buf, { filter: (f) => /\.(csv|json|geojson)$/i.test(f.name) });
    for (const [name, data] of Object.entries(all)) files.push({ name, text: strFromU8(data) });
  } else files.push({ name: file.name, text: strFromU8(buf) });
  const out = [];
  for (const f of files) {
    const base = f.name.split('/').pop().replace(/\.(csv|json|geojson)$/i, '');
    if (/\.csv$/i.test(f.name)) {
      const rows = parseCSV(f.text);
      if (!rows.length) continue;
      const head = rows[0].map((h) => h.trim().toLowerCase());
      const ti = head.findIndex((h) => h === 'title' || h === 'titolo');
      if (ti < 0) continue;
      const ni = head.findIndex((h) => h === 'note' || h === 'nota');
      const ui = head.findIndex((h) => h === 'url');
      const ci = head.findIndex((h) => h === 'comment' || h === 'commento');
      for (const r of rows.slice(1)) {
        const title = (r[ti] || '').trim();
        const url = ui >= 0 ? r[ui] : '';
        if (!title && !url) continue;
        const note = [ni >= 0 ? r[ni] : '', ci >= 0 ? r[ci] : ''].map((x) => (x || '').trim()).filter(Boolean).join('\n');
        out.push({ name: title || 'Posto da Google', note, list: base, cat: catFromList(base), url, ...(coordsFromUrl(url) || {}) });
      }
    } else {
      let j; try { j = JSON.parse(f.text); } catch (_) { continue; }
      for (const ft of (j && j.features) || []) {
        const pr = ft.properties || {};
        const loc = pr.location || pr.Location || {};
        const name = (loc.name || loc['Business Name'] || pr.Title || pr.name || loc.address || loc.Address || '').trim();
        const url = pr.google_maps_url || pr['Google Maps URL'] || '';
        const g = ft.geometry && ft.geometry.coordinates;
        let c = g && (g[0] || g[1]) ? { lat: Number(g[1]), lng: Number(g[0]) } : coordsFromUrl(url);
        if (!c && loc['Geo Coordinates']) c = { lat: Number(loc['Geo Coordinates'].Latitude), lng: Number(loc['Geo Coordinates'].Longitude) };
        const note = [pr.Comment, pr.comment, loc.address || loc.Address].map((x) => (x || '').trim()).filter(Boolean).join('\n');
        out.push({ name: name || 'Posto da Google', note, list: base, cat: catFromList(base), url, ...(c || {}) });
      }
    }
  }
  return out;
}
