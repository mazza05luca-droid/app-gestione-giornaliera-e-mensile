// Wild – Ispirazioni: bacheche con foto, disegni e appunti.
import {
  onSnapshot, query, where, getDocs, doc, setDoc, updateDoc, deleteDoc, writeBatch, serverTimestamp,
} from 'firebase/firestore';

export const BW = 1000; // larghezza logica della bacheca (le coordinate sono in questa scala)
export const PEN_COLORS = ['#141413', '#FFFFFF', '#F5B544', '#F4987C', '#3CCB8E', '#5B8CFF', '#A35CFF'];
const PEN_SIZES = [[4, 'Fine'], [9, 'Media'], [22, 'Grossa']];

let C = null; // dipendenze passate da app.js
export function initBoard(ctx) { C = ctx; }

const B = {
  id: null, items: [], strokes: [], unsub: [], tool: 'move', color: '#141413', size: 9,
  sel: null, undo: [], scale: 1, els: new Map(), drawing: null, drag: null, erasing: false, bound: false, uploading: 0,
  free: false, view: { tx: 0, ty: 0, z: 1 }, ptrs: new Map(), pinch: null, pan: null, ipinch: null,
};
export const boardState = B;

const imgUrl = (id) => `/img/${C.S.user.uid}/${id}`;
const board = () => C.S.boards.find((b) => b.id === B.id);
const touchBoard = (extra = {}) => updateDoc(C.ref('boards', B.id), { updatedMs: Date.now(), ...extra }).catch(() => {});

// ---------------------------------------------------------------- viste
export function viewBoards() {
  const { S, esc, ICON } = C;
  const boards = [...S.boards].sort((a, b) => (b.updatedMs || 0) - (a.updatedMs || 0));
  return `
  <header><p class="eyebrow">Area creativa</p><h1>Ispirazioni</h1>
  <p class="lead">Bacheche dove salvare le foto che ti piacciono, disegnare e scrivere appunti.</p></header>
  ${boards.length ? `<div class="boards">${boards.map((b) => `<div class="board-card">
      <button class="board-open" data-a="open-board" data-id="${b.id}">
        <span class="board-thumb ${b.bg === 'notte' ? 'notte' : b.bg === 'libero' ? 'libero' : ''}">${b.cover ? `<img src="${imgUrl(b.cover)}" alt="" loading="lazy">` : ICON.image}</span>
        <span class="board-name">${esc(b.name)}</span></button>
      <button class="board-del" data-a="ask-delete-board" data-id="${b.id}" aria-label="Elimina ${esc(b.name)}">${ICON.trash}</button>
    </div>`).join('')}</div>`
    : '<p class="empty">Ancora nessuna bacheca. Creane una per iniziare.</p>'}
  <button class="add" data-a="new-board">+ Nuova bacheca</button>`;
}

export function viewBoardShell() {
  const b = C.S.boards.find((x) => x.id === C.ui.board);
  if (!b) { C.ui.board = null; return viewBoards(); }
  return `
  <div class="board-top">
    <button class="btn ghost" data-a="close-board" style="height:40px;padding:0 12px;font-size:14px">← Bacheche</button>
    <button class="board-title" data-a="edit-board" data-id="${b.id}" aria-label="Rinomina la bacheca">${C.esc(b.name)}</button>
    <button class="icon-btn" data-a="edit-board" data-id="${b.id}" aria-label="Impostazioni della bacheca">${C.ICON.gear}</button>
    <button class="icon-btn danger-ic" data-a="ask-delete-board" data-id="${b.id}" aria-label="Elimina la bacheca">${C.ICON.trash}</button>
  </div>
  <div id="board-sel" class="board-sel"></div>
  ${isFree(b) ? `<div id="board-vp" class="free-vp">
    <div id="board-root" class="free-world">
      <svg id="board-ink" class="board-ink free-ink" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"></svg>
    </div>
    <div class="zoom-ctl">
      <button data-a="bzoom" data-v="in" aria-label="Ingrandisci">+</button>
      <button data-a="bzoom" data-v="out" aria-label="Rimpicciolisci">−</button>
      <button data-a="bzoom" data-v="fit" aria-label="Mostra tutto" style="font-size:12px">Tutto</button>
    </div>
  </div>` : `<div id="board-wrap">
    <div id="board-root" class="board ${b.bg === 'notte' ? 'notte' : ''}">
      <svg id="board-ink" class="board-ink" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="none" aria-hidden="true"></svg>
    </div>
  </div>`}
  <div id="board-tools" class="board-tools"></div>
  <input type="file" id="board-file" accept="image/*" multiple hidden>`;
}

