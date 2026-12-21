// Season scoring (src/season-rules.js), the season API in memory (api/season.js), and save limits (api/rpg-state.js).
import assert from 'node:assert/strict';
import { MODES, waveMix, maxKills, scoreRun, dayTotal, cleanTag, cleanName } from '../src/season-rules.js';
import handler, { resetMemory } from '../api/season.js';
import { openSession, sanitizeState } from '../api/rpg-state.js';
import { _testAdd } from '../api/game-access.js';

// --- rules ---
assert.equal(dayTotal([100, 900, 50, 700, 300]), 1900, 'only the best 3 of a day count');
assert.equal(cleanTag('  base!'), 'BASE'); assert.equal(cleanTag('x'), ''); assert.equal(cleanTag('TOOLONG'), 'TOOLO');
assert.equal(cleanName('<b>Neo</b>'), 'bNeo/b');
for (const mode of Object.keys(MODES)) for (let w = 1; w <= MODES[mode].waves; w++) assert.ok(waveMix(mode, w).every((n) => n >= 0));
const full = { mode: 'rift', kills: maxKills('rift', 6), waves: 6, boss: true, durationMs: 6 * 60e3 };
const ok = scoreRun(full);
assert.equal(ok.ok, true);
assert.equal(ok.points, full.kills * 10 + 600 + 1000 + 250);
assert.equal(scoreRun({ ...full, durationMs: 20e3 }).ok, false, 'six waves in 20 seconds is not possible');
assert.equal(scoreRun({ ...full, kills: full.kills + 1 }).ok, false, 'more kills than the waves hold');
assert.equal(scoreRun({ ...full, waves: 5 }).ok, false, 'the boss is only in the last wave');
assert.equal(scoreRun({ mode: 'night', kills: 0, waves: 0, boss: false, durationMs: 5e3 }).ok, true, 'giving up early is a valid zero');
assert.equal(scoreRun({ mode: 'pvp', kills: 1, waves: 1, durationMs: 60e3 }).ok, false);

// --- API, in memory ---
let clock = 1_800_000_000_000;
const realNow = Date.now;
Date.now = () => clock;
const call = async (method, { body, query, token, pass, ip = '1.1.1.1' } = {}) => {
  let status = 200, out = null;
  const res = { setHeader() {}, status(s) { status = s; return this; }, json(j) { out = j; return this; } };
  await handler({ method, body, query: query || {}, headers: { 'x-real-ip': ip, ...(token ? { 'x-rpg-token': token } : {}), ...(pass ? { 'x-game-pass': pass } : {}) } }, res);
  return { status, ...out };
};
resetMemory();
const addr = '0x' + 'a'.repeat(40);
const { token } = await openSession(addr);

let r = await call('POST', { body: { action: 'crew', tag: 'BASE', name: 'Base Crew' } });
assert.equal(r.status, 401, 'a crew needs a signed-in wallet');
r = await call('POST', { body: { action: 'crew', tag: 'BASE', name: 'Base Crew' }, token });
assert.equal(r.crew, 'BASE');

r = await call('POST', { body: { action: 'start', mode: 'rift' }, token });
assert.ok(r.runId);
const runId = r.runId;
assert.equal((await call('POST', { body: { action: 'start', mode: 'rift' }, token })).status, 429, 'one run at a time');
clock += 10e3;
r = await call('POST', { body: { action: 'finish', runId, kills: full.kills, waves: 6, boss: true }, token });
assert.equal(r.status, 422, 'the server times the run itself');
r = await call('POST', { body: { action: 'start', mode: 'rift' }, token });
const run2 = r.runId;
clock += 7 * 60e3;
r = await call('POST', { body: { action: 'finish', runId: run2, kills: full.kills, waves: 6, boss: true, name: 'Neo' }, token });
assert.equal(r.status, 200); assert.equal(r.counted, true); assert.equal(r.added, ok.points);
assert.equal((await call('POST', { body: { action: 'finish', runId: run2, kills: 1, waves: 1 }, token })).status, 404, 'a run counts once');

