// Wild – la tua giornata, la tua settimana, il tuo mese.
import { initializeApp } from 'firebase/app';
import {
  getAuth, connectAuthEmulator, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  sendPasswordResetEmail, signOut,
} from 'firebase/auth';
import {
  initializeFirestore, connectFirestoreEmulator, persistentLocalCache, persistentMultipleTabManager, collection, doc,
  onSnapshot, setDoc, updateDoc, deleteDoc, addDoc, writeBatch, runTransaction, increment, serverTimestamp,
} from 'firebase/firestore';
import { FIREBASE_CONFIG, VAPID_PUBLIC_KEY } from './config.js';
import { romeParts, addDays, mondayOf, periodStart, dayIndex } from '../shared/time.js';
import {
  initBoard, viewBoards, viewBoardShell, mountBoard, leaveBoard, syncBoard, boardState, boardAction,
  saveText, deleteText, deleteBoard, createBoard, PEN_COLORS,
} from './board.js';
import { initMoney, viewMoney, moneyAction, moneySheet, moneySubmit, seedMoney, monthStats, euro } from './money.js';
import { initVideo, viewVideo, videoAction, videoSheet, videoSubmit, flushVideo, typingVideo, growAll } from './video.js';

// ---------------------------------------------------------------- utilità
const $app = document.getElementById('app');
const $tabs = document.getElementById('tabs');
const $sheet = document.getElementById('sheet');
const $toast = document.getElementById('toast');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DAYS = ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica'];
const DAYS_SHORT = ['L', 'M', 'M', 'G', 'V', 'S', 'D'];
const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const monthName = (ym) => MONTHS[Number(ym.slice(5, 7)) - 1];
const monthLabel = (ym) => `${cap(monthName(ym))} ${ym.slice(0, 4)}`;
const prevMonth = (ym) => { const [y, m] = ym.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`; };
const nextMonth = (ym) => { const [y, m] = ym.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; };
const dateLabel = (iso) => `${DAYS[dayIndex(iso)]} ${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]}`;
const today = () => romeParts().date;
const thisMonth = () => today().slice(0, 7);
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

const ICON = {
  check: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7"/></svg>',
  bell: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/></svg>',
  gear: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  left: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>',
  right: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
  arrow: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  oggi: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  bonus: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.5 6.7 19.4l1.2-6L3.4 9.3l6-.7z"/></svg>',
  diario: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 4h12a4 4 0 0 1 4 4v12H8a4 4 0 0 1-4-4z"/><path d="M8 9h8M8 13h6"/></svg>',
  note: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6M8 13h8M8 17h5"/></svg>',
  image: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/></svg>',
  palm: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 11V6a2 2 0 0 0-4 0v5M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/></svg>',
  hand: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 9l-3 3 3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20"/></svg>',
  pen: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
  eraser: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 20H8l-5-5a2 2 0 0 1 0-2.8l9.2-9.2a2 2 0 0 1 2.8 0l5.6 5.6a2 2 0 0 1 0 2.8L13 19"/><path d="M6.5 10.5l7 7"/></svg>',
  text: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7V4h16v3M9 20h6M12 4v16"/></svg>',
  undo: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/></svg>',
  trash: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6M10 11v6M14 11v6"/></svg>',
  folder: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M3 6a2 2 0 0 1 2-2h4l2 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>',
  mese: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/></svg>',
};

function toast(msg) {
  $toast.textContent = msg;
  $toast.classList.add('show');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => $toast.classList.remove('show'), 2200);
}

// ---------------------------------------------------------------- le tre aree dell'app
const SECTIONS = {
  giornata: { label: 'Giornata', icon: 'oggi', tabs: [['oggi', 'Oggi'], ['settimana', 'Settimana'], ['bonus', 'Bonus']] },
  bilancio: { label: 'Bilancio', icon: 'mese', tabs: [['diario', 'Diario'], ['mese', 'Mese'], ['anno', 'Anno']] },
  note: { label: 'Note', icon: 'note', tabs: [['note', 'Note']] },
  ispira: { label: 'Ispirazioni', icon: 'image', tabs: [['bacheche', 'Bacheche'], ['video', 'Video']] },
};
const sectionOf = (tab) => Object.keys(SECTIONS).find((k) => SECTIONS[k].tabs.some(([t]) => t === tab)) || 'giornata';
const lastTab = { giornata: 'oggi', bilancio: 'diario', note: 'note', ispira: 'bacheche' };
function subnav() {
  const sec = SECTIONS[sectionOf(ui.tab)];
  if (sec.tabs.length < 2) return '';
  return `<div class="subnav" role="tablist" aria-label="${sec.label}">${sec.tabs.map(([k, l]) =>
    `<button role="tab" data-a="tab" data-v="${k}" class="${ui.tab === k ? 'on' : ''}" aria-selected="${ui.tab === k}">${l}</button>`).join('')}</div>`;
}

// ---------------------------------------------------------------- Firebase
if (!FIREBASE_CONFIG) {
  $app.innerHTML = '<p class="loading">Wild</p><p class="hint" style="text-align:center">Configurazione non ancora impostata.</p>';
  throw new Error('FIREBASE_CONFIG mancante');
}
const fb = initializeApp(FIREBASE_CONFIG);
const auth = getAuth(fb);
const db = initializeFirestore(fb, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
if (FIREBASE_CONFIG.useEmulator) { // solo per le prove in locale
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8080);
}

// ---------------------------------------------------------------- stato
const params = new URLSearchParams(location.search);
const S = {
  user: null,
  loaded: {},
  tasks: [], bonus: [], diary: {}, goals: [], months: {}, weeks: [], meta: null, folders: [], notes: [], boards: [], vprojects: [], episodes: [], ygoals: [], accounts: [], moves: [],
};
const ui = {
  tab: ['oggi', 'settimana', 'bonus', 'diario', 'mese', 'note', 'bacheche', 'video', 'anno', 'soldi'].includes(params.get('tab')) ? params.get('tab') : 'home',
  day: romeParts().day,
  diaryDate: today(),
  month: thisMonth(),
  year: null, // anno dei propositi (si imposta all'avvio)
  mmonth: thisMonth(), // mese mostrato in Soldi
  mseg: null, // categoria evidenziata nel grafico
  recap: null, // mese del recap aperto
  folder: null, // cartella delle note aperta
  note: null, // nota aperta ('new' = nuova, non ancora salvata)
  board: null, // bacheca aperta
  vproj: null, // idea video aperta
  vep: null, // episodio aperto
  ask: params.get('ask'),
  sheet: null,
  login: { mode: 'in', err: '' },
};
ui.year = defaultYear();
if (params.has('ask') || params.has('tab')) history.replaceState(null, '', '/');

let unsub = [];
const col = (name) => collection(db, 'users', S.user.uid, name);
const ref = (name, id) => doc(db, 'users', S.user.uid, name, id);

onAuthStateChanged(auth, (user) => {
  unsub.forEach((u) => u());
  unsub = [];
  S.user = user;
  S.loaded = {};
  if (!user) { render(); return; }
  const listen = (name, apply) => unsub.push(onSnapshot(col(name), (snap) => {
    apply(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    S.loaded[name] = true;
    afterData(name);
  }, (e) => console.error(name, e)));
  listen('tasks', (rows) => { S.tasks = rows; });
  listen('bonus', (rows) => { S.bonus = rows; });
  listen('diary', (rows) => { S.diary = Object.fromEntries(rows.map((r) => [r.id, r])); });
  listen('goals', (rows) => { S.goals = rows; });
  listen('months', (rows) => { S.months = Object.fromEntries(rows.map((r) => [r.id, r])); });
  listen('weeks', (rows) => { S.weeks = rows; });
  listen('folders', (rows) => { S.folders = rows; });
  listen('notes', (rows) => { S.notes = rows; });
  listen('boards', (rows) => { S.boards = rows; });
  listen('vprojects', (rows) => { S.vprojects = rows; });
  listen('episodes', (rows) => { S.episodes = rows; });
  listen('ygoals', (rows) => { S.ygoals = rows; });
  listen('accounts', (rows) => { S.accounts = rows; });
  listen('moves', (rows) => { S.moves = rows; });
  unsub.push(onSnapshot(ref('meta', 'state'), (snap) => {
    S.meta = snap.exists() ? snap.data() : {};
    S.loaded.meta = true;
    afterData('meta');
  }));
  render();
});

function afterData(name) {
  if (S.loaded.tasks && S.loaded.meta) maybeReset();
  if (S.loaded.folders && S.loaded.meta) seedFolders();
  if (S.loaded.accounts && S.loaded.meta) seedMoney();
  if (name === 'tasks' || name === 'diary' || name === 'meta') scheduleSync();
  scheduleRender();
}

// ---------------------------------------------------------------- cartelle iniziali delle note
let seeding = false;
async function seedFolders() {
  if (seeding || (S.meta && S.meta.notesSeeded)) return;
  seeding = true;
  try {
    await runTransaction(db, async (tx) => {
      const m = await tx.get(ref('meta', 'state'));
      if (m.exists() && m.data().notesSeeded) return;
      if (!S.folders.length) {
        ['Idee creative', 'Appunti'].forEach((name, i) => tx.set(doc(col('folders')), { name, order: i, createdAt: serverTimestamp() }));
      }
      tx.set(ref('meta', 'state'), { notesSeeded: true }, { merge: true });
    });
  } catch (e) {
    console.error('seed', e);
  } finally {
    seeding = false;
  }
}

// ---------------------------------------------------------------- azzeramento della domenica (15:00)
let resetting = false;
async function maybeReset() {
  const cur = periodStart();
  const last = S.meta && S.meta.period;
  if (resetting || last === cur) return;
  resetting = true;
  try {
    if (!last) {
      await setDoc(ref('meta', 'state'), { period: cur }, { merge: true });
      return;
    }
    // Salvo com'è andata la settimana (serve al recap), poi tolgo tutte le spunte.
    const items = S.tasks.map((t) => ({ title: t.title, kind: t.kind, day: t.day, done: !!t.done }));
    await runTransaction(db, async (tx) => {
      const m = await tx.get(ref('meta', 'state'));
      if (m.exists() && m.data().period === cur) return;
      tx.set(ref('weeks', last), { weekStart: addDays(last, 1), items, savedAt: serverTimestamp() });
      for (const t of S.tasks) if (t.done) tx.update(ref('tasks', t.id), { done: false });
      tx.set(ref('meta', 'state'), { period: cur }, { merge: true });
    });
  } catch (e) {
    console.error('reset', e);
  } finally {
    resetting = false;
  }
}

// ---------------------------------------------------------------- server (notifiche)
async function api(path, body) {
  const token = await auth.currentUser.getIdToken();
  const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${path} ${r.status}`);
  return r.json();
}

