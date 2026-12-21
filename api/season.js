// Season board for Game Mode: runs (Rift / Night Shift), crews, the city's daily goal and a feed of big moments.
//   GET  /api/season[?address=0x..]                 the season, top players, top crews, today's city goal, the feed, you
//   POST { action: 'start', mode, tier }              a run id; the server keeps when it started. A Rift tier above 1
//                                                     has to be opened first, by beating The Rugger on the tier below
//   POST { action: 'finish', runId, kills, waves, boss, name }   scores it (src/season-rules.js) and, signed in, counts it
//   POST { action: 'kills', n }                       glitches cleared outside a run (the quarry), for the city goal
//   POST { action: 'crew', tag, name }                join or start a crew (signed in)
// Signed in = the save session from /api/rpg-state (header x-rpg-token), or an accepted player's game pass (header
// x-game-pass, from the X sign-in: the run counts for that X account). Without either, runs still count for the city goal.
import { createHash, randomBytes } from 'node:crypto';
import { kv, kvPipe, useKv, KEY_BASE, env } from './_store.js';
import { sessionAddress } from './rpg-state.js';
import { passPlayer } from './game-access.js';
import { SEASON, MODES, scoreRun, dayTotal, cleanTag, cleanName, CITY_GOAL, utcDay, utcWeek, cleanTier, RAID, weekMutation, raidState, goalStage } from '../src/season-rules.js';

const K = `${KEY_BASE}:season:${SEASON.id}`;
const sha = (s) => createHash('sha256').update(String(s)).digest('hex').slice(0, 24);

// ---------- storage: Upstash in production, this process's memory for `npm run dev` ----------
const mem = { kv: new Map(), z: new Map(), h: new Map(), l: new Map() };
export function resetMemory() { for (const m of Object.values(mem)) m.clear(); shared = null; }
const live = (k) => { const e = mem.kv.get(k); if (e && e.exp && e.exp < Date.now()) { mem.kv.delete(k); return null; } return e?.v ?? null; };
const S = {
  async get(k) { return useKv() ? kv('GET', k) : live(k); },
  async set(k, v, ex) { if (useKv()) return kv('SET', k, v, 'EX', String(ex)); mem.kv.set(k, { v, exp: Date.now() + ex * 1000 }); return 'OK'; },
  async setnx(k, ex) { if (useKv()) return (await kv('SET', k, '1', 'NX', 'EX', String(ex))) === 'OK'; if (live(k)) return false; mem.kv.set(k, { v: '1', exp: Date.now() + ex * 1000 }); return true; },
  async del(k) { if (useKv()) return kv('DEL', k); mem.kv.delete(k); return 1; },
  async incrby(k, n, ex) {
    if (useKv()) { const [v] = await kvPipe([['INCRBY', k, String(n)], ['EXPIRE', k, String(ex)]]); return Number(v); }
    const v = Number(live(k) || 0) + n; mem.kv.set(k, { v: String(v), exp: Date.now() + ex * 1000 }); return v;
  },
  async zincr(k, n, m) { if (useKv()) return kv('ZINCRBY', k, String(n), m); const z = mem.z.get(k) || new Map(); z.set(m, (z.get(m) || 0) + n); mem.z.set(k, z); return z.get(m); },
  async ztop(k, n) {
    if (useKv()) { const flat = (await kv('ZRANGE', k, '0', String(n - 1), 'REV', 'WITHSCORES')) || []; const out = []; for (let i = 0; i < flat.length; i += 2) out.push([flat[i], Number(flat[i + 1])]); return out; }
    return [...(mem.z.get(k) || new Map())].sort((a, b) => b[1] - a[1]).slice(0, n);
  },
  async zme(k, m) {
    if (useKv()) { const [s, r] = await kvPipe([['ZSCORE', k, m], ['ZREVRANK', k, m]]); return s == null ? null : { points: Number(s), rank: Number(r) + 1 }; }
    const z = mem.z.get(k); if (!z?.has(m)) return null;
    return { points: z.get(m), rank: [...z.values()].filter((v) => v > z.get(m)).length + 1 };
  },
  async hget(k, f) { if (useKv()) return kv('HGET', k, f); return mem.h.get(k)?.get(f) ?? null; },
  async hincr(k, f, n) { if (useKv()) return Number(await kv('HINCRBY', k, f, String(n))); const h = mem.h.get(k) || new Map(); h.set(f, String(Number(h.get(f) || 0) + n)); mem.h.set(k, h); return Number(h.get(f)); },
  async hset(k, f, v) { if (useKv()) return kv('HSET', k, f, v); const h = mem.h.get(k) || new Map(); h.set(f, v); mem.h.set(k, h); return 1; },
  async hmget(k, fs) { if (!fs.length) return []; if (useKv()) return kv('HMGET', k, ...fs); return fs.map((f) => mem.h.get(k)?.get(f) ?? null); },
  async push(k, v, keep) { if (useKv()) return kvPipe([['LPUSH', k, v], ['LTRIM', k, '0', String(keep - 1)]]); const l = mem.l.get(k) || []; l.unshift(v); mem.l.set(k, l.slice(0, keep)); return 1; },
  async list(k, n) { if (useKv()) return (await kv('LRANGE', k, '0', String(n - 1))) || []; return (mem.l.get(k) || []).slice(0, n); },
};

