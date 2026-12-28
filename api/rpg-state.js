// BaseCity Game Mode RPG State Sync & Top Citizens Leaderboard API (Vercel serverless + local dev):
// - GET /api/rpg-state?address=0x...     -> Load wallet's saved RPG state & verified USDC shop receipts
// - GET /api/rpg-state?leaderboard=1     -> Top 20 Citizens ranked by XP, Level, Passport Stamps & Plot Score
// - POST /api/rpg-state                  -> Save/merge wallet RPG state (preserves all USDC receipts & unlocks)
// - GET /api/rpg-state?x=1  + x-game-pass -> Load the progress of the player behind an accepted game pass
// - POST /api/rpg-state     + x-game-pass, no address -> Save it. The pass is the sign-in, so no signature is asked.
//   Signing in with X makes the player a Base wallet (Privy), and the progress is kept under that wallet's address:
//   the same key a wallet save uses. X only says who the player is. A player whose wallet has not been made yet is
//   kept under their X account ('x:<id>') until it is, and that save moves to the wallet the first time it is seen.
//   The same player gets the same progress on basecity.space and inside another site's window (Quadra's), where this
//   site's storage is not shared. A pass save keeps only the receipts it already holds as checked.
import { getAddress, isAddress } from 'viem';
import { createHash, randomBytes } from 'node:crypto';
import { kv, useKv, KEY_BASE, client, env } from './_store.js';
import { passPlayer } from './game-access.js';
import { levelFromXp, rankTitleForLevel } from '../src/levels.js';
import { checkSigned } from './_sigauth.js';
import { rpgMessage } from '../src/signed.js';
import { USDC_PRICES, FREE_SKINS, TOKEN_SKINS } from '../src/shop-prices.js';
import { CONFIG } from '../src/config.js';

const BASE_USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const VAULT = String(CONFIG.flywheel?.contract || '0x273c3c49106Dd52Ac9b20D4FDDfcB8C6104dfA3B').toLowerCase();
const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const SESSION_TTL = 24 * 3600;
const SESS_PREFIX = `${KEY_BASE}:rpg-sess:v1:`;
const RCPT_PREFIX = `${KEY_BASE}:rpg-rcpt:v1:`; // tx hash -> the wallet that spent it, so one payment buys one thing for one wallet
const memSess = new Map();
const memRcpt = new Map();
const CITY_TOKEN = String(CONFIG.flywheel?.basecityToken || CONFIG.tokenAddress || '').toLowerCase();
// $BASECITY in USD, from the deepest pool. Throws when it can't be read: a payment is then checked on a later save.
async function tokenUsd() {
  const r = await fetch(`https://api.dexscreener.com/tokens/v1/base/${CITY_TOKEN}`, { signal: AbortSignal.timeout(6000) });
  if (!r.ok) throw new Error('price');
  let best = null;
  for (const p of await r.json()) if (p.chainId === 'base' && p.baseToken?.address?.toLowerCase() === CITY_TOKEN && Number(p.priceUsd) > 0 && (!best || (p.liquidity?.usd || 0) > best.liq)) best = { usd: Number(p.priceUsd), liq: p.liquidity?.usd || 0 };
  if (!best) throw new Error('price');
  return best.usd;
}
export const deps = { getReceipt: (hash) => client.getTransactionReceipt({ hash }), tokenUsd, gated: () => Boolean(env.VERCEL) || env.GAME_GATE === '1' };
// a payment is spent by the first wallet and item to claim it, in one step, so two saves can't both spend it
async function spend(tx, owner) {
  if (!useKv()) { if (!memRcpt.has(tx)) memRcpt.set(tx, owner); return memRcpt.get(tx) === owner; }
  if ((await kv('SET', `${RCPT_PREFIX}${tx}`, owner, 'NX')) === 'OK') return true;
  return (await kv('GET', `${RCPT_PREFIX}${tx}`)) === owner;
}

const hashToken = (t) => createHash('sha256').update(String(t)).digest('hex');

