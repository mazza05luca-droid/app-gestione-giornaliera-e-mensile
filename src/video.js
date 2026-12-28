// Wild – Video: idee per video e serie, con episodi, riprese da fare e cosa dire.
import { doc, setDoc, updateDoc, deleteDoc, writeBatch, serverTimestamp } from 'firebase/firestore';

let C = null; // dipendenze passate da app.js
export function initVideo(ctx) { C = ctx; }

const proj = (id) => C.S.vprojects.find((p) => p.id === id);
const epsOf = (pid) => C.S.episodes.filter((e) => e.projectId === pid).sort((a, b) => (a.n || 0) - (b.n || 0));
const shotCount = (eps) => {
  let tot = 0; let done = 0;
  for (const e of eps) for (const s of e.shots || []) { tot++; if (s.done) done++; }
  return { tot, done };
};
const back = (label, a) => `<button class="btn ghost" data-a="${a}" style="height:40px;padding:0 14px;font-size:14px">← ${C.esc(label)}</button>`;

// ---- Elenco delle idee video
function viewList() {
  const { esc, S } = C;
  const list = [...S.vprojects].sort((a, b) => (b.updatedMs || 0) - (a.updatedMs || 0));
  return `
  <header><p class="eyebrow">Area creativa</p><h1>Video</h1>
    <p class="lead">Le tue idee per i video: l’idea, gli episodi, le riprese da fare e cosa dire.</p></header>
  <button class="btn" data-a="v-new">+ Nuova idea video</button>
  <div class="section" style="gap:8px">
    ${list.length ? list.map((p) => {
      const eps = epsOf(p.id); const sc = shotCount(eps);
      const idea = (p.idea || '').trim().split('\n')[0];
      return `<button class="card entry" data-a="v-open" data-id="${p.id}">
        <p class="title" style="font-weight:600">${esc(p.name)}</p>
        ${idea ? `<p class="note-sub">${esc(idea.slice(0, 90))}</p>` : ''}
        <p class="hint">${eps.length} ${eps.length === 1 ? 'episodio' : 'episodi'}${sc.tot ? ` · riprese ${sc.done}/${sc.tot}` : ''}</p>
      </button>`;
    }).join('') : '<p class="empty">Ancora nessuna idea. Creane una: può essere un video singolo o una serie a episodi.</p>'}
  </div>`;
}

// ---- Una idea (serie) con i suoi episodi
function viewProject() {
  const { esc, ICON } = C;
  const p = proj(C.ui.vproj);
  if (!p) { C.ui.vproj = null; return viewList(); }
  const eps = epsOf(p.id);
  return `
  <header class="head">
    <div>${back('Video', 'v-close')}<h1 style="margin-top:14px">${esc(p.name)}</h1></div>
    <button class="icon-btn" data-a="v-edit" aria-label="Rinomina o elimina">${ICON.gear}</button>
  </header>
  <div class="card">
    <label class="eyebrow" for="v-idea" style="color:var(--amber)">💡 L’idea</label>
    <textarea class="field vtext" id="v-idea" data-vsave="vprojects:${p.id}:idea" rows="5" placeholder="Di cosa parla? A chi è rivolto? Che stile vuoi dare? Scrivi tutto quello che ti viene in mente.">${esc(p.idea || '')}</textarea>
  </div>
  <section class="section">
    <div class="section-head"><h2>EPISODI</h2>${eps.length ? `<small>${eps.filter((e) => e.done).length}/${eps.length} fatti</small>` : ''}</div>
    ${eps.length ? eps.map((e) => {
      const sh = e.shots || []; const d = sh.filter((s) => s.done).length;
      return `<button class="card entry ep-row ${e.done ? 'done' : ''}" data-a="v-ep" data-id="${e.id}">
        <span class="eyebrow" style="letter-spacing:.08em">Episodio ${e.n}${e.done ? ' · <span class="pos">fatto ✓</span>' : ''}</span>
        <p class="title" style="font-weight:600">${esc(e.title || 'Senza titolo')}</p>
        ${sh.length ? `<p class="hint">Riprese ${d}/${sh.length}</p>` : ''}
      </button>`;
    }).join('') : '<p class="empty">Nessun episodio. Se è un video singolo, crea solo l’episodio 1.</p>'}
    <button class="add" data-a="v-new-ep">+ Nuovo episodio</button>
  </section>`;
}