let syncTimer = null;
function scheduleSync() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncNow, 1500);
}
async function syncNow(force) {
  if (!S.user || !S.loaded.tasks || !S.loaded.meta || !S.loaded.diary) return;
  const d = S.diary[today()];
  const payload = {
    tasks: S.tasks.map((t) => ({ id: t.id, title: t.title, day: t.day, kind: t.kind, time: t.time || '', question: t.question || '', done: !!t.done })),
    period: (S.meta && S.meta.period) || null,
    diaryDate: d && (d.pos || d.neg || d.extra) ? today() : null,
  };
  const key = `wild-sync-${S.user.uid}`;
  const sig = JSON.stringify(payload);
  if (!force && localStorage.getItem(key) === sig) return;
  try {
    await api('/api/sync', payload);
    localStorage.setItem(key, sig);
  } catch (e) {
    console.warn('sync', e);
  }
}

function b64ToBytes(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

async function enablePush() {
  if (!pushSupported()) {
    toast(isIOS() ? 'Prima aggiungi Wild alla schermata Home' : 'Questo browser non supporta le notifiche');
    return;
  }
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') { toast('Notifiche non permesse'); renderSheet(); return; }
  try {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(VAPID_PUBLIC_KEY) });
    await api('/api/subscribe', { subscription: sub.toJSON() });
    await syncNow(true);
    localStorage.setItem('wild-push', '1');
    toast('Notifiche attivate');
  } catch (e) {
    console.error(e);
    toast('Non sono riuscito ad attivarle, riprova');
  }
  renderSheet();
}

// ---------------------------------------------------------------- render
let renderQueued = false;
function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  requestAnimationFrame(() => { renderQueued = false; render(); });
}

function render() {
  // Mentre scrivi una nota non ridisegno la pagina (la tastiera resta ferma).
  if (S.user && ui.tab === 'note' && ui.note && document.activeElement && document.activeElement.id === 'note-text') return;
  if (S.user && ui.tab === 'video' && typingVideo()) return;
  // Conserva quello che stai scrivendo se la pagina si aggiorna.
  const a = document.activeElement;
  const keep = a && a.id && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA') ? { id: a.id, v: a.value, s: a.selectionStart, e: a.selectionEnd } : null;
  const inBoard = !!(S.user && S.loaded.tasks && ui.tab === 'bacheche' && ui.board && S.boards.some((b) => b.id === ui.board));
  document.body.classList.toggle('in-board', inBoard);
  document.body.classList.toggle('in-free', inBoard && (S.boards.find((b) => b.id === ui.board) || {}).bg === 'libero');
  // La bacheca aperta si aggiorna da sola, senza ridisegnare tutta la pagina.
  if (inBoard && boardState.id === ui.board && document.getElementById('board-root')) {
    const t = document.querySelector('.board-title');
    const b = S.boards.find((x) => x.id === ui.board);
    if (t && b && t.textContent !== b.name) t.textContent = b.name;
    const root = document.getElementById('board-root');
    if (root && b && b.bg !== 'libero') root.classList.toggle('notte', b.bg === 'notte');
    syncBoard();
    renderAsk();
    return;
  }

  if (!S.user) {
    $tabs.hidden = true;
    $app.innerHTML = viewLogin();
  } else if (!S.loaded.tasks) {
    $tabs.hidden = true;
    $app.innerHTML = '<p class="loading">WILD</p>';
  } else {
    $tabs.hidden = true;
    const views = { oggi: viewOggi, settimana: viewSettimana, bonus: viewBonus, diario: viewDiario, mese: ui.recap ? viewRecap : viewMese, note: ui.note ? viewNote : ui.folder ? viewFolder : viewFolders, bacheche: ui.board ? viewBoardShell : viewBoards, video: viewVideo, anno: viewAnno, soldi: viewMoney, home: viewHome };
    $app.innerHTML = (ui.tab === 'home' || ui.board ? '' : topbar()) + (views[ui.tab] || viewHome)();
    if (inBoard) mountBoard(); else if (boardState.id) leaveBoard();
    if (ui.tab === 'video') growAll();
    renderAsk();
  }
  if (keep) {
    const el = document.getElementById(keep.id);
    if (el) { el.value = keep.v; el.focus(); try { el.setSelectionRange(keep.s, keep.e); } catch (_) { /* date/time */ } }
  }
}

// ---- Schermata iniziale e menu con tutte le voci
const PAGES = [
  ['La giornata', [['oggi', '☀️', 'Oggi'], ['settimana', '🗓️', 'Settimana'], ['bonus', '⭐', 'Bonus']]],
  ['Bilancio', [['diario', '📔', 'Diario'], ['mese', '🎯', 'Mese'], ['anno', '✨', 'Anno']]],
  ['Soldi', [['soldi', '💶', 'Soldi']]],
  ['Creatività', [['note', '📝', 'Note'], ['bacheche', '🖼️', 'Bacheche'], ['video', '🎬', 'Video']]],
];
const pageOf = (tab) => PAGES.flatMap((g) => g[1]).find((x) => x[0] === tab) || ['home', '🏠', 'Wild'];
function pageInfo(tab) {
  const p = romeParts();
  if (tab === 'oggi') {
    const list = S.tasks.filter((t) => t.day === p.day); const left = list.filter((t) => !t.done).length;
    return !list.length ? 'Niente in programma' : left ? `Ti ${left === 1 ? 'resta' : 'restano'} ${left} ${left === 1 ? 'cosa' : 'cose'} da fare` : 'Tutto fatto ✓';
  }
  if (tab === 'settimana') return 'Programma i 7 giorni';
  if (tab === 'bonus') return S.bonus.length ? `${S.bonus.length} ${S.bonus.length === 1 ? 'cosa' : 'cose'} in più` : 'Le cose extra, se avanza tempo';
  if (tab === 'diario') { const d = S.diary[today()]; return d && (d.pos || d.neg || d.extra) ? 'Oggi l’hai già scritto ✓' : 'Com’è andata oggi?'; }
  if (tab === 'mese') { const g = S.goals.filter((x) => x.month === thisMonth()); return g.length ? `${g.filter((x) => x.done).length} di ${g.length} obiettivi di ${monthName(thisMonth())}` : `Obiettivi di ${monthName(thisMonth())}`; }
  if (tab === 'anno') { const y = String(ui.year); const g = S.ygoals.filter((x) => x.year === y); return g.length ? `${g.filter((x) => x.done).length} di ${g.length} propositi del ${y}` : `Propositi del ${y}`; }
  if (tab === 'soldi') { const st = monthStats(thisMonth()); return st.spent ? `Speso a ${monthName(thisMonth())}: ${euro(st.spent)}` : 'Quanto hai e quanto spendi'; }
  if (tab === 'note') return `${S.notes.length} ${S.notes.length === 1 ? 'nota' : 'note'}`;
  if (tab === 'bacheche') return S.boards.length ? `${S.boards.length} ${S.boards.length === 1 ? 'bacheca' : 'bacheche'}` : 'Foto, disegni e idee';
  if (tab === 'video') return S.vprojects.length ? `${S.vprojects.length} ${S.vprojects.length === 1 ? 'idea video' : 'idee video'}` : 'Idee, riprese e script';
  return '';
}
function viewHome() {
  const p = romeParts();
  const h = Number(p.hhmm.slice(0, 2));
  const hello = h < 5 ? 'Buonanotte' : h < 13 ? 'Buongiorno' : h < 18 ? 'Buon pomeriggio' : 'Buonasera';
  return `
  <header class="head">
    <div><p class="eyebrow">${esc(dateLabel(p.date))}</p><h1>${hello}</h1></div>
    <button class="icon-btn" data-a="settings" aria-label="Impostazioni">${ICON.gear}</button>
  </header>
  <p class="lead" style="margin-top:-8px;font-size:16px;color:#C9CFDD">Cosa vuoi fare?</p>
  ${PAGES.map(([g, items]) => `<section class="section home-group">
    <div class="section-head"><h2>${g.toUpperCase()}</h2></div>
    ${items.map(([t, emo, label]) => `<button class="home-item" data-a="go" data-v="${t}">
      <span class="home-ic">${emo}</span><span class="home-tx"><b>${label}</b><small>${esc(pageInfo(t))}</small></span><span class="side">${ICON.right}</span></button>`).join('')}
  </section>`).join('')}`;
}
function topbar() {
  const [, emo, label] = pageOf(ui.tab);
  return `<nav class="topbar">
    <button class="tb-home" data-a="go" data-v="home" aria-label="Torna all’inizio">Wild</button>
    <span class="tb-title">${emo} ${label}</span>
    <button class="icon-btn tb-menu" data-a="menu" aria-label="Apri il menu">⋯</button>
  </nav>`;
}
function menuSheet() {
  return `<div class="panel menu-panel">
    <div class="kv" style="align-items:center"><h2>Menu</h2><button class="icon-btn" data-a="close" aria-label="Chiudi">✕</button></div>
    <button class="menu-item ${ui.tab === 'home' ? 'on' : ''}" data-a="go" data-v="home"><span>🏠</span>Inizio</button>
    ${PAGES.map(([g, items]) => `<p class="menu-group">${g}</p>${items.map(([t, emo, label]) => `<button class="menu-item ${ui.tab === t ? 'on' : ''}" data-a="go" data-v="${t}"><span>${emo}</span>${label}</button>`).join('')}`).join('')}
    <p class="menu-group">Altro</p>
    <button class="menu-item" data-a="settings"><span>⚙️</span>Impostazioni</button>
  </div>`;
}