// one wallet signature opens a save session (24 hours); every save then proves it with the session token
export async function openSession(addr) {
  const token = randomBytes(32).toString('hex'), exp = Date.now() + SESSION_TTL * 1000;
  const row = JSON.stringify({ address: addr, exp });
  if (useKv()) await kv('SET', `${SESS_PREFIX}${hashToken(token)}`, row, 'EX', String(SESSION_TTL));
  else memSess.set(hashToken(token), { address: addr, exp });
  return { token, expiresAt: exp };
}
export async function sessionAddress(token) {
  if (!/^[a-f0-9]{64}$/.test(String(token || ''))) return null;
  let row = null;
  if (useKv()) { try { row = JSON.parse((await kv('GET', `${SESS_PREFIX}${hashToken(token)}`)) || 'null'); } catch { row = null; } }
  else row = memSess.get(hashToken(token)) || null;
  return row && row.exp > Date.now() ? row.address : null;
}

// A shop receipt is real when its transaction is a successful USDC transfer from this wallet to the vault
// for at least the item's price, and that transaction hasn't paid for anything else.
export async function verifyReceipt(addr, rec, { getReceipt = deps.getReceipt } = {}) {
  const price = USDC_PRICES[rec?.itemId];
  const tx = String(rec?.txHash || '').toLowerCase();
  if (!price || !/^0x[0-9a-f]{64}$/.test(tx)) return false;
  const used = useKv() ? await kv('GET', `${RCPT_PREFIX}${tx}`) : memRcpt.get(tx);
  if (used && used !== `${addr}:${rec.itemId}`) return false;
  const r = await getReceipt(tx).catch(() => null);
  if (!r || r.status !== 'success') return false;
  const ok = r.logs.some((l) => l.address.toLowerCase() === BASE_USDC.toLowerCase() && l.topics?.[0] === TRANSFER && l.topics.length === 3
    && `0x${l.topics[1].slice(26)}`.toLowerCase() === addr && `0x${l.topics[2].slice(26)}`.toLowerCase() === VAULT && BigInt(l.data) >= BigInt(Math.round(price * 1e6)));
  if (!ok) return false;
  return used ? true : spend(tx, `${addr}:${rec.itemId}`);
}

// A paid fight colour is real when its transaction is a successful $BASECITY transfer from this wallet to the vault
// worth at least half the colour's price at today's rate (the price moves between paying and saving), and that
// transaction hasn't bought anything else.
export async function verifyTokenReceipt(addr, rec, { getReceipt = deps.getReceipt, tokenUsd: price = deps.tokenUsd } = {}) {
  const usd = TOKEN_SKINS[rec?.id];
  const tx = String(rec?.hash || '').toLowerCase();
  if (!usd || !/^0x[0-9a-f]{64}$/.test(tx)) return false;
  const used = useKv() ? await kv('GET', `${RCPT_PREFIX}${tx}`) : memRcpt.get(tx);
  if (used && used !== `${addr}:skin:${rec.id}`) return false;
  if (used) return true;
  const r = await getReceipt(tx).catch(() => null);
  if (!r || r.status !== 'success') return false;
  const p = await price().catch(() => 0);
  if (!(p > 0)) return false;
  const min = BigInt(Math.floor((usd / p) * 0.5)) * 10n ** 18n;
  const ok = r.logs.some((l) => l.address.toLowerCase() === CITY_TOKEN && l.topics?.[0] === TRANSFER && l.topics.length === 3
    && `0x${l.topics[1].slice(26)}`.toLowerCase() === addr && `0x${l.topics[2].slice(26)}`.toLowerCase() === VAULT && BigInt(l.data) >= min && BigInt(l.data) > 0n);
  return ok ? spend(tx, `${addr}:skin:${rec.id}`) : false;
}
export async function verifiedTokenReceipts(addr, prev, next, opts) {
  const out = new Map();
  const old = Array.isArray(prev) ? prev : [];
  let checks = 0;
  for (const r of [...old, ...(Array.isArray(next) ? next : [])].filter((x) => x?.id && x?.hash).slice(0, 40)) {
    const k = `${String(r.hash).toLowerCase()}:${r.id}`;
    if (out.has(k)) continue;
    const known = old.some((q) => q?.verified && `${String(q.hash).toLowerCase()}:${q.id}` === k);
    if (known || (checks++ < 4 && await verifyTokenReceipt(addr, r, opts))) out.set(k, { id: clean(r.id, 20), hash: clean(r.hash, 80).toLowerCase(), usd: TOKEN_SKINS[r.id], tokens: Math.max(0, Number(r.tokens) || 0), at: Number(r.at || Date.now()), verified: true });
  }
  return [...out.values()].slice(0, 40);
}