// ---- Un episodio: cosa voglio fare, riprese, cosa dire
function viewEpisode() {
  const { esc, ICON } = C;
  const p = proj(C.ui.vproj);
  const e = C.S.episodes.find((x) => x.id === C.ui.vep);
  if (!p || !e) { C.ui.vep = null; return viewProject(); }
  const shots = e.shots || [];
  const eps = epsOf(p.id); const i = eps.findIndex((x) => x.id === e.id);
  const prev = eps[i - 1]; const next = eps[i + 1];
  return `
  <header class="head">
    ${back(p.name, 'v-ep-close')}
    <button class="btn danger" data-a="v-ep-del" style="height:40px;padding:0 14px;font-size:14px">Elimina</button>
  </header>
  <div>
    <p class="eyebrow" style="color:var(--amber)">Episodio ${e.n}</p>
    <label class="sr" for="v-title">Titolo dell’episodio</label>
    <input class="field ep-title" id="v-title" data-vsave="episodes:${e.id}:title" value="${esc(e.title || '')}" maxlength="120" autocomplete="off" placeholder="Titolo dell’episodio">
  </div>
  <div class="card">
    <label class="eyebrow" for="v-plan">🎬 Cosa voglio fare</label>
    <textarea class="field vtext" id="v-plan" data-vsave="episodes:${e.id}:plan" rows="4" placeholder="Di cosa parla questo episodio, cosa vuoi far vedere, il messaggio finale…">${esc(e.plan || '')}</textarea>
  </div>
  <div class="card">
    <div class="kv"><span class="eyebrow">🎥 Riprese e cosa dire</span>${shots.length ? `<span class="hint">${shots.filter((s) => s.done).length}/${shots.length} girate</span>` : ''}</div>
    ${shots.map((s, k) => `<div class="shot ${s.done ? 'done' : ''}">
      <div class="shot-head">
        <button class="check square ${s.done ? 'on' : ''}" data-a="v-shot" data-v="${k}" aria-label="Girata: ${esc(s.text)}" aria-pressed="${!!s.done}"><span>${ICON.check}</span></button>
        <span class="shot-n">${k + 1}</span>
        <label class="sr" for="v-shot-${k}">Ripresa ${k + 1}</label>
        <textarea class="shot-text grow" id="v-shot-${k}" data-vsave="shot:${e.id}:${k}:text" rows="1" maxlength="200" autocomplete="off">${esc(s.text)}</textarea>
        <button class="icon-btn shot-del" data-a="v-shot-del" data-v="${k}" aria-label="Togli ripresa: ${esc(s.text)}">✕</button>
      </div>
      <label class="sr" for="v-say-${k}">Cosa dire nella ripresa ${k + 1}</label>
      <textarea class="field vtext shot-say grow" id="v-say-${k}" data-vsave="shot:${e.id}:${k}:say" rows="2" placeholder="Cosa dico in questa ripresa…">${esc(s.say || '')}</textarea>
    </div>`).join('')}
    <form class="row" data-f="vshot" style="margin-top:4px">
      <label class="sr" for="v-shot">Nuova ripresa</label>
      <input class="field grow" id="v-shot" name="text" maxlength="200" autocomplete="off" placeholder="Nuova ripresa…">
      <button class="btn" type="submit" style="width:auto;padding:0 18px">Aggiungi</button>
    </form>
  </div>
  <div class="card">
    <label class="eyebrow" for="v-notes">📝 Note</label>
    <textarea class="field vtext script" id="v-notes" data-vsave="episodes:${e.id}:notes" rows="6" placeholder="Riflessioni, idee, cose da ricordarti (luogo, vestiti, musica, orari…)">${esc(e.notes ?? e.script ?? '')}</textarea>
  </div>
  <button class="btn ${e.done ? 'ghost' : ''}" data-a="v-ep-done">${e.done ? 'Segna come da fare' : '✓ Episodio fatto'}</button>
  ${prev || next ? `<div class="row">
    ${prev ? `<button class="btn ghost grow" data-a="v-ep" data-id="${prev.id}">← Episodio ${prev.n}</button>` : '<span class="grow"></span>'}
    ${next ? `<button class="btn ghost grow" data-a="v-ep" data-id="${next.id}">Episodio ${next.n} →</button>` : '<span class="grow"></span>'}
  </div>` : ''}`;
}

