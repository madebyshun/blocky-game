// The fixed city the game is played on (src/playable-city.js): full, free of owners, and clear where the game needs room.
import assert from 'node:assert/strict';
import { createPlayableCity } from '../src/playable-city.js';
import { isWater, STOCKS_LOTS, BASELIVE_LOTS } from '../src/sim.js';
const city = createPlayableCity(), all = [...city.standing.values()];
assert.ok(all.length > 300, `only ${all.length} buildings`);
assert.equal(city.standing.get('0,-1').name, 'Task Hall');
assert.equal(city.standing.get('4,3').type, 'hq-fab', 'the Chip Fab stands where players craft');
assert.equal(city.standing.has('3,1'), false, 'the personal plot stays free');
for (const [key, p] of city.standing) {
  assert.ok(!isWater(...p.lot) && !STOCKS_LOTS.has(key) && !BASELIVE_LOTS.has(key), `${p.name} stands on a reserved lot`);
  assert.ok(Math.max(...p.lot.map(Math.abs)) <= city.land, `${p.name} is off the land`);
  assert.equal(p.whale, undefined);
}
assert.doesNotMatch(JSON.stringify(all.map((p) => p.name)), /0x[0-9a-f]{6}|whale|blocky|blockerty/i);
console.log(`playable city ok (${all.length} buildings)`);