// ---------------------------------------------------------------- apertura / chiusura
export function mountBoard() {
  const id = C.ui.board;
  if (B.id !== id) {
    leaveBoard();
    B.id = id;
    B.items = []; B.strokes = []; B.undo = []; B.sel = null; B.tool = 'nav';
    B.color = (board() && board().bg === 'notte') ? '#FFFFFF' : '#141413';
    B.unsub.push(onSnapshot(query(C.col('bitems'), where('boardId', '==', id)), (snap) => {
      B.items = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      syncBoard();
    }));
    B.unsub.push(onSnapshot(query(C.col('strokes'), where('boardId', '==', id)), (snap) => {
      B.strokes = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.t || 0) - (b.t || 0));
      syncBoard();
    }));
  }
  B.els = new Map();
  B.free = isFree();
  B.ptrs = new Map(); B.pinch = null; B.pan = null; B.ipinch = null;
  const root = document.getElementById('board-root');
  const surface = document.getElementById('board-vp') || root;
  if (B.free) {
    const saved = JSON.parse(localStorage.getItem(`wild-view-${id}`) || 'null');
    if (saved && saved.z) B.view = saved;
    else { const vp = surface.getBoundingClientRect(); const z = Math.min(1, vp.width / 1200); B.view = { z, tx: vp.width / 2 - 500 * z, ty: 40 }; }
    surface.addEventListener('wheel', onWheel, { passive: false });
  }
  surface.addEventListener('pointerdown', onDown);
  surface.addEventListener('dragover', (e) => e.preventDefault());
  surface.addEventListener('drop', (e) => {
    e.preventDefault();
    addPhotos([...(e.dataTransfer?.files || [])], pointFromEvent(e));
  });
  document.getElementById('board-file').addEventListener('change', (e) => {
    addPhotos([...e.target.files]);
    e.target.value = '';
  });
  if (!B.bound) {
    B.bound = true;
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('blur', () => B.ptrs.clear());
    window.addEventListener('resize', () => { if (B.id && document.getElementById('board-root')) syncBoard(); });
    document.addEventListener('paste', (e) => {
      if (!B.id || !document.getElementById('board-root')) return;
      const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
      if (files.length) { e.preventDefault(); addPhotos(files); }
    });
  }
  syncBoard();
  renderTools();
}

export function leaveBoard() {
  B.unsub.forEach((u) => u());
  B.unsub = [];
  B.id = null;
  B.sel = null;
  B.drag = null;
  B.drawing = null;
}

// ---------------------------------------------------------------- disegno della bacheca
function boardHeight() {
  let max = 0;
  for (const it of B.items) max = Math.max(max, it.y + (it.type === 'photo' ? it.w * (it.ar || 1) : (it.size || 40) * 3));
  for (const s of B.strokes) for (let i = 1; i < s.pts.length; i += 2) max = Math.max(max, s.pts[i]);
  return Math.max(1400, Math.ceil(max + 700));
}

function pathD(pts) {
  if (pts.length < 4) return pts.length === 2 ? `M${pts[0]} ${pts[1]}l0.1 0` : '';
  let d = `M${pts[0]} ${pts[1]}`;
  for (let i = 2; i < pts.length - 2; i += 2) {
    const mx = (pts[i] + pts[i + 2]) / 2; const my = (pts[i + 1] + pts[i + 3]) / 2;
    d += `Q${pts[i]} ${pts[i + 1]} ${mx} ${my}`;
  }
  return d + `L${pts[pts.length - 2]} ${pts[pts.length - 1]}`;
}
const strokeSvg = (s) => `<path d="${pathD(s.pts)}" fill="none" stroke="${s.color}" stroke-width="${s.w}" stroke-linecap="round" stroke-linejoin="round"${s.w >= 20 ? ' stroke-opacity=".55"' : ''}/>`;