// how many store commands this instance has sent (test/sim-crowd.mjs reads it to size the bill for a busy city)
export const storeOps = { n: 0 };
for (const k of Object.keys(S)) { const f = S[k]; S[k] = (...a) => { storeOps.n++; return f(...a); }; }

function who(req, addr) {
  if (addr) return addr;
  const ip = String(req.headers?.['x-real-ip'] || req.headers?.['x-forwarded-for'] || 'local').split(',')[0].trim();
  return `ip:${sha(ip)}`;
}
const body = (req) => { if (typeof req.body !== 'string') return req.body || {}; try { return JSON.parse(req.body || '{}'); } catch { return {}; } };
const short = (a) => (a.startsWith('x:') ? 'Builder' : `${a.slice(0, 6)}…${a.slice(-4)}`);
const parse = (raw, fallback) => { try { return raw ? JSON.parse(raw) : fallback; } catch { return fallback; } };

async function addGoal(n) {
  if (!(n > 0)) return null;
  return S.incrby(`${KEY_BASE}:goal:${utcDay()}`, Math.min(200, n), 3 * 86400);
}

async function playerOf(addr, name = '') { return parse(await S.hget(`${K}:players`, addr), { name: name || short(addr), crew: '' }); }

// who is asking: a wallet's save session first, then an accepted X player's pass
async function signedIn(req) {
  const token = req.headers?.['x-rpg-token'];
  const addr = token ? await sessionAddress(token) : null;
  if (addr) return { addr, name: '' };
  const p = req.headers?.['x-game-pass'];
  const x = p ? await passPlayer(String(p)) : null;
  return x ? { addr: x.id, name: x.name } : { addr: null, name: '' };
}

// The part of the board everyone sees is the same for everyone, so a busy city reads it from the store once every
// few seconds per server instance instead of once per player. A write on this instance clears it at once.
const SHARED_MS = 5000;
let shared = null;
const dropShared = () => { shared = null; };
async function sharedView() {
  const now = Date.now();
  if (shared && now - shared.at < SHARED_MS && now >= shared.at) return shared.v;
  const v = await readShared();
  shared = { at: now, v };
  return v;
}
async function readShared() {
  const week = utcWeek();
  const [top, crews, cleared, feedRaw, weekCrews, raidDmg] = await Promise.all([
    S.ztop(`${K}:board`, 50), S.ztop(`${K}:crews`, 20), S.get(`${KEY_BASE}:goal:${utcDay()}`), S.list(`${K}:feed`, 20),
    S.ztop(`${K}:crewsweek:${week}`, 10), S.get(`${K}:raid:${week}`),
  ]);
  const infos = await S.hmget(`${K}:players`, top.map(([a]) => a));
  const players = top.map(([a, points], i) => { const p = parse(infos[i], {}); return { rank: i + 1, name: p.name || short(a), crew: p.crew || '', points, a }; });
  const crewInfo = await S.hmget(`${K}:crewinfo`, crews.map(([t]) => t));
  const crewList = crews.map(([tag, points], i) => ({ rank: i + 1, tag, name: parse(crewInfo[i], {}).name || tag, points }));
  const weekInfo = await S.hmget(`${K}:crewinfo`, weekCrews.map(([t]) => t));
  const crewsWeek = weekCrews.map(([tag, points], i) => ({ rank: i + 1, tag, name: parse(weekInfo[i], {}).name || tag, points }));
  const raid = raidState(raidDmg);
  const goal = goalStage(Number(cleared || 0));
  return {
    players, crews: crewList, crewsWeek, week, mutation: weekMutation(),
    // one boss for the whole city each week: every point scored in a run is damage. It returns a level stronger each time it falls
    raid: { name: RAID.name, week, level: raid.level, max: raid.max, hp: raid.hp, cleared: raid.cleared, down: raid.cleared > 0, reward: RAID.reward },
    goal: { date: utcDay(), cleared: Number(cleared || 0), target: goal.target, stage: goal.stage, bonus: goal.bonus },
    feed: feedRaw.map((x) => parse(x, null)).filter(Boolean),
  };
}

