// Game Mode progress kept by X account (api/rpg-state.js with x-game-pass): the same builder on basecity.space and
// inside another site's window (Quadra's), whose storage is not this site's. Without KV: all in this process.
import assert from 'node:assert/strict';
delete process.env.KV_REST_API_URL; delete process.env.UPSTASH_REDIS_REST_URL;
const { _testAdd } = await import('../api/game-access.js');
const { default: handler } = await import('../api/rpg-state.js');
const call = async ({ method = 'POST', body, query = {}, pass } = {}) => {
  let status = 200, out;
  await handler({ method, body, query, headers: pass ? { 'x-game-pass': pass } : {} }, { setHeader() {}, status(c) { status = c; return this; }, json(j) { out = j; return this; } });
  return { status, body: out };
};
const ann = 'pass-ann-0123456789abcdefghij', annPhone = 'pass-ann-phone-0123456789abcd', bob = 'pass-bob-0123456789abcdefghij', wait = 'pass-wait-0123456789abcdefghi';
await _testAdd('x:1', { x: { id: '1', handle: 'ann' }, status: 'approved' }, ann);
await _testAdd('x:1', { x: { id: '1', handle: 'ann' }, status: 'approved' }, annPhone); // the same X account, another browser
await _testAdd('x:2', { x: { id: '2', handle: 'bob' }, status: 'approved' }, bob);
await _testAdd('x:3', { x: { id: '3', handle: 'wait' }, status: 'pending' }, wait);

// nothing saved yet: an empty answer, not an error
assert.deepEqual((await call({ method: 'GET', query: { x: '1' }, pass: ann })).body, { id: 'x:1', address: '', state: null }); // no wallet yet: kept under the X account
// a builder from basecity.space, saved with the pass
const city = { xp: 9000, silicon: 2896, chips: 1590, plot: { claimed: true, name: 'Ann HQ' }, passport: ['aero'], usdcReceipts: [{ itemId: 'pickaxe-3', txHash: '0x' + 'a'.repeat(64) }] };
const saved = await call({ body: { state: city }, pass: ann });
assert.equal(saved.status, 200); assert.equal(saved.body.id, 'x:1');
assert.equal(saved.body.state.xp, 9000); assert.equal(saved.body.state.silicon, 2896);
assert.equal(saved.body.state.tools.pickaxeLv, 1, 'a payment is never taken on the browser\'s word');
// the same X account in Quadra's window (another pass, empty storage) gets that builder
const there = (await call({ method: 'GET', query: { x: '1' }, pass: annPhone })).body;
assert.equal(there.id, 'x:1'); assert.equal(there.state.xp, 9000); assert.equal(there.state.plot.name, 'Ann HQ');
// and a save that claims less XP cannot take it away
assert.equal((await call({ body: { state: { ...city, xp: 10 } }, pass: annPhone })).body.state.xp, 9000);
// one X account never reads or writes another's
assert.equal((await call({ method: 'GET', query: { x: '1' }, pass: bob })).body.state, null);
// no pass, a made-up pass, or one the team has not let in: nothing
for (const pass of [undefined, 'made-up-pass-0123456789abcdef', wait]) {
  assert.equal((await call({ method: 'GET', query: { x: '1' }, pass })).status, 401);
}
for (const pass of ['made-up-pass-0123456789abcdef', wait]) assert.equal((await call({ body: { state: city }, pass })).status, 401);
assert.equal((await call({ body: { state: city } })).status, 400, 'no pass and no wallet: the wallet save asks for an address, as before');
// a wallet save is still a wallet save, with its signature
assert.equal((await call({ body: { address: '0x' + '1'.repeat(40), state: city }, pass: ann })).status, 401);
console.log('x-saves: ok');