export function syncBoard() {
  const root = document.getElementById('board-root');
  if (!root || !B.id) return;
  const H = B.free ? 0 : boardHeight();
  if (B.free) {
    B.scale = 1;
    applyView();
  } else {
    B.scale = root.parentElement.clientWidth / BW;
    root.style.height = `${H * B.scale}px`;
  }
  const surf = document.getElementById('board-vp') || root;
  surf.classList.toggle('tool-move', B.tool === 'move');
  surf.classList.toggle('tool-nav', B.tool === 'nav');
  surf.classList.toggle('tool-draw', B.tool !== 'move' && B.tool !== 'nav');
  const seen = new Set();
  for (const it of B.items) {
    seen.add(it.id);
    let el = B.els.get(it.id);
    if (!el) {
      el = document.createElement('div');
      el.className = `bitem ${it.type}`;
      el.dataset.id = it.id;
      el.innerHTML = (it.type === 'photo' ? `<img src="${imgUrl(it.imgId)}" alt="" draggable="false">` : '<div class="txt"></div>') + '<span class="handle" aria-hidden="true"></span>';
      root.appendChild(el);
      B.els.set(it.id, el);
    }
    if (!(B.drag && B.drag.id === it.id)) place(el, it);
    if (it.type === 'text') {
      const t = el.querySelector('.txt');
      if (t.textContent !== it.text) t.textContent = it.text;
      t.style.color = it.color || '#141413';
    }
    el.classList.toggle('sel', B.sel === it.id);
  }
  for (const [id, el] of B.els) if (!seen.has(id)) { el.remove(); B.els.delete(id); }
  if (B.sel && !seen.has(B.sel)) B.sel = null;
  const ink = document.getElementById('board-ink');
  if (!B.free) ink.setAttribute('viewBox', `0 0 ${BW} ${H}`);
  ink.innerHTML = B.strokes.map(strokeSvg).join('') + (B.drawing ? strokeSvg(B.drawing) : '');
  renderSel();
}

function place(el, it) {
  const s = B.scale;
  el.style.left = `${it.x * s}px`;
  el.style.top = `${it.y * s}px`;
  el.style.width = `${it.w * s}px`;
  if (it.type === 'photo') el.style.height = `${it.w * (it.ar || 1) * s}px`;
  else el.querySelector('.txt').style.fontSize = `${(it.size || 40) * s}px`;
  el.style.zIndex = String((it.type === 'text' ? 3000 : 10) + (it.z || 0));
}

function renderTools() {
  const el = document.getElementById('board-tools');
  if (!el) return;
  const { ICON } = C;
  const tool = (k, label, icon) => `<button data-a="btool" data-v="${k}" class="${B.tool === k ? 'on' : ''}" aria-pressed="${B.tool === k}">${icon}<span>${label}</span></button>`;
  el.innerHTML = `
    ${B.tool === 'pen' ? `<div class="pen-row">
      ${PEN_COLORS.map((c) => `<button data-a="bcolor" data-v="${c}" class="swatch ${B.color === c ? 'on' : ''}" style="background:${c}" aria-label="Colore ${c}" aria-pressed="${B.color === c}"></button>`).join('')}
      <span class="sep"></span>
      ${PEN_SIZES.map(([w, l]) => `<button data-a="bsize" data-v="${w}" class="size ${B.size === w ? 'on' : ''}" aria-label="Tratto ${l}" aria-pressed="${B.size === w}"><i style="width:${Math.min(w, 18) + 2}px;height:${Math.min(w, 18) + 2}px"></i></button>`).join('')}
    </div>` : ''}
    ${B.tool === 'nav' ? `<p class="tool-hint">${B.free ? 'Trascina per muoverti · due dita per lo zoom · niente si sposta' : 'Scorri il foglio liberamente: foto e scritte restano ferme'}</p>` : ''}
    ${B.tool === 'move' ? `<p class="tool-hint">${B.free ? 'Trascina lo sfondo per muoverti · due dita sulla foto per ingrandirla' : 'Trascina foto e scritte per spostarle · due dita sopra per ingrandirle'}</p>` : ''}
    ${B.tool === 'text' ? '<p class="tool-hint">Tocca un punto della bacheca per scrivere lì.</p>' : ''}
    ${B.tool === 'eraser' ? '<p class="tool-hint">Passa il dito sui disegni da cancellare.</p>' : ''}
    <div class="tool-row">
      ${tool('nav', 'Naviga', ICON.palm)}
      ${tool('move', 'Sposta', ICON.hand)}
      ${tool('pen', 'Penna', ICON.pen)}
      ${tool('eraser', 'Gomma', ICON.eraser)}
      ${tool('text', 'Testo', ICON.text)}
      <button data-a="bphoto">${ICON.image}<span>Foto</span></button>
      <button data-a="bundo" ${B.undo.length ? '' : 'disabled'}>${ICON.undo}<span>Annulla</span></button>
    </div>`;
}

