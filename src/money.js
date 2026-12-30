// Wild – Soldi: quanto hai, quanto spendi e quanto butti.
import { doc, setDoc, updateDoc, deleteDoc, writeBatch, serverTimestamp } from 'firebase/firestore';

let C = null; // dipendenze passate da app.js
export function initMoney(ctx) { C = ctx; }

// Categorie delle spese: colori nell'ordine fisso della palette (scuro), controllati con il validatore
export const OUT = [
  ['benzina', '⛽', 'Benzina', '#338ced'],
  ['abbonamenti', '🔁', 'Abbonamenti', '#e76624'],
  ['spesa', '🛒', 'Cibo e spesa', '#00a888'],
  ['uscite', '🍕', 'Uscite e svago', '#d28e05'],
  ['shopping', '🛍️', 'Shopping', '#e24d8b'],
  ['casa', '🏠', 'Casa e bollette', '#0aac23'],
  ['salute', '💊', 'Salute', '#9887ef'],
  ['altro', '📦', 'Altro', '#eb6263'],
];
export const IN = [
  ['stipendio', '💼', 'Stipendio'],
  ['regalo', '🎁', 'Regalo'],
  ['vendita', '🏷️', 'Vendita'],
  ['altro', '➕', 'Altro'],
];
const outCat = (k) => OUT.find((c) => c[0] === k) || OUT[7];
const inCat = (k) => IN.find((c) => c[0] === k) || IN[3];
const KINDS = { cash: '💶', bank: '🏦', other: '💳' };