// keep only receipts that are verified: ones already marked, plus new ones that check out on chain now
export async function verifiedReceipts(addr, prev, next, opts) {
  const out = new Map();
  const all = [...(Array.isArray(prev) ? prev : []), ...(Array.isArray(next) ? next : [])].filter((r) => r?.itemId && r?.txHash).slice(0, 40);
  let checks = 0;
  for (const r of all) {
    const k = `${String(r.txHash).toLowerCase()}:${r.itemId}`;
    if (out.has(k)) continue;
    const known = (Array.isArray(prev) ? prev : []).some((p) => p?.verified && `${String(p.txHash).toLowerCase()}:${p.itemId}` === k);
    if (known || (checks++ < 8 && await verifyReceipt(addr, r, opts))) out.set(k, { itemId: clean(r.itemId, 40), txHash: clean(r.txHash, 80), usdcPrice: USDC_PRICES[r.itemId], at: Number(r.at || Date.now()), verified: true });
  }
  return [...out.values()].slice(0, 100);
}

const STATE_PREFIX = `${KEY_BASE}:rpg-state:v1:`;
const LEADERS_KEY = `${KEY_BASE}:rpg-leaders:v1`;

// In-memory fallback for local dev without KV env vars
const memStates = new Map();
let memLeaders = [];

function parseBody(req) {
  if (typeof req.body !== 'string') return req.body || {};
  try { return JSON.parse(req.body || '{}'); } catch { return {}; }
}

const clean = (s, max = 80) => String(s || '').trim().slice(0, max);