function renderSel() {
  const el = document.getElementById('board-sel');
  if (!el) return;
  const it = B.sel && B.items.find((x) => x.id === B.sel);
  el.innerHTML = it ? `
    ${it.type === 'text' ? '<button class="btn ghost" data-a="bsel-edit">Modifica</button>' : ''}
    <button class="btn ghost" data-a="bsel-front">Porta davanti</button>
    <button class="btn danger" data-a="bsel-del">Elimina</button>` : '';
  el.classList.toggle('show', !!it);
}

// ---------------------------------------------------------------- tocchi e mouse
function pointFromEvent(e) {
  if (B.free) {
    const r = document.getElementById('board-vp').getBoundingClientRect();
    return { x: (e.clientX - r.left - B.view.tx) / B.view.z, y: (e.clientY - r.top - B.view.ty) / B.view.z };
  }
  const root = document.getElementById('board-root');
  const r = root.getBoundingClientRect();
  return { x: (e.clientX - r.left) / B.scale, y: (e.clientY - r.top) / B.scale };
}

// ---- Spazio libero: spostamento e zoom
let viewSaveT = null;
function applyView() {
  const root = document.getElementById('board-root');
  const vp = document.getElementById('board-vp');
  if (!root || !vp) return;
  const { tx, ty, z } = B.view;
  root.style.transform = `translate(${tx}px, ${ty}px) scale(${z})`;
  root.style.setProperty('--hs', String(1 / z));
  const g = 40 * z;
  vp.style.backgroundSize = `${g}px ${g}px`;
  vp.style.backgroundPosition = `${tx}px ${ty}px`;
  clearTimeout(viewSaveT);
  const id = B.id;
  viewSaveT = setTimeout(() => localStorage.setItem(`wild-view-${id}`, JSON.stringify(B.view)), 400);
}
function zoomAt(cx, cy, nz) {
  const z = Math.max(0.05, Math.min(4, nz));
  const wx = (cx - B.view.tx) / B.view.z; const wy = (cy - B.view.ty) / B.view.z;
  B.view = { z, tx: cx - wx * z, ty: cy - wy * z };
  applyView();
}
function vpPoint(e) {
  const r = document.getElementById('board-vp').getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}
function onWheel(e) {
  if (!B.free) return;
  e.preventDefault();
  const p = vpPoint(e);
  if (e.ctrlKey || e.metaKey) zoomAt(p.x, p.y, B.view.z * Math.exp(-e.deltaY * 0.01));
  else { B.view = { ...B.view, tx: B.view.tx - e.deltaX, ty: B.view.ty - e.deltaY }; applyView(); }
}
function fitAll() {
  const vp = document.getElementById('board-vp');
  if (!vp) return;
  let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
  for (const it of B.items) {
    const h = it.type === 'photo' ? it.w * (it.ar || 1) : (it.size || 40) * 3;
    x0 = Math.min(x0, it.x); y0 = Math.min(y0, it.y); x1 = Math.max(x1, it.x + it.w); y1 = Math.max(y1, it.y + h);
  }
  for (const st of B.strokes) for (let i = 0; i < st.pts.length; i += 2) { x0 = Math.min(x0, st.pts[i]); x1 = Math.max(x1, st.pts[i]); y0 = Math.min(y0, st.pts[i + 1]); y1 = Math.max(y1, st.pts[i + 1]); }
  const W = vp.clientWidth; const Hh = vp.clientHeight;
  if (!isFinite(x0)) { const z = Math.min(1, W / 1200); B.view = { z, tx: W / 2 - 500 * z, ty: 40 }; applyView(); return; }
  const pad = 60;
  const z = Math.max(0.05, Math.min(2, Math.min((W - pad * 2) / Math.max(1, x1 - x0), (Hh - pad * 2) / Math.max(1, y1 - y0))));
  B.view = { z, tx: (W - (x1 - x0) * z) / 2 - x0 * z, ty: (Hh - (y1 - y0) * z) / 2 - y0 * z };
  applyView();
}
function startPinch() {
  const [a, b] = [...B.ptrs.values()];
  // due dita: annullo il tratto o lo spostamento in corso e passo allo zoom
  B.drawing = null; B.erasing = false;
  if (B.drag) { const it = B.items.find((x) => x.id === B.drag.id); if (it) place(B.drag.el, it); B.drag = null; }
  B.pan = null;
  B.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, view: { ...B.view } };
  syncInk();
}

