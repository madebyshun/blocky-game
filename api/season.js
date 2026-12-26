// Season board for Game Mode: runs (Rift / Night Shift), crews, the city's daily goal and a feed of big moments.
//   GET  /api/season[?address=0x..]                 the season, top players, top crews, today's city goal, the feed, you
//   POST { action: 'start', mode, tier }              a run id; the server keeps when it started. A Rift tier above 1
//                                                     has to be opened first, by beating The Rugger on the tier below
//   POST { action: 'finish', runId, kills, waves, boss, name }   scores it (src/season-rules.js) and, signed in, counts it
//   POST { action: 'kills', n }                       glitches cleared outside a run (the quarry), for the city goal
//   POST { action: 'crew', tag, name }                join or start a crew (signed in)
//   POST { action: 'raidclaim' }                      your shares of the weekly raid's reward not handed out yet
// The Rift Cup (CUP in src/season-rules.js) is a second board inside the season: the season points a Rift run adds
// while the cup is on also add to the cup. After it ends nothing is added, so the board that stands is the result.
// Signed in = an accepted player's game pass (header x-game-pass, from the X sign-in): the run counts for that X
// account. Where the game is behind the guest list (production), nothing else reaches the board, the raid or the
// city goal: a wallet's save session (x-rpg-token) alone counts only in `npm run dev`. What a wallet earned before
// moves to the X account the first time both arrive together.
// The game runs in the browser, so a run can't be proved; what the server does is keep one made-up run from
// being worth more than one played run: one open run per player, the best 3 of a day, a daily ceiling on raid
// damage and on the city goal, and only people the team accepted on the board.
import { createHash, randomBytes } from 'node:crypto';
import { kv, kvPipe, useKv, KEY_BASE, env } from './_store.js';
import { sessionAddress } from './rpg-state.js';
import { passPlayer, statusesOf } from './game-access.js';
import { SEASON, MODES, scoreRun, dayTotal, cleanTag, cleanName, CITY_GOAL, utcDay, utcWeek, cleanTier, RAID, weekMutation, raidState, goalStage, raidShares, RAID_DAILY_CAP, GOAL_DAILY_CAP, CREW_SWITCH_S, CUP, cupPhase } from '../src/season-rules.js';

const K = `${KEY_BASE}:season:${SEASON.id}`;
// behind the guest list? Then only an accepted X account counts. Tests flip this.
export const deps = { gated: () => Boolean(env.VERCEL) || env.GAME_GATE === '1' };
const sha = (s) => createHash('sha256').update(String(s)).digest('hex').slice(0, 24);

