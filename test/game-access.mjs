// The email that opens Game Mode (api/game-access.js): who gets in, what is refused, and what is kept.
import assert from 'node:assert/strict';
process.env.KV_REST_API_URL = 'https://kv.test';
process.env.KV_REST_API_TOKEN = 't';
const hash = new Map(), counts = new Map();
let broken = false;
globalThis.fetch = async (_url, { body }) => {
  const [cmd, key, ...a] = JSON.parse(body);
  let result;
  if (broken) return { json: async () => ({ error: 'ERR' }) };
  if (cmd === 'INCR') { result = (counts.get(key) || 0) + 1; counts.set(key, result); }
  if (cmd === 'EXPIRE') result = 1;
  if (cmd === 'HSET') { result = hash.has(a[0]) ? 0 : 1; hash.set(a[0], a[1]); }
  if (cmd === 'HGET') result = hash.get(a[0]) ?? null;
  if (cmd === 'HGETALL') result = [...hash].flat();
  return { json: async () => ({ result }) };
};
const { default: handler, cleanEmail } = await import('../api/game-access.js');
const call = async (body, { method = 'POST', ip = '1.1.1.1', key } = {}) => {
  let status = 200, out;
  await handler({ method, body, headers: { 'x-real-ip': ip, ...(key && { authorization: `Bearer ${key}` }) } }, { setHeader() {}, status(c) { status = c; return this; }, json(j) { out = j; return this; } });
  return { status, body: out };
};

assert.equal(cleanEmail('  Ann.Lee+city@Example.CO '), 'ann.lee+city@example.co');
for (const x of ['', 'a', 'a@b', 'a b@c.com', 'a@b..com', '<x@y.com>', 'a@b.com,c@d.com', `${'a'.repeat(65)}@b.com`, 5, null, { $ne: 1 }]) assert.equal(cleanEmail(x), null, String(x));

const ADMIN = 'test-admin-key-0123456789abcdef';
const ann = (await call({ email: 'Ann@example.com' })).body;
assert.equal(ann.status, 'pending');
assert.ok(ann.pass.length >= 40);
assert.ok(![...hash].flat().join().includes(ann.pass), 'the pass itself is never stored');
const status = async (pass) => (await call({ pass })).body.status;
assert.equal(await status(ann.pass), 'pending', 'asking does not open the game');

// only the team reads the list or answers
assert.equal((await call(null, { method: 'GET', key: ADMIN })).status, 503, 'closed until the key is set');
process.env.GAME_ADMIN_KEY = 'short';
assert.equal((await call(null, { method: 'GET', key: 'short' })).status, 503, 'a guessable key does not count');
process.env.GAME_ADMIN_KEY = ADMIN;
const id = [...hash.keys()][0];
for (const key of [undefined, 'wrong', `${ADMIN}x`]) assert.equal((await call(null, { method: 'GET', key })).status, 401);
assert.equal((await call({ id, decision: 'approved' }, { key: 'wrong' })).status, 401);
assert.equal((await call({ id, decision: 'approved' })).status, 400, 'a visitor cannot accept themselves');
assert.equal(await status(ann.pass), 'pending');

const { requests } = (await call(null, { method: 'GET', key: ADMIN })).body;
assert.equal(requests.length, 1);
assert.equal(requests[0].email, 'ann@example.com');
assert.equal((await call({ id, decision: 'maybe' }, { key: ADMIN })).status, 400);
assert.equal((await call({ id: 'nope', decision: 'approved' }, { key: ADMIN })).status, 404);
assert.equal((await call({ id, decision: 'approved' }, { key: ADMIN })).body.request.status, 'approved');
assert.equal(await status(ann.pass), 'approved');

// somebody else typing an accepted email waits like anyone
const thief = (await call({ email: 'ann@example.com' })).body;
assert.equal(thief.status, 'pending');
assert.equal(await status(thief.pass), 'pending');
await call({ id, decision: 'rejected' }, { key: ADMIN });
assert.equal(await status(ann.pass), 'rejected', 'access can be taken back');
for (const pass of ['nope', 5, null, {}, 'x'.repeat(200), id]) assert.equal((await call({ pass })).status, 404);

assert.equal((await call({ email: 'nope' })).status, 400);
assert.equal((await call(undefined)).status, 400);
assert.equal((await call(null, { method: 'DELETE' })).status, 405);

for (let i = 0; i < 20; i++) assert.equal((await call({ email: `p${i}@example.com` }, { ip: '2.2.2.2' })).status, 200);
assert.equal((await call({ email: 'p21@example.com' }, { ip: '2.2.2.2' })).status, 429);
assert.equal((await call({ email: 'q@example.com' }, { ip: '3.3.3.3' })).status, 200);

broken = true;
assert.equal((await call({ email: 'lost@example.com' }, { ip: '4.4.4.4' })).status, 503);
assert.equal((await call({ pass: ann.pass })).status, 503, 'a storage error is not "no such request"');
assert.equal((await call(null, { method: 'GET', key: ADMIN })).status, 503, 'nor an empty list');
console.log('game-access: ok');