// a guest's run helps the city goal but is not on the board
r = await call('POST', { body: { action: 'start', mode: 'night' }, ip: '2.2.2.2' });
clock += 3 * 60e3;
r = await call('POST', { body: { action: 'finish', runId: r.runId, kills: 10, waves: 3 }, ip: '2.2.2.2' });
assert.equal(r.counted, false);
assert.equal((await call('POST', { body: { action: 'finish', runId: run2, kills: 1, waves: 1 }, ip: '3.3.3.3' })).status, 404, 'nobody finishes another player\'s run');

r = await call('POST', { body: { action: 'kills', n: 5 } });
assert.equal(r.status, 200);
assert.equal((await call('POST', { body: { action: 'kills', n: 5 } })).status, 429, 'quarry kills are rate limited');

const v = await call('GET', { query: { address: addr } });
assert.equal(v.players[0].name, 'Neo'); assert.equal(v.players[0].points, ok.points); assert.equal(v.players[0].you, true);
assert.equal(v.crews[0].tag, 'BASE'); assert.equal(v.crews[0].points, ok.points);
assert.equal(v.goal.cleared, full.kills + 10 + 5);
assert.equal(v.feed[0].boss, true);
assert.equal(v.me.todayCounted, ok.points);

// --- an accepted X player counts with their game pass, no wallet; a waiting one does not ---
const xPass = 'p'.repeat(43), waitPass = 'w'.repeat(43);
await _testAdd('x:42', { x: { id: '42', handle: 'neo_base', name: 'Neo' }, status: 'approved' }, xPass);
await _testAdd('x:43', { x: { id: '43', handle: 'later', name: 'Later' }, status: 'pending' }, waitPass);
r = await call('POST', { body: { action: 'crew', tag: 'XCREW' }, pass: xPass, ip: '4.4.4.4' });
assert.equal(r.crew, 'XCREW', 'an X player can join a crew');
assert.equal((await call('POST', { body: { action: 'crew', tag: 'NOPE' }, pass: waitPass, ip: '5.5.5.5' })).status, 401, 'a pass still waiting for approval is not signed in');
r = await call('POST', { body: { action: 'start', mode: 'rift' }, pass: xPass, ip: '4.4.4.4' });
assert.equal(r.signedIn, true);
clock += 2 * 60e3;
r = await call('POST', { body: { action: 'finish', runId: r.runId, kills: 4, waves: 1, name: 'Elon' }, pass: xPass, ip: '6.6.6.6' });
assert.equal(r.status, 200, 'the run follows the pass, not the network'); assert.equal(r.counted, true);
let xv = await call('GET', { pass: xPass });
assert.equal(xv.signedIn, true); assert.equal(xv.me.name, '@neo_base', 'an X player shows as their handle, whatever name the game sends');
assert.equal(xv.me.crew, 'XCREW'); assert.ok(xv.me.points > 0);
assert.ok(xv.players.some((p) => p.name === '@neo_base' && p.you));
// a first-time X player with no crew is on the public board by handle too
const p2 = 'q'.repeat(43);
await _testAdd('x:44', { x: { id: '44', handle: 'fresh_one', name: 'Fresh' }, status: 'approved' }, p2);
r = await call('POST', { body: { action: 'start', mode: 'rift' }, pass: p2, ip: '7.7.7.7' });
clock += 2 * 60e3;
await call('POST', { body: { action: 'finish', runId: r.runId, kills: 4, waves: 1, name: 'Builder' }, pass: p2, ip: '7.7.7.7' });
assert.ok((await call('GET', {})).players.some((p) => p.name === '@fresh_one'), 'the public board shows the handle, not Builder');
assert.equal((await call('GET', { pass: waitPass })).signedIn, false);
assert.equal((await call('GET', { pass: 'made-up-pass-made-up-pass' })).me, null);

