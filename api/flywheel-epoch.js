// Vercel serverless function: one Flywheel epoch (contracts/BaseCityFlywheel.sol, src/flywheel-plan.js).
//   GET /api/flywheel-epoch          the plan: what the next epoch would send, to whom. Reads only.
//   GET /api/flywheel-epoch?run=1    sends it. Needs `Authorization: Bearer CRON_SECRET` (Vercel's cron sends it)
//                                    and FLYWHEEL_OPERATOR_KEY, the key of the vault's operator. Without the key
//                                    it answers with the plan and sends nothing.
// What arrived in the vault since the last epoch is split 45 / 35 / 20: to the wallets holding BaseCity Blockies
// NFTs by how many each holds, to the buyback ($BASECITY itself burns at once; USDC and WETH wait in the vault
// until they are swapped), and the rest stays as treasury. KV remembers what was left after each epoch, so the
// same money is never split twice. At most one epoch a day.
import { createWalletClient, http, parseAbi, getAddress, formatUnits } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { base } from 'viem/chains';
import { CONFIG } from '../src/config.js';
import { planToken, batches } from '../src/flywheel-plan.js';
import { env, RPC, NFT, client, kv, useKv, KEY_BASE, loadLedger } from './_store.js';

const FW = CONFIG.flywheel;
const VAULT = getAddress(env.FLYWHEEL_CONTRACT || FW.contract);
const SKIP = new Set([VAULT.toLowerCase(), '0x000000000000000000000000000000000000dead', '0x0000000000000000000000000000000000000000']);
// minPerNft: below this an epoch isn't worth its gas, so the money waits and adds up
const TOKENS = [
  { symbol: '$BASECITY', address: getAddress(FW.basecityToken), decimals: 18, burnable: true, minPerNft: 100n * 10n ** 18n },
  { symbol: 'USDC', address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', decimals: 6, minPerNft: 10000n },
  { symbol: 'WETH', address: '0x4200000000000000000000000000000000000006', decimals: 18, minPerNft: 3n * 10n ** 12n },
];
const ABI = parseAbi([
  'function ownerOf(uint256) view returns (address)',
  'function balanceOf(address) view returns (uint256)',
  'function totalDeferred(address) view returns (uint256)',
  'function operator() view returns (address)',
  'function owner() view returns (address)',
  'function batchDisperse(address token, uint256 epoch, address[] recipients, uint256[] amounts)',
  'function burnBuyback(address token, uint256 epoch, uint256 amount)',
]);
const STATE_KEY = `${KEY_BASE}:flywheel:epochs`;
const LOCK_KEY = `${KEY_BASE}:flywheel:epoch-lock`;
const DAY = 86400000;
let memory = null;
const loadState = async () => (useKv() ? JSON.parse((await kv('GET', STATE_KEY)) || 'null') : memory) || { residue: {}, lastAt: 0, epochs: [] };
const saveState = async (s) => { if (useKv()) await kv('SET', STATE_KEY, JSON.stringify(s)); else memory = s; };

// who holds each minted NFT: ownerOf for every number the ledger has given out (unminted ones revert)
async function nftOwners() {
  const { ledger } = await loadLedger();
  const max = ledger.blockies.length, owners = {};
  let minted = 0;
  for (let i = 1; i <= max; i += 400) {
    const ids = Array.from({ length: Math.min(400, max - i + 1) }, (_, k) => BigInt(i + k));
    const res = await client.multicall({ allowFailure: true, contracts: ids.map((id) => ({ address: NFT, abi: ABI, functionName: 'ownerOf', args: [id] })) });
    for (const r of res) {
      if (r.status !== 'success') continue;
      minted++;
      const a = r.result.toLowerCase();
      if (!SKIP.has(a)) owners[a] = (owners[a] || 0) + 1;
    }
  }
  return { owners, minted };
}

async function plan(state) {
  const [{ owners, minted }, bal] = await Promise.all([
    nftOwners(),
    client.multicall({ allowFailure: false, contracts: TOKENS.flatMap((t) => [{ address: t.address, abi: ABI, functionName: 'balanceOf', args: [VAULT] }, { address: VAULT, abi: ABI, functionName: 'totalDeferred', args: [t.address] }]) }),
  ]);
  const tokens = TOKENS.map((t, i) => {
    const free = bal[i * 2] - bal[i * 2 + 1];
    const residue = BigInt(state.residue[t.address.toLowerCase()] || 0);
    return { ...t, free, residue, plan: planToken({ free, residue, owners, split: FW.split, burnable: t.burnable, minPerNft: t.minPerNft }) };
  });
  return { owners, minted, tokens };
}

const show = (t) => ({
  symbol: t.symbol, token: t.address, free: formatUnits(t.free, t.decimals), alreadySplit: formatUnits(t.residue, t.decimals),
  ...(t.plan ? { fresh: formatUnits(t.plan.fresh, t.decimals), toHolders: formatUnits(t.plan.paid, t.decimals), perNft: formatUnits(t.plan.perNft, t.decimals), burn: formatUnits(t.plan.burn, t.decimals), buybackHeld: formatUnits(t.plan.buybackHeld, t.decimals) } : { nothing: 'no new money worth an epoch yet' }),
});

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const state = await loadState();
    const p = await plan(state);
    const holders = Object.keys(p.owners).length;
    const key = /^0x[0-9a-fA-F]{64}$/.test(env.FLYWHEEL_OPERATOR_KEY || '') ? env.FLYWHEEL_OPERATOR_KEY : null;
    const body = { vault: VAULT, split: FW.split, nftsMinted: p.minted, holders, lastEpochAt: state.lastAt || null, epochs: state.epochs.slice(-5), ready: Boolean(key), tokens: p.tokens.map(show) };
    const run = req.query?.run === '1' || /[?&]run=1/.test(req.url || '');
    if (!run) return res.status(200).json(body);

    if (!env.CRON_SECRET || req.headers.authorization !== `Bearer ${env.CRON_SECRET}`) return res.status(401).json({ error: 'unauthorized' });
    if (!key) return res.status(200).json({ ...body, sent: false, why: 'FLYWHEEL_OPERATOR_KEY is not set: nothing was sent' });
    if (!useKv()) return res.status(200).json({ ...body, sent: false, why: 'no KV: an epoch could be sent twice' });
    if (Date.now() - (state.lastAt || 0) < DAY - 3600000) return res.status(200).json({ ...body, sent: false, why: 'one epoch a day' });
    const due = p.tokens.filter((t) => t.plan);
    if (!due.length) return res.status(200).json({ ...body, sent: false, why: 'nothing new to split' });
    if ((await kv('SET', LOCK_KEY, String(Date.now()), 'NX', 'PX', 280000)) !== 'OK') return res.status(200).json({ ...body, sent: false, why: 'an epoch is being sent' });

    const account = privateKeyToAccount(key);
    const [operator, owner] = await client.multicall({ allowFailure: false, contracts: [{ address: VAULT, abi: ABI, functionName: 'operator' }, { address: VAULT, abi: ABI, functionName: 'owner' }] });
    if (![operator.toLowerCase(), owner.toLowerCase()].includes(account.address.toLowerCase())) { await kv('DEL', LOCK_KEY); return res.status(200).json({ ...body, sent: false, why: 'the key is not the vault\'s operator or owner' }); }
    const wallet = createWalletClient({ account, chain: base, transport: http(RPC) });
    const epoch = BigInt(Math.floor(Date.now() / DAY));
    const txs = [];
    const send = async (functionName, args) => {
      const hash = await wallet.writeContract({ address: VAULT, abi: ABI, functionName, args });
      const r = await client.waitForTransactionReceipt({ hash, timeout: 60000 });
      if (r.status !== 'success') throw new Error(`${functionName} reverted: ${hash}`);
      txs.push({ call: functionName, hash });
    };
    try {
      for (const t of due) {
        const left = async () => { const [now, deferred] = await client.multicall({ allowFailure: false, contracts: [{ address: t.address, abi: ABI, functionName: 'balanceOf', args: [VAULT] }, { address: VAULT, abi: ABI, functionName: 'totalDeferred', args: [t.address] }] }); state.residue[t.address.toLowerCase()] = String(now - deferred); await saveState(state); };
        try {
        for (const [to, amounts] of batches(t.plan.recipients.map((a) => getAddress(a)), t.plan.amounts)) await send('batchDisperse', [t.address, epoch, to, amounts]);
        if (t.plan.burn > 0n) await send('burnBuyback', [t.address, epoch, t.plan.burn]);
        } catch (e) { await left().catch(() => null); throw e; } // stopped part-way: what is left waits as treasury, nobody is paid twice
        await left(); // what is in the vault now is what the next epoch must not split again
      }
    } finally {
      state.lastAt = Date.now();
      state.epochs = [...state.epochs, { epoch: Number(epoch), at: state.lastAt, holders, txs }].slice(-60);
      await saveState(state);
      await kv('DEL', LOCK_KEY).catch(() => null);
    }
    return res.status(200).json({ ...body, sent: true, epoch: Number(epoch), txs });
  } catch (e) {
    console.error('[flywheel-epoch]', e);
    return res.status(500).json({ error: e.shortMessage || e.message });
  }
}
