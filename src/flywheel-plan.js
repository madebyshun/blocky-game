// The Flywheel's arithmetic, kept apart from the chain so it can be tested (test/flywheel-plan.mjs).
// What arrived in the vault since the last epoch is split: `holders`% to the wallets holding BaseCity Blockies
// NFTs, by how many each holds; `buyback`% burned (for $BASECITY) or set aside to buy it back (anything else);
// the rest stays in the vault as treasury. Amounts are bigints in the token's smallest unit.

// owners: { address: NFTs held }. free: the vault's free balance now. residue: what was left in it after the
// last epoch (treasury and dust), which is not new money. Returns null when there is nothing worth sending.
export function planToken({ free, residue = 0n, owners, split, burnable = false, minPerNft = 1n }) {
  const fresh = free > residue ? free - residue : 0n;
  const list = Object.entries(owners || {}).filter(([, n]) => n > 0);
  const nfts = list.reduce((a, [, n]) => a + BigInt(n), 0n);
  if (fresh === 0n || nfts === 0n) return null;
  const toHolders = (fresh * BigInt(split.holders)) / 100n;
  const perNft = toHolders / nfts;
  if (perNft < minPerNft) return null; // too little to be worth the gas: it waits and adds up
  const recipients = list.map(([a]) => a), amounts = list.map(([, n]) => perNft * BigInt(n));
  const paid = amounts.reduce((a, b) => a + b, 0n);
  const buyback = (fresh * BigInt(split.buyback)) / 100n;
  const burn = burnable ? buyback : 0n;
  return {
    fresh, perNft, nfts, recipients, amounts, paid,
    burn, // sent to the dead address now
    buybackHeld: burnable ? 0n : buyback, // stays in the vault until someone swaps it for $BASECITY
    residueAfter: free - paid - burn, // what the next epoch must not count again
  };
}

// recipients and amounts in batches the contract call can carry
export function batches(recipients, amounts, size = 150) {
  const out = [];
  for (let i = 0; i < recipients.length; i += size) out.push([recipients.slice(i, i + size), amounts.slice(i, i + size)]);
  return out;
}

// Who is paid: an NFT counts for its holder only if the same wallet already held it at the snapshot before (about
// a day earlier), so buying just before the split and selling just after earns nothing. now, before: { id: owner }.
export function heldOwners(now = {}, before = null) {
  const owners = {};
  if (!before) return owners; // the first snapshot only records who holds; payouts start with the next one
  for (const [id, a] of Object.entries(now)) if (before[id] === a) owners[a] = (owners[a] || 0) + 1;
  return owners;
}
