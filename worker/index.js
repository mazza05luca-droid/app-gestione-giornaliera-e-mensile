// Wild – server: serve l'app, riceve le iscrizioni alle notifiche e ogni minuto
// controlla se c'è qualcosa da mandare (08:00, attività con orario, 22:30).
import { sendPush } from './webpush.js';
import { romeParts, periodStart } from '../shared/time.js';
import { FILES, VERSION } from './static.js';

const decoded = {};
function serveStatic(url) {
  let path = url.pathname;
  if (path === '/' || !FILES[path]) path = FILES[path] ? path : (path.includes('.') ? path : '/index.html');
  const f = FILES[path];
  if (!f) return new Response('Non trovato', { status: 404 });
  if (!decoded[path]) decoded[path] = Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0));
  const noCache = path === '/sw.js' || path === '/index.html';
  return new Response(decoded[path], { headers: {
    'Content-Type': f.type,
    'Cache-Control': noCache ? 'no-cache' : 'public, max-age=0, must-revalidate',
    ETag: `"${VERSION}"`,
  } });
}

const MORNING = '08:00';
const EVENING = '22:30';

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });

// ---- Verifica del token di accesso Firebase -------------------------------
let jwksCache = { at: 0, keys: [] };
async function googleKeys() {
  if (Date.now() - jwksCache.at < 3600_000 && jwksCache.keys.length) return jwksCache.keys;
  const r = await fetch('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com');
  const { keys } = await r.json();
  jwksCache = { at: Date.now(), keys };
  return keys;
}

function b64urlJson(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0))));
}