// due dita su una foto o una scritta: la ingrandisco o la rimpicciolisco
function startItemPinch(id) {
  const it = B.items.find((x) => x.id === id);
  const el = B.els.get(id);
  if (!it || !el) return false;
  if (B.drag) { place(B.drag.el, it); B.drag = null; }
  const [a, b] = [...B.ptrs.values()];
  const h = it.type === 'photo' ? it.w * (it.ar || 1) : 0;
  B.ipinch = { id, el, d: Math.hypot(a.x - b.x, a.y - b.y) || 1, w: it.w, size: it.size || 40, cx: it.x + it.w / 2, cy: it.y + h / 2, y: it.y };
  B.sel = id; syncBoard(); grab(true);
  return true;
}
const ptOf = (e) => (B.free ? vpPoint(e) : { x: e.clientX, y: e.clientY });
// mentre tengo il dito su un oggetto blocco lo scorrimento della pagina, così il secondo dito funziona
function grab(on) { const surf = document.getElementById('board-vp') || document.getElementById('board-root'); if (surf) surf.classList.toggle('grab', on); }

function onDown(e) {
  if (e.button > 0) return;
  if (e.target.closest('.zoom-ctl')) return;
  B.ptrs.set(e.pointerId, ptOf(e));
  if (B.ptrs.size >= 2) {
    if (B.ipinch) return;
    const target = B.tool === 'move' && B.drag && B.drag.id;
    if (target && startItemPinch(target)) { e.preventDefault(); return; }
    if (B.free) { e.preventDefault(); startPinch(); return; }
    return;
  }
  const p = pointFromEvent(e);
  const itemEl = e.target.closest('.bitem');
  if (B.tool === 'pen') {
    e.preventDefault();
    B.drawing = { pts: [Math.round(p.x), Math.round(p.y)], color: B.color, w: B.size };
    B.pointer = e.pointerId;
    syncInk();
    return;
  }
  if (B.tool === 'eraser') {
    e.preventDefault();
    B.erasing = true;
    eraseAt(p);
    return;
  }
  if (B.tool === 'text') {
    e.preventDefault();
    const it = itemEl && B.items.find((x) => x.id === itemEl.dataset.id && x.type === 'text');
    setTimeout(() => {
      if (it) C.openSheet({ type: 'btext', id: it.id, text: it.text, color: it.color || B.color });
      else C.openSheet({ type: 'btext', id: null, x: B.free ? p.x - 20 : Math.max(0, p.x - 20), y: B.free ? p.y - 20 : Math.max(0, p.y - 20), text: '', color: B.color === '#FFFFFF' && !isNight() ? '#141413' : B.color });
    }, 0);
    return;
  }
  // Naviga: mi muovo soltanto, senza toccare foto e scritte
  if (B.tool === 'nav') {
    if (B.sel) { B.sel = null; syncBoard(); }
    if (B.free) { e.preventDefault(); const v = vpPoint(e); B.pan = { x: v.x, y: v.y, tx: B.view.tx, ty: B.view.ty }; }
    return;
  }
  // Sposta
  if (!itemEl) {
    if (B.sel) { B.sel = null; syncBoard(); }
    if (B.free) { e.preventDefault(); const v = vpPoint(e); B.pan = { x: v.x, y: v.y, tx: B.view.tx, ty: B.view.ty }; }
    return;
  }
  e.preventDefault();
  const it = B.items.find((x) => x.id === itemEl.dataset.id);
  if (!it) return;
  const wasSel = B.sel === it.id;
  B.sel = it.id;
  B.drag = {
    id: it.id, el: itemEl, start: p, x: it.x, y: it.y, w: it.w, size: it.size, moved: false, wasSel,
    resize: !!e.target.closest('.handle'),
  };
  syncBoard(); grab(true);
}

const isNight = () => (board() && board().bg === 'notte');
const isFree = (b) => (b || board() || {}).bg === 'libero';