// ---- Accesso
function viewLogin() {
  const L = ui.login;
  const isNew = L.mode === 'new';
  return `<form class="login" data-f="login">
    <div><span class="big">WILD</span><p class="lead">${isNew ? 'Crea il tuo account. Lo userai su iPhone e Mac per vedere sempre gli stessi dati.' : 'Accedi per ritrovare la tua giornata.'}</p></div>
    <div><label class="lbl" for="em">Email</label><input class="field" id="em" name="email" type="email" autocomplete="email" required></div>
    <div><label class="lbl" for="pw">Password</label><input class="field" id="pw" name="password" type="password" autocomplete="${isNew ? 'new-password' : 'current-password'}" minlength="6" required></div>
    ${L.err ? `<p class="err">${esc(L.err)}</p>` : ''}
    <button class="btn" type="submit">${isNew ? 'Crea account' : 'Entra'}</button>
    <button class="btn ghost" type="button" data-a="login-mode">${isNew ? 'Ho già un account' : 'Non hai un account? Crealo'}</button>
    ${isNew ? '' : '<button class="btn ghost" type="button" data-a="reset-pw">Password dimenticata</button>'}
  </form>`;
}

// ---- Oggi
// La settimana da programmare: dopo l'azzeramento di domenica alle 15:00 si vede già la prossima.
function weekDates() {
  const mon = addDays(periodStart(), 1);
  return DAYS.map((_, i) => addDays(mon, i));
}
const sortTasks = (a, b) => (a.time || '99') .localeCompare(b.time || '99') || (a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0);

function taskRow(t) {
  const top = t.kind === 'top';
  const meta = t.time ? `<p class="meta">${ICON.bell}${esc(t.time)}${t.question ? ` · ${esc(t.question)}` : ''}</p>` : '';
  return `<div class="item ${top ? 'top' : 'plain'} ${t.done ? 'done' : ''}">
    <button class="check ${t.done ? 'on' : ''}" data-a="toggle-task" data-id="${t.id}" aria-label="${t.done ? 'Segna come da fare' : 'Segna come fatta'}: ${esc(t.title)}" aria-pressed="${!!t.done}"><span>${ICON.check}</span></button>
    <button class="item-body" data-a="edit-task" data-id="${t.id}"><p class="title">${esc(t.title)}</p>${meta}</button>
  </div>`;
}

function viewOggi() {
  const p = romeParts();
  const list = S.tasks.filter((t) => t.day === p.day).sort(sortTasks);
  const top = list.filter((t) => t.kind === 'top');
  const rest = list.filter((t) => t.kind !== 'top');
  const left = list.filter((t) => !t.done).length;
  const h = Number(p.hhmm.slice(0, 2));
  const hello = h < 5 ? 'Buonanotte' : h < 13 ? 'Buongiorno' : h < 18 ? 'Buon pomeriggio' : 'Buonasera';
  const summary = !list.length ? 'Oggi non hai ancora niente in programma.'
    : left === 0 ? 'Hai fatto tutto quello che avevi in programma. Grande!'
    : `Ti ${left === 1 ? 'resta' : 'restano'} ${left} ${left === 1 ? 'cosa' : 'cose'} da fare oggi.`;
  return `
  <header class="head">
    <div><p class="eyebrow">${esc(dateLabel(p.date))}</p><h1>${hello}</h1></div>
  </header>
  <p class="lead" style="margin-top:-8px;font-size:16px;color:#C9CFDD">${summary}</p>
  <section class="section">
    <div class="section-head amber"><h2>LE 3 IMPORTANTI</h2><small>${top.length ? `${top.filter((t) => t.done).length} di ${top.length}` : ''}</small></div>
    ${top.length ? top.map(taskRow).join('') : '<p class="empty">Nessuna per oggi.</p>'}
  </section>
  <section class="section" style="gap:0">
    <div class="section-head" style="margin-bottom:4px"><h2>DA FARE</h2><small>${rest.length ? `${rest.filter((t) => t.done).length} di ${rest.length}` : ''}</small></div>
    ${rest.length ? rest.map(taskRow).join('') : '<p class="empty">Niente di secondario oggi.</p>'}
  </section>
  <button class="add" data-a="new-task" data-v="${p.day}">+ Aggiungi per oggi</button>`;
}

function viewSettimana() {
  const dates = weekDates();
  const todayIdx = dates.indexOf(today()); // -1 se oggi non è nella settimana mostrata
  const sel = ui.day;
  const list = S.tasks.filter((t) => t.day === sel).sort(sortTasks);
  const top = list.filter((t) => t.kind === 'top');
  const rest = list.filter((t) => t.kind !== 'top');
  return `
  <header class="head">
    <div><p class="eyebrow">${todayIdx < 0 ? `Prossima settimana · ${Number(dates[0].slice(8, 10))}–${Number(dates[6].slice(8, 10))} ${MONTHS[Number(dates[6].slice(5, 7)) - 1]}` : 'Programma la settimana'}</p><h1>${DAYS[sel]}${sel === todayIdx ? ' · oggi' : ''}</h1></div>
  </header>
  <div class="week" role="group" aria-label="Giorni della settimana">
    ${dates.map((d, i) => `<button data-a="day" data-v="${i}" class="${i === sel ? 'sel' : ''} ${i === todayIdx ? 'today' : ''}" aria-label="${DAYS[i]}" aria-pressed="${i === sel}"><span>${DAYS_SHORT[i]}</span><span>${Number(d.slice(8, 10))}</span>${S.tasks.some((t) => t.day === i) ? '<i class="dot"></i>' : ''}</button>`).join('')}
  </div>
  <section class="section">
    <div class="section-head amber"><h2>LE 3 IMPORTANTI</h2><small>${top.filter((t) => t.done).length} di ${top.length || 3}</small></div>
    ${top.length ? top.map(taskRow).join('') : '<p class="empty">Nessuna ancora. Quali sono le 3 cose che contano di più?</p>'}
  </section>
  <section class="section" style="gap:0">
    <div class="section-head" style="margin-bottom:4px"><h2>DA FARE</h2><small>${rest.length ? `${rest.filter((t) => t.done).length} di ${rest.length}` : ''}</small></div>
    ${rest.length ? rest.map(taskRow).join('') : '<p class="empty">Niente di secondario per ora.</p>'}
  </section>
  <button class="add" data-a="new-task" data-v="${sel}">+ Aggiungi a ${DAYS[sel].toLowerCase()}</button>`;
}

// ---- Bonus
function viewBonus() {
  const list = [...S.bonus].sort((a, b) => (b.createdAt?.seconds || 9e12) - (a.createdAt?.seconds || 9e12));
  const ago = (b) => {
    if (!b.createdAt?.seconds) return 'ora';
    const d = Math.floor((Date.now() / 1000 - b.createdAt.seconds) / 86400);
    return d < 1 ? 'oggi' : d < 7 ? `${d} g` : d < 60 ? `${Math.floor(d / 7)} sett` : `${Math.floor(d / 30)} mesi`;
  };
  return `
  <header><p class="eyebrow">Quando hai tempo</p><h1>Bonus</h1>
  <p class="lead">Scrivi qui tutto quello che ti viene in mente. Quando la fai, la spunti e sparisce.</p></header>
  <form class="row" data-f="bonus">
    <label class="sr" for="bonus-new">Nuova idea</label>
    <input class="field grow" id="bonus-new" name="title" placeholder="Scrivi un'idea…" autocomplete="off" maxlength="200">
    <button class="btn" type="submit" aria-label="Aggiungi" style="width:48px;padding:0;font-size:24px">+</button>
  </form>
  <div class="section" style="gap:8px">
    ${list.length ? list.map((b) => `<div class="item">
      <button class="check" data-a="bonus-done" data-id="${b.id}" aria-label="Fatta: ${esc(b.title)}"><span>${ICON.check}</span></button>
      <button class="item-body" data-a="edit-bonus" data-id="${b.id}"><p class="title">${esc(b.title)}</p></button>
      <span class="side">${ago(b)}</span></div>`).join('') : '<p class="empty">Vuoto. Ogni idea che ti passa per la testa, scrivila qui.</p>'}
  </div>`;
}

