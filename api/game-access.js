// Game Mode's guest list: a visitor signs in with X (src/game-access.js), the team accepts or declines each
// person by hand (/approve, src/approve.js), and only then does the game open.
//   POST { token }          a Privy access token from the X sign-in: answers { status, pass, handle }
//   POST { pass }           answers { status: 'pending' | 'approved' | 'rejected' }
//   POST { token, claim }   the same sign-in from the sign-in window (/signin) of a BaseCity that runs inside another
//                           site's window (Quadra's): the request is also kept under the claim for CLAIM_S seconds
//   POST { claim }          that BaseCity asking for its pass: { status, pass, handle } once, else 404 while it waits
// A framed page cannot sign in with X itself (x.com refuses every frame, and the frame's storage is not the site's),
// so its sign-in window does it, and the frame collects a pass of its own with the claim it made. A claim is a random
// secret only the frame and its own window know; it is kept hashed, and spent the first time it is collected.
//   GET                     the team's list (Authorization: Bearer GAME_ADMIN_KEY)
//   POST { id, decision }   the team's answer, changeable later (same header)
// Who they are never comes from the browser: the server asks Privy whose token it is. One X account is one
// request, so an accepted player gets in from any device by signing in again. `pass` is a random secret that lets
// this browser ask again without signing in; the list keeps its hash.
// KV: one hash, `<KV_KEY>:game-access`:
//   x:<X account id>   -> { x: { id, handle, name, avatar }, wallet, at, seenAt, status, decidedAt }
//                         wallet: the Base wallet Privy made for this X account at sign-in. Game Mode progress is
//                         kept under it (api/rpg-state.js); X only says who the player is.
//   <the pass's hash>  -> { ref: 'x:<X account id>' }, or a request from when the door asked for an email
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { env, kv, KEY_BASE, useKv } from './_store.js';

const KEY = `${KEY_BASE}:game-access`;
const PER_HOUR = 20; // requests per network address: a shared Wi-Fi still gets in
const MIN_KEY = 24;
const CLAIM_S = 600; // a claim waits ten minutes for its sign-in
const CLAIM = /^[0-9a-f]{64}$/; // a shorter GAME_ADMIN_KEY could be guessed, so it counts as not set
const local = { requests: new Map(), hits: new Map() }; // `npm run dev`
const sha = (s) => createHash('sha256').update(s).digest('hex');

