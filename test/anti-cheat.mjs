// The holes a script could use, each closed: made-up runs, the best-3 rule, the raid, the city goal, the guest
// list on the server, saves and paid colours, presence, the dashboard maker, the Flywheel's snapshot.
import assert from 'node:assert/strict';
import { maxKills, RAID_DAILY_CAP, GOAL_DAILY_CAP, RAID, CREW_SWITCH_S } from '../src/season-rules.js';
import handler, { resetMemory, deps as seasonDeps } from '../api/season.js';
import { openSession, sanitizeState, verifyTokenReceipt, verifyReceipt } from '../api/rpg-state.js';
import { _testAdd } from '../api/game-access.js';
import presence, { deps as presenceDeps, resetMemory as resetPresence } from '../api/city-presence.js';
import { publicUrl } from '../api/dash.js';
import { heldOwners } from '../src/flywheel-plan.js';
import { FX_SKINS } from '../src/game-world.js';
import { FREE_SKINS, TOKEN_SKINS } from '../src/shop-prices.js';
import { CONFIG } from '../src/config.js';

let clock = 1_800_000_000_000;
const realNow = Date.now;
Date.now = () => clock;
const call = async (method, { body, query, token, pass, ip = '1.1.1.1' } = {}, h = handler) => {
  let status = 200, out = null;
  const res = { setHeader() {}, status(s) { status = s; return this; }, json(j) { out = j; return this; } };
  await h({ method, body, query: query || {}, headers: { 'x-real-ip': ip, ...(token ? { 'x-rpg-token': token } : {}), ...(pass ? { 'x-game-pass': pass } : {}) } }, res);
  return { status, ...out };
};
const fullKills = maxKills('rift', 6);
// a whole run: start, wait, finish
const play = async (who, { kills = fullKills, waves = 6, boss = true, wait = 7 * 60e3, mode = 'rift', tier = 1 } = {}) => {
  clock += 10e3;
  const s = await call('POST', { body: { action: 'start', mode, tier }, ...who });
  clock += wait;
  return { start: s, ...(await call('POST', { body: { action: 'finish', runId: s.runId, kills, waves, boss }, ...who })) };
};

resetMemory();
seasonDeps.gated = () => true;
const P = { a: 'a'.repeat(43), b: 'b'.repeat(43), c: 'c'.repeat(43), wait: 'w'.repeat(43) };
await _testAdd('x:1', { x: { id: '1', handle: 'alice', name: 'Alice' }, status: 'approved' }, P.a);
await _testAdd('x:2', { x: { id: '2', handle: 'bob', name: 'Bob' }, status: 'approved' }, P.b);
await _testAdd('x:3', { x: { id: '3', handle: 'carol', name: 'Carol' }, status: 'approved' }, P.c);
await _testAdd('x:9', { x: { id: '9', handle: 'later', name: 'Later' }, status: 'pending' }, P.wait);
const A = { pass: P.a, ip: '10.0.0.1' }, B = { pass: P.b, ip: '10.0.0.2' }, C = { pass: P.c, ip: '10.0.0.3' };

// --- the guest list holds on the server: a wallet alone, a waiting pass or nobody moves nothing shared ---
const wallet = '0x' + 'd'.repeat(40);
const { token } = await openSession(wallet);
for (const who of [{ token, ip: '9.9.9.1' }, { pass: P.wait, ip: '9.9.9.2' }, { ip: '9.9.9.3' }]) {
  const r = await play(who);
  assert.equal(r.status, 200); assert.equal(r.counted, false, 'not on the board');
  assert.equal(r.raidHit, 0, 'no raid damage'); assert.equal(r.cityCleared, 0, 'nothing for the city goal');
  assert.equal((await call('POST', { body: { action: 'kills', n: 20 }, ...who })).status, 401);
  assert.equal((await call('POST', { body: { action: 'crew', tag: 'FAKE' }, ...who })).status, 401);
  assert.equal((await call('POST', { body: { action: 'raidclaim' }, ...who })).status, 401);
}
let v = await call('GET', {});
assert.equal(v.players.length, 0); assert.equal(v.raid.hp, RAID.hp); assert.equal(v.goal.cleared, 0);
assert.equal((await call('GET', { query: { address: wallet } })).me, null, 'a wallet address is not a way onto the board');