// --- Rift tiers, the weekly raid, weekly crews ---
assert.deepEqual(waveMix('rift', 3, 1), [6, 3, 1, 0], 'tier 1 has no mites');
assert.ok(waveMix('rift', 3, 3)[3] > 0, 'higher tiers add Exploit Mites');
assert.ok(maxKills('rift', 6, 3) > maxKills('rift', 6, 1));
assert.equal(scoreRun({ mode: 'rift', kills: 10, waves: 2, durationMs: 60e3, tier: 3 }).points, (10 * 10 + 200) * 2, 'tier 3 doubles the points');
assert.equal(scoreRun({ mode: 'night', kills: 10, waves: 2, durationMs: 60e3, tier: 5 }).points, 300, 'a Night Shift has no tier');
{
  const who = '0x' + 'c'.repeat(40);
  const { token: t2 } = await openSession(who);
  let q = await call('POST', { body: { action: 'start', mode: 'rift', tier: 2 }, token: t2, ip: '7.7.7.7' });
  assert.equal(q.status, 403, 'tier 2 is closed until The Rugger falls on tier 1');
  clock += 10e3;
  q = await call('POST', { body: { action: 'start', mode: 'rift', tier: 1 }, token: t2, ip: '7.7.7.7' });
  clock += 7 * 60e3;
  const before = (await call('GET', {})).raid.hp;
  q = await call('POST', { body: { action: 'finish', runId: q.runId, kills: full.kills, waves: 6, boss: true }, token: t2, ip: '7.7.7.7' });
  assert.equal(q.unlocked, 2, 'beating the boss opens the next tier');
  const view = await call('GET', { query: { address: who } });
  assert.equal(view.me.tier, 2);
  assert.equal(view.raid.hp, before - ok.points, 'every point is damage to the weekly raid');
  assert.equal(view.me.raidDealt, ok.points);
  assert.ok(view.mutation.name && Array.isArray(view.crewsWeek));
  clock += 10e3;
  q = await call('POST', { body: { action: 'start', mode: 'rift', tier: 2 }, token: t2, ip: '7.7.7.7' });
  assert.ok(q.runId, 'tier 2 is open now'); assert.equal(q.tier, 2);
  assert.equal((await call('GET', {})).crewsWeek[0]?.tag, 'BASE', 'this week\'s crew board');
}

// --- saves can't grow faster than play ---
const prev = sanitizeState({ silicon: 100, chips: 50, cores: 2, xp: 1000, weapons: { blaster: 2 }, armorLv: 1 });
prev.updatedAt = clock;
clock += 60e3;
const next = sanitizeState({ silicon: 999999, chips: 60, cores: 500, xp: 1100, weapons: { blaster: 1, arc: 9 }, armorLv: 0, plot: { placements: { 0: { id: 'turret', lv: 1 } }, damaged: { 0: true, 5: true } } }, prev);
assert.equal(next.silicon, 100 + 400 + 60, 'silicon capped to a minute of very fast play');
assert.equal(next.chips, 60, 'normal gains pass');
assert.equal(next.cores, 2 + 12 + 3);
assert.equal(next.weapons.blaster, 2, 'weapon levels never drop'); assert.equal(next.weapons.arc, 5, 'gear tops out at level 5');
assert.equal(next.armorLv, 1);
assert.deepEqual(next.plot.damaged, { 0: true }, 'only built tiles can be broken');
assert.equal(next.consumables['patch-kit'], 0);
Date.now = realNow;
// --- a crowd: the raid comes back stronger, the goal has stages, a share needs your own damage ---
{
  const { raidState, raidShares, goalStage, RAID, tierLoot } = await import('../src/season-rules.js');
  assert.deepEqual(raidState(0), { level: 1, max: RAID.hp, hp: RAID.hp, cleared: 0 });
  assert.equal(raidState(RAID.hp).level, 2, 'it falls and returns a level up');
  assert.equal(raidState(RAID.hp).max, RAID.hp * 1.5);
  assert.equal(raidState(RAID.hp + 10).hp, RAID.hp * 1.5 - 10);
  assert.equal(raidShares(3, 2500), 2, 'one share per 1,000 dealt');
  assert.equal(raidShares(1, 99999), 1, 'never more shares than times it fell');
  assert.equal(raidShares(5, 200), 0, 'a token hit earns no share');
  assert.equal(goalStage(799).bonus, 1); assert.equal(goalStage(800).bonus, 1.25); assert.equal(goalStage(1e6).bonus, 1.5);
  assert.equal(tierLoot(1), 1); assert.equal(tierLoot(5), 1.8);
}

console.log('season ok');
