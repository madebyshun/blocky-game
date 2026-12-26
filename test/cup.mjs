// The Rift Cup (CUP in src/season-rules.js): a week inside the season, scored by the season's own rules.
import assert from 'node:assert/strict';
import { CUP, cupPhase, maxKills } from '../src/season-rules.js';
import handler, { resetMemory } from '../api/season.js';
import { openSession, sanitizeState } from '../api/rpg-state.js';

assert.equal(cupPhase(CUP.startsAt - 1), 'soon'); assert.equal(cupPhase(CUP.startsAt), 'live');
assert.equal(cupPhase(CUP.endsAt), 'live'); assert.equal(cupPhase(CUP.endsAt + 1), 'ended');
assert.equal(new Date(CUP.startsAt).getUTCDay(), 1, 'the cup starts on a Monday, with the week');
assert.equal(Math.round((CUP.endsAt - CUP.startsAt) / 86400e3), 7, 'and lasts a week');

let clock = CUP.startsAt - 6 * 3600e3;
const realNow = Date.now;
Date.now = () => clock;
const call = async (method, { body, query, token, ip = '1.1.1.1' } = {}) => {
  let status = 200, out = null;
  const res = { setHeader() {}, status(s) { status = s; return this; }, json(j) { out = j; return this; } };
  await handler({ method, body, query: query || {}, headers: { 'x-real-ip': ip, ...(token ? { 'x-rpg-token': token } : {}) } }, res);
  return { status, ...out };
};
resetMemory();
const A = '0x' + 'a'.repeat(40), B = '0x' + 'b'.repeat(40);
const ta = (await openSession(A)).token, tb = (await openSession(B)).token;
const play = async (token, mode, { kills, waves, boss = false, name }) => {
  const s = await call('POST', { body: { action: 'start', mode }, token });
  assert.ok(s.runId, JSON.stringify(s));
  clock += 7 * 60e3;
  const f = await call('POST', { body: { action: 'finish', runId: s.runId, kills, waves, boss, name }, token });
  assert.equal(f.status, 200, JSON.stringify(f));
  clock += 60e3;
  return f;
};
const fullRift = { kills: maxKills('rift', 6), waves: 6, boss: true };

// before it starts: a Rift run counts for the season and not for the cup
let f = await play(ta, 'rift', { ...fullRift, name: 'Ada' });
assert.equal(f.counted, true); assert.equal(f.cupAdded, undefined);
let v = await call('GET', { query: { address: A } });
assert.equal(v.cup.phase, 'soon'); assert.equal(v.cup.players.length, 0); assert.equal(v.cup.me, null);
const before = v.players[0].points;

// while it is on: Rift runs add to the cup what they add to the season; a Night Shift adds only to the season
clock = CUP.startsAt + 3600e3;
f = await play(ta, 'rift', { kills: 20, waves: 3, name: 'Ada' });
assert.ok(f.added > 0); assert.equal(f.cupAdded, f.added);
const adaCup = f.added;
f = await play(ta, 'night', { kills: 10, waves: 3, name: 'Ada' });
assert.ok(f.added > 0); assert.equal(f.cupAdded, undefined, 'the cup is Rift only');
f = await play(tb, 'rift', { ...fullRift, name: 'Bo' });
const boCup = f.added; assert.equal(f.cupAdded, boCup); assert.ok(boCup > adaCup);
v = await call('GET', { query: { address: A } });
assert.equal(v.cup.phase, 'live');
assert.deepEqual(v.cup.players.map((p) => [p.rank, p.name, p.points]), [[1, 'Bo', boCup], [2, 'Ada', adaCup]]);
assert.equal(v.cup.players[1].you, true); assert.deepEqual(v.cup.me, { rank: 2, points: adaCup });
assert.ok(v.players.every((p) => p.cup === undefined), 'no cup mark while it is still on');
assert.ok(v.cup.players.every((p) => !('a' in p)), 'the cup board gives out no account ids');
assert.ok(v.players.find((p) => p.you).points > before + adaCup, 'the season board has the Night Shift too');

// after it ends: nothing is added, the board that stands is the result, the podium carries a mark
clock = CUP.endsAt + 3600e3;
f = await play((await openSession(A)).token, 'rift', { ...fullRift, name: 'Ada' }); // a week on, the save session is a new one
assert.ok(f.added > 0); assert.equal(f.cupAdded, undefined);
v = await call('GET', { query: { address: B } });
assert.equal(v.cup.phase, 'ended');
assert.deepEqual(v.cup.players.map((p) => [p.name, p.points]), [['Bo', boCup], ['Ada', adaCup]]);
assert.equal(v.players.find((p) => p.name === 'Bo').cup, 1); assert.equal(v.players.find((p) => p.name === 'Ada').cup, 2);
assert.deepEqual(v.cup.me, { rank: 1, points: boCup });

// the prize is a look the save keeps
assert.ok(sanitizeState({ skins: ['ice', 'cup'], skin: 'cup' }).skins.includes('cup'));

Date.now = realNow;
console.log('cup: ok');