// I riquadri si allungano da soli per far leggere tutto il testo.
function grow(el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight + 2}px`; }
export function growAll() { document.querySelectorAll('textarea.grow').forEach(grow); }
document.addEventListener('input', (ev) => { if (ev.target.classList && ev.target.classList.contains('grow')) grow(ev.target); });
// Invio nel nome della ripresa: passo al testo di quella ripresa (niente a capo nel nome)
document.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Enter' || !ev.target.classList || !ev.target.classList.contains('shot-text')) return;
  ev.preventDefault();
  const say = document.getElementById(ev.target.id.replace('v-shot-', 'v-say-'));
  if (say) say.focus();
});
window.addEventListener('resize', () => growAll());

export function viewVideo() {
  if (C.ui.vep) return viewEpisode();
  if (C.ui.vproj) return viewProject();
  return viewList();
}

// ---- Salvataggio automatico mentre scrivi
const timers = new Map();
async function saveField(key, value) {
  clearTimeout(timers.get(key)); timers.delete(key);
  if (key.startsWith('shot:')) {
    // una ripresa: titolo (text) o cosa dire (say)
    const [, eid, k, f] = key.split(':');
    const e = C.S.episodes.find((x) => x.id === eid);
    const sh = e && (e.shots || [])[Number(k)];
    if (!sh || (sh[f] || '') === value || (f === 'text' && !value.trim())) return;
    e.shots = e.shots.map((x, i) => (i === Number(k) ? { ...x, [f]: value } : x));
    await updateDoc(C.ref('episodes', eid), { shots: e.shots, updatedMs: Date.now() });
    return;
  }
  const [colName, id, field] = key.split(':');
  const list = colName === 'vprojects' ? C.S.vprojects : C.S.episodes;
  const cur = list.find((x) => x.id === id);
  if (!cur || (cur[field] || '') === value) return;
  cur[field] = value;
  const now = Date.now();
  await updateDoc(C.ref(colName, id), { [field]: value, updatedMs: now });
  if (colName === 'episodes' && cur.projectId) updateDoc(C.ref('vprojects', cur.projectId), { updatedMs: now }).catch(() => {});
}
export function flushVideo() {
  const ps = [];
  document.querySelectorAll('[data-vsave]').forEach((el) => { if (timers.has(el.dataset.vsave)) ps.push(saveField(el.dataset.vsave, el.value)); });
  return Promise.all(ps);
}
// Mentre scrivi in un campo del video non ridisegno la pagina.
export const typingVideo = () => { const a = document.activeElement; return !!(a && a.dataset && a.dataset.vsave); };
document.addEventListener('input', (ev) => {
  const key = ev.target.dataset && ev.target.dataset.vsave;
  if (!key) return;
  const v = ev.target.value;
  clearTimeout(timers.get(key));
  timers.set(key, setTimeout(() => saveField(key, v), 600));
});
document.addEventListener('focusout', (ev) => {
  const key = ev.target.dataset && ev.target.dataset.vsave;
  if (key) { saveField(key, ev.target.value); C.scheduleRender(); }
});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushVideo(); });

// ---- Azioni
async function setShots(e, shots) {
  e.shots = shots;
  C.render();
  await updateDoc(C.ref('episodes', e.id), { shots, updatedMs: Date.now() });
}

export async function videoAction(a, v, el) {
  const { ui, S } = C;
  const ep = () => S.episodes.find((x) => x.id === ui.vep);
  switch (a) {
    case 'v-new': C.openSheet({ type: 'vproj', id: null, name: '' }); return true;
    case 'v-edit': { const p = proj(ui.vproj); if (p) C.openSheet({ type: 'vproj', id: p.id, name: p.name }); return true; }
    case 'v-open': await flushVideo(); ui.vproj = el.dataset.id; ui.vep = null; C.render(); scrollTo(0, 0); return true;
    case 'v-close': await flushVideo(); ui.vproj = null; ui.vep = null; C.render(); scrollTo(0, 0); return true;
    case 'v-ep': await flushVideo(); ui.vep = el.dataset.id; C.render(); scrollTo(0, 0); return true;
    case 'v-ep-close': await flushVideo(); ui.vep = null; C.render(); scrollTo(0, 0); return true;
    case 'v-new-ep': {
      const eps = epsOf(ui.vproj);
      const n = eps.reduce((m, e) => Math.max(m, e.n || 0), 0) + 1;
      const r = doc(C.col('episodes'));
      const data = { projectId: ui.vproj, n, title: '', plan: '', notes: '', shots: [], done: false, updatedMs: Date.now(), createdAt: serverTimestamp() };
      S.episodes.push({ id: r.id, ...data });
      ui.vep = r.id; C.render(); scrollTo(0, 0);
      setTimeout(() => { const t = document.getElementById('v-title'); if (t) t.focus(); }, 50);
      await setDoc(r, data);
      updateDoc(C.ref('vprojects', ui.vproj), { updatedMs: Date.now() }).catch(() => {});
      return true;
    }
    case 'v-ep-done': { const e = ep(); if (!e) return true; e.done = !e.done; C.render(); await updateDoc(C.ref('episodes', e.id), { done: e.done }); return true; }
    case 'v-ep-del': {
      const e = ep(); if (!e) return true;
      if (!confirm(`Eliminare l’episodio ${e.n}${e.title ? ` “${e.title}”` : ''}?`)) return true;
      timers.forEach((t) => clearTimeout(t)); timers.clear();
      ui.vep = null; if (document.activeElement) document.activeElement.blur();
      S.episodes = S.episodes.filter((x) => x.id !== e.id);
      C.render();
      await deleteDoc(C.ref('episodes', e.id));
      C.toast('Episodio eliminato');
      return true;
    }
    case 'v-shot': { await flushVideo(); const e = ep(); if (!e) return true; const sh = (e.shots || []).map((s, k) => (k === Number(v) ? { ...s, done: !s.done } : s)); await setShots(e, sh); return true; }
    case 'v-shot-del': { await flushVideo(); const e = ep(); if (!e) return true;
      const s0 = (e.shots || [])[Number(v)];
      if (s0 && s0.say && s0.say.trim() && !confirm(`Togliere la ripresa “${s0.text}” e il suo testo?`)) return true; await setShots(e, (e.shots || []).filter((_, k) => k !== Number(v))); return true; }
    case 'v-del': {
      const id = ui.sheet && ui.sheet.id; const p = proj(id); if (!p) return true;
      const eps = epsOf(id);
      if (!confirm(`Eliminare “${p.name}”${eps.length ? ` e i suoi ${eps.length} episodi` : ''}?`)) return true;
      const batch = writeBatch(C.db);
      eps.forEach((e) => batch.delete(C.ref('episodes', e.id)));
      batch.delete(C.ref('vprojects', id));
      C.closeSheet(); ui.vproj = null; ui.vep = null;
      await batch.commit();
      C.render();
      return true;
    }
    default: return false;
  }
}

export function videoSheet(s) {
  if (s.type !== 'vproj') return null;
  const n = s.id ? epsOf(s.id).length : 0;
  return `<form class="panel" data-f="vproj">
    <h2>${s.id ? 'Idea video' : 'Nuova idea video'}</h2>
    <div><label class="lbl" for="vp-name">Nome</label><input class="field" id="vp-name" name="name" value="${C.esc(s.name)}" required maxlength="80" autocomplete="off" placeholder="Es. Serie Instagram “La mia settimana”"></div>
    <button class="btn" type="submit">${s.id ? 'Salva' : 'Crea'}</button>
    ${s.id ? `<button class="btn danger" type="button" data-a="v-del">Elimina${n ? ` con ${n} ${n === 1 ? 'episodio' : 'episodi'}` : ''}</button>` : ''}
    <button class="btn ghost" type="button" data-a="close">Annulla</button>
  </form>`;
}

export async function videoSubmit(kind, f) {
  const { ui, S } = C;
  if (kind === 'vproj') {
    const name = f.name.value.trim();
    if (!name) return true;
    const s = ui.sheet;
    C.closeSheet();
    if (s.id) { await updateDoc(C.ref('vprojects', s.id), { name }); return true; }
    const r = doc(C.col('vprojects'));
    const data = { name, idea: '', updatedMs: Date.now(), createdAt: serverTimestamp() };
    S.vprojects.push({ id: r.id, ...data });
    ui.vproj = r.id; ui.vep = null; C.render(); scrollTo(0, 0);
    await setDoc(r, data);
    return true;
  }
  if (kind === 'vshot') {
    const text = f.text.value.trim();
    const e = S.episodes.find((x) => x.id === ui.vep);
    if (!text || !e) return true;
    await flushVideo();
    await setShots(e, [...(e.shots || []), { text, say: '', done: false }]);
    const inp = document.getElementById('v-shot'); if (inp) inp.value = '';
    // passo subito a scrivere cosa dire nella nuova ripresa
    const say = document.getElementById(`v-say-${e.shots.length - 1}`); if (say) say.focus();
    return true;
  }
  return false;
}