async function loadState(addr) {
  const key = `${STATE_PREFIX}${addr}`;
  if (useKv()) {
    try {
      const raw = await kv('GET', key);
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  }
  return memStates.get(addr) || null;
}

async function dropState(addr) {
  if (useKv()) await kv('DEL', `${STATE_PREFIX}${addr}`);
  else memStates.delete(addr);
}

async function saveState(addr, state) {
  const key = `${STATE_PREFIX}${addr}`;
  if (useKv()) {
    await kv('SET', key, JSON.stringify(state));
  } else {
    memStates.set(addr, state);
  }
}

async function loadLeaders() {
  if (useKv()) {
    try {
      const raw = await kv('GET', LEADERS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
  }
  return memLeaders;
}

async function saveLeaders(list) {
  const trimmed = list
    .sort((a, b) => (Number(b.xp || 0) - Number(a.xp || 0)) || (Number(b.plotScore || 0) - Number(a.plotScore || 0)))
    .slice(0, 50);
  if (useKv()) {
    await kv('SET', LEADERS_KEY, JSON.stringify(trimmed));
  } else {
    memLeaders = trimmed;
  }
}

function mergeReceipts(prev = [], next = []) {
  const byKey = new Map();
  for (const r of [...(Array.isArray(prev) ? prev : []), ...(Array.isArray(next) ? next : [])]) {
    if (!r || !r.itemId) continue;
    const k = `${String(r.txHash || '').toLowerCase()}:${r.itemId}`;
    byKey.set(k, {
      itemId: clean(r.itemId, 40),
      txHash: clean(r.txHash, 80),
      usdcPrice: Number(r.usdcPrice || 0),
      at: Number(r.at || Date.now()),
    });
  }
  return [...byKey.values()].slice(0, 100);
}

export function sanitizeState(raw, prev = null, receiptsIn = null, tokenReceiptsIn = null) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const receipts = receiptsIn ?? mergeReceipts(prev?.usdcReceipts, s.usdcReceipts);
  const bpSet = new Set([
    ...(Array.isArray(prev?.blueprints) ? prev.blueprints : []),
    ...(Array.isArray(s.blueprints) ? s.blueprints : []),
  ].map((x) => clean(x, 40)).filter(Boolean));
  // Guarantee every non-tool, non-consumable USDC receipt stays unlocked
  for (const r of receipts) {
    if (r.itemId && !r.itemId.startsWith('pickaxe-') && !r.itemId.startsWith('battery-') && !['gm-espresso', 'overclock-core', 'warp-beacon'].includes(r.itemId)) {
      bpSet.add(r.itemId);
    }
  }
  const prevTools = prev?.tools || {};
  const nextTools = s.tools || {};
  const tools = {
    pickaxeLv: Math.min(3, Math.max(1, Number(nextTools.pickaxeLv || 1), Number(prevTools.pickaxeLv || 1))),
    batteryLv: Math.min(2, Math.max(1, Number(nextTools.batteryLv || 1), Number(prevTools.batteryLv || 1))),
  };
  for (const r of receipts) {
    if (r.itemId === 'pickaxe-3') tools.pickaxeLv = Math.max(tools.pickaxeLv, 3);
    if (r.itemId === 'pickaxe-2') tools.pickaxeLv = Math.max(tools.pickaxeLv, 2);
    if (r.itemId === 'battery-2') tools.batteryLv = Math.max(tools.batteryLv, 2);
  }

  const passport = [...new Set([
    ...(Array.isArray(prev?.passport) ? prev.passport : []),
    ...(Array.isArray(s.passport) ? s.passport : []),
  ].map((x) => clean(x, 40)).filter(Boolean))];

  const questsDone = [...new Set([
    ...(Array.isArray(prev?.questsDone) ? prev.questsDone : []),
    ...(Array.isArray(s.questsDone) ? s.questsDone : []),
  ].map((x) => clean(x, 40)).filter(Boolean))];

  const placements = {};
  const rawPl = s.plot?.placements && typeof s.plot.placements === 'object' ? s.plot.placements : {};
  for (const [slot, val] of Object.entries(rawPl)) {
    const idx = Number(slot);
    if (!Number.isInteger(idx) || idx < 0 || idx > 8) continue;
    if (typeof val === 'string') {
      placements[idx] = { id: clean(val, 40), lv: 1 };
    } else if (val && typeof val === 'object' && val.id) {
      placements[idx] = { id: clean(val.id, 40), lv: Math.min(3, Math.max(1, Number(val.lv || 1))) };
    }
  }

  const consumables = {
    'gm-espresso': Math.max(0, Math.min(99, Math.floor(Number(s.consumables?.['gm-espresso'] ?? 0)))),
    'overclock-core': Math.max(0, Math.min(99, Math.floor(Number(s.consumables?.['overclock-core'] ?? 0)))),
    'warp-beacon': Math.max(0, Math.min(99, Math.floor(Number(s.consumables?.['warp-beacon'] ?? 0)))),
    'patch-kit': Math.max(0, Math.min(99, Math.floor(Number(s.consumables?.['patch-kit'] ?? 0)))),
  };

  // Progress can only grow so fast. The game runs in the browser, so a save that claims more than anyone could earn
  // since the last save is cut down to what's possible (rates are well above real play; first saves get a head start).
  // On top of the rate there is a head start for a big reward landing at once. It is a budget that is spent and
  // fills back over an hour, so saving again and again can't claim it each time.
  const since = prev?.updatedAt ? Math.max(0, Date.now() - Number(prev.updatedAt)) / 60000 : null;
  const budget = {};
  const capGain = (key, perMin, burst, firstCap) => {
    const want = Math.max(0, Math.floor(Number(key === 'xp' ? s.xp : s[key]) || 0));
    if (since == null) { budget[key] = burst; return Math.min(want, firstCap); }
    const had = Math.max(0, Number(prev[key]) || 0);
    const left = Math.min(burst, Math.max(0, Number(prev.budget?.[key] ?? burst)) + (burst * since) / 60);
    const byRate = perMin * since;
    const got = want <= had ? want : Math.min(want, had + Math.floor(byRate + left));
    budget[key] = Math.round(Math.max(0, left - Math.max(0, got - had - byRate)) * 100) / 100;
    return got;
  };
  // Fight colours: the earned ones are kept as sent, a paid one only with a payment the server has checked.
  const tokenReceipts = tokenReceiptsIn ?? (Array.isArray(prev?.tokenReceipts) ? prev.tokenReceipts.filter((r) => r?.verified) : []);
  const paid = new Set(tokenReceipts.map((r) => r.id));
  const skins = [...new Set(['ice', ...(Array.isArray(prev?.skins) ? prev.skins : []), ...(Array.isArray(s.skins) ? s.skins : [])].map((x) => clean(x, 20)))]
    .filter((id) => FREE_SKINS.includes(id) || (TOKEN_SKINS[id] && paid.has(id)));
  const hadTrophies = Math.max(0, Math.floor(Number(prev?.trophies) || 0));
  const trophies = Math.min(999, Math.max(hadTrophies, Math.min(Math.max(0, Math.floor(Number(s.trophies) || 0)), prev ? hadTrophies + 3 : 10)));
  const raidClaimed = [...new Set([...(Array.isArray(prev?.raidClaimed) ? prev.raidClaimed : []), ...(Array.isArray(s.raidClaimed) ? s.raidClaimed : [])].map((x) => clean(x, 12)).filter((x) => /^\d{1,6}:\d{1,2}$/.test(x)))].slice(-60);
  const lv = (n, max) => Math.min(max, Math.max(0, Math.floor(Number(n) || 0)));
  const damaged = {};
  for (const [slot, v] of Object.entries(s.plot?.damaged && typeof s.plot.damaged === 'object' ? s.plot.damaged : {})) {
    const i = Number(slot);
    if (v && Number.isInteger(i) && i >= 0 && i <= 8 && placements[i]) damaged[i] = true;
  }
  const st = s.stats && typeof s.stats === 'object' ? s.stats : {};
  const ps = prev?.stats || {};
  const stat = (k, max) => Math.min(max, Math.max(Number(ps[k]) || 0, Math.floor(Number(st[k]) || 0)));

  return {
    silicon: Math.min(999999, capGain('silicon', 60, 400, 5000)),
    chips: Math.min(999999, capGain('chips', 40, 300, 3000)),
    cores: Math.min(9999, capGain('cores', 3, 12, 40)),
    weapons: { pickaxe: Math.max(1, lv(s.weapons?.pickaxe, 5), lv(prev?.weapons?.pickaxe, 5)), blaster: Math.max(lv(s.weapons?.blaster, 5), lv(prev?.weapons?.blaster, 5)), arc: Math.max(lv(s.weapons?.arc, 5), lv(prev?.weapons?.arc, 5)) },
    armorLv: Math.max(lv(s.armorLv, 5), lv(prev?.armorLv, 5)),
    weapon: ['pickaxe', 'blaster', 'arc'].includes(s.weapon) ? s.weapon : 'pickaxe',
    stats: { kills: stat('kills', 1e7), bossKills: stat('bossKills', 1e5), nightShifts: stat('nightShifts', 1e5), riftBest: stat('riftBest', 1e5), deaths: stat('deaths', 1e7), riftTier: Math.max(1, stat('riftTier', 5)), outbreaks: stat('outbreaks', 1e6) },
    overdriveUntil: Number(s.overdriveUntil || 0),
    energy: Math.max(0, Math.min(500, Math.floor(Number(s.energy ?? 100)))),
    maxEnergy: Math.max(100, Math.min(500, Math.floor(Number(s.maxEnergy ?? 100)))),
    lastEnergyAt: Number(s.lastEnergyAt || Date.now()),
    lastMineAt: Number(s.lastMineAt || 0),
    lastSolarAt: Number(s.lastSolarAt || 0),
    xp: Math.max(Number(prev?.xp || 0), capGain('xp', 150, 2000, 60000)),
    tools,
    blueprints: [...bpSet],
    consumables,
    espressoUntil: Number(s.espressoUntil || 0),
    overclockReady: Boolean(s.overclockReady),
    plot: {
      claimed: Boolean(s.plot?.claimed || prev?.plot?.claimed),
      name: clean(s.plot?.name || prev?.plot?.name || 'My BaseCity HQ', 40),
      bio: clean(s.plot?.bio || prev?.plot?.bio || 'Building & stacking stocks on Base', 100),
      lastHarvestAt: Number(s.plot?.lastHarvestAt || Date.now()),
      placements,
      damaged,
    },
    passport,
    questsDone,
    dailyReadNews: clean(s.dailyReadNews || '', 20),
    daily: s.daily && typeof s.daily === 'object' ? {
      date: clean(s.daily.date, 20),
      progress: s.daily.progress && typeof s.daily.progress === 'object' ? s.daily.progress : {},
      claimed: Array.isArray(s.daily.claimed) ? s.daily.claimed.slice(0, 10).map((x) => clean(x, 30)) : [],
    } : null,
    usdcReceipts: receipts,
    skins, skin: skins.includes(s.skin) ? s.skin : skins.includes(prev?.skin) ? prev.skin : 'ice',
    tokenReceipts, trophies, raidClaimed, budget,
    updatedAt: Date.now(),
  };
}

const kept = (list) => (Array.isArray(list) ? list.filter((r) => r?.verified) : []);
// Where an accepted game pass keeps its progress: the player's wallet, or their X account while they have none.
// A save still under the X account moves to the wallet here, merged with what the wallet already holds.
async function passOwner(req) {
  const p = req.headers?.['x-game-pass'];
  const who = p ? await passPlayer(String(p)) : null;
  if (!who?.id?.startsWith('x:')) return null;
  if (!who.wallet) return { key: who.id, id: who.id, address: '', name: who.name };
  const old = await loadState(who.id);
  if (old) {
    const cur = await loadState(who.wallet);
    await saveState(who.wallet, sanitizeState(old, cur, kept(cur?.usdcReceipts), kept(cur?.tokenReceipts)));
    await dropState(who.id); // only after the wallet holds it
  }
  return { key: who.wallet, id: who.id, address: who.wallet, name: who.name };
}
// Top Citizens: one row per wallet
async function listCitizen(addr, merged, name) {
  const plotScore = Object.values(merged.plot.placements || {}).reduce((acc, p) => acc + (Number(p?.lv || 1) * 10), 0);
  const level = levelFromXp(merged.xp).level; // from the saved XP, never from the browser
  const leaders = await loadLeaders();
  const idx = leaders.findIndex((x) => x.address === addr);
  const entry = { address: addr, name, level, rankTitle: rankTitleForLevel(level), xp: merged.xp, passportCount: merged.passport.length, plotScore, updatedAt: Date.now() };
  if (idx >= 0) leaders[idx] = entry; else leaders.push(entry);
  await saveLeaders(leaders);
}
const NEEDS_PASS = { error: 'Sign in with X to keep your progress.', needsPass: true };

export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  try {
    if (req.method === 'GET') {
      if (req.query?.leaderboard) {
        const leaders = await loadLeaders();
        return res.status(200).json({ leaders: leaders.slice(0, 20) });
      }
      if (req.query?.x) {
        const own = await passOwner(req);
        if (!own) return res.status(401).json(NEEDS_PASS);
        return res.status(200).json({ id: own.id, address: own.address, state: await loadState(own.key) });
      }
      const rawAddr = String(req.query?.address || '').trim();
      if (!isAddress(rawAddr, { strict: false })) {
        return res.status(400).json({ error: 'Valid Base wallet address required.' });
      }
      const addr = getAddress(rawAddr).toLowerCase();
      const state = await loadState(addr);
      return res.status(200).json({ address: addr, state });
    }

    if (req.method === 'POST') {
      const b = parseBody(req);
      if (b.address === undefined && req.headers?.['x-game-pass']) {
        const own = await passOwner(req);
        if (!own) return res.status(401).json(NEEDS_PASS);
        const prev = await loadState(own.key);
        const merged = sanitizeState(b.state, prev, kept(prev?.usdcReceipts), kept(prev?.tokenReceipts));
        await saveState(own.key, merged);
        if (own.address) await listCitizen(own.address, merged, own.name).catch(() => {}); // the board is not worth failing a save
        return res.status(200).json({ ok: true, id: own.id, address: own.address, state: merged });
      }
      const rawAddr = String(b.address || '').trim();
      if (!isAddress(rawAddr, { strict: false })) {
        return res.status(400).json({ error: 'Valid Base wallet address required.' });
      }
      const addr = getAddress(rawAddr).toLowerCase();

      // opening a save session: one wallet signature, then a token for 24 hours
      if (b.action === 'session') {
        const issuedAt = String(b.issuedAt || '');
        const auth = await checkSigned({ wallet: addr, message: rpgMessage(addr, issuedAt), signature: b.signature, issuedAt });
        if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
        return res.status(200).json({ ok: true, ...(await openSession(addr)) });
      }
      // saving needs that session: only the wallet's owner can write its progress
      const token = req.headers?.['x-rpg-token'] || b.token;
      if ((await sessionAddress(token)) !== addr) return res.status(401).json({ error: 'Sign in with your wallet to save your progress.', needsSession: true });

      const prev = await loadState(addr);
      const receipts = await verifiedReceipts(addr, prev?.usdcReceipts, b.state?.usdcReceipts);
      const tokenReceipts = await verifiedTokenReceipts(addr, prev?.tokenReceipts, b.state?.tokenReceipts);
      const merged = sanitizeState(b.state, prev, receipts, tokenReceipts);
      await saveState(addr, merged);

      // Update Top Citizens leaderboard entry
      const plotScore = Object.values(merged.plot.placements || {}).reduce((acc, p) => acc + (Number(p?.lv || 1) * 10), 0);
      // the level and title come from the saved XP, never from the browser; an @handle only from an X sign-in
      const level = levelFromXp(merged.xp).level;
      const rankTitle = rankTitleForLevel(level);
      const p = req.headers?.['x-game-pass'];
      const x = p ? await passPlayer(String(p)).catch(() => null) : null;
      const name = x?.name || clean(String(b.meta?.name || '').replace(/[<>"'`@\u0000-\u001f]/g, ''), 24) || `${addr.slice(0, 6)}…${addr.slice(-4)}`;
      // Top Citizens is for people the team accepted: where there is a guest list, a wallet alone saves but isn't listed
      if (deps.gated() && !x) return res.status(200).json({ ok: true, state: merged, listed: false });

      const leaders = await loadLeaders();
      const idx = leaders.findIndex((x) => x.address === addr);
      const entry = {
        address: addr,
        name,
        level,
        rankTitle,
        xp: merged.xp,
        passportCount: merged.passport.length,
        plotScore,
        updatedAt: Date.now(),
      };
      if (idx >= 0) leaders[idx] = entry;
      else leaders.push(entry);
      await saveLeaders(leaders);

      return res.status(200).json({ ok: true, state: merged });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    return res.status(500).json({ error: e?.message || 'RPG state sync error' });
  }
}