// --- an accepted player's run counts, and a tier still has to be opened ---
let r = await play(A);
assert.equal(r.counted, true); assert.ok(r.added > 2000); assert.equal(r.unlocked, 2);
const best = r.added;
assert.equal((await call('POST', { body: { action: 'start', mode: 'rift', tier: 5 }, ...B })).status, 403, 'tier 5 is closed to a new player');

// --- the best 3 of a day can't be reset by a pile of empty runs ---
await play(A); await play(A);
v = await call('GET', A);
assert.equal(v.me.points, best * 3);
for (let i = 0; i < 60; i++) await play(A, { kills: 0, waves: 0, boss: false, wait: 1000 });
r = await play(A);
assert.equal(r.added, 0, 'a fourth full run adds nothing once three are counted');
v = await call('GET', A);
assert.equal(v.me.points, best * 3, 'sixty empty runs changed nothing'); assert.equal(v.me.runsToday, 64);

// --- one open run per player: runs can't be stacked up and cashed in together ---
clock += 10e3;
const r1 = await call('POST', { body: { action: 'start', mode: 'rift' }, ...B });
clock += 10e3;
const r2 = await call('POST', { body: { action: 'start', mode: 'rift' }, ...B });
clock += 7 * 60e3;
assert.equal((await call('POST', { body: { action: 'finish', runId: r1.runId, kills: fullKills, waves: 6, boss: true }, ...B })).status, 404, 'the older run was dropped');
const both = await Promise.all([1, 2].map(() => call('POST', { body: { action: 'finish', runId: r2.runId, kills: fullKills, waves: 6, boss: true }, ...B })));
assert.deepEqual(both.map((x) => x.status).sort(), [200, 404], 'two finishes of one run: one counts');
assert.equal((await call('GET', B)).me.points, best);

// --- the raid: a day's ceiling for each player, and each share handed out once ---
v = await call('GET', B);
const dealtB = v.me.raidDealt;
assert.equal(dealtB, best);
let hitA = (await call('GET', A)).me.raidDealt;
assert.ok(hitA <= RAID_DAILY_CAP, 'a player\'s raid damage stops at the daily ceiling');
for (let i = 0; i < 12; i++) await play(A);
hitA = (await call('GET', A)).me.raidDealt;
assert.equal(hitA, RAID_DAILY_CAP);
v = await call('GET', {});
assert.equal(RAID.hp - v.raid.hp, RAID_DAILY_CAP + dealtB, 'the raid only took what the ceilings allow');
assert.equal(v.raid.cleared, 0);
assert.equal((await call('POST', { body: { action: 'raidclaim' }, ...A })).shares, 0, 'no share before The Whale falls');
r = await play(C); // carol's run brings it down (40,000)
for (let i = 0; i < 6 && (await call('GET', {})).raid.cleared < 1; i++) await play(C);
assert.equal((await call('GET', {})).raid.cleared, 1);
const claims = await Promise.all([1, 2, 3].map(() => call('POST', { body: { action: 'raidclaim' }, ...A })));
assert.equal(claims.reduce((n, c) => n + c.shares, 0), 1, 'three claims at once hand out one share');
assert.equal((await call('POST', { body: { action: 'raidclaim' }, ...A })).shares, 0, 'and it can\'t be claimed again');
assert.equal((await call('GET', A)).me.raidClaimed, 1);

// --- the city goal: one player can only add so much in a day ---
v = await call('GET', {});
const goalBefore = v.goal.cleared;
for (let i = 0; i < 40; i++) { clock += 16e3; await call('POST', { body: { action: 'kills', n: 20 }, ...B }); }
v = await call('GET', {});
assert.ok(v.goal.cleared - goalBefore <= GOAL_DAILY_CAP, 'quarry kills stop at the daily ceiling');
assert.ok(v.goal.cleared <= GOAL_DAILY_CAP * 3, 'three players, three ceilings');