async function verifyUser(request, env) {
  const auth = request.headers.get('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const header = b64urlJson(parts[0]);
  const payload = b64urlJson(parts[1]);
  // Solo per le prove in locale con l'emulatore Firebase (mai impostato online).
  if (env.DEV_INSECURE_AUTH === '1' && header.alg === 'none') return payload.sub || null;
  const now = Math.floor(Date.now() / 1000);
  const pid = env.FIREBASE_PROJECT_ID;
  if (payload.aud !== pid || payload.iss !== `https://securetoken.google.com/${pid}`) return null;
  if (!payload.sub || payload.exp < now || payload.iat > now + 300) return null;
  const jwk = (await googleKeys()).find((k) => k.kid === header.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const sig = Uint8Array.from(atob(parts[2].replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sig, new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  return ok ? payload.sub : null;
}

// ---- Archivio (Cloudflare KV) ---------------------------------------------
async function getUser(env, uid) {
  return (await env.WILD_KV.get(`user:${uid}`, 'json')) || { subs: [], tasks: [], period: null, diaryDate: null };
}
async function putUser(env, uid, data) {
  await env.WILD_KV.put(`user:${uid}`, JSON.stringify(data));
}
async function addToIndex(env, uid) {
  const index = (await env.WILD_KV.get('index', 'json')) || [];
  if (!index.includes(uid)) {
    index.push(uid);
    await env.WILD_KV.put('index', JSON.stringify(index));
  }
}

function vapid(env) {
  return { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY };
}

async function pushAll(env, uid, user, message, subject, log) {
  let changed = false;
  for (const sub of [...user.subs]) {
    try {
      const status = await sendPush(sub, message, vapid(env), subject);
      if (log) log.push({ t: new Date().toISOString(), tag: message.tag, status });
      if (status === 404 || status === 410) {
        user.subs = user.subs.filter((s) => s.endpoint !== sub.endpoint);
        changed = true;
      }
    } catch (e) {
      console.log('push error', e && e.message);
    }
  }
  if (changed) await putUser(env, uid, user);
}

// ---- Cosa mandare in un dato minuto --------------------------------------
export function messagesFor(user, when) {
  const now = romeParts(when);
  const samePeriod = user.period === periodStart(when);
  const today = user.tasks.filter((t) => t.day === now.day);
  const out = [];
  if (now.hhmm === MORNING) {
    const top = today.filter((t) => t.kind === 'top').map((t) => t.title);
    const rest = today.filter((t) => t.kind !== 'top').length;
    let body;
    if (!today.length) body = 'Nessuna attività per oggi. Apri Wild e scrivi le tue 3 importanti.';
    else body = (top.length ? `Le importanti: ${top.join(', ')}.` : 'Nessuna importante oggi.') + (rest ? ` Da fare: ${rest}.` : '');
    out.push({ title: 'Buongiorno! Ecco la tua giornata', body, url: '/', tag: 'morning' });
  }
  for (const t of today) {
    if (!t.time || t.time !== now.hhmm) continue;
    if (samePeriod && t.done) continue;
    out.push({ title: `Wild · ${t.time}`, body: t.question || t.title, url: `/?ask=${encodeURIComponent(t.id)}`, tag: `task-${t.id}` });
  }
  if (now.hhmm === EVENING && user.diaryDate !== now.date) {
    out.push({ title: 'Com’è andata oggi?', body: 'Scrivi il positivo e il negativo della giornata.', url: '/?tab=diario', tag: 'evening' });
  }
  return out;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // Foto delle bacheche: /img/<uid>/<id> (id casuale e lungo, non indovinabile)
    const im = url.pathname.match(/^\/img\/([A-Za-z0-9]{10,64})\/([a-f0-9]{32})$/);
    if (im && request.method === 'GET') {
      const { value, metadata } = await env.WILD_KV.getWithMetadata(`img:${im[1]}:${im[2]}`, 'arrayBuffer');
      if (!value) return new Response('Non trovata', { status: 404 });
      return new Response(value, { headers: { 'Content-Type': (metadata && metadata.type) || 'image/jpeg', 'Cache-Control': 'public, max-age=31536000, immutable' } });
    }
    if (!url.pathname.startsWith('/api/')) {
      if (request.headers.get('If-None-Match') === `"${VERSION}"`) return new Response(null, { status: 304 });
      return serveStatic(url);
    }
    if (request.method !== 'POST') return json({ error: 'method' }, 405);

    const uid = await verifyUser(request, env);
    if (!uid) return json({ error: 'auth' }, 401);

    if (url.pathname === '/api/img') {
      const type = request.headers.get('Content-Type') || '';
      if (!/^image\/(jpeg|png|webp)$/.test(type)) return json({ error: 'type' }, 400);
      const data = await request.arrayBuffer();
      if (!data.byteLength || data.byteLength > 8 * 1024 * 1024) return json({ error: 'size' }, 413);
      const id = crypto.randomUUID().replace(/-/g, '');
      await env.WILD_KV.put(`img:${uid}:${id}`, data, { metadata: { type } });
      return json({ id });
    }

    const body = await request.json().catch(() => ({}));
    if (url.pathname === '/api/img/delete') {
      const ids = (Array.isArray(body.ids) ? body.ids : []).filter((x) => /^[a-f0-9]{32}$/.test(x)).slice(0, 200);
      for (const id of ids) await env.WILD_KV.delete(`img:${uid}:${id}`);
      return json({ ok: true, deleted: ids.length });
    }
    const user = await getUser(env, uid);
    const subject = url.origin;

    if (url.pathname === '/api/subscribe') {
      const sub = body.subscription;
      if (!sub || !sub.endpoint || !sub.keys) return json({ error: 'bad' }, 400);
      user.subs = user.subs.filter((s) => s.endpoint !== sub.endpoint);
      user.subs.push({ endpoint: sub.endpoint, keys: sub.keys });
      await putUser(env, uid, user);
      await addToIndex(env, uid);
      return json({ ok: true });
    }
    if (url.pathname === '/api/sync') {
      user.tasks = Array.isArray(body.tasks) ? body.tasks.slice(0, 300) : [];
      user.period = body.period || null;
      user.diaryDate = body.diaryDate || null;
      await putUser(env, uid, user);
      await addToIndex(env, uid);
      return json({ ok: true });
    }
    if (url.pathname === '/api/test') {
      if (!user.subs.length) return json({ error: 'nosubs' }, 400);
      await pushAll(env, uid, user, { title: 'Wild', body: 'Le notifiche funzionano!', url: '/', tag: 'test' }, subject);
      return json({ ok: true });
    }
    return json({ error: 'not found' }, 404);
  },

  async scheduled(event, env, ctx) {
    const when = new Date(event.scheduledTime);
    const index = (await env.WILD_KV.get('index', 'json')) || [];
    const subject = env.APP_URL || 'https://example.com';
    for (const uid of index) {
      const user = await getUser(env, uid);
      if (!user.subs.length) continue;
      const msgs = messagesFor(user, when);
      if (!msgs.length) continue;
      // registro degli invii (ultimi 60), per capire cosa è partito e quando
      const log = [];
      for (const msg of msgs) await pushAll(env, uid, user, msg, subject, log);
      const old = (await env.WILD_KV.get(`sendlog:${uid}`, 'json')) || [];
      await env.WILD_KV.put(`sendlog:${uid}`, JSON.stringify([...old, ...log].slice(-60)));
    }
  },
};
