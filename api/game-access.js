// Game Mode's guest list: a visitor asks with an email (src/game-access.js), the team accepts or declines
// each request by hand (/approve, src/approve.js), and only then does the game open.
//   POST { email }          saves a request, answers { status: 'pending', pass }
//   POST { pass }           answers { status: 'pending' | 'approved' | 'rejected' }
//   GET                     the team's list (Authorization: Bearer GAME_ADMIN_KEY)
//   POST { id, decision }   the team's answer, changeable later (same header)
// A request belongs to the device that made it: `pass` is a random secret only that browser gets, and the
// list keeps its hash. So typing somebody else's accepted email opens nothing, it asks again.
// KV: one hash, `<KV_KEY>:game-access`: id (the pass's hash) -> { email, at, status, decidedAt }.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { env, kv, KEY_BASE, useKv } from './_store.js';

const KEY = `${KEY_BASE}:game-access`;
const PER_HOUR = 20; // requests per network address: a shared Wi-Fi still gets in
const MIN_KEY = 24; // a shorter GAME_ADMIN_KEY could be guessed, so it counts as not set
const local = { requests: new Map(), hits: new Map() }; // `npm run dev`
const sha = (s) => createHash('sha256').update(s).digest('hex');

export function cleanEmail(value) {
  if (typeof value !== 'string') return null;
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@<>"'`,;:\\()[\]]{1,64}@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(email) ? email : null;
}

// ---------- storage: Upstash answers an error without a result, which must never read as "fine" ----------
async function read(id) {
  if (!useKv()) return local.requests.get(id) || null;
  const raw = await kv('HGET', KEY, id);
  if (raw === undefined) throw new Error('storage');
  return raw ? JSON.parse(raw) : null;
}
async function write(id, request) {
  if (!useKv()) { local.requests.set(id, request); return; }
  if (typeof await kv('HSET', KEY, id, JSON.stringify(request)) !== 'number') throw new Error('storage');
}
async function list() {
  if (!useKv()) return [...local.requests].map(([id, r]) => ({ id, ...r }));
  const flat = await kv('HGETALL', KEY);
  if (!Array.isArray(flat)) throw new Error('storage');
  const out = [];
  for (let i = 0; i < flat.length; i += 2) out.push({ id: flat[i], ...JSON.parse(flat[i + 1]) });
  return out;
}

async function allowed(req) {
  const ip = String(req.headers?.['x-real-ip'] || req.headers?.['x-forwarded-for'] || 'local').split(',')[0].trim();
  const key = `${KEY}:hits:${Math.floor(Date.now() / 3600e3)}:${sha(ip).slice(0, 24)}`;
  if (!useKv()) {
    const n = (local.hits.get(key) || 0) + 1;
    local.hits.set(key, n);
    return n <= PER_HOUR;
  }
  const n = await kv('INCR', key);
  if (typeof n !== 'number') throw new Error('storage');
  if (n === 1) await kv('EXPIRE', key, '3600');
  return n <= PER_HOUR;
}

async function team(req, res) {
  const key = env.GAME_ADMIN_KEY || '';
  if (key.length < MIN_KEY) return res.status(503).json({ error: `GAME_ADMIN_KEY is not set (at least ${MIN_KEY} characters).` });
  const given = String(req.headers.authorization || '').replace(/^Bearer /, '');
  if (!timingSafeEqual(Buffer.from(sha(given)), Buffer.from(sha(key)))) return res.status(401).json({ error: 'Wrong key.' });
  if (req.method === 'GET') return res.status(200).json({ requests: (await list()).sort((a, b) => (a.at < b.at ? 1 : -1)) });
  const { id, decision } = req.body || {};
  if (typeof id !== 'string' || !['approved', 'rejected'].includes(decision)) return res.status(400).json({ error: 'Send an id and a decision.' });
  const request = await read(id);
  if (!request) return res.status(404).json({ error: 'No such request.' });
  const next = { ...request, status: decision, decidedAt: new Date().toISOString() };
  await write(id, next);
  return res.status(200).json({ request: { id, ...next } });
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST' && req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  if (!useKv() && env.VERCEL) return res.status(503).json({ error: 'Requests are closed for a moment. Try again soon.' }); // a server's memory is not a place to keep them
  try {
    if (req.headers?.authorization || req.method === 'GET') return await team(req, res);
    const { pass } = req.body || {};
    if (pass !== undefined) {
      const request = typeof pass === 'string' && pass.length <= 100 ? await read(sha(pass)) : null;
      return request ? res.status(200).json({ status: request.status }) : res.status(404).json({ error: 'No such request.' });
    }
    const email = cleanEmail(req.body?.email);
    if (!email) return res.status(400).json({ error: 'Enter a valid email address.' });
    if (!(await allowed(req))) return res.status(429).json({ error: 'Too many tries from this network. Try again in an hour.' });
    const secret = randomBytes(32).toString('base64url');
    await write(sha(secret), { email, at: new Date().toISOString(), status: 'pending' });
    return res.status(200).json({ status: 'pending', pass: secret });
  } catch { return res.status(503).json({ error: 'Something went wrong on our side. Try again in a minute.' }); }
}
