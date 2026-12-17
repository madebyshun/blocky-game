import { KEY_BASE, kvPipe, useKv } from './_store.js';

const ttlMs = 12000;
const capacity = 32;
const local = new Map();
const key = `${KEY_BASE}:{city-presence}`;
const updateRoster = `
local expired = redis.call('ZRANGEBYSCORE', KEYS[1], '-inf', ARGV[1])
for _, id in ipairs(expired) do redis.call('HDEL', KEYS[2], id) end
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', ARGV[1])
redis.call('ZADD', KEYS[1], ARGV[2], ARGV[3])
redis.call('HSET', KEYS[2], ARGV[3], ARGV[4])
local excess = redis.call('ZCARD', KEYS[1]) - tonumber(ARGV[5])
if excess > 0 then
  local oldest = redis.call('ZRANGE', KEYS[1], 0, excess - 1)
  for _, id in ipairs(oldest) do redis.call('HDEL', KEYS[2], id) end
  redis.call('ZREMRANGEBYRANK', KEYS[1], 0, excess - 1)
end
redis.call('EXPIRE', KEYS[1], 30)
redis.call('EXPIRE', KEYS[2], 30)
return redis.call('HVALS', KEYS[2])`;

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const { id, x, z, yaw, shirt } = req.body || {};
  // the whole city (10 rings of lots) and the Rift, which floats off the map
  if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id) ||
      ![x, z, yaw, shirt].every(Number.isFinite) ||
      Math.abs(x) > 140 || Math.abs(z) > 140 || Math.abs(yaw) > 8 ||
      !Number.isInteger(shirt) || shirt < 0 || shirt > 0xffffff) {
    return res.status(400).json({ error: 'Invalid player location' });
  }
  const b = req.body;
  const player = {
    id, x, z, yaw, shirt,
    name: String(b.name || '').replace(/[<>"'`]/g, '').trim().slice(0, 18),
    crew: String(b.crew || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5),
    act: [0, 1, 2, 3].includes(b.act) ? b.act : 0, // 1 gm, 2 fighting, 3 in the Rift
    actAt: Number.isFinite(b.actAt) ? Math.floor(b.actAt) % 1e9 : 0,
  };
  const now = Date.now();
  try {
    if (useKv()) {
      const [entries] = await kvPipe([['EVAL', updateRoster, 2, `${key}:time`, `${key}:players`,
        now - ttlMs, now, id, JSON.stringify(player), capacity]]);
      return res.status(200).json({ players: entries.map((record) => JSON.parse(record)).filter((peer) => peer.id !== id) });
    }
    for (const [peer, entry] of local) if (entry.until <= now) local.delete(peer);
    local.delete(id);
    local.set(id, { player, until: now + ttlMs });
    if (local.size > capacity) local.delete(local.keys().next().value);
    return res.status(200).json({ players: [...local.values()].map((entry) => entry.player).filter((peer) => peer.id !== id) });
  } catch {
    return res.status(503).json({ error: 'Player presence temporarily unavailable' });
  }
}
