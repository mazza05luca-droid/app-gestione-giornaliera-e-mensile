// Wild – Diario libero: un quaderno con pagine da sfogliare.
import { doc, setDoc, updateDoc, deleteDoc, serverTimestamp } from 'firebase/firestore';

let C = null;
export function initJournal(ctx) { C = ctx; }

let timer = null;
let pending = null; // { id, text }
let flip = ''; // 'next' | 'prev' – animazione da fare al prossimo disegno

const pages = () => [...C.S.jpages].sort((a, b) => (a.createdMs || 0) - (b.createdMs || 0));
const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
function stamp(ms) {
  const d = new Date(ms || Date.now());
  const p = new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', year: 'numeric', month: 'numeric', day: 'numeric', weekday: 'long', hour: '2-digit', minute: '2-digit' }).formatToParts(d);
  const g = (t) => (p.find((x) => x.type === t) || {}).value;
  const wd = g('weekday'); const day = g('day'); const m = MONTHS[Number(g('month')) - 1]; const y = g('year');
  return { date: `${wd.charAt(0).toUpperCase() + wd.slice(1)} ${day} ${m} ${y}`, time: `${g('hour')}:${g('minute')}` };
}

export const typingJournal = () => !!document.activeElement && document.activeElement.id === 'j-text';

export async function flushJournal() {
  clearTimeout(timer); timer = null;
  if (!pending) return;
  const p = pending; pending = null;
  try { await updateDoc(C.ref('jpages', p.id), { text: p.text, updatedMs: Date.now() }); } catch (_) { /* offline: Firestore riprova */ }
}

function curIndex() {
  const list = pages();
  if (!list.length) return -1;
  let i = list.findIndex((x) => x.id === C.ui.jpage);
  if (i < 0) { i = list.length - 1; C.ui.jpage = list[i].id; }
  return i;
}

export function viewJournal() {
  const { esc } = C;
  const list = pages();
  const i = curIndex();
  if (i < 0) {
    return `
    <header class="head"><div><p class="eyebrow">Pensieri liberi</p><h1>Diario</h1></div></header>
    <div class="jbook"><div class="jpage empty-page">
      <p class="j-first">Il tuo quaderno è vuoto.<br>Qui scrivi quello che ti passa per la testa, senza regole.</p>
      <button class="btn" data-a="j-new">Apri la prima pagina</button>
    </div></div>`;
  }
  const pg = list[i];
  const s = stamp(pg.createdMs);
  const text = pending && pending.id === pg.id ? pending.text : (pg.text || '');
  const anim = flip; flip = '';
  return `
  <header class="head"><div><p class="eyebrow">Pensieri liberi</p><h1>Diario</h1></div>
    <button class="icon-btn" data-a="j-new" aria-label="Nuova pagina">＋</button></header>
  <div class="jbook">
    <article class="jpage ${anim ? `flip-${anim}` : ''}" id="jpage">
      <div class="j-head"><span>${esc(s.date)}</span><span>${esc(s.time)}</span></div>
      <textarea id="j-text" class="j-text" placeholder="Scrivi qui…" aria-label="Pagina del diario">${esc(text)}</textarea>
      <div class="j-foot">${i + 1}</div>
    </article>
  </div>
  <div class="j-nav">
    <button class="icon-btn" data-a="j-go" data-v="-1" ${i === 0 ? 'disabled' : ''} aria-label="Pagina precedente">${C.ICON.left}</button>
    <span>Pagina ${i + 1} di ${list.length}</span>
    <button class="icon-btn" data-a="j-go" data-v="1" ${i === list.length - 1 ? 'disabled' : ''} aria-label="Pagina successiva">${C.ICON.right}</button>
  </div>
  <p class="hint" style="text-align:center">Scorri col dito a destra o a sinistra per sfogliare. Si salva da solo.</p>
  <button class="link-btn" style="text-align:center;color:var(--coral)" data-a="j-del">Strappa questa pagina</button>`;
}

export function journalAfterRender() {
  const ta = document.getElementById('j-text');
  if (!ta) return;
  const id = C.ui.jpage;
  ta.addEventListener('input', () => {
    pending = { id, text: ta.value };
    clearTimeout(timer); timer = setTimeout(flushJournal, 700);
  });
  const page = document.getElementById('jpage');
  let x0 = null; let y0 = 0;
  page.addEventListener('touchstart', (e) => { if (e.touches.length !== 1) { x0 = null; return; } x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
  page.addEventListener('touchend', (e) => {
    if (x0 === null) return;
    const t = e.changedTouches[0]; const dx = t.clientX - x0; const dy = t.clientY - y0; x0 = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1);
  }, { passive: true });
}

async function go(step) {
  const list = pages();
  const i = curIndex();
  const j = i + step;
  if (j < 0 || j >= list.length) return;
  if (document.activeElement) document.activeElement.blur();
  await flushJournal();
  C.ui.jpage = list[j].id;
  flip = step > 0 ? 'next' : 'prev';
  C.render();
}

export async function journalAction(a, v) {
  switch (a) {
    case 'j-go': await go(Number(v)); return true;
    case 'j-new': {
      await flushJournal();
      const list = pages();
      const last = list[list.length - 1];
      if (last && !(last.text || '').trim() && !(pending && pending.id === last.id)) { C.ui.jpage = last.id; C.render(); focusText(); return true; }
      const r = doc(C.col('jpages'));
      await setDoc(r, { text: '', createdMs: Date.now(), updatedMs: Date.now(), createdAt: serverTimestamp() });
      C.ui.jpage = r.id; flip = list.length ? 'next' : '';
      C.render(); focusText();
      return true;
    }
    case 'j-del': {
      const id = C.ui.jpage; if (!id) return true;
      const pg = C.S.jpages.find((x) => x.id === id);
      if ((pg && (pg.text || '').trim()) || (pending && pending.id === id && pending.text.trim())) { if (!confirm('Strappare questa pagina? Quello che hai scritto si perde.')) return true; }
      if (pending && pending.id === id) { pending = null; clearTimeout(timer); }
      const list = pages(); const i = list.findIndex((x) => x.id === id);
      const next = list[i - 1] || list[i + 1];
      C.ui.jpage = next ? next.id : null;
      await deleteDoc(C.ref('jpages', id));
      C.toast('Pagina strappata');
      return true;
    }
    default: return false;
  }
}

function focusText() { setTimeout(() => { const t = document.getElementById('j-text'); if (t) t.focus(); }, 60); }
