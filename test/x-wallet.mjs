// Signing in with X makes the player a Base wallet, and Game Mode progress is kept under that wallet's address
// (api/rpg-state.js with x-game-pass). X only says who the player is. Without KV: all in this process.
import assert from 'node:assert/strict';
delete process.env.KV_REST_API_URL; delete process.env.UPSTASH_REDIS_REST_URL;
const { _testAdd, xProfile, passPlayer } = await import('../api/game-access.js');
const { default: handler } = await import('../api/rpg-state.js');
const call = async ({ method = 'POST', body, query = {}, pass } = {}) => {
  let status = 200, out;
  await handler({ method, body, query, headers: pass ? { 'x-game-pass': pass } : {} }, { setHeader() {}, status(c) { status = c; return this; }, json(j) { out = j; return this; } });
  return { status, body: out };
};
const W1 = '0x' + 'Ab'.repeat(20), w1 = W1.toLowerCase(), W2 = '0x' + '2'.repeat(40);

// ---- which wallet is the player's: the one Privy made, before one they linked themself; never a Solana one
const acct = (over) => ({ type: 'twitter_oauth', subject: '77', username: 'ann', name: 'Ann', ...over });
const linked = { type: 'wallet', address: W2, wallet_client_type: 'metamask', chain_type: 'ethereum' };
const made = { type: 'wallet', address: W1, wallet_client_type: 'privy', connector_type: 'embedded', chain_type: 'ethereum' };
assert.equal(xProfile({ linked_accounts: [acct(), linked, made] }).wallet, W1, 'the wallet made at sign-in comes first');
assert.equal(xProfile({ linked_accounts: [acct(), linked] }).wallet, W2, 'a linked wallet when there is no other');
assert.equal(xProfile({ linked_accounts: [acct(), { type: 'wallet', address: 'So1anaAddr', chain_type: 'solana' }] }).wallet, '');
assert.equal(xProfile({ linked_accounts: [acct()] }).wallet, '', 'no wallet yet is not an error');

// ---- a player with a wallet: saved under the wallet's address
const ann = 'pass-ann-0123456789abcdefghij', annFrame = 'pass-ann-frame-0123456789abcd', bob = 'pass-bob-0123456789abcdefghij';
await _testAdd('x:1', { x: { id: '1', handle: 'ann' }, wallet: W1, status: 'approved' }, ann);
await _testAdd('x:1', { x: { id: '1', handle: 'ann' }, wallet: W1, status: 'approved' }, annFrame); // the same player inside Quadra's window
assert.equal((await passPlayer(ann)).wallet, w1);
assert.deepEqual((await call({ method: 'GET', query: { x: '1' }, pass: ann })).body, { id: 'x:1', address: w1, state: null });
const city = { xp: 9000, silicon: 2896, chips: 1590, plot: { claimed: true, name: 'Ann HQ' }, passport: ['aero'] };
const saved = await call({ body: { state: city }, pass: ann });
assert.equal(saved.status, 200); assert.equal(saved.body.address, w1); assert.equal(saved.body.state.xp, 9000);
// it is the wallet's own save: anyone reading that address sees it, as with every wallet save
assert.equal((await call({ method: 'GET', query: { address: W1 } })).body.state.xp, 9000);
// the same player in another window, with another pass, gets that builder; less XP cannot take it away
assert.equal((await call({ method: 'GET', query: { x: '1' }, pass: annFrame })).body.state.plot.name, 'Ann HQ');
assert.equal((await call({ body: { state: { ...city, xp: 10 } }, pass: annFrame })).body.state.xp, 9000);
// and the player is on Top Citizens under the wallet, by their X handle
const row = (await call({ method: 'GET', query: { leaderboard: '1' } })).body.leaders.find((l) => l.address === w1);
assert.equal(row?.name, '@ann'); assert.equal(row.xp, 9000);

// ---- a player accepted before wallets: kept under the X account, then moved to the wallet when it appears
await _testAdd('x:2', { x: { id: '2', handle: 'bob' }, status: 'approved' }, bob);
const early = await call({ body: { state: { xp: 500, silicon: 40 } }, pass: bob });
assert.equal(early.body.id, 'x:2'); assert.equal(early.body.address, '', 'no wallet yet: nothing is lost, it waits under the X account');
await _testAdd('x:2', { x: { id: '2', handle: 'bob' }, wallet: W2, status: 'approved' }, bob); // signed in again: the wallet was made
const moved = await call({ method: 'GET', query: { x: '1' }, pass: bob });
assert.equal(moved.body.address, W2); assert.equal(moved.body.state.xp, 500, 'the save came along');
assert.equal((await call({ method: 'GET', query: { address: W2 } })).body.state.xp, 500);
// moved, not copied: the old key is empty, so it can never overwrite the wallet later
await _testAdd('x:2', { x: { id: '2', handle: 'bob' }, status: 'approved' }, bob);
assert.equal((await call({ method: 'GET', query: { x: '1' }, pass: bob })).body.state, null);
// a wallet that already held progress keeps the better of both
await _testAdd('x:2', { x: { id: '2', handle: 'bob' }, status: 'approved' }, bob);
await call({ body: { state: { xp: 100 } }, pass: bob }); // under x:2 again
await _testAdd('x:2', { x: { id: '2', handle: 'bob' }, wallet: W2, status: 'approved' }, bob);
assert.equal((await call({ method: 'GET', query: { x: '1' }, pass: bob })).body.state.xp, 500);

// ---- one player never reads or writes another's, and no pass is no save
assert.equal((await call({ body: { state: { xp: 99999 } }, pass: bob })).body.address, W2);
assert.equal((await call({ method: 'GET', query: { address: W1 } })).body.state.xp, 9000);
assert.equal((await call({ method: 'GET', query: { x: '1' }, pass: 'made-up-pass-0123456789abcdef' })).status, 401);
// a wallet save by address still needs the wallet's own signature
assert.equal((await call({ body: { address: W1, state: { xp: 1 } }, pass: bob })).status, 401);
console.log('x-wallet: ok');