export async function seasonView(addr = '', myName = '') {
  const week = utcWeek();
  const sv = await sharedView();
  let me = null;
  if (addr) {
    const [pos, info, today, tier, dealt] = await Promise.all([
      S.zme(`${K}:board`, addr), playerOf(addr, myName), S.get(`${K}:day:${utcDay()}:${addr}`), S.hget(`${K}:tier`, addr), S.hget(`${K}:raidme:${week}`, addr),
    ]);
    const scores = parse(today, []);
    me = { points: pos?.points || 0, rank: pos?.rank || null, name: info.name, crew: info.crew, today: scores, todayCounted: dayTotal(scores), tier: cleanTier(tier), raidDealt: Number(dealt || 0) };
  }
  return { season: { ...SEASON, now: Date.now() }, ...sv, players: sv.players.map(({ a, ...p }) => ({ ...p, you: a === addr })), me };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!useKv() && env.VERCEL) return res.status(503).json({ error: 'The season board is resting. Try again soon.' });
  try {
    if (req.method === 'GET') {
      const q = String(req.query?.address || '').toLowerCase();
      if (/^0x[0-9a-f]{40}$/.test(q)) return res.status(200).json(await seasonView(q));
      const x = req.headers?.['x-game-pass'] ? await signedIn(req) : { addr: null, name: '' };
      return res.status(200).json({ ...(await seasonView(x.addr || '', x.name)), signedIn: Boolean(x.addr) });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const b = body(req);
    dropShared(); // what follows may change the board
    const { addr, name: myName } = await signedIn(req);
    const me = who(req, addr);
    const now = Date.now();

    if (b.action === 'start') {
      if (!MODES[b.mode]) return res.status(400).json({ error: 'Unknown mode.' });
      if (now > SEASON.endsAt) return res.status(409).json({ error: 'The season has ended.' });
      if (!(await S.setnx(`${K}:starting:${me}`, 8))) return res.status(429).json({ error: 'One run at a time.' });
      // a tier is opened by beating the boss on the one below; a guest's run reaches no board, so it is not checked
      const tier = b.mode === 'rift' ? cleanTier(b.tier) : 1;
      if (tier > 1 && addr && tier > cleanTier(await S.hget(`${K}:tier`, addr))) return res.status(403).json({ error: `Beat The Rugger on Tier ${tier - 1} first.` });
      const runId = randomBytes(12).toString('hex');
      await S.set(`${K}:run:${runId}`, JSON.stringify({ who: me, addr, name: myName, mode: b.mode, tier, at: now }), 3600);
      return res.status(200).json({ runId, startedAt: now, signedIn: Boolean(addr), tier });
    }

    if (b.action === 'finish') {
      const runId = String(b.runId || '');
      if (!/^[0-9a-f]{24}$/.test(runId)) return res.status(400).json({ error: 'No such run.' });
      const run = parse(await S.get(`${K}:run:${runId}`), null);
      if (!run || run.who !== me) return res.status(404).json({ error: 'No such run.' });
      await S.del(`${K}:run:${runId}`); // a run counts once
      const result = scoreRun({ mode: run.mode, kills: b.kills, waves: b.waves, boss: b.boss, durationMs: now - run.at, tier: run.tier });
      if (!result.ok) return res.status(422).json({ error: `That run doesn't add up (${result.reason}).` });
      const cleared = await addGoal(result.kills);
      const week = utcWeek(now);
      // the weekly raid takes damage from every run, a guest's too
      const raidDmg = result.points > 0 ? await S.incrby(`${K}:raid:${week}`, result.points, 21 * 86400) : Number(await S.get(`${K}:raid:${week}`) || 0);
      const rs = raidState(raidDmg);
      const out = { ...result, mode: run.mode, counted: false, cityCleared: cleared, raid: { level: rs.level, max: rs.max, hp: rs.hp, cleared: rs.cleared, down: rs.cleared > 0 } };
      if (run.addr) {
        if (result.points > 0) await S.hincr(`${K}:raidme:${week}`, run.addr, result.points);
        if (result.boss) { // beating The Rugger opens the next tier
          const open = cleanTier(await S.hget(`${K}:tier`, run.addr));
          if (result.tier >= open) { await S.hset(`${K}:tier`, run.addr, String(cleanTier(result.tier + 1))); out.unlocked = cleanTier(result.tier + 1); }
        }
        const info = await playerOf(run.addr, run.name);
        // an X player shows as their @handle, which nobody else can claim; a wallet player picks a name
        const name = run.addr.startsWith('x:') ? run.name || info.name : cleanName(b.name) || info.name;
        // save the name the first time too: the board reads names from this list, not from the run
        if (name !== info.name || !(await S.hget(`${K}:players`, run.addr))) await S.hset(`${K}:players`, run.addr, JSON.stringify({ ...info, name }));
        const dayKey = `${K}:day:${utcDay()}:${run.addr}`;
        const scores = parse(await S.get(dayKey), []);
        const before = dayTotal(scores);
        scores.push(result.points);
        const after = dayTotal(scores);
        await S.set(dayKey, JSON.stringify(scores.slice(-50)), 3 * 86400);
        const delta = after - before;
        if (delta > 0) {
          await S.zincr(`${K}:board`, delta, run.addr);
          if (info.crew) { await S.zincr(`${K}:crews`, delta, info.crew); await S.zincr(`${K}:crewsweek:${week}`, delta, info.crew); }
        }
        out.counted = delta > 0;
        out.added = delta;
        if (result.boss || result.points >= 1500) {
          await S.push(`${K}:feed`, JSON.stringify({ at: now, name, crew: info.crew, mode: run.mode, points: result.points, boss: result.boss, tier: result.tier }), 20);
        }
      }
      return res.status(200).json(out);
    }

    if (b.action === 'kills') {
      const n = Math.floor(Number(b.n) || 0);
      if (n < 1 || n > 20) return res.status(400).json({ error: 'Send 1 to 20.' });
      if (!(await S.setnx(`${K}:kr:${me}`, 15))) return res.status(429).json({ error: 'Slow down.' });
      return res.status(200).json({ cityCleared: await addGoal(n) });
    }

    if (b.action === 'crew') {
      if (!addr) return res.status(401).json({ error: 'Sign in with X to join a crew.', needsSession: true });
      const tag = b.tag === '' ? '' : cleanTag(b.tag);
      if (b.tag !== '' && !tag) return res.status(400).json({ error: 'A crew tag is 2 to 5 letters or numbers.' });
      const info = await playerOf(addr, myName);
      if (tag) {
        const known = parse(await S.hget(`${K}:crewinfo`, tag), null);
        if (!known) await S.hset(`${K}:crewinfo`, tag, JSON.stringify({ name: cleanName(b.name) || tag, by: addr, at: now }));
      }
      await S.hset(`${K}:players`, addr, JSON.stringify({ ...info, crew: tag }));
      return res.status(200).json({ crew: tag }); // points already earned stay with the crew they were earned for
    }

    return res.status(400).json({ error: 'Unknown action.' });
  } catch {
    return res.status(503).json({ error: 'The season board is busy. Try again in a minute.' });
  }
}