// ---------- storage: Upstash in production, this process's memory for `npm run dev` ----------
const mem = { kv: new Map(), z: new Map(), h: new Map(), l: new Map() };
export function resetMemory() { for (const m of Object.values(mem)) m.clear(); shared = null; }
const live = (k) => { const e = mem.kv.get(k); if (e && e.exp && e.exp < Date.now()) { mem.kv.delete(k); return null; } return e?.v ?? null; };
const S = {
  async get(k) { return useKv() ? kv('GET', k) : live(k); },
  async set(k, v, ex) { if (useKv()) return kv('SET', k, v, 'EX', String(ex)); mem.kv.set(k, { v, exp: Date.now() + ex * 1000 }); return 'OK'; },
  async setnx(k, ex) { if (useKv()) return (await kv('SET', k, '1', 'NX', 'EX', String(ex))) === 'OK'; if (live(k)) return false; mem.kv.set(k, { v: '1', exp: Date.now() + ex * 1000 }); return true; },
  // read and remove in one step, so two finishes of one run can't both find it
  async getdel(k) { if (useKv()) return kv('GETDEL', k); const v = live(k); mem.kv.delete(k); return v; },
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
  async zrem(k, m) { if (useKv()) return kv('ZREM', k, m); mem.z.get(k)?.delete(m); return 1; },
  async hsetnx(k, f, v) { if (useKv()) return Number(await kv('HSETNX', k, f, v)) === 1; const h = mem.h.get(k) || new Map(); if (h.has(f)) return false; h.set(f, v); mem.h.set(k, h); return true; },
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

// The city goal takes at most GOAL_DAILY_CAP glitches a day from one player, so the bonus everyone gets is the
// work of many players and not of one script.
async function addGoal(me, n) {
  n = Math.min(200, Math.floor(Number(n) || 0));
  if (!(n > 0)) return null;
  const used = await S.incrby(`${K}:goalme:${utcDay()}:${me}`, n, 2 * 86400);
  const add = Math.max(0, n - Math.max(0, used - GOAL_DAILY_CAP));
  if (!add) return Number(await S.get(`${KEY_BASE}:goal:${utcDay()}`) || 0);
  return S.incrby(`${KEY_BASE}:goal:${utcDay()}`, add, 3 * 86400);
}
// a day's runs: the best three scores and how many runs there were (older saves kept a plain list of scores)
const dayOf = (raw) => {
  const d = parse(raw, null);
  const list = Array.isArray(d) ? d : Array.isArray(d?.top) ? d.top : [];
  const top = list.map((x) => Math.max(0, Math.floor(Number(x) || 0))).sort((a, b) => b - a).slice(0, SEASON.bestPerDay);
  return { top, n: Array.isArray(d) ? d.length : Math.max(top.length, Math.floor(Number(d?.n) || 0)) };
};

async function playerOf(addr, name = '') { return parse(await S.hget(`${K}:players`, addr), { name: name || short(addr), crew: '' }); }

// who is asking: an accepted X player's pass first; a wallet's save session only where there is no guest list
async function signedIn(req) {
  const p = req.headers?.['x-game-pass'];
  const x = p ? await passPlayer(String(p)) : null;
  const token = req.headers?.['x-rpg-token'];
  const wallet = token ? await sessionAddress(token) : null;
  if (x) return { addr: x.id, name: x.name, wallet };
  if (wallet && !deps.gated()) return { addr: wallet, name: '', wallet };
  return { addr: null, name: '', wallet: null };
}

// What a wallet earned before the board was tied to X accounts goes to the X account that brings that wallet's
// session, once: the points, the open tier, this week's raid damage, today's runs and the crew.
async function adopt(wallet, id) {
  if (!wallet || !id?.startsWith('x:') || !(await S.hsetnx(`${K}:moved`, wallet, id))) return;
  const week = utcWeek();
  const [pos, tier, dealt, day, info, mine] = await Promise.all([
    S.zme(`${K}:board`, wallet), S.hget(`${K}:tier`, wallet), S.hget(`${K}:raidme:${week}`, wallet),
    S.get(`${K}:day:${utcDay()}:${wallet}`), S.hget(`${K}:players`, wallet), S.hget(`${K}:players`, id),
  ]);
  if (pos?.points > 0) { await S.zincr(`${K}:board`, pos.points, id); await S.zrem(`${K}:board`, wallet); }
  if (cleanTier(tier) > cleanTier(await S.hget(`${K}:tier`, id))) await S.hset(`${K}:tier`, id, String(cleanTier(tier)));
  if (Number(dealt) > 0) { await S.hincr(`${K}:raidme:${week}`, id, Number(dealt)); await S.hincr(`${K}:raidme:${week}`, wallet, -Number(dealt)); }
  if (day && !(await S.get(`${K}:day:${utcDay()}:${id}`))) await S.set(`${K}:day:${utcDay()}:${id}`, day, 3 * 86400);
  const crew = parse(info, {}).crew;
  if (crew && !parse(mine, {}).crew) await S.hset(`${K}:players`, id, JSON.stringify({ ...parse(mine, {}), crew }));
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
  const raw = await Promise.all([
    S.ztop(`${K}:board`, 80), S.ztop(`${K}:crews`, 20), S.get(`${KEY_BASE}:goal:${utcDay()}`), S.list(`${K}:feed`, 20),
    S.ztop(`${K}:crewsweek:${week}`, 10), S.get(`${K}:raid:${week}`), S.ztop(`${K}:cup:${CUP.id}`, 40),
  ]);
  const [top, crews, cleared, feedRaw, weekCrews, raidDmg, cupTop] = raw;
  const infos = await S.hmget(`${K}:players`, top.map(([a]) => a));
  // a player the team declined leaves the board at once; so does anything that is not an accepted X account
  const status = deps.gated() ? await statusesOf(top.map(([a]) => a)).catch(() => null) : null;
  // the cup's board, by the same rule: only accepted players stand on it
  const cupInfos = await S.hmget(`${K}:players`, cupTop.map(([a]) => a));
  const cupStatus = deps.gated() && cupTop.length ? await statusesOf(cupTop.map(([a]) => a)).catch(() => null) : null;
  const cupPlayers = cupTop.map(([a, points], i) => ({ a, points, p: parse(cupInfos[i], {}), ok: !cupStatus || cupStatus[i] === 'approved' }))
    .filter((x) => x.ok && x.points > 0).slice(0, 20).map(({ a, points, p }, i) => ({ rank: i + 1, name: p.name || short(a), crew: p.crew || '', points, a }));
  const podium = cupPhase() === 'ended' ? new Map(cupPlayers.slice(0, CUP.podium).map((x) => [x.a, x.rank])) : new Map();
  const players = top.map(([a, points], i) => ({ a, points, p: parse(infos[i], {}), ok: !status || status[i] === 'approved' }))
    .filter((x) => x.ok).slice(0, 50).map(({ a, points, p }, i) => ({ rank: i + 1, name: p.name || short(a), crew: p.crew || '', points, a, ...(podium.has(a) ? { cup: podium.get(a) } : {}) }));
  const crewInfo = await S.hmget(`${K}:crewinfo`, crews.map(([t]) => t));
  const crewList = crews.map(([tag, points], i) => ({ rank: i + 1, tag, name: parse(crewInfo[i], {}).name || tag, points }));
  const weekInfo = await S.hmget(`${K}:crewinfo`, weekCrews.map(([t]) => t));
  const crewsWeek = weekCrews.map(([tag, points], i) => ({ rank: i + 1, tag, name: parse(weekInfo[i], {}).name || tag, points }));
  const raid = raidState(raidDmg);
  const goal = goalStage(Number(cleared || 0));
  return {
    players, crews: crewList, crewsWeek, week, mutation: weekMutation(), cupPlayers,
    // one boss for the whole city each week: every point scored in a run is damage. It returns a level stronger each time it falls
    raid: { name: RAID.name, week, level: raid.level, max: raid.max, hp: raid.hp, cleared: raid.cleared, down: raid.cleared > 0, reward: RAID.reward },
    goal: { date: utcDay(), cleared: Number(cleared || 0), target: goal.target, stage: goal.stage, bonus: goal.bonus },
    feed: feedRaw.map((x) => parse(x, null)).filter(Boolean),
  };
}

// a finished run's numbers, for its share card: null when there is no such run (or it is older than 60 days)
export async function sharedRun(id) {
  if (!/^[0-9a-f]{12}$/.test(String(id || ''))) return null;
  return parse(await S.get(`${K}:share:${id}`), null);
}

export async function seasonView(addr = '', myName = '') {
  const week = utcWeek();
  const sv = await sharedView();
  let me = null;
  if (addr) {
    const [pos, info, today, tier, dealt] = await Promise.all([
      S.zme(`${K}:board`, addr), playerOf(addr, myName), S.get(`${K}:day:${utcDay()}:${addr}`), S.hget(`${K}:tier`, addr), S.hget(`${K}:raidme:${week}`, addr),
    ]);
    const d = dayOf(today);
    const claimed = Number(await S.hget(`${K}:raidclaimed:${week}`, addr) || 0);
    me = { points: pos?.points || 0, rank: pos?.rank || null, name: info.name, crew: info.crew, today: d.top, runsToday: d.n, todayCounted: dayTotal(d.top), tier: cleanTier(tier), raidDealt: Number(dealt || 0), raidClaimed: claimed };
  }
  const { cupPlayers, ...rest } = sv;
  const mine = addr ? cupPlayers.find((x) => x.a === addr) : null;
  const cupMine = addr && !mine ? await S.zme(`${K}:cup:${CUP.id}`, addr) : null; // below the listed places: the points, no place
  const cup = { ...CUP, phase: cupPhase(), players: cupPlayers.map(({ a, ...p }) => ({ ...p, you: a === addr })), me: mine ? { rank: mine.rank, points: mine.points } : cupMine ? { rank: null, points: cupMine.points } : null };
  return { season: { ...SEASON, now: Date.now() }, ...rest, cup, players: sv.players.map(({ a, ...p }) => ({ ...p, you: a === addr })), me };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!useKv() && env.VERCEL) return res.status(503).json({ error: 'The season board is resting. Try again soon.' });
  try {
    if (req.method === 'GET') {
      const x = req.headers?.['x-game-pass'] ? await signedIn(req) : { addr: null, name: '' };
      if (x.addr) return res.status(200).json({ ...(await seasonView(x.addr, x.name)), signedIn: true });
      const q = String(req.query?.address || '').toLowerCase();
      if (/^0x[0-9a-f]{40}$/.test(q) && !deps.gated()) return res.status(200).json(await seasonView(q));
      return res.status(200).json({ ...(await seasonView('')), signedIn: false });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const b = body(req);
    dropShared(); // what follows may change the board
    const { addr, name: myName, wallet } = await signedIn(req);
    const me = who(req, addr);
    const now = Date.now();
    const open = deps.gated() ? Boolean(addr) : true; // may this caller move anything the whole city shares?
    if (addr && wallet && wallet !== addr) await adopt(wallet, addr);

    if (b.action === 'start') {
      if (!MODES[b.mode]) return res.status(400).json({ error: 'Unknown mode.' });
      if (now > SEASON.endsAt) return res.status(409).json({ error: 'The season has ended.' });
      if (!(await S.setnx(`${K}:starting:${me}`, 8))) return res.status(429).json({ error: 'One run at a time.' });
      // a tier is opened by beating the boss on the one below; a guest's run reaches no board, so it is not checked
      const tier = b.mode === 'rift' ? cleanTier(b.tier) : 1;
      if (tier > 1 && addr && tier > cleanTier(await S.hget(`${K}:tier`, addr))) return res.status(403).json({ error: `Beat The Rugger on Tier ${tier - 1} first.` });
      const runId = randomBytes(12).toString('hex');
      await S.set(`${K}:run:${runId}`, JSON.stringify({ who: me, addr, name: myName, mode: b.mode, tier, at: now }), 3600);
      await S.set(`${K}:open:${me}`, runId, 3600); // one open run per player: starting again drops the one before
      return res.status(200).json({ runId, startedAt: now, signedIn: Boolean(addr), tier });
    }

    if (b.action === 'finish') {
      const runId = String(b.runId || '');
      if (!/^[0-9a-f]{24}$/.test(runId)) return res.status(400).json({ error: 'No such run.' });
      const seen = parse(await S.get(`${K}:run:${runId}`), null);
      if (!seen || seen.who !== me) return res.status(404).json({ error: 'No such run.' });
      if ((await S.get(`${K}:open:${me}`)) !== runId) { await S.del(`${K}:run:${runId}`); return res.status(404).json({ error: 'That run was replaced by a newer one.' }); }
      const run = parse(await S.getdel(`${K}:run:${runId}`), null); // a run counts once, even if two finishes race
      if (!run) return res.status(404).json({ error: 'No such run.' });
      await S.del(`${K}:open:${me}`);
      const result = scoreRun({ mode: run.mode, kills: b.kills, waves: b.waves, boss: b.boss, durationMs: now - run.at, tier: run.tier });
      if (!result.ok) return res.status(422).json({ error: `That run doesn't add up (${result.reason}).` });
      const cleared = open ? await addGoal(me, result.kills) : Number(await S.get(`${KEY_BASE}:goal:${utcDay()}`) || 0);
      const week = utcWeek(now);
      // the weekly raid takes damage from every signed-in run, up to a day's ceiling for each player
      let hit = 0;
      if (run.addr && result.points > 0) {
        const used = await S.incrby(`${K}:raidday:${utcDay()}:${run.addr}`, result.points, 2 * 86400);
        hit = Math.max(0, result.points - Math.max(0, used - RAID_DAILY_CAP));
      }
      const raidDmg = hit > 0 ? await S.incrby(`${K}:raid:${week}`, hit, 21 * 86400) : Number(await S.get(`${K}:raid:${week}`) || 0);
      const rs = raidState(raidDmg);
      if (result.boss && now - run.at < 75e3) console.warn(`[season] fast boss run: ${run.addr || run.who} tier ${result.tier} in ${Math.round((now - run.at) / 1000)}s`);
      const out = { ...result, mode: run.mode, counted: false, cityCleared: cleared, raidHit: hit, raid: { level: rs.level, max: rs.max, hp: rs.hp, cleared: rs.cleared, down: rs.cleared > 0 } };
      if (run.addr) {
        if (hit > 0) await S.hincr(`${K}:raidme:${week}`, run.addr, hit);
        if (result.boss) { // beating The Rugger opens the next tier
          const open = cleanTier(await S.hget(`${K}:tier`, run.addr));
          if (result.tier >= open) { await S.hset(`${K}:tier`, run.addr, String(cleanTier(result.tier + 1))); out.unlocked = cleanTier(result.tier + 1); }
        }
        const info = await playerOf(run.addr, run.name);
        // an X player shows as their @handle, which nobody else can claim; a wallet player picks a name
        const name = run.addr.startsWith('x:') ? run.name || info.name : cleanName(b.name).replace(/@/g, '').trim() || info.name;
        // save the name the first time too: the board reads names from this list, not from the run
        if (name !== info.name || !(await S.hget(`${K}:players`, run.addr))) await S.hset(`${K}:players`, run.addr, JSON.stringify({ ...info, name }));
        const dayKey = `${K}:day:${utcDay()}:${run.addr}`;
        // the day keeps its best three and a count, so a pile of empty runs can never push a real score out
        const day = dayOf(await S.get(dayKey));
        const before = dayTotal(day.top);
        const top = [...day.top, result.points].sort((a, b) => b - a).slice(0, SEASON.bestPerDay);
        await S.set(dayKey, JSON.stringify({ top, n: day.n + 1 }), 3 * 86400);
        const delta = dayTotal(top) - before;
        if (delta > 0) {
          await S.zincr(`${K}:board`, delta, run.addr);
          if (info.crew) { await S.zincr(`${K}:crews`, delta, info.crew); await S.zincr(`${K}:crewsweek:${week}`, delta, info.crew); }
          if (run.mode === 'rift' && cupPhase(now) === 'live') { await S.zincr(`${K}:cup:${CUP.id}`, delta, run.addr); out.cupAdded = delta; }
        }
        out.counted = delta > 0;
        out.added = delta;
        // a run worth showing: its numbers are kept for the share card (api/run.js), under an id nobody can guess
        if (result.points > 0) {
          out.shareId = randomBytes(6).toString('hex');
          await S.set(`${K}:share:${out.shareId}`, JSON.stringify({ name, crew: info.crew, mode: run.mode, tier: result.tier, points: result.points, waves: result.waves, kills: result.kills, boss: result.boss, at: now }), 60 * 86400);
        }
        if (result.boss || result.points >= 1500) {
          await S.push(`${K}:feed`, JSON.stringify({ at: now, name, crew: info.crew, mode: run.mode, points: result.points, boss: result.boss, tier: result.tier }), 20);
        }
      }
      return res.status(200).json(out);
    }

    if (b.action === 'kills') {
      const n = Math.floor(Number(b.n) || 0);
      if (n < 1 || n > 20) return res.status(400).json({ error: 'Send 1 to 20.' });
      if (!open) return res.status(401).json({ error: 'Sign in with X so your Glitches count for the city.', needsSession: true });
      if (!(await S.setnx(`${K}:kr:${me}`, 15))) return res.status(429).json({ error: 'Slow down.' });
      return res.status(200).json({ cityCleared: await addGoal(me, n) });
    }

    // The raid's reward is counted here, not in the browser: one share each time The Whale fell this week, as far
    // as your own damage carries, and each share is handed out once.
    if (b.action === 'raidclaim') {
      if (!addr) return res.status(401).json({ error: 'Sign in with X to claim the raid reward.', needsSession: true });
      const week = utcWeek(now);
      const [dmg, dealt] = await Promise.all([S.get(`${K}:raid:${week}`), S.hget(`${K}:raidme:${week}`, addr)]);
      const due = Math.min(20, raidShares(raidState(dmg).cleared, Number(dealt || 0)));
      const had = Number(await S.hget(`${K}:raidclaimed:${week}`, addr) || 0);
      const n = due - had;
      if (n <= 0) return res.status(200).json({ shares: 0, week, claimed: had });
      const after = await S.hincr(`${K}:raidclaimed:${week}`, addr, n);
      if (after > due) { await S.hincr(`${K}:raidclaimed:${week}`, addr, -n); return res.status(200).json({ shares: 0, week, claimed: due }); } // two claims at once: one wins
      return res.status(200).json({ shares: n, week, claimed: after, reward: RAID.reward });
    }

    if (b.action === 'crew') {
      if (!addr) return res.status(401).json({ error: 'Sign in with X to join a crew.', needsSession: true });
      const tag = b.tag === '' ? '' : cleanTag(b.tag);
      if (b.tag !== '' && !tag) return res.status(400).json({ error: 'A crew tag is 2 to 5 letters or numbers.' });
      const info = await playerOf(addr, myName);
      // joining starts a wait before the next switch, so points can't be carried from crew to crew through a day
      if (tag && tag !== info.crew && !(await S.setnx(`${K}:crewcd:${addr}`, CREW_SWITCH_S))) return res.status(429).json({ error: 'You can change crews once every 12 hours.' });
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