function onMove(e) {
  if (!B.id) return;
  if (B.ptrs.has(e.pointerId)) {
    B.ptrs.set(e.pointerId, ptOf(e));
    if (B.ipinch) {
      e.preventDefault();
      if (B.ptrs.size < 2) return;
      const [a, b] = [...B.ptrs.values()];
      const q = B.ipinch; const it = B.items.find((x) => x.id === q.id);
      if (!it) return;
      const k = (Math.hypot(a.x - b.x, a.y - b.y) || 1) / q.d;
      const w = Math.max(60, Math.min(B.free ? 20000 : BW * 1.5, q.w * k));
      const kk = w / q.w;
      const now = { w: Math.round(w), x: Math.round(q.cx - w / 2) };
      if (it.type === 'photo') now.y = Math.round(q.cy - (w * (it.ar || 1)) / 2);
      else { now.size = Math.max(14, Math.round(q.size * kk)); now.y = q.y; }
      if (!B.free) now.y = Math.max(0, now.y);
      q.now = now;
      place(q.el, { ...it, ...now });
      return;
    }
    if (B.free && B.pinch && B.ptrs.size >= 2) {
      e.preventDefault();
      const [a, b] = [...B.ptrs.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const mx = (a.x + b.x) / 2; const my = (a.y + b.y) / 2;
      const v0 = B.pinch.view;
      const z = Math.max(0.05, Math.min(4, v0.z * (d / B.pinch.d)));
      const wx = (B.pinch.mx - v0.tx) / v0.z; const wy = (B.pinch.my - v0.ty) / v0.z;
      B.view = { z, tx: mx - wx * z, ty: my - wy * z };
      applyView();
      return;
    }
  }
  if (B.pan) {
    e.preventDefault();
    const v = vpPoint(e);
    B.view = { ...B.view, tx: B.pan.tx + (v.x - B.pan.x), ty: B.pan.ty + (v.y - B.pan.y) };
    applyView();
    return;
  }
  if (B.drawing) {
    e.preventDefault();
    const p = pointFromEvent(e);
    const pts = B.drawing.pts;
    const dx = p.x - pts[pts.length - 2]; const dy = p.y - pts[pts.length - 1];
    if (dx * dx + dy * dy >= 9) { pts.push(Math.round(p.x), Math.round(p.y)); syncInk(); }
    return;
  }
  if (B.erasing) { e.preventDefault(); eraseAt(pointFromEvent(e)); return; }
  const d = B.drag;
  if (!d) return;
  e.preventDefault();
  const p = pointFromEvent(e);
  const dx = p.x - d.start.x; const dy = p.y - d.start.y;
  if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
  const it = B.items.find((x) => x.id === d.id);
  if (!it) return;
  if (d.resize) {
    const w = Math.max(80, Math.min(B.free ? 20000 : BW * 1.5, d.w + dx));
    d.now = { w, size: it.type === 'text' ? Math.max(14, Math.round((d.size || 40) * (w / d.w))) : undefined };
    place(d.el, { ...it, x: d.x, y: d.y, w, size: d.now.size ?? it.size });
  } else {
    d.now = B.free ? { x: Math.round(d.x + dx), y: Math.round(d.y + dy) }
      : { x: Math.round(Math.min(BW - 40, Math.max(-it.w + 40, d.x + dx))), y: Math.round(Math.max(0, d.y + dy)) };
    place(d.el, { ...it, ...d.now });
  }
}

async function onUp(e) {
  if (!B.id) return;
  if (e && B.ptrs.has(e.pointerId)) {
    B.ptrs.delete(e.pointerId);
    if (B.ipinch) {
      if (B.ptrs.size >= 2) return;
      const q = B.ipinch; B.ipinch = null;
      const it = B.items.find((x) => x.id === q.id);
      if (it && q.now) {
        const before = Object.fromEntries(Object.keys(q.now).map((k) => [k, it[k] ?? null]));
        Object.assign(it, q.now);
        pushUndo({ op: 'upd', col: 'bitems', id: it.id, before });
        syncBoard();
        await updateDoc(C.ref('bitems', it.id), q.now);
        touchBoard();
      }
      return;
    }
    if (B.ptrs.size === 0) grab(false);
    if (B.pinch) { if (B.ptrs.size < 2) B.pinch = null; return; }
  }
  if (B.pan) { B.pan = null; return; }
  if (B.drawing) {
    const s = B.drawing;
    B.drawing = null;
    if (s.pts.length >= 2) {
      const r = doc(C.col('strokes'));
      const data = { boardId: B.id, pts: s.pts, color: s.color, w: s.w, t: Date.now() };
      B.strokes.push({ id: r.id, ...data });
      syncInk();
      pushUndo({ op: 'add', col: 'strokes', id: r.id });
      await setDoc(r, data);
      touchBoard();
    }
    return;
  }
  if (B.erasing) { B.erasing = false; return; }
  const d = B.drag;
  if (!d) return;
  B.drag = null;
  const it = B.items.find((x) => x.id === d.id);
  if (!it) return;
  if (d.moved && d.now) {
    const clean = Object.fromEntries(Object.entries(d.now).filter(([, v]) => v !== undefined));
    const before = Object.fromEntries(Object.keys(clean).map((k) => [k, it[k] ?? null]));
    Object.assign(it, clean);
    pushUndo({ op: 'upd', col: 'bitems', id: it.id, before });
    await updateDoc(C.ref('bitems', it.id), clean);
    touchBoard();
  } else if (!d.moved && d.wasSel && it.type === 'text') {
    C.openSheet({ type: 'btext', id: it.id, text: it.text, color: it.color || '#141413' });
  }
  syncBoard();
}

function syncInk() {
  const ink = document.getElementById('board-ink');
  if (ink) ink.innerHTML = B.strokes.map(strokeSvg).join('') + (B.drawing ? strokeSvg(B.drawing) : '');
}

function eraseAt(p) {
  for (const s of [...B.strokes]) {
    const r = (B.free ? 16 / B.view.z : 16) + s.w / 2;
    let hit = false;
    for (let i = 0; i < s.pts.length && !hit; i += 2) {
      const dx = s.pts[i] - p.x; const dy = s.pts[i + 1] - p.y;
      if (dx * dx + dy * dy <= r * r) hit = true;
    }
    if (hit) {
      B.strokes = B.strokes.filter((x) => x.id !== s.id);
      const { id, ...data } = s;
      pushUndo({ op: 'del', col: 'strokes', id, data });
      deleteDoc(C.ref('strokes', id));
      syncInk();
    }
  }
}

// ---------------------------------------------------------------- annulla
function pushUndo(entry) {
  B.undo.push(entry);
  if (B.undo.length > 60) B.undo.shift();
  renderTools();
}
async function undo() {
  const u = B.undo.pop();
  renderTools();
  if (!u) return;
  if (u.op === 'add') await deleteDoc(C.ref(u.col, u.id));
  else if (u.op === 'del') await setDoc(C.ref(u.col, u.id), u.data);
  else if (u.op === 'upd') await updateDoc(C.ref(u.col, u.id), u.before);
}

// ---------------------------------------------------------------- foto
export async function prepareImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const max = 1600;
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * k); const h = Math.round(img.naturalHeight * k);
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    cv.getContext('2d').drawImage(img, 0, 0, w, h);
    const blob = await new Promise((res) => cv.toBlob(res, 'image/jpeg', 0.82));
    return { blob, w, h };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function addPhotos(files, at) {
  files = files.filter((f) => f && f.type.startsWith('image/'));
  if (!files.length || !B.id) return;
  if (!navigator.onLine) { C.toast('Serve internet per aggiungere foto'); return; }
  const boardId = B.id;
  C.toast(files.length > 1 ? `Carico ${files.length} foto…` : 'Carico la foto…');
  const root = document.getElementById('board-root');
  const r = root.getBoundingClientRect();
  // centro della parte visibile, in coordinate della bacheca
  let cx = BW / 2;
  let cy = at ? at.y : (window.innerHeight / 2 - r.top) / B.scale;
  if (B.free && !at) {
    const vp = document.getElementById('board-vp');
    cx = (vp.clientWidth / 2 - B.view.tx) / B.view.z;
    cy = (vp.clientHeight / 2 - B.view.ty) / B.view.z;
  }
  let n = 0;
  for (const f of files) {
    try {
      const { blob, w, h } = await prepareImage(f);
      const token = await C.auth.currentUser.getIdToken();
      const res = await fetch('/api/img', { method: 'POST', headers: { 'Content-Type': 'image/jpeg', Authorization: `Bearer ${token}` }, body: blob });
      if (!res.ok) throw new Error(`upload ${res.status}`);
      const { id } = await res.json();
      const ar = h / w;
      const bw = ar > 1.3 ? 480 : 640;
      const ref = doc(C.col('bitems'));
      const z = Math.max(0, ...B.items.map((x) => x.z || 0)) + 1;
      const x = at ? Math.round(at.x - bw / 2) : Math.round(cx - bw / 2 + (n % 3) * 30);
      const y = Math.round(cy - (bw * ar) / 2 + n * 30);
      const data = { boardId, type: 'photo', imgId: id, ar, w: bw, x: B.free ? x : Math.max(0, Math.min(BW - bw, x)), y: B.free ? y : Math.max(0, y), z, t: Date.now() };
      await setDoc(ref, data);
      if (B.id === boardId) pushUndo({ op: 'add', col: 'bitems', id: ref.id });
      const b = C.S.boards.find((x2) => x2.id === boardId);
      await updateDoc(C.ref('boards', boardId), { updatedMs: Date.now(), ...(b && !b.cover ? { cover: id } : {}) });
      n++;
    } catch (e) {
      console.error(e);
      C.toast('Non sono riuscito a caricare una foto');
    }
  }
  if (n) C.toast(n > 1 ? `${n} foto aggiunte` : 'Foto aggiunta');
}