// The Privy app: public, it ships in the page's own script.
const APP_ID = () => (env.VITE_PRIVY_APP_ID || '').trim().replace(/^["']|["']$/g, '') || 'cmws5oar502mx0hl8aheb4yb3';
const CLIENT_ID = () => (env.VITE_PRIVY_CLIENT_ID || '').trim().replace(/^["']|["']$/g, '');

// Whose sign-in is this? null: nobody's (expired or made up). Throws when Privy can't be asked.
async function whoIs(token) {
  if (typeof token !== 'string' || token.length > 4000 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return null;
  const res = await fetch('https://auth.privy.io/api/v1/users/me', {
    headers: { authorization: `Bearer ${token}`, 'privy-app-id': APP_ID(), ...(CLIENT_ID() && { 'privy-client-id': CLIENT_ID() }), origin: 'https://www.basecity.space' },
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 400 || res.status === 401) return null;
  if (!res.ok) { console.error(`game-access: Privy answered ${res.status}`); throw new Error('privy'); }
  const { user } = await res.json();
  // Privy checked the signature; make sure it is a sign-in to this app and not to another one
  let claims; try { claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()); } catch { return null; }
  if (claims.aud !== APP_ID() || !user?.id || claims.sub !== user.id) return null;
  return user;
}
const text = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, n);
export function xProfile(user) {
  const accounts = Array.isArray(user?.linked_accounts) ? user.linked_accounts : [];
  const x = accounts.find((a) => a?.type === 'twitter_oauth');
  if (!x || !/^\d{1,24}$/.test(String(x.subject))) return null;
  const avatar = String(x.profile_picture_url || '');
  // the wallet Privy made for this account comes first; one the player linked themself only when there is no other
  const wallets = accounts.filter((a) => a?.type === 'wallet' && /^0x[0-9a-fA-F]{40}$/.test(a.address) && (a.chain_type || 'ethereum') === 'ethereum');
  const wallet = (wallets.find((a) => a.wallet_client_type === 'privy' || a.connector_type === 'embedded') || wallets[0])?.address || '';
  return {
    x: { id: String(x.subject), handle: /^\w{1,20}$/.test(x.username || '') ? x.username : '', name: text(x.name, 60), avatar: /^https:\/\/pbs\.twimg\.com\/[\w./-]{1,300}$/.test(avatar) ? avatar : '' },
    wallet,
  };
}

// what a visitor sees on their own pass
const who = (r) => (r.x ? { handle: r.x.handle, name: r.x.name, avatar: r.x.avatar, wallet: r.wallet || '' } : {});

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
async function forget(id) {
  if (!useKv()) { local.requests.delete(id); return; }
  if (typeof await kv('HDEL', KEY, id) !== 'number') throw new Error('storage');
}
// a new pass for an X account's request: only its hash is kept
async function newPass(id) {
  const secret = randomBytes(32).toString('base64url');
  await write(sha(secret), { ref: id });
  return secret;
}
async function list() {
  if (!useKv()) return [...local.requests].filter(([, r]) => !r.ref).map(([id, r]) => ({ id, ...r }));
  const flat = await kv('HGETALL', KEY);
  if (!Array.isArray(flat)) throw new Error('storage');
  const out = [];
  for (let i = 0; i < flat.length; i += 2) { const r = JSON.parse(flat[i + 1]); if (!r.ref) out.push({ id: flat[i], ...r }); }
  return out;
}

// Whose pass is this? An accepted player's X account ({ id: 'x:<id>', wallet, name }), or null. The season board uses it
// so a run counts for the X account the player signed in with, no wallet needed. Throws when storage can't answer.
export async function passPlayer(pass) {
  if (typeof pass !== 'string' || pass.length < 20 || pass.length > 100) return null;
  let request = await read(sha(pass));
  if (request?.ref) { const id = request.ref; request = await read(id); if (request) request = { ...request, id }; }
  if (!request?.id?.startsWith('x:') || request.status !== 'approved') return null;
  const wallet = /^0x[0-9a-fA-F]{40}$/.test(request.wallet || '') ? request.wallet.toLowerCase() : '';
  return { id: request.id, wallet, name: request.x?.handle ? `@${request.x.handle}` : text(request.x?.name, 20) || 'Builder' };
}
// The team's answer for each of these ids, in one read: 'approved', 'pending', 'rejected', or null for an id that is
// not on the list (a wallet, say). The season board uses it to drop a declined player at once.
export async function statusesOf(ids) {
  if (!ids.length) return [];
  let rows;
  if (!useKv()) rows = ids.map((id) => local.requests.get(id) || null);
  else {
    const raw = await kv('HMGET', KEY, ...ids);
    if (!Array.isArray(raw)) throw new Error('storage');
    rows = raw.map((r) => { try { return r ? JSON.parse(r) : null; } catch { return null; } });
  }
  return rows.map((r) => (r && !r.ref ? r.status || null : null));
}
// The same answer as passPlayer, remembered by this server for a short while: presence asks every second or two.
const seen = new Map();
export async function passPlayerCached(pass, ms = 60000) {
  const k = sha(String(pass || '')), hit = seen.get(k), now = Date.now();
  if (hit && now - hit.at < ms && now >= hit.at) return hit.v;
  const v = await passPlayer(pass);
  if (seen.size > 5000) seen.clear();
  seen.set(k, { at: now, v });
  return v;
}
// for tests: what the list would hold after an X sign-in
export async function _testAdd(id, request, pass) { await write(id, request); if (pass) await write(sha(pass), { ref: id }); }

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
  if (!request || request.ref) return res.status(404).json({ error: 'No such request.' });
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
      let request = typeof pass === 'string' && pass.length <= 100 ? await read(sha(pass)) : null;
      if (request?.ref) request = await read(request.ref);
      return request ? res.status(200).json({ status: request.status, ...who(request) }) : res.status(404).json({ error: 'No such request.' });
    }
    const { claim } = req.body || {};
    if (claim !== undefined && (typeof claim !== 'string' || !CLAIM.test(claim))) return res.status(400).json({ error: 'That sign-in window is not from this page. Try again.' });
    if (claim !== undefined && req.body.token === undefined) {
      const key = `claim:${sha(claim)}`, held = await read(key);
      if (!held || Date.parse(held.exp) < Date.now()) return res.status(404).json({ waiting: true });
      await forget(key); // spent: a claim gives one pass, once
      const request = await read(held.ref);
      if (!request) return res.status(404).json({ waiting: true });
      return res.status(200).json({ status: request.status, pass: await newPass(held.ref), ...who(request) });
    }
    if (typeof req.body?.token !== 'string') return res.status(400).json({ error: 'Sign in with X to ask for access.' });
    if (!(await allowed(req))) return res.status(429).json({ error: 'Too many tries from this network. Try again in an hour.' });
    const user = await whoIs(req.body.token);
    if (!user) return res.status(401).json({ error: 'Your X sign-in ran out. Sign in again.' });
    const profile = xProfile(user);
    if (!profile) return res.status(403).json({ error: 'Sign in with an X account to ask for access.' });
    const id = `x:${profile.x.id}`, now = new Date().toISOString(), known = await read(id);
    // the answer stays with the account: signing in again refreshes the profile and changes nothing else
    const request = { at: now, status: 'pending', ...known, ...profile, wallet: profile.wallet || known?.wallet || '', seenAt: now };
    await write(id, request);
    if (claim) await write(`claim:${sha(claim)}`, { ref: id, exp: new Date(Date.now() + CLAIM_S * 1000).toISOString() });
    return res.status(200).json({ status: request.status, pass: await newPass(id), ...who(request) });
  } catch { return res.status(503).json({ error: 'Something went wrong on our side. Try again in a minute.' }); }
}