// ---- Diario
function viewDiario() {
  const date = ui.diaryDate;
  const cur = S.diary[date] || {};
  const entries = Object.values(S.diary).filter((d) => (d.pos || d.neg || d.extra) && d.id !== date).sort((a, b) => b.id.localeCompare(a.id)).slice(0, 60);
  return `
  <header><p class="eyebrow">Com'è andata</p><h1>Diario</h1></header>
  <form class="card" data-f="diary">
    <div class="row" style="align-items:center">
      <label class="sr" for="d-date">Data</label>
      <input class="field grow" id="d-date" type="date" name="date" value="${date}" max="${today()}" data-a="diary-date" style="color:var(--amber);font-weight:600">
    </div>
    <div><label class="lbl pos" for="d-pos">+ Positivo</label><textarea class="field" id="d-pos" name="pos" rows="3" placeholder="Cosa è andato bene?">${esc(cur.pos || '')}</textarea></div>
    <div><label class="lbl neg" for="d-neg">− Negativo</label><textarea class="field" id="d-neg" name="neg" rows="3" placeholder="Cosa è andato storto o non hai fatto?">${esc(cur.neg || '')}</textarea></div>
    <div><label class="lbl plus" for="d-extra">★ Cose in più che ho fatto</label><textarea class="field" id="d-extra" name="extra" rows="3" placeholder="Cosa hai fatto in più rispetto a quello che avevi previsto?">${esc(cur.extra || '')}</textarea></div>
    <button class="btn" type="submit">Salva</button>
  </form>
  <section class="section">
    <div class="section-head"><h2>GIORNI PRECEDENTI</h2></div>
    ${entries.length ? entries.map((d) => `<button class="card entry" data-a="open-diary" data-id="${d.id}">
      <span class="eyebrow" style="letter-spacing:0;text-transform:none">${esc(dateLabel(d.id))}</span>
      ${d.pos ? `<p><b class="pos">+ </b>${esc(d.pos)}</p>` : ''}
      ${d.neg ? `<p><b class="neg">− </b>${esc(d.neg)}</p>` : ''}
      ${d.extra ? `<p><b class="plus">★ </b>${esc(d.extra)}</p>` : ''}
    </button>`).join('') : '<p class="empty">Le tue giornate appariranno qui.</p>'}
  </section>`;
}

// ---- Mese
function viewMese() {
  const m = ui.month;
  const goals = S.goals.filter((g) => g.month === m).sort((a, b) => (a.createdAt?.seconds || 9e12) - (b.createdAt?.seconds || 9e12));
  const done = goals.filter((g) => g.done).length;
  const p = pct(done, goals.length);
  const note = (S.months[m] && S.months[m].note) || '';
  const isCur = m === thisMonth();
  const prev = prevMonth(thisMonth());
  const showPrevRecap = isCur && Number(today().slice(8, 10)) <= 10;
  return `
  <header class="head">
    <div><p class="eyebrow">Obiettivi del mese</p><h1>${cap(monthName(m))}</h1></div>
    <div class="monthnav">
      <button class="icon-btn" data-a="month" data-v="-1" aria-label="Mese precedente">${ICON.left}</button>
      <button class="icon-btn" data-a="month" data-v="1" aria-label="Mese successivo">${ICON.right}</button>
    </div>
  </header>
  ${showPrevRecap ? `<button class="link-card" data-a="recap" data-v="${prev}">Il recap di ${monthName(prev)} è pronto ${ICON.arrow}</button>` : ''}
  ${goals.length ? `<div class="section" style="gap:8px">
    <div class="kv" style="font-size:13px;color:#C9CFDD"><span>${done} di ${goals.length} raggiunti</span><b style="color:var(--amber)">${p}%</b></div>
    <div class="bar"><i style="width:${p}%"></i></div></div>` : ''}
  <div class="section" style="gap:8px">
    ${goals.map((g) => `<div class="item ${g.done ? 'done' : ''}">
      <button class="check square amber ${g.done ? 'on' : ''}" data-a="toggle-goal" data-id="${g.id}" aria-label="Raggiunto: ${esc(g.title)}" aria-pressed="${!!g.done}"><span>${ICON.check}</span></button>
      <button class="item-body" data-a="edit-goal" data-id="${g.id}"><p class="title">${esc(g.title)}</p></button></div>`).join('')}
    ${goals.length ? '' : '<p class="empty">Nessun obiettivo per questo mese.</p>'}
    <form class="row" data-f="goal">
      <label class="sr" for="goal-new">Nuovo obiettivo</label>
      <input class="field grow" id="goal-new" name="title" placeholder="Nuovo obiettivo…" autocomplete="off" maxlength="200">
      <button class="btn" type="submit" aria-label="Aggiungi obiettivo" style="width:48px;padding:0;font-size:24px">+</button>
    </form>
  </div>
  <div>
    <label class="lbl" for="month-note">Com'è andato il mese</label>
    <textarea class="field" id="month-note" data-a="month-note" rows="3" placeholder="Due righe a fine mese…">${esc(note)}</textarea>
  </div>
  <button class="btn ghost" data-a="recap" data-v="${m}">${isCur ? `Recap di ${monthName(m)} (finora)` : `Recap di ${monthName(m)}`}</button>`;
}

// ---- Anno: i propositi dell'anno
// A dicembre si parte già dall'anno nuovo.
function defaultYear() { return thisMonth().slice(5, 7) === '12' ? Number(thisMonth().slice(0, 4)) + 1 : Number(thisMonth().slice(0, 4)); }
function viewAnno() {
  const y = String(ui.year);
  const goals = S.ygoals.filter((g) => g.year === y).sort((a, b) => (a.createdAt?.seconds || 9e12) - (b.createdAt?.seconds || 9e12));
  const done = goals.filter((g) => g.done).length;
  const p = pct(done, goals.length);
  return `
  <header class="head">
    <div><p class="eyebrow">Propositi dell'anno</p><h1>${y}</h1></div>
    <div class="monthnav">
      <button class="icon-btn" data-a="year" data-v="-1" aria-label="Anno precedente">${ICON.left}</button>
      <button class="icon-btn" data-a="year" data-v="1" aria-label="Anno successivo">${ICON.right}</button>
    </div>
  </header>
  ${goals.length ? `<div class="section" style="gap:8px">
    <div class="kv" style="font-size:13px;color:#C9CFDD"><span>${done} di ${goals.length} raggiunti</span><b style="color:var(--amber)">${p}%</b></div>
    <div class="bar"><i style="width:${p}%"></i></div></div>` : ''}
  <div class="section" style="gap:8px">
    ${goals.map((g) => `<div class="item ${g.done ? 'done' : ''}">
      <button class="check square amber ${g.done ? 'on' : ''}" data-a="toggle-ygoal" data-id="${g.id}" aria-label="Raggiunto: ${esc(g.title)}" aria-pressed="${!!g.done}"><span>${ICON.check}</span></button>
      <button class="item-body" data-a="edit-ygoal" data-id="${g.id}"><p class="title">${esc(g.title)}</p></button></div>`).join('')}
    ${goals.length ? '' : `<p class="empty">Scrivi cosa vuoi fare nel ${y}: restano qui tutto l’anno.</p>`}
    <form class="row" data-f="ygoal" data-v="${y}">
      <label class="sr" for="ygoal-new">Nuovo proposito</label>
      <input class="field grow" id="ygoal-new" name="title" placeholder="Nuovo proposito…" autocomplete="off" maxlength="200">
      <button class="btn" type="submit" aria-label="Aggiungi proposito" style="width:48px;padding:0;font-size:24px">+</button>
    </form>
  </div>`;
}

// ---- Note
const noteTitle = (text) => (text || '').split('\n').map((l) => l.trim()).find(Boolean) || 'Nuova nota';
const notePreview = (text) => (text || '').split('\n').map((l) => l.trim()).filter(Boolean).slice(1).join(' ');
const noteTime = (n) => n.updatedMs || (n.createdAt && n.createdAt.seconds * 1000) || Date.now();
function noteDate(ms) {
  const iso = romeParts(new Date(ms)).date;
  if (iso === today()) return new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' }).format(new Date(ms));
  if (iso === addDays(today(), -1)) return 'Ieri';
  return `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1].slice(0, 3)}${iso.slice(0, 4) !== today().slice(0, 4) ? ` ${iso.slice(0, 4)}` : ''}`;
}
const sortedFolders = () => [...S.folders].sort((a, b) => (a.order ?? 99) - (b.order ?? 99) || (a.createdAt?.seconds || 9e12) - (b.createdAt?.seconds || 9e12));

function viewFolders() {
  const folders = sortedFolders();
  return `
  <header><p class="eyebrow">Le tue idee</p><h1>Note</h1></header>
  <div class="section" style="gap:8px">
    ${folders.map((f) => {
      const n = S.notes.filter((x) => x.folderId === f.id).length;
      return `<button class="item folder-row" data-a="open-folder" data-id="${f.id}">
        <span class="folder-ic">${ICON.folder}</span>
        <span class="title" style="flex:1;text-align:left">${esc(f.name)}</span>
        <span class="side" style="font-size:14px">${n}</span><span class="side">${ICON.right}</span></button>`;
    }).join('')}
    ${folders.length ? '' : '<p class="empty">Nessuna cartella.</p>'}
  </div>
  <button class="add" data-a="new-folder">+ Nuova cartella</button>`;
}