// --- crews: no hopping, and a wallet name can't wear an @ ---
assert.equal((await call('POST', { body: { action: 'crew', tag: 'ONE' }, ...B })).crew, 'ONE');
assert.equal((await call('POST', { body: { action: 'crew', tag: 'TWO' }, ...B })).status, 429, 'no second crew the same day');
assert.equal((await call('POST', { body: { action: 'crew', tag: '' }, ...B })).crew, '', 'leaving is always allowed');
assert.equal((await call('POST', { body: { action: 'crew', tag: 'TWO' }, ...B })).status, 429, 'leaving and joining is still hopping');
clock += CREW_SWITCH_S * 1000 + 1000;
assert.equal((await call('POST', { body: { action: 'crew', tag: 'TWO' }, ...B })).crew, 'TWO');

// --- a declined player leaves the board at once ---
v = await call('GET', {});
assert.ok(v.players.some((p) => p.name === '@bob'));
await _testAdd('x:2', { x: { id: '2', handle: 'bob', name: 'Bob' }, status: 'rejected' });
clock += 6000;
v = await call('GET', {});
assert.ok(!v.players.some((p) => p.name === '@bob'), 'declined: gone from the board');
assert.equal(v.players[0].rank, 1);
assert.equal((await play(B)).counted, false, 'and their runs stop counting');

// --- what a wallet earned before moves to the X account that brings it, once ---
resetMemory();
seasonDeps.gated = () => false;
const w2 = '0x' + 'e'.repeat(40);
const { token: t2 } = await openSession(w2);
r = await play({ token: t2, ip: '8.8.8.8' });
assert.equal(r.counted, true); const old = r.added;
seasonDeps.gated = () => true;
await _testAdd('x:5', { x: { id: '5', handle: 'eve', name: 'Eve' }, status: 'approved' }, 'e'.repeat(43));
const E = { pass: 'e'.repeat(43), token: t2, ip: '8.8.8.8' };
r = await play(E, { kills: 4, waves: 1, boss: false, wait: 60e3 });
v = await call('GET', { pass: 'e'.repeat(43) });
assert.equal(v.me.points, old + r.added, 'the wallet\'s points came along'); assert.equal(v.me.tier, 2, 'and the open tier');
assert.equal(v.players.length, 1, 'one row, not two');
await play(E, { kills: 4, waves: 1, boss: false, wait: 60e3 });
assert.equal((await call('GET', { pass: 'e'.repeat(43) })).me.points, old + r.added * 2, 'moved once, not every time');

// --- a counted run has a share card with the numbers the board counted; a made-up id gets the game's own card ---
{
  const { default: runPage, runWords } = await import('../api/run.js');
  const { sharedRun } = await import('../api/season.js');
  const get = async (query) => { let status = 200, body = '', head = {}; await runPage({ query, headers: {} }, { setHeader(k, v) { head[k] = v; }, status(c) { status = c; return this; }, send(b) { body = b; return this; }, end() { return this; } }); return { status, body, head }; };
  const done = await play(E, { kills: 30, waves: 3, boss: false, wait: 3 * 60e3 });
  assert.match(done.shareId, /^[0-9a-f]{12}$/);
  const kept = await sharedRun(done.shareId);
  assert.equal(kept.points, done.points); assert.equal(kept.name, '@eve'); assert.equal(kept.waves, 3);
  assert.equal(runWords(kept).did, 'Cleared 3 of 6 waves');
  assert.equal(runWords({ mode: 'rift', tier: 3, boss: true, waves: 6, kills: 90 }).where, 'THE RIFT · TIER 3');
  let page = await get({ id: done.shareId });
  assert.ok(page.body.includes(`/api/run?id=${done.shareId}&amp;format=png`) && page.body.includes('@eve'), 'the page carries the run\'s own card');
  const png = await get({ id: done.shareId, format: 'png' });
  assert.equal(png.head['content-type'], 'image/png'); assert.ok(png.body.length > 20000 && png.body[1] === 0x50, 'a real PNG');
  page = await get({ id: 'f'.repeat(12) });
  assert.ok(page.body.includes('og-white/play.jpg') && !page.body.includes('format=png'), 'an unknown run shows the game\'s card');
  assert.equal((await get({ id: '<script>', format: 'png' })).status, 302);
  assert.equal((await play({ ip: '5.5.5.5' }, { kills: 4, waves: 1, boss: false, wait: 60e3 })).shareId, undefined, 'a run that is not on the board has no card');
}

