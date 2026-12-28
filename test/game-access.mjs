// The X sign-in that opens Game Mode (api/game-access.js): who gets in, what is refused, and what is kept.
import assert from 'node:assert/strict';
process.env.KV_REST_API_URL = 'https://kv.test';
process.env.KV_REST_API_TOKEN = 't';
process.env.VITE_PRIVY_APP_ID = 'app1';
const hash = new Map(), counts = new Map(), people = new Map(); // people: token -> the user Privy answers
let broken = false, privy = 'up', asked = [];
const jwt = (claims) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s${Math.random().toString(36).slice(2)}`;
globalThis.fetch = async (url, { body, headers } = {}) => {
  if (String(url).startsWith('https://auth.privy.io/')) {
    asked.push(headers);
    if (privy === 'down') return { ok: false, status: 500 };
    const user = people.get(headers.authorization.slice(7));
    return user ? { ok: true, status: 200, json: async () => ({ user }) } : { ok: false, status: 401 };
  }
  const [cmd, key, ...a] = JSON.parse(body);
  let result;
  if (broken) return { json: async () => ({ error: 'ERR' }) };
  if (cmd === 'INCR') { result = (counts.get(key) || 0) + 1; counts.set(key, result); }
  if (cmd === 'EXPIRE') result = 1;
  if (cmd === 'HSET') { result = hash.has(a[0]) ? 0 : 1; hash.set(a[0], a[1]); }
  if (cmd === 'HGET') result = hash.get(a[0]) ?? null;
  if (cmd === 'HGETALL') result = [...hash].flat();
  if (cmd === 'HDEL') result = hash.delete(a[0]) ? 1 : 0;
  return { json: async () => ({ result }) };
};
const { default: handler, xProfile } = await import('../api/game-access.js');
const call = async (body, { method = 'POST', ip = '1.1.1.1', key } = {}) => {
  let status = 200, out;
  await handler({ method, body, headers: { 'x-real-ip': ip, ...(key && { authorization: `Bearer ${key}` }) } }, { setHeader() {}, status(c) { status = c; return this; }, json(j) { out = j; return this; } });
  return { status, body: out };
};
const wallet = '0x' + 'A'.repeat(40);
const xUser = (n, over = {}) => ({ id: `did:privy:${n}`, linked_accounts: [
  { type: 'twitter_oauth', subject: String(n), username: `user_${n}`, name: `User ${n}`, profile_picture_url: 'https://pbs.twimg.com/profile_images/1/a_normal.jpg', ...over }, { type: 'wallet', address: wallet }] });
const signIn = (user, claims = {}) => { const t = jwt({ aud: 'app1', sub: user.id, ...claims }); people.set(t, user); return t; };

// what is kept of a profile
assert.deepEqual(xProfile(xUser(7)), { x: { id: '7', handle: 'user_7', name: 'User 7', avatar: 'https://pbs.twimg.com/profile_images/1/a_normal.jpg' }, wallet });
assert.equal(xProfile({ linked_accounts: [{ type: 'email', address: 'a@b.co' }] }), null, 'an email sign-in is not an X account');
assert.equal(xProfile(xUser('7; DROP')), null); assert.equal(xProfile(null), null);
const odd = xProfile(xUser(8, { username: '"><img>', name: 'a‮b\n', profile_picture_url: 'javascript:alert(1)' })).x;
assert.deepEqual([odd.handle, odd.name, odd.avatar], ['', 'ab', '']);

const ADMIN = 'test-admin-key-0123456789abcdef';
const ann = (await call({ token: signIn(xUser(1)) })).body;
assert.equal(ann.status, 'pending'); assert.equal(ann.handle, 'user_1');
assert.ok(ann.pass.length >= 40);
assert.ok(![...hash].flat().join().includes(ann.pass), 'the pass itself is never stored');
assert.equal(asked[0]['privy-app-id'], 'app1');
const status = async (pass) => (await call({ pass })).body.status;
assert.equal(await status(ann.pass), 'pending', 'asking does not open the game');
assert.deepEqual((await call({ pass: ann.pass })).body, { status: 'pending', handle: 'user_1', name: 'User 1', avatar: 'https://pbs.twimg.com/profile_images/1/a_normal.jpg', wallet }, 'their own pass and their own wallet, nothing more');

// nobody gets on the list by claiming to be somebody
const size = hash.size;
for (const token of ['', 'a.b', 'x'.repeat(5000), jwt({ aud: 'app1', sub: 'did:privy:1' })]) assert.equal((await call({ token })).status, 401, 'a made-up token');
assert.equal((await call({ token: signIn(xUser(1), { aud: 'app2' }) })).status, 401, 'a sign-in to another app');
assert.equal((await call({ token: signIn(xUser(1), { sub: 'did:privy:9' }) })).status, 401);
assert.equal((await call({ token: signIn({ id: 'did:privy:5', linked_accounts: [] }) })).status, 403, 'no X account');
for (const body of [{ token: 5 }, { email: 'a@b.co' }, { x: { id: '1', handle: 'elon' } }, undefined]) assert.equal((await call(body, { ip: '1.1.1.2' })).status, 400);
assert.equal(hash.size, size);

// only the team reads the list or answers
assert.equal((await call(null, { method: 'GET', key: ADMIN })).status, 503, 'closed until the key is set');
process.env.GAME_ADMIN_KEY = 'short';
assert.equal((await call(null, { method: 'GET', key: 'short' })).status, 503, 'a guessable key does not count');
process.env.GAME_ADMIN_KEY = ADMIN;
const id = 'x:1';
for (const key of [undefined, 'wrong', `${ADMIN}x`]) assert.equal((await call(null, { method: 'GET', key })).status, 401);
assert.equal((await call({ id, decision: 'approved' }, { key: 'wrong' })).status, 401);
assert.equal((await call({ id, decision: 'approved' })).status, 400, 'a visitor cannot accept themselves');
assert.equal(await status(ann.pass), 'pending');
const { requests } = (await call(null, { method: 'GET', key: ADMIN })).body;
assert.equal(requests.length, 1, 'passes are not people');
assert.equal(requests[0].x.handle, 'user_1'); assert.equal(requests[0].wallet, wallet);
assert.equal((await call({ id, decision: 'maybe' }, { key: ADMIN })).status, 400);
for (const no of ['nope', [...hash.keys()].find((k) => !k.startsWith('x:'))]) assert.equal((await call({ id: no, decision: 'approved' }, { key: ADMIN })).status, 404);
assert.equal((await call({ id, decision: 'approved' }, { key: ADMIN })).body.request.status, 'approved');
assert.equal(await status(ann.pass), 'approved');

// the same X account on another device is the same person; a new name is picked up, the answer stays
const phone = (await call({ token: signIn(xUser(1, { username: 'ann_new' })) })).body;
assert.equal(phone.status, 'approved'); assert.equal(await status(phone.pass), 'approved'); assert.equal(await status(ann.pass), 'approved');
const after = (await call(null, { method: 'GET', key: ADMIN })).body.requests;
assert.equal(after.length, 1); assert.equal(after[0].x.handle, 'ann_new'); assert.equal(after[0].at, requests[0].at);
await call({ id, decision: 'rejected' }, { key: ADMIN });
assert.equal(await status(phone.pass), 'rejected', 'access can be taken back, everywhere');
assert.equal((await call({ token: signIn(xUser(1)) })).body.status, 'rejected', 'and signing in again does not undo it');
assert.equal((await call({ token: signIn(xUser(2)) }, { ip: '1.1.1.3' })).body.status, 'pending', 'somebody else waits');
for (const pass of ['nope', 5, null, {}, 'x'.repeat(200), id]) assert.equal((await call({ pass })).status, 404);

// people accepted when the door asked for an email stay in
const { createHash } = await import('node:crypto');
hash.set(createHash('sha256').update('old-pass').digest('hex'), JSON.stringify({ email: 'old@example.com', at: '2026-01-01', status: 'approved' }));
assert.equal(await status('old-pass'), 'approved');

assert.equal((await call(null, { method: 'DELETE' })).status, 405);
for (let i = 0; i < 20; i++) assert.equal((await call({ token: signIn(xUser(100 + i)) }, { ip: '2.2.2.2' })).status, 200);
assert.equal((await call({ token: signIn(xUser(150)) }, { ip: '2.2.2.2' })).status, 429);
assert.equal((await call({ token: signIn(xUser(151)) }, { ip: '3.3.3.3' })).status, 200);

// a BaseCity inside another site's window (Quadra's) signs in from a window of its own, then collects its pass with a claim
const claim = 'c'.repeat(64), other = 'd'.repeat(64);
assert.equal((await call({ claim }, { ip: '5.5.5.5' })).status, 404, 'nothing yet: it waits');
for (const bad of ['short', 5, 'C'.repeat(64), `${claim}0`]) assert.equal((await call({ claim: bad })).status, 400, 'only a claim this page could have made');
for (const bad of ['short', 5]) assert.equal((await call({ token: signIn(xUser(170)), claim: bad }, { ip: '5.5.5.6' })).status, 400);
const popup = (await call({ token: signIn(xUser(170)), claim }, { ip: '5.5.5.5' })).body;
assert.equal(popup.status, 'pending'); assert.ok(popup.pass, 'the sign-in window gets a pass too');
assert.ok(![...hash.keys()].some((k) => k.includes(claim)), 'the claim itself is never stored');
assert.equal((await call({ claim: other })).status, 404, 'another claim gets nothing');
const framedPass = (await call({ claim })).body;
assert.equal(framedPass.status, 'pending'); assert.equal(framedPass.handle, 'user_170');
assert.notEqual(framedPass.pass, popup.pass, 'the frame gets a pass of its own');
assert.ok(![...hash].flat().join().includes(framedPass.pass), 'and only its hash is kept');
assert.equal(await status(framedPass.pass), 'pending');
assert.equal((await call({ claim })).status, 404, 'a claim is spent once');
await call({ id: 'x:170', decision: 'approved' }, { key: ADMIN });
assert.equal(await status(framedPass.pass), 'approved', 'the team\'s answer reaches the framed game');
assert.equal((await call(null, { method: 'GET', key: ADMIN })).body.requests.filter((r) => r.x?.id === '170').length, 1, 'a claim is not a person on the list');
// a claim the sign-in window left too long ago
const late = 'e'.repeat(64);
await call({ token: signIn(xUser(171)), claim: late }, { ip: '5.5.5.7' });
const lateKey = [...hash.keys()].find((k) => k.startsWith('claim:'));
hash.set(lateKey, JSON.stringify({ ...JSON.parse(hash.get(lateKey)), exp: new Date(Date.now() - 1000).toISOString() }));
assert.equal((await call({ claim: late })).status, 404, 'after ten minutes a claim gives nothing');

const log = console.error; console.error = () => {};
privy = 'down';
assert.equal((await call({ token: signIn(xUser(160)) }, { ip: '4.4.4.4' })).status, 503, 'Privy being down is not "sign in again"');
privy = 'up'; broken = true; console.error = log;
assert.equal((await call({ token: signIn(xUser(161)) }, { ip: '4.4.4.4' })).status, 503);
assert.equal((await call({ pass: ann.pass })).status, 503, 'a storage error is not "no such request"');
assert.equal((await call(null, { method: 'GET', key: ADMIN })).status, 503, 'nor an empty list');
assert.equal((await call({ claim })).status, 503, 'nor "still waiting"');
console.log('game-access: ok');