function viewFolder() {
  const f = S.folders.find((x) => x.id === ui.folder);
  if (!f) { ui.folder = null; return viewFolders(); }
  const notes = S.notes.filter((n) => n.folderId === f.id).sort((a, b) => noteTime(b) - noteTime(a));
  return `
  <header class="head">
    <div><button class="btn ghost" data-a="close-folder" style="height:40px;padding:0 14px;font-size:14px">← Note</button>
    <h1 style="margin-top:14px">${esc(f.name)}</h1></div>
    <button class="icon-btn" data-a="edit-folder" data-id="${f.id}" aria-label="Rinomina o elimina la cartella">${ICON.gear}</button>
  </header>
  <button class="btn" data-a="new-note">+ Nuova nota</button>
  <div class="section" style="gap:8px">
    ${notes.length ? notes.map((n) => `<button class="card entry note-row" data-a="open-note" data-id="${n.id}">
      <p class="title" style="font-weight:600">${esc(noteTitle(n.text))}</p>
      <p class="note-sub"><span>${esc(noteDate(noteTime(n)))}</span> ${esc(notePreview(n.text).slice(0, 90)) || '<span style="opacity:.7">Nessun altro testo</span>'}</p>
    </button>`).join('') : '<p class="empty">Ancora nessuna nota in questa cartella.</p>'}
  </div>`;
}

function viewNote() {
  const n = ui.note === 'new' ? null : S.notes.find((x) => x.id === ui.note);
  if (ui.note !== 'new' && !n) { ui.note = null; return viewFolder(); }
  const f = S.folders.find((x) => x.id === ui.folder);
  return `
  <header class="head">
    <button class="btn ghost" data-a="close-note" style="height:40px;padding:0 14px;font-size:14px">← ${esc(f ? f.name : 'Note')}</button>
    ${n ? '<button class="btn danger" data-a="delete-note" style="height:40px;padding:0 14px;font-size:14px">Elimina</button>' : ''}
  </header>
  ${n ? `<p class="hint">Modificata: ${esc(noteDate(noteTime(n)))}</p>` : ''}
  <label class="sr" for="note-text">Testo della nota</label>
  <textarea class="field note-text" id="note-text" data-a="note-text" placeholder="Scrivi qui… La prima riga diventa il titolo.">${esc(n ? n.text : '')}</textarea>`;
}

// Salvataggio automatico della nota mentre scrivi.
let noteTimer = null;
let noteCreating = null;
async function saveNote(text) {
  clearTimeout(noteTimer);
  if (!S.user || !ui.note || !ui.folder) return;
  if (ui.note === 'new') {
    if (!text.trim()) return;
    if (noteCreating) { await noteCreating; return saveNote(text); }
    const r = doc(col('notes'));
    ui.note = r.id;
    noteCreating = setDoc(r, { folderId: ui.folder, text, updatedMs: Date.now(), createdAt: serverTimestamp() });
    try { await noteCreating; } finally { noteCreating = null; }
    return;
  }
  const n = S.notes.find((x) => x.id === ui.note);
  if (n && n.text === text) return;
  await updateDoc(ref('notes', ui.note), { text, updatedMs: Date.now() });
}
function flushNote() {
  const el = document.getElementById('note-text');
  if (el && ui.note) return saveNote(el.value);
  return Promise.resolve();
}
document.addEventListener('input', (ev) => {
  if (ev.target.id !== 'note-text') return;
  const text = ev.target.value;
  clearTimeout(noteTimer);
  noteTimer = setTimeout(() => saveNote(text), 600);
});
document.addEventListener('focusout', (ev) => {
  if (ev.target.id === 'note-text') { saveNote(ev.target.value); scheduleRender(); }
});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushNote(); });

// ---- Recap del mese
function computeRecap(m) {
  const weeks = S.weeks.filter((w) => (w.weekStart || '').slice(0, 7) === m)
    .map((w) => ({ start: w.weekStart, items: w.items || [], live: false }));
  const curMon = mondayOf(today());
  if (curMon.slice(0, 7) === m && !weeks.some((w) => w.start === curMon)) {
    weeks.push({ start: curMon, live: true, items: S.tasks.map((t) => ({ title: t.title, kind: t.kind, day: t.day, done: !!t.done })) });
  }
  weeks.sort((a, b) => a.start.localeCompare(b.start));
  let all = 0; let allDone = 0; let topN = 0; let topDone = 0; let restN = 0; let restDone = 0;
  const acts = {};
  const wk = weeks.map((w) => {
    const n = w.items.length; const d = w.items.filter((i) => i.done).length;
    all += n; allDone += d;
    for (const i of w.items) {
      if (i.kind === 'top') { topN++; if (i.done) topDone++; } else { restN++; if (i.done) restDone++; }
      const k = i.title.trim().toLowerCase();
      acts[k] = acts[k] || { title: i.title.trim(), n: 0, d: 0 };
      acts[k].n++; if (i.done) acts[k].d++;
    }
    return { label: `Sett. ${Number(w.start.slice(8, 10))} ${MONTHS[Number(w.start.slice(5, 7)) - 1].slice(0, 3)}`, p: pct(d, n), n, live: w.live };
  }).filter((w) => w.n);
  const list = Object.values(acts);
  const skipped = list.filter((a) => a.n - a.d > 0 && a.n >= 2).sort((a, b) => (b.n - b.d) - (a.n - a.d) || a.d / a.n - b.d / b.n).slice(0, 4);
  const perfect = list.filter((a) => a.n >= 2 && a.d === a.n).sort((a, b) => b.n - a.n).slice(0, 4);
  const goals = S.goals.filter((g) => g.month === m);
  const diary = Object.values(S.diary).filter((d) => d.id.slice(0, 7) === m && (d.pos || d.neg || d.extra)).sort((a, b) => a.id.localeCompare(b.id));
  const best = wk.length > 1 ? wk.reduce((a, b) => (b.p > a.p ? b : a)) : null;
  const worst = wk.length > 1 ? wk.reduce((a, b) => (b.p < a.p ? b : a)) : null;
  return { weeks: wk, total: pct(allDone, all), topP: pct(topDone, topN), restP: pct(restDone, restN), hasTasks: all > 0, skipped, perfect, goals, diary, best, worst,
    note: (S.months[m] && S.months[m].note) || '', bonusDone: (S.months[m] && S.months[m].bonusDone) || 0 };
}