// --- saves: paid colours need a checked payment, trophies and levels can't be typed in ---
assert.deepEqual(FX_SKINS.filter((k) => !k.usd).map((k) => k.id), FREE_SKINS, 'src/shop-prices.js matches FX_SKINS (earned)');
assert.deepEqual(Object.fromEntries(FX_SKINS.filter((k) => k.usd).map((k) => [k.id, k.usd])), TOKEN_SKINS, 'src/shop-prices.js matches FX_SKINS (paid)');
let st = sanitizeState({ skins: ['ice', 'gold', 'prism', 'mintgreen', 'made-up'], skin: 'prism', trophies: 500, xp: 999999, raidClaimed: ['3:1', '<b>', '3:1'] });
assert.deepEqual(st.skins, ['ice', 'gold'], 'a paid colour with no payment is not kept'); assert.equal(st.skin, 'ice');
assert.equal(st.trophies, 10); assert.deepEqual(st.raidClaimed, ['3:1']);
st = sanitizeState({ skins: ['prism'], skin: 'prism', trophies: 500 }, { ...st, updatedAt: clock - 1000 }, null, [{ id: 'prism', hash: '0x' + '1'.repeat(64), verified: true }]);
assert.ok(st.skins.includes('prism'), 'a paid colour with a checked payment stays, on every device'); assert.equal(st.skin, 'prism');
assert.equal(st.trophies, 13, 'trophies grow a few at a time');
// the head start can't be claimed again and again by saving fast
let s0 = sanitizeState({ xp: 1000 }); s0.updatedAt = clock;
for (let i = 0; i < 200; i++) { clock += 2000; s0 = sanitizeState({ xp: 999999 }, s0); s0.updatedAt = clock; }
assert.ok(s0.xp <= 1000 + 1000 + 2000 + 300, `400 seconds of fast saves earn 400 seconds of XP and one head start, not 200 of them (${s0.xp})`);

// a $BASECITY payment: from this wallet, to the vault, enough of it, used once
{
  const me = '0x' + 'f'.repeat(40), other = '0x' + '7'.repeat(40);
  const TOKEN = String(CONFIG.flywheel?.basecityToken || CONFIG.tokenAddress).toLowerCase(), VAULT = String(CONFIG.flywheel.contract).toLowerCase();
  const T = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef', pad = (a) => `0x${'0'.repeat(24)}${a.slice(2)}`;
  const rcpt = (from, to, amount, token = TOKEN, status = 'success') => async () => ({ status, logs: [{ address: token, topics: [T, pad(from), pad(to)], data: `0x${amount.toString(16)}` }] });
  const tokenUsd = async () => 0.001; // $2 = 2,000 tokens
  const tx = (n) => '0x' + String(n).repeat(64);
  const E18 = 10n ** 18n;
  assert.equal(await verifyTokenReceipt(me, { id: 'prism', hash: tx(1) }, { getReceipt: rcpt(me, VAULT, 1n * E18), tokenUsd }), false, 'one token is not $2');
  assert.equal(await verifyTokenReceipt(me, { id: 'prism', hash: tx(2) }, { getReceipt: rcpt(other, VAULT, 2000n * E18), tokenUsd }), false, 'someone else\'s payment');
  assert.equal(await verifyTokenReceipt(me, { id: 'prism', hash: tx(3) }, { getReceipt: rcpt(me, other, 2000n * E18), tokenUsd }), false, 'not to the vault');
  assert.equal(await verifyTokenReceipt(me, { id: 'prism', hash: tx(4) }, { getReceipt: rcpt(me, VAULT, 2000n * E18, other), tokenUsd }), false, 'another token');
  assert.equal(await verifyTokenReceipt(me, { id: 'prism', hash: tx(5) }, { getReceipt: rcpt(me, VAULT, 2000n * E18, TOKEN, 'reverted'), tokenUsd }), false, 'a failed payment');
  assert.equal(await verifyTokenReceipt(me, { id: 'prism', hash: tx(6) }, { getReceipt: rcpt(me, VAULT, 2000n * E18), tokenUsd: async () => { throw new Error('down'); } }), false, 'no price, no answer yet');
  assert.equal(await verifyTokenReceipt(me, { id: 'ice', hash: tx(6) }, { getReceipt: rcpt(me, VAULT, 2000n * E18), tokenUsd }), false, 'not a paid colour');
  assert.equal(await verifyTokenReceipt(me, { id: 'prism', hash: tx(6) }, { getReceipt: rcpt(me, VAULT, 2000n * E18), tokenUsd }), true);
  assert.equal(await verifyTokenReceipt(me, { id: 'prism', hash: tx(6) }, { getReceipt: rcpt(me, VAULT, 2000n * E18), tokenUsd }), true, 'asking again is fine');
  assert.equal(await verifyTokenReceipt(me, { id: 'solar', hash: tx(6) }, { getReceipt: rcpt(me, VAULT, 2000n * E18), tokenUsd }), false, 'one payment, one colour');
  // a USDC payment sent twice at once buys one thing
  const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913'.toLowerCase();
  const two = await Promise.all(['gold-statue', 'stock-tower'].map((itemId) => verifyReceipt(me, { itemId, txHash: tx(8) }, { getReceipt: rcpt(me, VAULT, 5_000_000n, USDC) })));
  assert.deepEqual(two.sort(), [false, true], 'two saves racing on one payment: one item');
}