// ---------------------------------------------------------------- azioni (chiamate da app.js)
export async function boardAction(a, v, el) {
  switch (a) {
    case 'btool': B.tool = v; B.sel = null; renderTools(); syncBoard(); return true;
    case 'bcolor': B.color = v; renderTools(); return true;
    case 'bsize': B.size = Number(v); renderTools(); return true;
    case 'bphoto': document.getElementById('board-file').click(); return true;
    case 'bzoom': {
      const vp = document.getElementById('board-vp');
      if (!vp) return true;
      if (v === 'fit') fitAll();
      else zoomAt(vp.clientWidth / 2, vp.clientHeight / 2, B.view.z * (v === 'in' ? 1.3 : 1 / 1.3));
      return true;
    }
    case 'bundo': await undo(); return true;
    case 'bsel-edit': {
      const it = B.items.find((x) => x.id === B.sel);
      if (it) C.openSheet({ type: 'btext', id: it.id, text: it.text, color: it.color || '#141413' });
      return true;
    }
    case 'bsel-front': {
      const it = B.items.find((x) => x.id === B.sel);
      if (!it) return true;
      const z = Math.max(0, ...B.items.map((x) => x.z || 0)) + 1;
      pushUndo({ op: 'upd', col: 'bitems', id: it.id, before: { z: it.z || 0 } });
      await updateDoc(C.ref('bitems', it.id), { z });
      return true;
    }
    case 'bsel-del': {
      const it = B.items.find((x) => x.id === B.sel);
      if (!it) return true;
      const { id, ...data } = it;
      B.sel = null;
      pushUndo({ op: 'del', col: 'bitems', id, data });
      await deleteDoc(C.ref('bitems', id));
      if (it.type === 'photo') {
        const b = board();
        if (b && b.cover === it.imgId) {
          const other = B.items.find((x) => x.type === 'photo' && x.id !== id);
          await updateDoc(C.ref('boards', b.id), { cover: other ? other.imgId : null });
        }
      }
      return true;
    }
    default: return false;
  }
}