// Occhio: nasconde il totale in alto (la scelta resta salvata sul telefono)
const hidden = () => localStorage.getItem('wild-hide-money') === '1';
const EYE = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3 3.9M6.6 6.6C3.7 8.4 2 12 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/><path d="M3 3l18 18"/></svg>';
const fmt = (cents, sign) => {
  const s = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(Math.abs(cents) / 100);
  if (!sign) return cents < 0 ? `−${s}` : s;
  return `${cents < 0 ? '−' : '+'}${s}`;
};
export const euro = (c) => fmt(c);
const parseAmount = (s) => {
  const t = String(s || '').replace(/[€\s]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  const n = Number(t);
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
};
const toInput = (cents) => (cents / 100).toFixed(2).replace('.', ',').replace(/,00$/, '');

const accounts = () => [...C.S.accounts].sort((a, b) => (a.order ?? 9) - (b.order ?? 9) || (a.createdMs || 0) - (b.createdMs || 0));
export function balance(acc) {
  let b = acc.start || 0;
  for (const m of C.S.moves) {
    if (m.type === 'out' && m.acc === acc.id) b -= m.amount;
    else if (m.type === 'in' && m.acc === acc.id) b += m.amount;
    else if (m.type === 'move') { if (m.acc === acc.id) b -= m.amount; if (m.to === acc.id) b += m.amount; }
  }
  return b;
}
const effect = (x) => (x.type === 'in' ? x.amount : x.type === 'out' ? -x.amount : 0);
// Totale a inizio mese e a fine mese (o adesso, se è il mese in corso)
export function monthTotals(m) {
  const base = C.S.accounts.reduce((s, a) => s + (a.start || 0), 0);
  const first = `${m}-01`;
  const start = base + C.S.moves.filter((x) => (x.date || '') < first).reduce((s, x) => s + effect(x), 0);
  const end = start + C.S.moves.filter((x) => (x.date || '').slice(0, 7) === m).reduce((s, x) => s + effect(x), 0);
  return { start, end };
}
const needsSetup = () => !C.S.meta?.moneySet && !C.S.moves.length && C.S.accounts.every((a) => !a.start);
export const totalMoney = () => C.S.accounts.reduce((s, a) => s + balance(a), 0);
export function monthStats(m) {
  const list = C.S.moves.filter((x) => (x.date || '').slice(0, 7) === m);
  const out = list.filter((x) => x.type === 'out');
  const spent = out.reduce((s, x) => s + x.amount, 0);
  const ins = list.filter((x) => x.type === 'in');
  const income = ins.reduce((s, x) => s + x.amount, 0);
  const salary = ins.filter((x) => x.cat === 'stipendio').reduce((s, x) => s + x.amount, 0);
  const wasted = out.filter((x) => x.wasted);
  const byCat = OUT.map((c) => ({ cat: c, sum: out.filter((x) => outCat(x.cat)[0] === c[0]).reduce((s, x) => s + x.amount, 0) })).filter((x) => x.sum > 0).sort((a, b) => b.sum - a.sum);
  return { list, spent, income, salary, wasted, wastedSum: wasted.reduce((s, x) => s + x.amount, 0), byCat };
}

// Conti iniziali: contanti e conto in banca
let seeding = false;
export async function seedMoney() {
  const { S } = C;
  if (seeding || !S.loaded.accounts || !S.meta || S.meta.moneySeeded || S.accounts.length) return;
  seeding = true;
  try {
    const b = writeBatch(C.db);
    b.set(doc(C.col('accounts')), { name: 'Contanti', kind: 'cash', start: 0, order: 0, createdMs: Date.now() });
    b.set(doc(C.col('accounts')), { name: 'Conto in banca', kind: 'bank', start: 0, order: 1, createdMs: Date.now() + 1 });
    b.set(C.ref('meta', 'state'), { moneySeeded: true }, { merge: true });
    await b.commit();
  } finally { seeding = false; }
}

// ---------------------------------------------------------------- grafico rotondo
function donut(st, sel) {
  const R = 74; const W = 24; const L = 2 * Math.PI * R; const GAP = st.byCat.length > 1 ? 3 : 0;
  let off = 0;
  const segs = st.byCat.map(({ cat, sum }) => {
    const len = (sum / st.spent) * L;
    const dash = Math.max(0.5, len - GAP);
    const s = `<circle class="dseg ${sel && sel !== cat[0] ? 'dim' : ''}" data-a="m-seg" data-v="${cat[0]}" cx="100" cy="100" r="${R}" fill="none" stroke="${cat[3]}" stroke-width="${W}" stroke-dasharray="${dash} ${L - dash}" stroke-dashoffset="${-off}" transform="rotate(-90 100 100)"><title>${cat[2]}: ${euro(sum)}</title></circle>`;
    off += len;
    return s;
  }).join('');
  const one = sel && st.byCat.find((x) => x.cat[0] === sel);
  const center = one
    ? `<text x="100" y="92" class="d-sub">${one.cat[1]} ${C.esc(one.cat[2])}</text><text x="100" y="118" class="d-big">${euro(one.sum)}</text><text x="100" y="138" class="d-sub">${Math.round((one.sum / st.spent) * 100)}% delle spese</text>`
    : `<text x="100" y="94" class="d-sub">Speso</text><text x="100" y="120" class="d-big">${euro(st.spent)}</text>`;
  return `<svg class="donut" viewBox="0 0 200 200" role="img" aria-label="Spese del mese divise per categoria">
    <circle cx="100" cy="100" r="${R}" fill="none" stroke="rgba(255,255,255,.06)" stroke-width="${W}"/>${segs}${center}</svg>`;
}

// ---------------------------------------------------------------- da pagare
const bills = () => [...C.S.bills].sort((a, b) => (a.due || '9').localeCompare(b.due || '9') || (a.createdMs || 0) - (b.createdMs || 0));
const daysTo = (iso) => Math.round((Date.UTC(...iso.split('-').map((n, i) => Number(n) - (i === 1 ? 1 : 0))) - Date.UTC(...C.today().split('-').map((n, i) => Number(n) - (i === 1 ? 1 : 0)))) / 86400000);
function dueLabel(iso) {
  if (!iso) return { t: 'Senza scadenza', cls: '' };
  const d = daysTo(iso);
  const dm = `${Number(iso.slice(8, 10))} ${C.monthName(iso.slice(0, 7))}`;
  if (d < 0) return { t: `Scaduto da ${-d} ${d === -1 ? 'giorno' : 'giorni'} (${dm})`, cls: 'late' };
  if (d === 0) return { t: 'Scade oggi', cls: 'soon' };
  if (d === 1) return { t: 'Scade domani', cls: 'soon' };
  if (d <= 7) return { t: `Tra ${d} giorni · ${dm}`, cls: 'soon' };
  return { t: `Entro il ${dm}`, cls: '' };
}
function addMonth(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const nm = new Date(Date.UTC(y, m, Math.min(d, last)));
  return nm.toISOString().slice(0, 10);
}
function billsCard() {
  const { esc } = C;
  const list = bills();
  const tot = list.reduce((s, b) => s + (b.amount || 0), 0);
  const soon = list.filter((b) => b.due && daysTo(b.due) <= 7);
  return `<div class="card bills">
    <div class="kv" style="align-items:baseline"><span class="eyebrow">Da pagare</span>${list.length ? `<b>${euro(tot)}</b>` : ''}</div>
    ${list.length ? `${soon.length ? `<p class="hint">${soon.length === 1 ? '1 cosa da pagare' : `${soon.length} cose da pagare`} entro una settimana.</p>` : ''}
      ${list.map((b) => { const l = dueLabel(b.due); return `<div class="bill">
        <button class="bill-main" data-a="b-edit" data-id="${b.id}"><b>${esc(b.name)}${b.repeat === 'monthly' ? ' <span class="b-rep">ogni mese</span>' : ''}</b><small class="${l.cls}">${esc(l.t)}</small></button>
        <span class="b-amt">${euro(b.amount)}</span>
        <button class="b-pay" data-a="b-pay" data-id="${b.id}">Pagato</button></div>`; }).join('')}`
      : '<p class="hint">Segna qui le cose da pagare, come la rata della macchina o un abbonamento. Quando le paghi tocca “Pagato” e i soldi si scalano da soli.</p>'}
    <button class="link-btn" data-a="b-new">+ Aggiungi cosa da pagare</button>
  </div>`;
}

// ---------------------------------------------------------------- report del mese
function report(st, m, isCur) {
  const name = C.monthName(m);
  const t = monthTotals(m);
  const left = st.income - st.spent;
  const diff = t.end - t.start;
  const pct = st.income ? Math.round((Math.max(left, 0) / st.income) * 100) : 0;
  const leftLine = !st.income
    ? `<p class="hint">Non hai segnato entrate a ${name}. Segna lo stipendio con “+ Entrata” per vedere quanto ti rimane.</p>`
    : left >= 0
      ? `<div class="rep-big pos"><small>Ti sono rimasti</small><b>${euro(left)}</b><span>${pct}% di quello che è entrato</span></div>`
      : `<div class="rep-big neg"><small>Hai speso più di quanto è entrato</small><b>${euro(-left)} in più</b><span>Hai usato soldi che avevi da prima</span></div>`;
  return `<div class="card report">
    <p class="eyebrow">📊 Report di ${name}</p>
    <div class="rep-grid">
      <div><small>${st.salary && st.salary === st.income ? 'Stipendio' : 'Entrate'}</small><b class="pos">${euro(st.income)}</b>${st.salary && st.salary !== st.income ? `<span>di cui stipendio ${euro(st.salary)}</span>` : ''}</div>
      <div><small>Spese</small><b>${euro(st.spent)}</b>${st.wastedSum ? `<span>di cui buttati ${euro(st.wastedSum)}</span>` : ''}</div>
    </div>
    ${leftLine}
    <div class="kv"><span>Soldi a inizio ${name}</span><b>${hidden() ? '••••' : euro(t.start)}</b></div>
    <div class="kv"><span>${isCur ? 'Soldi adesso' : `Soldi a fine ${name}`}</span><b>${hidden() ? '••••' : euro(t.end)}</b></div>
    <div class="kv" style="border-top:1px solid var(--line);padding-top:10px"><span>${diff >= 0 ? 'Hai in più rispetto a inizio mese' : 'Hai in meno rispetto a inizio mese'}</span><b class="${diff < 0 ? 'neg' : 'pos'}">${fmt(diff, true)}</b></div>
  </div>`;
}

// ---------------------------------------------------------------- pagina
export function viewMoney() {
  const { esc, ui } = C;
  const m = ui.mmonth;
  const st = monthStats(m);
  const accs = accounts();
  const tot = totalMoney();
  const accName = (id) => (C.S.accounts.find((a) => a.id === id) || {}).name || '—';
  const days = [...new Set(st.list.map((x) => x.date))].sort().reverse();
  const isCur = m === C.thisMonth();
  return `
  <header class="head">
    <div><p class="eyebrow">I tuoi soldi</p><h1>Soldi</h1></div>
  </header>
  ${needsSetup() ? `<form class="card amber setup" data-f="msetup">
    <h2 style="margin:0">Per iniziare: quanti soldi hai adesso?</h2>
    <p class="hint">Scrivi quello che hai oggi. Poi segni solo le spese e le entrate, e Wild tiene il conto da solo.</p>
    ${accs.map((a) => `<div><label class="lbl" for="su-${a.id}">${KINDS[a.kind] || '💳'} ${esc(a.name)}</label><input class="field m-amount" id="su-${a.id}" name="${a.id}" inputmode="decimal" autocomplete="off" placeholder="0,00 €"></div>`).join('')}
    <p class="err" id="m-err"></p>
    <button class="btn" type="submit">Salva</button>
  </form>` : `<div class="card amber">
    <div class="kv" style="align-items:baseline"><span class="eyebrow" style="color:var(--amber)">Totale che hai</span>
      <span class="tot-wrap"><span class="big" style="font-size:34px">${hidden() ? '•••••' : euro(tot)}</span>
      <button class="eye" data-a="m-eye" aria-label="${hidden() ? 'Mostra i soldi' : 'Nascondi i soldi'}" aria-pressed="${hidden()}">${hidden() ? EYE_OFF : EYE}</button></span></div>
    ${accs.map((a) => `<button class="kv acc-row" data-a="m-acc" data-id="${a.id}"><span>${KINDS[a.kind] || '💳'} ${esc(a.name)}</span><b class="${!hidden() && balance(a) < 0 ? 'neg' : ''}">${hidden() ? '••••' : euro(balance(a))}</b></button>`).join('')}
    <button class="link-btn" data-a="m-acc-new">+ Aggiungi un conto o una carta</button>
  </div>`}
  <div class="m-actions">
    <button class="btn m-out" data-a="m-new" data-v="out">− Spesa</button>
    <button class="btn m-in" data-a="m-new" data-v="in">+ Entrata</button>
    <button class="btn ghost" data-a="m-new" data-v="move" aria-label="Sposta soldi tra conti">⇄</button>
  </div>
  ${billsCard()}
  <header class="head" style="margin-top:6px">
    <div><p class="eyebrow">${isCur ? 'Questo mese' : 'Mese'}</p><h2 class="m-month">${C.cap(C.monthName(m))}</h2></div>
    <div class="monthnav">
      <button class="icon-btn" data-a="m-month" data-v="-1" aria-label="Mese precedente">${C.ICON.left}</button>
      <button class="icon-btn" data-a="m-month" data-v="1" aria-label="Mese successivo">${C.ICON.right}</button>
    </div>
  </header>
  ${report(st, m, isCur)}
  ${st.spent ? `<div class="card">
    ${donut(st, ui.mseg)}
    <p class="hint" style="text-align:center;margin-top:-4px">Tocca una parte del grafico o una voce per vederla da sola.</p>
    <div class="legend">${st.byCat.map(({ cat, sum }) => `<button class="leg ${ui.mseg === cat[0] ? 'on' : ''}" data-a="m-seg" data-v="${cat[0]}">
      <i style="background:${cat[3]}"></i><span>${cat[1]} ${esc(cat[2])}</span><b>${euro(sum)}</b><small>${Math.round((sum / st.spent) * 100)}%</small></button>`).join('')}</div>
  </div>` : `<div class="card"><p class="hint" style="text-align:center">Nessuna spesa in ${C.monthName(m)}. Tocca “− Spesa” per segnare la prima.</p></div>`}
  <div class="card coral">
    <div class="kv" style="align-items:baseline"><span class="eyebrow neg">🗑️ Soldi buttati</span><span class="big" style="font-size:26px;color:var(--text)">${euro(st.wastedSum)}</span></div>
    <p class="hint">${st.wasted.length ? `${st.wasted.length} ${st.wasted.length === 1 ? 'spesa che potevi evitare' : 'spese che potevi evitare'}${st.spent ? ` · ${Math.round((st.wastedSum / st.spent) * 100)}% di tutto quello che hai speso` : ''}.` : 'Quando segni una spesa inutile, attiva “Soldi buttati”: qui vedi quanto ti costano.'}</p>
    ${st.wasted.length ? `<ul class="list">${st.wasted.sort((a, b) => b.amount - a.amount).slice(0, 5).map((x) => `<li>${esc(x.note || outCat(x.cat)[2])} · <b>${euro(x.amount)}</b></li>`).join('')}</ul>` : ''}
  </div>
  <section class="section">
    <div class="section-head"><h2>MOVIMENTI</h2><small>${st.list.length || ''}</small></div>
    ${days.length ? days.map((d) => `<div class="m-day"><p class="m-date">${esc(C.dateLabel(d))}</p>
      ${st.list.filter((x) => x.date === d).sort((a, b) => (b.createdMs || 0) - (a.createdMs || 0)).map((x) => {
        const c = x.type === 'out' ? outCat(x.cat) : x.type === 'in' ? inCat(x.cat) : ['move', '⇄', 'Spostamento'];
        const sub = x.type === 'move' ? `${esc(accName(x.acc))} → ${esc(accName(x.to))}` : `${esc(c[2])} · ${esc(accName(x.acc))}`;
        return `<button class="item m-row" data-a="m-edit" data-id="${x.id}">
          <span class="m-ic">${c[1]}</span>
          <span class="m-tx"><b>${esc(x.note || c[2])}${x.wasted ? ' <span class="m-waste">buttati</span>' : ''}</b><small>${sub}</small></span>
          <b class="m-amt ${x.type === 'in' ? 'pos' : ''}">${x.type === 'move' ? euro(x.amount) : fmt(x.type === 'in' ? x.amount : -x.amount, true)}</b></button>`;
      }).join('')}</div>`).join('') : '<p class="empty">Nessun movimento in questo mese.</p>'}
  </section>`;
}

// ---------------------------------------------------------------- fogli (aggiungi / modifica)
export function moneySheet(s) {
  const { esc } = C;
  if (s.type === 'mmove') {
    const accs = accounts();
    const t = s.mtype;
    const cats = t === 'out' ? OUT : IN;
    return `<form class="panel" data-f="mmove">
      <h2>${s.id ? 'Modifica' : t === 'out' ? 'Nuova spesa' : t === 'in' ? 'Nuova entrata' : 'Sposta soldi'}</h2>
      ${s.id ? '' : `<div class="seg seg3" role="group" aria-label="Tipo">
        <button type="button" data-a="m-type" data-v="out" class="${t === 'out' ? 'on' : ''}">Spesa</button>
        <button type="button" data-a="m-type" data-v="in" class="${t === 'in' ? 'on' : ''}">Entrata</button>
        <button type="button" data-a="m-type" data-v="move" class="${t === 'move' ? 'on' : ''}">Sposta</button></div>`}
      <div><label class="lbl" for="m-amount">Quanto</label><input class="field m-amount" id="m-amount" name="amount" value="${esc(s.amount)}" inputmode="decimal" autocomplete="off" placeholder="0,00 €" required></div>
      ${t === 'move' ? `
        <div><span class="lbl">Da</span><div class="chips">${accs.map((a) => `<button type="button" data-a="m-pick" data-v="acc:${a.id}" class="chip ${s.acc === a.id ? 'on' : ''}">${KINDS[a.kind] || '💳'} ${esc(a.name)}</button>`).join('')}</div></div>
        <div><span class="lbl">A</span><div class="chips">${accs.map((a) => `<button type="button" data-a="m-pick" data-v="to:${a.id}" class="chip ${s.to === a.id ? 'on' : ''}">${KINDS[a.kind] || '💳'} ${esc(a.name)}</button>`).join('')}</div>
        <p class="hint" style="margin-top:6px">Es. quando prelevi al bancomat: dal conto ai contanti.</p></div>`
      : `<div><span class="lbl">${t === 'out' ? 'Per cosa' : 'Da dove'}</span><div class="chips">${cats.map((c) => `<button type="button" data-a="m-pick" data-v="cat:${c[0]}" class="chip ${s.cat === c[0] ? 'on' : ''}">${c[1]} ${esc(c[2])}</button>`).join('')}</div></div>
        <div><span class="lbl">${t === 'out' ? 'Pagato con' : 'Finiti in'}</span><div class="chips">${accs.map((a) => `<button type="button" data-a="m-pick" data-v="acc:${a.id}" class="chip ${s.acc === a.id ? 'on' : ''}">${KINDS[a.kind] || '💳'} ${esc(a.name)}</button>`).join('')}</div></div>`}
      <div class="row">
        <div class="grow"><label class="lbl" for="m-note">Nota (facoltativa)</label><input class="field" id="m-note" name="note" value="${esc(s.note)}" maxlength="80" autocomplete="off" placeholder="${t === 'out' ? 'Es. Netflix, pieno Esso…' : 'Es. stipendio dicembre'}"></div>
        <div style="width:140px"><label class="lbl" for="m-date">Giorno</label><input class="field" id="m-date" name="date" type="date" value="${esc(s.date)}"></div>
      </div>
      ${t === 'out' ? `<button type="button" class="waste-toggle ${s.wasted ? 'on' : ''}" data-a="m-waste" aria-pressed="${!!s.wasted}">
        <span class="check square ${s.wasted ? 'on' : ''}"><span>${C.ICON.check}</span></span>
        <span><b>🗑️ Soldi buttati</b><small>Una spesa inutile, che potevi evitare</small></span></button>` : ''}
      <p class="err" id="m-err"></p>
      <button class="btn" type="submit">Salva</button>
      ${s.id ? '<button class="btn danger" type="button" data-a="m-del">Elimina</button>' : ''}
      <button class="btn ghost" type="button" data-a="close">Annulla</button>
    </form>`;
  }
  if (s.type === 'mbill') {
    const accs = accounts();
    return `<form class="panel" data-f="mbill">
      <h2>${s.id ? 'Da pagare' : 'Nuova cosa da pagare'}</h2>
      <div><label class="lbl" for="b-name">Cosa</label><input class="field" id="b-name" name="name" value="${esc(s.name)}" required maxlength="60" autocomplete="off" placeholder="Es. Rata macchina, Palestra"></div>
      <div class="row">
        <div class="grow"><label class="lbl" for="m-amount">Quanto</label><input class="field m-amount" id="m-amount" name="amount" value="${esc(s.amount)}" inputmode="decimal" autocomplete="off" placeholder="0,00 €" required></div>
        <div style="width:150px"><label class="lbl" for="b-due">Entro il</label><input class="field" id="b-due" name="due" type="date" value="${esc(s.due)}"></div>
      </div>
      <button type="button" class="waste-toggle ${s.repeat === 'monthly' ? 'on' : ''}" data-a="b-repeat" aria-pressed="${s.repeat === 'monthly'}">
        <span class="check square ${s.repeat === 'monthly' ? 'on' : ''}"><span>${C.ICON.check}</span></span>
        <span><b>Si ripete ogni mese</b><small>Quando la paghi, torna da sola per il mese dopo</small></span></button>
      <div><span class="lbl">Che spesa è</span><div class="chips">${OUT.map((c) => `<button type="button" data-a="b-pick" data-v="cat:${c[0]}" class="chip ${s.cat === c[0] ? 'on' : ''}">${c[1]} ${esc(c[2])}</button>`).join('')}</div></div>
      <div><span class="lbl">La pago con</span><div class="chips">${accs.map((a) => `<button type="button" data-a="b-pick" data-v="acc:${a.id}" class="chip ${s.acc === a.id ? 'on' : ''}">${KINDS[a.kind] || '💳'} ${esc(a.name)}</button>`).join('')}</div></div>
      <p class="err" id="m-err"></p>
      <button class="btn" type="submit">Salva</button>
      ${s.id ? '<button class="btn danger" type="button" data-a="b-del">Elimina</button>' : ''}
      <button class="btn ghost" type="button" data-a="close">Annulla</button>
    </form>`;
  }
  if (s.type === 'macc') {
    const used = s.id && C.S.moves.some((x) => x.acc === s.id || x.to === s.id);
    return `<form class="panel" data-f="macc">
      <h2>${s.id ? 'Conto' : 'Nuovo conto'}</h2>
      <div><label class="lbl" for="ma-name">Nome</label><input class="field" id="ma-name" name="name" value="${esc(s.name)}" required maxlength="40" autocomplete="off" placeholder="Es. Carta prepagata, Salvadanaio"></div>
      <div><span class="lbl">Tipo</span><div class="seg seg3">
        <button type="button" data-a="m-kind" data-v="cash" class="${s.kind === 'cash' ? 'on' : ''}">💶 Contanti</button>
        <button type="button" data-a="m-kind" data-v="bank" class="${s.kind === 'bank' ? 'on' : ''}">🏦 Banca</button>
        <button type="button" data-a="m-kind" data-v="other" class="${s.kind === 'other' ? 'on' : ''}">💳 Altro</button></div></div>
      <div><label class="lbl" for="ma-now">Quanto c’è adesso</label><input class="field m-amount" id="ma-now" name="now" value="${esc(s.now)}" inputmode="decimal" autocomplete="off" placeholder="${s.id && hidden() ? 'Nascosto · lascia vuoto per non cambiarlo' : '0,00 €'}">
        <p class="hint" style="margin-top:6px">Scrivi i soldi che hai davvero ora: Wild da qui in poi li tiene aggiornati con le spese e le entrate.</p></div>
      <p class="err" id="m-err"></p>
      <button class="btn" type="submit">Salva</button>
      ${s.id ? `<button class="btn danger" type="button" data-a="m-acc-del">${used ? 'Elimina conto e i suoi movimenti' : 'Elimina conto'}</button>` : ''}
      <button class="btn ghost" type="button" data-a="close">Annulla</button>
    </form>`;
  }
  return null;
}

function keepForm() {
  const f = document.querySelector('form[data-f="mmove"], form[data-f="macc"], form[data-f="mbill"]');
  if (!f) return;
  const s = C.ui.sheet;
  if (f.amount) s.amount = f.amount.value;
  if (f.note) s.note = f.note.value;
  if (f.date) s.date = f.date.value;
  if (f.name) s.name = f.name.value;
  if (f.now) s.now = f.now.value;
  if (f.due) s.due = f.due.value;
}

export async function moneyAction(a, v, el) {
  const { ui, S } = C;
  switch (a) {
    case 'm-month': { const [y, mo] = ui.mmonth.split('-').map(Number); const d = new Date(Date.UTC(y, mo - 1 + (Number(v) > 0 ? 1 : -1), 1)); ui.mmonth = d.toISOString().slice(0, 7); ui.mseg = null; C.render(); return true; }
    case 'm-eye': localStorage.setItem('wild-hide-money', hidden() ? '0' : '1'); C.render(); return true;
    case 'm-seg': ui.mseg = ui.mseg === v ? null : v; C.render(); return true;
    case 'm-new': {
      const accs = accounts();
      const cash = accs.find((x) => x.kind === 'cash') || accs[0];
      const bank = accs.find((x) => x.kind === 'bank') || accs[1] || accs[0];
      C.openSheet({ type: 'mmove', id: null, mtype: v, amount: '', cat: v === 'in' ? 'stipendio' : 'altro', acc: v === 'move' ? bank && bank.id : (v === 'in' ? bank : cash) && (v === 'in' ? bank : cash).id, to: cash && cash.id, note: '', date: C.today(), wasted: false });
      setTimeout(() => { const i = document.getElementById('m-amount'); if (i) i.focus(); }, 80);
      return true;
    }
    case 'm-type': { keepForm(); const s = ui.sheet; s.mtype = v; s.cat = v === 'in' ? 'stipendio' : 'altro'; C.renderSheet(); return true; }
    case 'm-pick': { keepForm(); const [k, val] = v.split(':'); ui.sheet[k] = val; C.renderSheet(); return true; }
    case 'm-waste': keepForm(); ui.sheet.wasted = !ui.sheet.wasted; C.renderSheet(); return true;
    case 'm-kind': keepForm(); ui.sheet.kind = v; C.renderSheet(); return true;
    case 'm-edit': {
      const x = S.moves.find((m) => m.id === el.dataset.id); if (!x) return true;
      C.openSheet({ type: 'mmove', id: x.id, mtype: x.type, amount: toInput(x.amount), cat: x.cat, acc: x.acc, to: x.to, note: x.note || '', date: x.date, wasted: !!x.wasted });
      return true;
    }
    case 'm-del': {
      if (!confirm('Eliminare questo movimento?')) return true;
      const id = ui.sheet.id; C.closeSheet();
      await deleteDoc(C.ref('moves', id)); C.toast('Eliminato');
      return true;
    }
    case 'm-acc': { const acc = S.accounts.find((x) => x.id === el.dataset.id); if (acc) C.openSheet({ type: 'macc', id: acc.id, name: acc.name, kind: acc.kind || 'other', now: hidden() ? '' : toInput(balance(acc)) }); return true; }
    case 'm-acc-new': C.openSheet({ type: 'macc', id: null, name: '', kind: 'other', now: '' }); return true;
    case 'm-acc-del': {
      const id = ui.sheet.id; const acc = S.accounts.find((x) => x.id === id); if (!acc) return true;
      const moves = S.moves.filter((x) => x.acc === id || x.to === id);
      if (!confirm(moves.length ? `Eliminare “${acc.name}” e i suoi ${moves.length} movimenti?` : `Eliminare “${acc.name}”?`)) return true;
      C.closeSheet();
      const b = writeBatch(C.db);
      moves.forEach((x) => b.delete(C.ref('moves', x.id)));
      b.delete(C.ref('accounts', id));
      await b.commit();
      return true;
    }
    case 'b-new': {
      const accs = accounts();
      const bank = accs.find((x) => x.kind === 'bank') || accs[0];
      C.openSheet({ type: 'mbill', id: null, name: '', amount: '', due: '', repeat: 'none', cat: 'altro', acc: bank && bank.id });
      setTimeout(() => { const i = document.getElementById('b-name'); if (i) i.focus(); }, 80);
      return true;
    }
    case 'b-edit': { const b = S.bills.find((x) => x.id === el.dataset.id); if (b) C.openSheet({ type: 'mbill', id: b.id, name: b.name, amount: toInput(b.amount), due: b.due || '', repeat: b.repeat || 'none', cat: b.cat || 'altro', acc: b.acc }); return true; }
    case 'b-repeat': keepForm(); ui.sheet.repeat = ui.sheet.repeat === 'monthly' ? 'none' : 'monthly'; C.renderSheet(); return true;
    case 'b-pick': { keepForm(); const [k, val] = v.split(':'); ui.sheet[k] = val; C.renderSheet(); return true; }
    case 'b-del': { if (!confirm('Eliminare questa cosa da pagare?')) return true; const id = ui.sheet.id; C.closeSheet(); await deleteDoc(C.ref('bills', id)); return true; }
    case 'b-pay': {
      const b = S.bills.find((x) => x.id === el.dataset.id); if (!b) return true;
      const acc = S.accounts.find((x) => x.id === b.acc) || accounts()[0];
      if (!acc) return true;
      if (!confirm(`Hai pagato “${b.name}”?\n${euro(b.amount)} verranno scalati da ${acc.name}.`)) return true;
      const batch = writeBatch(C.db);
      batch.set(doc(C.col('moves')), { type: 'out', amount: b.amount, acc: acc.id, to: '', cat: b.cat || 'altro', note: b.name, date: C.today(), wasted: false, billId: b.id, createdMs: Date.now(), updatedMs: Date.now(), createdAt: serverTimestamp() });
      if (b.repeat === 'monthly') batch.update(C.ref('bills', b.id), { due: addMonth(b.due || C.today()) });
      else batch.delete(C.ref('bills', b.id));
      await batch.commit();
      C.toast(b.repeat === 'monthly' ? `Pagato ✓ · torna il ${Number(addMonth(b.due || C.today()).slice(8, 10))} ${C.monthName(addMonth(b.due || C.today()).slice(0, 7))}` : `Pagato ✓ · scalati ${euro(b.amount)}`);
      return true;
    }
    default: return false;
  }
}

export async function moneySubmit(kind, f) {
  const { ui, S } = C;
  const err = (t) => { const e = document.getElementById('m-err'); if (e) e.textContent = t; };
  if (kind === 'mmove') {
    keepForm();
    const s = ui.sheet;
    const amount = parseAmount(s.amount);
    if (!(amount > 0)) { err('Scrivi quanto, per esempio 12,50'); return true; }
    if (!s.acc) { err('Scegli il conto'); return true; }
    if (s.mtype === 'move' && (!s.to || s.to === s.acc)) { err('Scegli due conti diversi'); return true; }
    const data = { type: s.mtype, amount, acc: s.acc, date: s.date || C.today(), note: (s.note || '').trim(),
      ...(s.mtype === 'move' ? { to: s.to, cat: '' } : { cat: s.cat, to: '' }), wasted: s.mtype === 'out' && !!s.wasted, updatedMs: Date.now() };
    C.closeSheet();
    if (s.id) await updateDoc(C.ref('moves', s.id), data);
    else {
      const r = doc(C.col('moves'));
      await setDoc(r, { ...data, createdMs: Date.now(), createdAt: serverTimestamp() });
      C.toast(s.mtype === 'out' ? `Spesa di ${euro(amount)} segnata` : s.mtype === 'in' ? `Entrata di ${euro(amount)} segnata` : 'Soldi spostati');
    }
    if (data.date.slice(0, 7) !== ui.mmonth) { ui.mmonth = data.date.slice(0, 7); C.render(); }
    return true;
  }
  if (kind === 'mbill') {
    keepForm();
    const s = ui.sheet;
    const name = (s.name || '').trim();
    const amount = parseAmount(s.amount);
    if (!name) { err('Scrivi cosa devi pagare'); return true; }
    if (!(amount > 0)) { err('Scrivi quanto, per esempio 250'); return true; }
    if (s.repeat === 'monthly' && !s.due) { err('Per ripeterla ogni mese scegli la data'); return true; }
    const data = { name, amount, due: s.due || '', repeat: s.repeat, cat: s.cat || 'altro', acc: s.acc || '' };
    C.closeSheet();
    if (s.id) await updateDoc(C.ref('bills', s.id), data);
    else await setDoc(doc(C.col('bills')), { ...data, createdMs: Date.now() });
    return true;
  }
  if (kind === 'msetup') {
    const b = writeBatch(C.db);
    for (const a of S.accounts) {
      const v = f.elements[a.id] ? f.elements[a.id].value.trim() : '';
      const n = v === '' ? 0 : parseAmount(v);
      if (Number.isNaN(n)) { err('Scrivi una cifra, per esempio 250'); return true; }
      b.update(C.ref('accounts', a.id), { start: n });
    }
    b.set(C.ref('meta', 'state'), { moneySet: true }, { merge: true });
    await b.commit();
    C.toast('Fatto! Ora segna spese ed entrate');
    return true;
  }
  if (kind === 'macc') {
    keepForm();
    const s = ui.sheet;
    const name = (s.name || '').trim();
    if (!name) { err('Scrivi un nome'); return true; }
    const now = s.now === '' ? 0 : parseAmount(s.now);
    if (Number.isNaN(now)) { err('Scrivi una cifra, per esempio 250'); return true; }
    C.closeSheet();
    if (s.id) {
      const acc = S.accounts.find((x) => x.id === s.id);
      const start = s.now === '' ? (acc.start || 0) : (acc.start || 0) + (now - balance(acc));
      await updateDoc(C.ref('accounts', s.id), { name, kind: s.kind, start });
    } else {
      await setDoc(doc(C.col('accounts')), { name, kind: s.kind, start: now, order: S.accounts.length, createdMs: Date.now() });
    }
    return true;
  }
  return false;
}