// --- presence: a place belongs to an X sign-in; nobody else can move it, rename it or learn its key ---
{
  resetPresence();
  presenceDeps.gated = () => true;
  const at = (x) => ({ id: '11111111-1111-4111-8111-111111111111', x, z: 0, yaw: 0, shirt: 5, name: '@elon' });
  assert.equal((await call('POST', { body: at(1) }, presence)).status, 401, 'no pass, no place');
  await call('POST', { body: at(1), pass: P.a }, presence);
  let seen = await call('POST', { body: { ...at(2), id: '22222222-2222-4222-8222-222222222222' }, pass: P.c }, presence);
  assert.equal(seen.players.length, 1); assert.equal(seen.players[0].name, '@alice', 'the name is the X handle, whatever the browser sends');
  assert.ok(!JSON.stringify(seen.players).includes('1111'), 'the browser\'s id is never shown to others');
  // carol sends alice's browser id: she still only moves herself
  seen = await call('POST', { body: at(99), pass: P.c }, presence);
  assert.equal(seen.players.length, 1); assert.equal(seen.players[0].x, 1, 'alice has not moved');
  presenceDeps.gated = () => false;
  seen = await call('POST', { body: { ...at(3), id: '33333333-3333-4333-8333-333333333333' } }, presence);
  assert.ok(seen.players.every((p) => p.name.startsWith('@')), 'accepted players keep their handles');
  seen = await call('POST', { body: at(4), pass: P.a }, presence);
  assert.ok(seen.players.some((p) => p.name === 'elon'), 'without a sign-in a name can\'t wear an @');
}

// --- the dashboard maker only reads the public web ---
for (const bad of ['http://localhost/x', 'http://127.0.0.1/', 'http://169.254.169.254/latest/meta-data', 'http://10.0.0.5/', 'http://192.168.1.1/', 'http://[::1]/', 'ftp://example.com/', 'http://user:pw@example.com/', 'http://example.com:8080/', 'http://db.internal/']) {
  await assert.rejects(publicUrl(bad), undefined, bad);
}
assert.equal((await publicUrl('https://1.1.1.1/a')).hostname, '1.1.1.1');

// --- the Flywheel pays an NFT only to a wallet that already held it at the snapshot before ---
assert.deepEqual(heldOwners({ 1: '0xa', 2: '0xa', 3: '0xb' }, null), {}, 'the first snapshot pays nobody');
assert.deepEqual(heldOwners({ 1: '0xa', 2: '0xc', 3: '0xb', 4: '0xd' }, { 1: '0xa', 2: '0xa', 3: '0xb' }), { '0xa': 1, '0xb': 1 }, 'bought since the snapshot: not paid this time');

Date.now = realNow;
console.log('anti-cheat ok');