export async function saveText(s, text, color) {
  if (s.id) {
    const it = B.items.find((x) => x.id === s.id);
    if (!text.trim()) {
      if (it) { const { id, ...data } = it; pushUndo({ op: 'del', col: 'bitems', id, data }); }
      await deleteDoc(C.ref('bitems', s.id));
      return;
    }
    if (it) pushUndo({ op: 'upd', col: 'bitems', id: it.id, before: { text: it.text, color: it.color || '#141413' } });
    await updateDoc(C.ref('bitems', s.id), { text, color });
  } else {
    if (!text.trim()) return;
    const ref = doc(C.col('bitems'));
    await setDoc(ref, { boardId: B.id, type: 'text', text, color, size: 56, w: 600, x: Math.round(B.free ? s.x : Math.min(BW - 200, s.x)), y: Math.round(s.y), z: 0, t: Date.now() });
    pushUndo({ op: 'add', col: 'bitems', id: ref.id });
  }
  touchBoard();
}

export async function deleteText(id) {
  const it = B.items.find((x) => x.id === id);
  if (it) { const { id: _, ...data } = it; pushUndo({ op: 'del', col: 'bitems', id, data }); }
  await deleteDoc(C.ref('bitems', id));
}

export async function deleteBoard(id) {
  const items = (await getDocs(query(C.col('bitems'), where('boardId', '==', id)))).docs;
  const strokes = (await getDocs(query(C.col('strokes'), where('boardId', '==', id)))).docs;
  const imgs = items.map((d) => d.data().imgId).filter(Boolean);
  const all = [...items, ...strokes].map((d) => d.ref);
  for (let i = 0; i < all.length; i += 400) {
    const b = writeBatch(C.db);
    all.slice(i, i + 400).forEach((r) => b.delete(r));
    await b.commit();
  }
  await deleteDoc(C.ref('boards', id));
  if (imgs.length) C.api('/api/img/delete', { ids: imgs }).catch(() => {});
}

export async function createBoard(name, bg) {
  const ref = doc(C.col('boards'));
  await setDoc(ref, { name, bg, cover: null, updatedMs: Date.now(), createdAt: serverTimestamp() });
  return ref.id;
}