function viewRecap() {
  const m = ui.recap;
  const r = computeRecap(m);
  const reached = r.goals.filter((g) => g.done);
  const missed = r.goals.filter((g) => !g.done);
  const good = [];
  const bad = [];
  if (r.best && r.best.p > 0) good.push(`La settimana migliore: ${r.best.label} (${r.best.p}%).`);
  for (const a of r.perfect) good.push(`${a.title}: fatta tutte le ${a.n} volte.`);
  if (reached.length) good.push(`Obiettivi raggiunti: ${reached.map((g) => g.title).join(', ')}.`);
  if (r.bonusDone) good.push(`Hai completato ${r.bonusDone} ${r.bonusDone === 1 ? 'bonus' : 'bonus'}.`);
  if (r.worst && r.best && r.worst.p < r.best.p) bad.push(`La settimana meno costante: ${r.worst.label} (${r.worst.p}%).`);
  for (const a of r.skipped) bad.push(`${a.title}: fatta ${a.d} volte su ${a.n}.`);
  if (missed.length) bad.push(`Obiettivi mancati: ${missed.map((g) => g.title).join(', ')}.`);
  const posDays = r.diary.filter((d) => d.pos);
  const negDays = r.diary.filter((d) => d.neg);
  const extraDays = r.diary.filter((d) => d.extra);
  const short = (iso) => `${Number(iso.slice(8, 10))}/${Number(iso.slice(5, 7))}`;
  return `
  <header>
    <button class="btn ghost" data-a="recap-close" style="height:40px;padding:0 14px;font-size:14px">← Mese</button>
    <h1 style="margin-top:14px">Recap ${monthName(m)}</h1>
    ${m === thisMonth() ? '<p class="lead">Il mese non è ancora finito: i numeri si aggiornano man mano.</p>' : ''}
  </header>
  <div class="card amber">
    <div class="kv" style="align-items:baseline"><span class="eyebrow" style="color:var(--amber)">Costanza</span><span class="big">${r.hasTasks ? `${r.total}%` : '–'}</span></div>
    ${r.weeks.map((w) => `<div class="wk"><span style="color:#C9CFDD">${w.label}${w.live ? ' ·' : ''}</span><div class="bar" style="height:10px"><i style="width:${w.p}%"></i></div><b>${w.p}%</b></div>`).join('')}
    ${r.hasTasks ? `<p class="hint">3 importanti: ${r.topP}% · Da fare: ${r.restP}%</p>` : '<p class="hint">Nessuna settimana registrata in questo mese.</p>'}
  </div>
  ${r.skipped.length ? `<div class="card"><span class="eyebrow">Le più saltate</span>
    ${r.skipped.map((a) => `<div class="kv"><span>${esc(a.title)}</span><b class="neg">${a.d} su ${a.n}</b></div>`).join('')}</div>` : ''}
  <div class="card">
    <div class="kv" style="align-items:center"><span class="eyebrow">Obiettivi del mese</span><span class="big" style="font-size:28px;color:var(--text)">${r.goals.length ? `${reached.length}/${r.goals.length}` : '–'}</span></div>
    ${missed.length ? `<p class="hint">Mancati: ${esc(missed.map((g) => g.title).join(', '))}</p>` : ''}
    ${r.note ? `<p class="hint" style="white-space:pre-wrap">“${esc(r.note)}”</p>` : ''}
  </div>
  <div class="card green"><span class="eyebrow pos">+ Cosa è andato bene</span>
    ${good.length ? `<ul class="list">${good.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    ${posDays.length ? `<ul class="list">${posDays.map((d) => `<li><b>${short(d.id)}</b> ${esc(d.pos)}</li>`).join('')}</ul>` : ''}
    ${!good.length && !posDays.length ? '<p class="hint">Ancora niente: scrivi il diario ogni sera e qui troverai tutto.</p>' : ''}
  </div>
  ${extraDays.length ? `<div class="card amber"><span class="eyebrow plus">★ Cose in più che hai fatto</span>
    <ul class="list">${extraDays.map((d) => `<li><b>${short(d.id)}</b> ${esc(d.extra)}</li>`).join('')}</ul>
  </div>` : ''}
  <div class="card coral"><span class="eyebrow neg">− Cosa migliorare</span>
    ${bad.length ? `<ul class="list">${bad.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
    ${negDays.length ? `<ul class="list">${negDays.map((d) => `<li><b>${short(d.id)}</b> ${esc(d.neg)}</li>`).join('')}</ul>` : ''}
    ${!bad.length && !negDays.length ? '<p class="hint">Niente da segnalare.</p>' : ''}
  </div>`;
}

// ---- Domanda dalla notifica (Sì / No)
function renderAsk() {
  let el = document.getElementById('ask');
  const t = ui.ask && S.tasks.find((x) => x.id === ui.ask);
  if (!t) { if (el) el.remove(); if (ui.ask && S.loaded.tasks) ui.ask = null; return; }
  if (!el) { el = document.createElement('div'); el.id = 'ask'; document.body.appendChild(el); }
  el.className = 'ask';
  el.innerHTML = `<span class="brand" style="letter-spacing:.05em;font-size:18px">${esc(t.time || '')} · ${esc(t.title)}</span>
    <h1>${esc(t.question || `Hai fatto: ${t.title}?`)}</h1>
    <div class="row"><button class="btn ghost" data-a="ask-no">NO</button><button class="btn" data-a="ask-yes">SÌ</button></div>`;
}

// ---- Fogli (aggiungi / modifica / impostazioni)
function renderSheet() {
  const s = ui.sheet;
  if (!s) { $sheet.innerHTML = ''; return; }
  let body = videoSheet(s) || moneySheet(s) || (s.type === 'menu' ? menuSheet() : '');
  if (s.type === 'task') {
    const t = s.id ? S.tasks.find((x) => x.id === s.id) : null;
    const days = s.days;
    const topCount = (d) => S.tasks.filter((x) => x.day === d && x.kind === 'top' && x.id !== s.id).length;
    const topFull = days.some((d) => topCount(d) >= 3);
    body = `<form class="panel" data-f="task">
      <h2>${t ? 'Modifica attività' : 'Nuova attività'}</h2>
      <div><label class="lbl" for="t-title">Cosa devi fare</label><input class="field" id="t-title" name="title" value="${esc(s.title)}" required maxlength="120" autocomplete="off" placeholder="Es. Allenamento"></div>
      <div class="seg" role="group" aria-label="Tipo">
        <button type="button" data-a="kind" data-v="top" class="${s.kind === 'top' ? 'on' : ''}" ${topFull && s.kind !== 'top' ? 'disabled' : ''}>Importante</button>
        <button type="button" data-a="kind" data-v="todo" class="${s.kind !== 'top' ? 'on' : ''}">Da fare</button>
      </div>
      ${topFull && s.kind !== 'top' ? '<p class="hint">Hai già 3 importanti in quel giorno.</p>' : ''}
      <div><span class="lbl">${t ? 'Giorno' : 'Giorni (puoi sceglierne più di uno)'}</span>
        <div class="week">${DAYS_SHORT.map((l, i) => `<button type="button" data-a="sheet-day" data-v="${i}" class="${days.includes(i) ? 'sel' : ''}" aria-label="${DAYS[i]}" aria-pressed="${days.includes(i)}" style="height:44px"><span style="font-size:15px;font-weight:600">${l}</span></button>`).join('')}</div></div>
      <div class="row">
        <div class="grow"><label class="lbl" for="t-time">Orario (facoltativo)</label><input class="field" id="t-time" name="time" type="time" value="${esc(s.time)}"></div>
        ${s.time ? '<button type="button" class="btn ghost" data-a="clear-time" style="align-self:flex-end">Togli</button>' : ''}
      </div>
      <div><label class="lbl" for="t-q">Domanda della notifica (facoltativa)</label><input class="field" id="t-q" name="question" value="${esc(s.question)}" maxlength="120" autocomplete="off" placeholder="Es. Stai andando ad allenarti?">
        <p class="hint" style="margin-top:6px">Se metti un orario, a quell'ora ricevi la notifica: rispondi SÌ e l'attività si spunta da sola.</p></div>
      <button class="btn" type="submit">Salva</button>
      ${t ? '<button class="btn danger" type="button" data-a="delete-task">Elimina</button>' : ''}
      <button class="btn ghost" type="button" data-a="close">Annulla</button>
    </form>`;
  } else if (s.type === 'edit-text') {
    body = `<form class="panel" data-f="edit-text">
      <h2>Modifica</h2>
      <label class="sr" for="e-title">Testo</label><input class="field" id="e-title" name="title" value="${esc(s.title)}" required maxlength="200" autocomplete="off">
      <button class="btn" type="submit">Salva</button>
      <button class="btn danger" type="button" data-a="delete-text">Elimina</button>
      <button class="btn ghost" type="button" data-a="close">Annulla</button>
    </form>`;
  } else if (s.type === 'board') {
    body = `<form class="panel" data-f="board">
      <h2>${s.id ? 'Bacheca' : 'Nuova bacheca'}</h2>
      <div><label class="lbl" for="b-name">Nome</label><input class="field" id="b-name" name="name" value="${esc(s.name)}" required maxlength="60" autocomplete="off" placeholder="Es. Reference vestiti"></div>
      <div><span class="lbl">Tipo di bacheca</span><div class="seg seg3" role="group" aria-label="Tipo di bacheca">
        <button type="button" data-a="board-bg" data-v="carta" class="${s.bg !== 'notte' && s.bg !== 'libero' ? 'on' : ''}">Carta bianca</button>
        <button type="button" data-a="board-bg" data-v="notte" class="${s.bg === 'notte' ? 'on' : ''}">Notte</button>
        <button type="button" data-a="board-bg" data-v="libero" class="${s.bg === 'libero' ? 'on' : ''}">Spazio libero</button></div>
        <p class="hint" style="margin-top:8px">${s.bg === 'libero' ? 'Uno spazio enorme senza bordi: ti sposti trascinando e fai lo zoom con due dita. Perfetto per tante foto e mappe.' : 'Un foglio che si allunga verso il basso man mano che aggiungi cose.'}</p></div>
      <button class="btn" type="submit">${s.id ? 'Salva' : 'Crea'}</button>
      ${s.id ? '<button class="btn danger" type="button" data-a="delete-board">Elimina bacheca</button>' : ''}
      <button class="btn ghost" type="button" data-a="close">Annulla</button>
    </form>`;
  } else if (s.type === 'btext') {
    body = `<form class="panel" data-f="btext">
      <h2>${s.id ? 'Modifica scritta' : 'Scrivi'}</h2>
      <label class="sr" for="bt-text">Testo</label>
      <textarea class="field" id="bt-text" name="text" rows="4" maxlength="2000" placeholder="Un appunto, un'idea…">${esc(s.text)}</textarea>
      <div class="pen-row in-sheet">${PEN_COLORS.map((c) => `<button type="button" data-a="btext-color" data-v="${c}" class="swatch ${s.color === c ? 'on' : ''}" style="background:${c}" aria-label="Colore ${c}" aria-pressed="${s.color === c}"></button>`).join('')}</div>
      <button class="btn" type="submit">Salva</button>
      ${s.id ? '<button class="btn danger" type="button" data-a="btext-del">Elimina scritta</button>' : ''}
      <button class="btn ghost" type="button" data-a="close">Annulla</button>
    </form>`;
  } else if (s.type === 'folder') {
    const count = s.id ? S.notes.filter((n) => n.folderId === s.id).length : 0;
    body = `<form class="panel" data-f="folder">
      <h2>${s.id ? 'Cartella' : 'Nuova cartella'}</h2>
      <div><label class="lbl" for="f-name">Nome</label><input class="field" id="f-name" name="name" value="${esc(s.name)}" required maxlength="60" autocomplete="off" placeholder="Es. Viaggi"></div>
      <button class="btn" type="submit">Salva</button>
      ${s.id ? `<button class="btn danger" type="button" data-a="delete-folder">Elimina cartella${count ? ` e ${count} ${count === 1 ? 'nota' : 'note'}` : ''}</button>` : ''}
      <button class="btn ghost" type="button" data-a="close">Annulla</button>
    </form>`;
  } else if (s.type === 'settings') {
    const perm = 'Notification' in window ? Notification.permission : 'unsupported';
    const on = perm === 'granted' && localStorage.getItem('wild-push') === '1';
    let pushPart;
    if (!pushSupported()) {
      pushPart = isIOS() && !isStandalone()
        ? '<p class="hint">Per le notifiche su iPhone: apri questo sito con Safari, tocca il tasto Condividi e poi “Aggiungi alla schermata Home”. Poi apri Wild dall’icona e torna qui.</p>'
        : '<p class="hint">Questo browser non supporta le notifiche.</p>';
    } else if (perm === 'denied') {
      pushPart = '<p class="hint">Le notifiche sono bloccate. Riattivale dalle impostazioni del telefono (Notifiche → Wild).</p>';
    } else {
      pushPart = on
        ? '<p class="hint">Attive: 08:00 la tua giornata, 22:30 il diario, e un avviso per ogni attività con orario.</p><button class="btn ghost" data-a="push-test">Mandami una notifica di prova</button><button class="btn ghost" data-a="push-on">Riattiva su questo dispositivo</button>'
        : '<button class="btn" data-a="push-on">Attiva le notifiche</button>';
    }
    body = `<div class="panel">
      <h2>Impostazioni</h2>
      <p class="hint">Account: ${esc(S.user.email || '')}</p>
      <span class="eyebrow">Notifiche</span>${pushPart}
      <span class="eyebrow">Backup</span>
      <p class="hint">I dati si salvano da soli online. Se vuoi una copia in più, scarica un file (puoi salvarlo su iCloud Drive).</p>
      <button class="btn ghost" data-a="export">Scarica backup</button>
      <p class="hint" style="text-align:center">Versione ${__APP_VERSION__}</p>
      <button class="btn danger" data-a="logout">Esci dall'account</button>
      <button class="btn ghost" data-a="close">Chiudi</button>
    </div>`;
  }
  // se il foglio è già aperto lo aggiorno senza rifare l'animazione (niente scatti)
  const prev = $sheet.querySelector('.panel');
  const top = prev ? prev.scrollTop : 0;
  $sheet.innerHTML = `<div class="overlay${prev ? ' still' : ''}" data-a="overlay">${body}</div>`;
  if (prev) { const p = $sheet.querySelector('.panel'); if (p) p.scrollTop = top; }
}

function openSheet(s) {
  ui.sheet = s; ui.sheetAt = Date.now(); renderSheet();
  if (s.type === 'btext') setTimeout(() => { const t = document.getElementById('bt-text'); if (t) t.focus(); }, 80);
}
function closeSheet() { ui.sheet = null; renderSheet(); }

// ---------------------------------------------------------------- azioni
document.addEventListener('click', async (ev) => {
  const el = ev.target.closest('[data-a]');
  if (!el) return;
  const a = el.dataset.a;
  const id = el.dataset.id;
  const v = el.dataset.v;
  if (a === 'overlay') { if (ev.target === el && Date.now() - (ui.sheetAt || 0) > 450) closeSheet(); return; }
  switch (a) {
    case 'menu': openSheet({ type: 'menu' }); break;
    case 'go': {
      await flushNote(); await flushVideo();
      if (ui.sheet) closeSheet();
      ui.note = null; ui.recap = null; ui.folder = null; ui.vproj = null; ui.vep = null; ui.board = null; ui.mseg = null;
      if (v === 'settimana' && ui.tab !== 'settimana') ui.day = weekDates().includes(today()) ? romeParts().day : 0;
      ui.tab = v; render(); scrollTo(0, 0);
      break;
    }
    case 'tab': await flushNote(); await flushVideo(); ui.note = null; ui.recap = null; if (v === 'settimana' && ui.tab !== 'settimana') ui.day = weekDates().includes(today()) ? romeParts().day : 0; ui.tab = v; lastTab[sectionOf(v)] = v; render(); scrollTo(0, 0); break;
    case 'section': {
      await flushNote(); await flushVideo();
      const same = sectionOf(ui.tab) === v;
      ui.note = null; ui.recap = null;
      if (same) { ui.folder = null; ui.vproj = null; ui.vep = null; ui.tab = SECTIONS[v].tabs[0][0]; } else ui.tab = lastTab[v];
      lastTab[v] = ui.tab;
      render(); scrollTo(0, 0);
      break;
    }
    case 'open-folder': ui.folder = id; ui.note = null; render(); scrollTo(0, 0); break;
    case 'close-folder': ui.folder = null; render(); break;
    case 'new-folder': openSheet({ type: 'folder', id: null, name: '' }); break;
    case 'edit-folder': { const f = S.folders.find((x) => x.id === id); if (f) openSheet({ type: 'folder', id, name: f.name }); break; }
    case 'delete-folder': {
      const fid = ui.sheet.id;
      const notes = S.notes.filter((n) => n.folderId === fid);
      if (!confirm(notes.length ? `Eliminare la cartella e le sue ${notes.length} note?` : 'Eliminare la cartella?')) break;
      const batch = writeBatch(db);
      notes.forEach((n) => batch.delete(ref('notes', n.id)));
      batch.delete(ref('folders', fid));
      closeSheet(); ui.folder = null; ui.note = null;
      await batch.commit();
      render();
      break;
    }
    case 'new-note': ui.note = 'new'; render(); scrollTo(0, 0); setTimeout(() => { const t = document.getElementById('note-text'); if (t) t.focus(); }, 50); break;
    case 'open-note': ui.note = id; render(); scrollTo(0, 0); break;
    case 'close-note': { await flushNote(); ui.note = null; if (document.activeElement) document.activeElement.blur(); render(); break; }
    case 'delete-note': {
      if (!confirm('Eliminare questa nota?')) break;
      const nid = ui.note;
      clearTimeout(noteTimer);
      ui.note = null;
      if (document.activeElement) document.activeElement.blur();
      render();
      await deleteDoc(ref('notes', nid));
      toast('Nota eliminata');
      break;
    }
    case 'day': ui.day = Number(v); render(); break;
    case 'login-mode': ui.login = { mode: ui.login.mode === 'new' ? 'in' : 'new', err: '' }; render(); break;
    case 'reset-pw': {
      const email = document.getElementById('em').value.trim();
      if (!email) { ui.login.err = 'Scrivi prima la tua email.'; render(); break; }
      try { await sendPasswordResetEmail(auth, email); toast('Ti ho mandato un’email per cambiarla'); } catch (e) { ui.login.err = authError(e); render(); }
      break;
    }
    case 'toggle-task': {
      const t = S.tasks.find((x) => x.id === id);
      if (t) await updateDoc(ref('tasks', id), { done: !t.done });
      break;
    }
    case 'new-task': {
      const d = v !== undefined ? Number(v) : ui.day;
      openSheet({ type: 'task', id: null, title: '', kind: S.tasks.filter((t) => t.day === d && t.kind === 'top').length < 3 ? 'top' : 'todo', days: [d], time: '', question: '' });
      break;
    }
    case 'edit-task': {
      const t = S.tasks.find((x) => x.id === id);
      if (t) openSheet({ type: 'task', id, title: t.title, kind: t.kind, days: [t.day], time: t.time || '', question: t.question || '' });
      break;
    }
    case 'kind': readTaskForm(); ui.sheet.kind = v; renderSheet(); break;
    case 'sheet-day': {
      readTaskForm();
      const d = Number(v);
      const s = ui.sheet;
      if (s.id) s.days = [d];
      else s.days = s.days.includes(d) ? (s.days.length > 1 ? s.days.filter((x) => x !== d) : s.days) : [...s.days, d].sort();
      renderSheet();
      break;
    }
    case 'clear-time': readTaskForm(); ui.sheet.time = ''; renderSheet(); break;
    case 'delete-task': if (confirm('Eliminare questa attività?')) { await deleteDoc(ref('tasks', ui.sheet.id)); closeSheet(); } break;
    case 'close': closeSheet(); break;
    case 'bonus-done': {
      const row = el.closest('.item');
      el.classList.add('on');
      if (row) row.style.opacity = '.4';
      await deleteDoc(ref('bonus', id));
      await setDoc(ref('months', thisMonth()), { bonusDone: increment(1) }, { merge: true });
      toast('Fatta! Tolta dai bonus');
      break;
    }
    case 'edit-bonus': { const b = S.bonus.find((x) => x.id === id); if (b) openSheet({ type: 'edit-text', col: 'bonus', id, title: b.title }); break; }
    case 'edit-goal': { const g = S.goals.find((x) => x.id === id); if (g) openSheet({ type: 'edit-text', col: 'goals', id, title: g.title }); break; }
    case 'delete-text': if (confirm('Eliminare?')) { await deleteDoc(ref(ui.sheet.col, ui.sheet.id)); closeSheet(); } break;
    case 'open-diary': ui.diaryDate = id; render(); scrollTo(0, 0); break;
    case 'edit-ygoal': { const g = S.ygoals.find((x) => x.id === id); if (g) openSheet({ type: 'edit-text', col: 'ygoals', id, title: g.title }); break; }
    case 'toggle-ygoal': { const g = S.ygoals.find((x) => x.id === id); if (g) await updateDoc(ref('ygoals', id), { done: !g.done }); break; }
    case 'toggle-goal': { const g = S.goals.find((x) => x.id === id); if (g) await updateDoc(ref('goals', id), { done: !g.done }); break; }
    case 'year': ui.year += Number(v) > 0 ? 1 : -1; render(); break;
    case 'month': ui.month = Number(v) > 0 ? nextMonth(ui.month) : prevMonth(ui.month); render(); break;
    case 'recap': ui.recap = v; render(); scrollTo(0, 0); break;
    case 'recap-close': ui.recap = null; render(); break;
    case 'settings': openSheet({ type: 'settings' }); break;
    case 'push-on': await enablePush(); break;
    case 'push-test':
      try { await api('/api/test', {}); toast('Inviata! Arriva tra pochi secondi'); } catch (e) { toast('Prima attiva le notifiche'); }
      break;
    case 'export': exportBackup(); break;
    case 'logout': if (confirm('Vuoi uscire?')) { closeSheet(); await signOut(auth); } break;
    case 'ask-yes': {
      const tid = ui.ask; ui.ask = null; renderAsk();
      await updateDoc(ref('tasks', tid), { done: true });
      toast('Grande! Segnata come fatta');
      break;
    }
    case 'ask-no': ui.ask = null; renderAsk(); toast('Ok, la lascio da fare'); break;
    case 'open-board': ui.board = id; render(); scrollTo(0, 0); break;
    case 'close-board': ui.board = null; render(); scrollTo(0, 0); break;
    case 'new-board': openSheet({ type: 'board', id: null, name: '', bg: 'carta' }); break;
    case 'edit-board': { const b = S.boards.find((x) => x.id === id); if (b) openSheet({ type: 'board', id, name: b.name, bg: b.bg || 'carta' }); break; }
    case 'board-bg': { const f = $sheet.querySelector('form[data-f="board"]'); if (f) ui.sheet.name = f.name.value; ui.sheet.bg = v; renderSheet(); break; }
    case 'delete-board':
    case 'ask-delete-board': {
      const bid = a === 'delete-board' ? ui.sheet.id : id;
      const b = S.boards.find((x) => x.id === bid);
      if (!b || !confirm(`Eliminare la bacheca "${b.name}" con tutte le sue foto, scritte e disegni? Non si può annullare.`)) break;
      closeSheet(); ui.board = null; render();
      try { await deleteBoard(bid); toast('Bacheca eliminata'); } catch (e) { console.error(e); toast('Non sono riuscito a eliminarla'); }
      break;
    }
    case 'btext-color': { const f = $sheet.querySelector('form[data-f="btext"]'); if (f) ui.sheet.text = f.text.value; ui.sheet.color = v; renderSheet(); break; }
    case 'btext-del': { const tid = ui.sheet.id; closeSheet(); await deleteText(tid); break; }
    default: if (!(await videoAction(a, v, el)) && !(await moneyAction(a, v, el))) await boardAction(a, v, el); break;
  }
});

document.addEventListener('change', async (ev) => {
  const el = ev.target;
  if (el.dataset.a === 'diary-date' && el.value) { ui.diaryDate = el.value; render(); }
  if (el.dataset.a === 'month-note') {
    await setDoc(ref('months', ui.month), { note: el.value.trim() }, { merge: true });
    toast('Salvato');
  }
});

function readTaskForm() {
  const f = $sheet.querySelector('form[data-f="task"]');
  if (!f) return;
  ui.sheet.title = f.title.value;
  ui.sheet.time = f.time.value;
  ui.sheet.question = f.question.value;
}

function authError(e) {
  const c = (e && e.code) || '';
  if (c.includes('invalid-credential') || c.includes('wrong-password') || c.includes('user-not-found')) return 'Email o password sbagliate.';
  if (c.includes('email-already-in-use')) return 'Esiste già un account con questa email: accedi.';
  if (c.includes('weak-password')) return 'La password deve avere almeno 6 caratteri.';
  if (c.includes('invalid-email')) return 'Email non valida.';
  if (c.includes('network')) return 'Sei offline. Riprova quando hai connessione.';
  if (c.includes('too-many-requests')) return 'Troppi tentativi. Riprova tra qualche minuto.';
  return 'Qualcosa è andato storto. Riprova.';
}

document.addEventListener('submit', async (ev) => {
  const f = ev.target;
  const kind = f.dataset.f;
  if (!kind) return;
  ev.preventDefault();
  if (await videoSubmit(kind, f)) return;
  if (await moneySubmit(kind, f)) return;
  if (kind === 'login') {
    const email = f.email.value.trim();
    const pw = f.password.value;
    try {
      if (ui.login.mode === 'new') await createUserWithEmailAndPassword(auth, email, pw);
      else await signInWithEmailAndPassword(auth, email, pw);
      ui.login.err = '';
    } catch (e) { ui.login.err = authError(e); render(); }
    return;
  }
  if (kind === 'bonus') {
    const title = f.title.value.trim();
    if (!title) return;
    f.title.value = '';
    await addDoc(col('bonus'), { title, createdAt: serverTimestamp() });
    return;
  }
  if (kind === 'ygoal') {
    const title = f.title.value.trim();
    if (!title) return;
    f.title.value = '';
    await addDoc(col('ygoals'), { title, year: f.dataset.v, done: false, createdAt: serverTimestamp() });
    return;
  }
  if (kind === 'goal') {
    const title = f.title.value.trim();
    if (!title) return;
    f.title.value = '';
    await addDoc(col('goals'), { title, month: ui.month, done: false, createdAt: serverTimestamp() });
    return;
  }
  if (kind === 'diary') {
    const date = f.date.value || today();
    await setDoc(ref('diary', date), { pos: f.pos.value.trim(), neg: f.neg.value.trim(), extra: f.extra.value.trim(), updatedAt: serverTimestamp() }, { merge: true });
    document.activeElement && document.activeElement.blur();
    toast('Diario salvato');
    return;
  }
  if (kind === 'board') {
    const name = f.name.value.trim();
    if (!name) return;
    const s = ui.sheet;
    closeSheet();
    const bg = ['notte', 'libero'].includes(s.bg) ? s.bg : 'carta';
    if (s.id) {
      const old = S.boards.find((x) => x.id === s.id);
      await updateDoc(ref('boards', s.id), { name, bg });
      // cambiando tipo (foglio <-> spazio libero) ridisegno la bacheca da capo
      if (old && (old.bg === 'libero') !== (bg === 'libero') && ui.board === s.id) { leaveBoard(); render(); }
    } else { ui.board = await createBoard(name, bg); render(); scrollTo(0, 0); }
    return;
  }
  if (kind === 'btext') {
    const s = ui.sheet;
    const text = f.text.value.replace(/\s+$/, '');
    closeSheet();
    await saveText(s, text, s.color);
    return;
  }
  if (kind === 'folder') {
    const name = f.name.value.trim();
    if (!name) return;
    if (ui.sheet.id) await updateDoc(ref('folders', ui.sheet.id), { name });
    else await addDoc(col('folders'), { name, order: S.folders.length, createdAt: serverTimestamp() });
    closeSheet();
    return;
  }
  if (kind === 'edit-text') {
    const title = f.title.value.trim();
    if (title) await updateDoc(ref(ui.sheet.col, ui.sheet.id), { title });
    closeSheet();
    return;
  }
  if (kind === 'task') {
    readTaskForm();
    const s = ui.sheet;
    const title = s.title.trim();
    if (!title) return;
    const data = { title, kind: s.kind === 'top' ? 'top' : 'todo', time: s.time || '', question: s.question.trim() };
    if (data.kind === 'top' && s.days.some((d) => S.tasks.filter((x) => x.day === d && x.kind === 'top' && x.id !== s.id).length >= 3)) {
      toast('Massimo 3 importanti per giorno');
      return;
    }
    if (s.id) {
      await updateDoc(ref('tasks', s.id), { ...data, day: s.days[0] });
    } else {
      const batch = writeBatch(db);
      for (const d of s.days) batch.set(doc(col('tasks')), { ...data, day: d, done: false, createdAt: serverTimestamp() });
      await batch.commit();
    }
    closeSheet();
  }
});

function exportBackup() {
  const data = { app: 'wild', exportedAt: new Date().toISOString(), tasks: S.tasks, bonus: S.bonus, diary: Object.values(S.diary), goals: S.goals, months: Object.values(S.months), weeks: S.weeks, folders: S.folders, notes: S.notes, boards: S.boards, vprojects: S.vprojects, episodes: S.episodes, ygoals: S.ygoals, accounts: S.accounts, moves: S.moves };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `wild-backup-${today()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

initBoard({ S, ui, col, ref, db, auth, toast, openSheet, esc, ICON, api });
initMoney({ S, ui, col, ref, db, toast, openSheet, closeSheet, renderSheet, esc, ICON, render, today, thisMonth, monthName, cap, dateLabel });
initVideo({ S, ui, col, ref, db, toast, openSheet, closeSheet, esc, ICON, render, scheduleRender });

// ---------------------------------------------------------------- service worker
if ('serviceWorker' in navigator) {
  // Quando arriva una versione nuova dell'app, ricarico subito (una volta sola) per usarla.
  const hadController = !!navigator.serviceWorker.controller;
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloaded || ui.sheet || typingVideo() || (document.activeElement && document.activeElement.id === 'note-text')) return;
    reloaded = true;
    Promise.all([flushNote(), flushVideo()]).finally(() => location.reload());
  });
  navigator.serviceWorker.register('/sw.js').then((r) => {
    // controllo aggiornamenti anche quando riapro l'app dallo sfondo
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') r.update().catch(() => {}); });
  }).catch((e) => console.warn('sw', e));
  navigator.serviceWorker.addEventListener('message', (ev) => {
    const msg = ev.data || {};
    if (msg.type !== 'open' || !msg.url) return;
    const p = new URL(msg.url, location.origin).searchParams;
    if (p.get('ask')) ui.ask = p.get('ask');
    if (p.get('tab')) { ui.tab = p.get('tab'); ui.recap = null; }
    render();
  });
}

// Se l'app resta aperta a lungo: aggiorna il giorno e controlla l'azzeramento.
let lastDate = today();
setInterval(() => {
  if (!S.user) return;
  if (today() !== lastDate) { lastDate = today(); ui.day = romeParts().day; ui.diaryDate = today(); render(); }
  if (S.loaded.tasks && S.loaded.meta) maybeReset();
}, 60_000);
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
  if (S.user && hiddenAt && Date.now() - hiddenAt > 30 * 60_000 && !ui.ask && !ui.sheet) {
    // Riaprendo l'app dopo un po': si riparte dalla giornata di oggi.
    ui.tab = 'home'; ui.recap = null; ui.note = null; ui.folder = null; ui.board = null; ui.vproj = null; ui.vep = null; ui.mseg = null;
    scrollTo(0, 0);
  }
  if (document.visibilityState === 'visible' && S.user) {
    if (today() !== lastDate) { lastDate = today(); ui.day = romeParts().day; ui.diaryDate = today(); }
    if (S.loaded.tasks && S.loaded.meta) maybeReset();
    render();
  }
});
