// The Flywheel's split (src/flywheel-plan.js): only new money is split, by NFTs held, and nothing is counted twice.
import assert from 'node:assert/strict';
import { planToken, batches } from '../src/flywheel-plan.js';

const split = { holders: 45, buyback: 35, treasury: 20 };
const owners = { '0xa': 3, '0xb': 1, '0xc': 0 };

{ // $BASECITY: holders get 45% by NFTs held, 35% burns, the rest stays
  const p = planToken({ free: 1000n, owners, split, burnable: true });
  assert.equal(p.perNft, 112n); // 450 / 4
  assert.deepEqual(p.recipients, ['0xa', '0xb']);
  assert.deepEqual(p.amounts, [336n, 112n]);
  assert.equal(p.paid, 448n); assert.equal(p.burn, 350n); assert.equal(p.buybackHeld, 0n);
  assert.equal(p.residueAfter, 202n); // treasury 200 and 2 of rounding
  // the next epoch: nothing new, nothing sent; then 400 arrive and only those are split
  assert.equal(planToken({ free: 202n, residue: 202n, owners, split, burnable: true }), null);
  const q = planToken({ free: 602n, residue: 202n, owners, split, burnable: true });
  assert.equal(q.fresh, 400n); assert.equal(q.perNft, 45n); assert.equal(q.burn, 140n);
  assert.equal(q.residueAfter, 602n - 180n - 140n);
}
{ // USDC: nothing burns, the buyback share waits in the vault
  const p = planToken({ free: 1000n, owners, split });
  assert.equal(p.burn, 0n); assert.equal(p.buybackHeld, 350n); assert.equal(p.residueAfter, 552n);
}
{ // too little per NFT, no holders, or a vault that shrank: no epoch
  assert.equal(planToken({ free: 5n, owners, split, minPerNft: 10n }), null);
  assert.equal(planToken({ free: 1000n, owners: {}, split }), null);
  assert.equal(planToken({ free: 100n, residue: 300n, owners, split }), null);
}
{ // big holder lists go out in several calls
  const r = Array.from({ length: 320 }, (_, i) => `0x${i}`), a = r.map(() => 1n);
  const b = batches(r, a, 150);
  assert.deepEqual(b.map((x) => x[0].length), [150, 150, 20]);
  assert.equal(b[2][1].length, 20);
}
console.log('flywheel plan: all checks pass');
