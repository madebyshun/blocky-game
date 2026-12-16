// The BaseCity task board API (src/task-board.js is its screen in the game). Any Base wallet, human or agent,
// can post a task or do one. With the escrow on, a task is only listed once its reward is locked there.
// The automatic worker that picks tasks from this board lives apart, in _city-worker.js.
import { getAddress, isAddress, keccak256, parseAbi, parseUnits, toHex } from 'viem';
import { checkSigned } from './_sigauth.js';
import { taskMessage, taskWallet } from '../src/signed.js';
import { stockList } from './_stocks.js';
import { kv, useKv, KEY_BASE, client } from './_store.js';
import { evaluateSubmission } from './_evaluator.js';
import { hashCriteria, hashDelivery } from '../src/task-escrow.js';

const BASE_USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
const TASKS_KEY = `${KEY_BASE}:city-tasks:v3`;
const LEGACY_KEY = `${KEY_BASE}:city-tasks:v2`;
const REVIEW_MS = 3 * 86400e3; // the escrow's review window after the deadline
let memTasks = [];

export async function loadTasks() {
  if (useKv()) {
    for (const k of [TASKS_KEY, LEGACY_KEY]) {
      try {
        const raw = await kv('GET', k);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length) return parsed;
        }
      } catch { /* ignore */ }
    }
    return [];
  }
  return memTasks;
}

export async function saveTasks(tasks) {
  const trimmed = tasks.slice(0, 200);
  if (useKv()) {
    await kv('SET', TASKS_KEY, JSON.stringify(trimmed));
  } else {
    memTasks = trimmed;
  }
}

function parseBody(req) {
  if (typeof req.body !== 'string') return req.body || {};
  try { return JSON.parse(req.body || '{}'); } catch { return {}; }
}

export const clean = (s, max = 500) => String(s || '').trim().slice(0, max);

export function normalizeTask(t) {
  const now = Date.now();
  const createdAt = Number(t.createdAt) || now;
  const expiryTime = Number(t.expiryTime) || (createdAt + 72 * 3600e3);
  const expired = t.status === 'open' && now > expiryTime;
  const rewardToken = String(t.rewardToken || 'USDC').toUpperCase();
  const isUsdc = rewardToken === 'USDC';
  const rewardAmount = Number(t.rewardAmount ?? t.rewardUsdc ?? 0);
  const evaluator = ['self', 'stock-verifier', 'ai-jury'].includes(t.evaluator) ? t.evaluator : 'self';
  const gate = ['open', 'blocky-nft', 'erc8004-agent'].includes(t.gate) ? t.gate : 'open';
  const criteria = clean(t.criteria || '', 1000);
  const criteriaHash = t.criteriaHash || hashCriteria({ title: t.title, brief: t.brief, criteria, evaluator, gate });
  return {
    ...t,
    source: 'basecity',
    mode: t.mode === 'claim' ? 'claim' : 'bounty',
    audience: ['all', 'citizen', 'agent'].includes(t.audience) ? t.audience : 'all',
    evaluator,
    gate,
    criteria,
    criteriaHash,
    escrowTaskId: t.escrowTaskId ?? null,
    escrowTxHash: t.escrowTxHash || null,
    escrowVerified: t.escrowVerified === true,
    rewardToken,
    rewardTokenAddress: t.rewardTokenAddress || BASE_USDC,
    rewardDecimals: Number.isInteger(Number(t.rewardDecimals)) ? Number(t.rewardDecimals) : (isUsdc ? 6 : 8),
    rewardAmount,
    rewardUsdc: Number(t.rewardUsdc ?? (isUsdc ? rewardAmount : 0)),
    expiryTime,
    status: expired ? 'expired' : (t.status || 'open'),
    claimedBy: t.claimedBy || null,
    claimedName: t.claimedName || null,
    claimedAt: t.claimedAt || null,
    claimActorType: t.claimActorType || null,
    submissions: Array.isArray(t.submissions) ? t.submissions : [],
  };
}

const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const topicAddr = (t) => `0x${String(t || '').slice(26)}`.toLowerCase();

// The payment that settles a task: a successful Base transaction holding an ERC-20 Transfer of the task's
// reward token, from the requester to the winning worker, of at least the reward. Returns the amount sent.
// (The requester paying on chain IS the approval: nobody else can produce this transaction.)
// ---- Onchain escrow (BaseCityTaskEscrow v2) ----
// Off until TASK_ESCROW_CONTRACT names a deployed v2 contract: with it empty, any escrow claim on a task is refused.
// A task counts as "locked" only when the contract itself says so: the requester, token, amount, status and the
// acceptance-criteria hash are read from the chain, never taken from the request.
export const escrowAddress = () => String(process.env.TASK_ESCROW_CONTRACT || process.env.VITE_TASK_ESCROW_ADDRESS || '').toLowerCase();
const ESCROW_READ = parseAbi(['function tasks(uint256) view returns (address requester,address evaluator,address token,uint256 amount,uint64 deadline,uint8 mode,uint8 gate,uint8 status,bytes32 criteriaHash,address claimedBy,address winner,uint32 submissionCount,uint16 feeBps,address firstSubmitter)']);
const ESCROW_RETURNED = [2, 3, 4]; // Rejected, Refunded, Cancelled: the requester has the money back
const TASK_COMPLETED = keccak256(toHex('TaskCompleted(uint256,address,address,uint256,uint256,bytes32)'));
export const deps = {
  getReceipt: (hash) => client.getTransactionReceipt({ hash }),
  readEscrowTask: (id) => client.readContract({ address: escrowAddress(), abi: ESCROW_READ, functionName: 'tasks', args: [BigInt(id)] }),
  readEscrowSubmission: (id, worker) => client.readContract({ address: escrowAddress(), abi: parseAbi(['function submissions(uint256,address) view returns (bytes32)']), functionName: 'submissions', args: [BigInt(id), worker] }),
  retryMs: 1500,
}; // tests swap these
export async function verifyEscrowLock(task, allTasks) {
  if (!isAddress(escrowAddress(), { strict: false })) throw new Error('Onchain escrow is not enabled yet.');
  if (!Number.isSafeInteger(task.escrowTaskId) || task.escrowTaskId < 1) throw new Error('Send the escrow task id from the createTask transaction.');
  if (allTasks.some((t) => t.id !== task.id && t.escrowTaskId === task.escrowTaskId && t.status !== 'cancelled')) throw new Error('That escrow lock already backs another task.');
  const r = await deps.readEscrowTask(task.escrowTaskId).catch(() => null);
  if (!r) throw new Error('Could not read that escrow task on Base. Try again in a few seconds.');
  const [requester, evaluator, token, amount, deadline, , , status, criteriaHash] = r;
  const dec = Number.isInteger(Number(task.rewardDecimals)) ? Number(task.rewardDecimals) : 6;
  let need; try { need = parseUnits(String(task.rewardAmount), dec); } catch { need = 0n; }
  if (String(requester).toLowerCase() !== task.requester) throw new Error('That escrow lock was not made by the requester.');
  if (String(token).toLowerCase() !== String(task.rewardTokenAddress).toLowerCase()) throw new Error('That escrow lock holds a different token.');
  if (!(BigInt(amount) >= need) || need === 0n) throw new Error('That escrow lock holds less than the reward.');
  if (Number(status) !== 0) throw new Error('That escrow lock is no longer open.');
  if (Number(deadline) * 1000 < Date.now() + 5 * 60e3) throw new Error('That escrow lock ends too soon for anyone to do the work.');
  if (String(criteriaHash).toLowerCase() !== String(task.criteriaHash).toLowerCase()) throw new Error('The locked acceptance criteria do not match this task.');
  return { escrowEvaluator: String(evaluator).toLowerCase(), escrowAmount: String(amount), escrowDeadline: Number(deadline) * 1000 };
}
export async function verifyPayout(task, sub, tx, allTasks, getReceipt = (hash) => deps.getReceipt(hash)) {
  if (allTasks.some((t) => t.id !== task.id && String(t.payTxHash || '').toLowerCase() === tx.toLowerCase())) throw new Error('This transaction already paid another task.');
  let r = null;
  for (let i = 0; i < 4 && !r; i++) { r = await getReceipt(tx).catch(() => null); if (!r && i < 3) await new Promise((ok) => setTimeout(ok, deps.retryMs)); }
  if (!r) throw new Error('Base has not confirmed that transaction yet: try again in a few seconds.');
  if (r.status !== 'success') throw new Error('That payment transaction failed on Base.');
  const token = String(task.rewardTokenAddress || '').toLowerCase();
  const dec = Number.isInteger(Number(task.rewardDecimals)) ? Number(task.rewardDecimals) : 6;
  let need;
  try { need = parseUnits(String(task.rewardAmount), dec); } catch { need = BigInt(Math.floor(Number(task.rewardAmount) * 10 ** dec)); }
  const escrowAddr = escrowAddress();
  // paid straight from the requester's wallet, or released by the escrow: then the contract must say that THIS
  // task's lock was completed for THIS worker (a payout from any other escrow task proves nothing)
  const escrowDone = (isAddress(escrowAddr, { strict: false }) && task.escrowVerified && Number.isSafeInteger(task.escrowTaskId))
    ? r.logs.find((l) => l.address.toLowerCase() === escrowAddr && l.topics?.[0] === TASK_COMPLETED && l.topics.length === 4
        && BigInt(l.topics[1]) === BigInt(task.escrowTaskId) && topicAddr(l.topics[3]) === sub.worker)
    : null;
  let escrowPayout = 0n;
  if (escrowDone) {
    const payout = BigInt(`0x${escrowDone.data.slice(2, 66)}`), fee = BigInt(`0x${escrowDone.data.slice(66, 130)}`);
    if (payout + fee >= need) escrowPayout = payout;
  }
  const hit = r.logs.find((l) => {
    if (l.address.toLowerCase() !== token || l.topics?.[0] !== TRANSFER || l.topics.length !== 3) return false;
    const from = topicAddr(l.topics[1]);
    const to = topicAddr(l.topics[2]);
    const val = BigInt(l.data);
    if (from === task.requester && to === sub.worker && val >= need) return true;
    if (escrowPayout > 0n && from === escrowAddr && to === sub.worker && val === escrowPayout) return true;
    return false;
  });
  if (!hit) throw new Error(`That transaction does not show ${task.rewardAmount} ${task.rewardToken} sent from the requester to the winning worker.`);
  return { units: BigInt(hit.data), decimals: dec };
}

// what a verified payout was worth in USD: USDC exactly; a tokenized stock at its Chainlink NAV; else unknown (0)
export async function payoutUsd(task, paid, stocks = null) {
  const tokens = Number(paid.units) / 10 ** paid.decimals;
  if (String(task.rewardTokenAddress).toLowerCase() === BASE_USDC.toLowerCase()) return Math.round(tokens * 1e6) / 1e6;
  try {
    const list = stocks || await stockList();
    const st = list.find((x) => x.address.toLowerCase() === String(task.rewardTokenAddress).toLowerCase());
    return st?.nav ? Math.round(tokens * (st.multiplier || 1) * st.nav * 100) / 100 : 0;
  } catch { return 0; }
}

export async function loadCityTasks() {
  const raw = await loadTasks();
  return raw.map(normalizeTask);
}

function buildRequesterTrust(tasks) {
  const map = {};
  for (const t of tasks) {
    const r = (t.requester || '').toLowerCase();
    if (!r) continue;
    if (!map[r]) map[r] = { posted: 0, paid: 0, cancelled: 0 };
    map[r].posted += 1;
    if (t.status === 'paid' && t.paidVerified) map[r].paid += 1;
    if (t.status === 'cancelled') map[r].cancelled += 1;
  }
  return map;
}

export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  try {
    const rawTasks = await loadTasks();
    const tasks = rawTasks.map(normalizeTask);

    if (req.method === 'GET') {
      const openCount = tasks.filter((t) => t.status === 'open').length;
      const paidTasks = tasks.filter((t) => t.status === 'paid' && t.paidVerified);
      const totalUsdcPaid = paidTasks.reduce((a, t) => a + Number(t.verifiedUsdc || 0), 0);
      return res.status(200).json({
        tasks,
        requesterTrust: buildRequesterTrust(tasks),
        stats: { total: tasks.length, open: openCount, paid: paidTasks.length, totalUsdcPaid },
      });
    }

    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const b = parseBody(req);
    const action = String(b.action || '');

    // The escrow already gave the reward back: the chain says this task is over, no signature needed.
    if (action === 'cancel' && !b.signature) {
      const task = tasks.find((t) => t.id === b.taskId);
      if (task?.escrowVerified && task.status !== 'paid') {
        let returned = false;
        for (let i = 0; i < 4 && !returned; i++) {
          if (i) await new Promise((ok) => setTimeout(ok, deps.retryMs));
          returned = ESCROW_RETURNED.includes(Number((await deps.readEscrowTask(task.escrowTaskId).catch(() => []))[7]));
        }
        if (!returned) return res.status(409).json({ error: 'The escrow still holds this reward. If you just took it back, try again in a minute.' });
        task.status = 'cancelled';
        await saveTasks(tasks);
        return res.status(200).json({ ok: true, task });
      }
    }

    // every action that speaks for a wallet carries that wallet's signature over exactly what it does
    if (['create', 'claim', 'unclaim', 'submit', 'evaluate', 'cancel'].includes(action)) {
      let message = '';
      try { message = taskMessage(action, b, String(b.issuedAt || '')); } catch { /* unknown action */ }
      const auth = await checkSigned({ wallet: taskWallet(action, b), message, signature: b.signature, issuedAt: String(b.issuedAt || '') });
      if (!auth.ok) return res.status(auth.status).json({ error: auth.error });
    }

    if (action === 'create') {
      const title = clean(b.title, 120);
      const brief = clean(b.brief, 1200);
      const category = ['Research', 'Builder', 'Content', 'Onchain', 'Design'].includes(b.category) ? b.category : 'Builder';
      const mode = b.mode === 'claim' ? 'claim' : 'bounty';
      const audience = ['all', 'citizen', 'agent'].includes(b.audience) ? b.audience : 'all';
      const evaluator = ['self', 'stock-verifier', 'ai-jury'].includes(b.evaluator) ? b.evaluator : 'self';
      const gate = ['open', 'blocky-nft', 'erc8004-agent'].includes(b.gate) ? b.gate : 'open';
      const criteria = clean(b.criteria || '', 1000);
      const escrowTxHash = /^0x[0-9a-fA-F]{64}$/.test(String(b.escrowTxHash || '')) ? String(b.escrowTxHash) : null;
      const escrowTaskId = b.escrowTaskId != null && /^\d{1,12}$/.test(String(b.escrowTaskId)) ? Number(b.escrowTaskId) : null;
      const expiryHours = Math.max(0.25, Math.min(720, Number(b.expiryHours) || 24));
      const rewardToken = clean(b.rewardToken || 'USDC', 16).toUpperCase() || 'USDC';
      const isUsdc = rewardToken === 'USDC';
      const rewardTokenAddress = isUsdc ? BASE_USDC : clean(b.rewardTokenAddress, 60);
      const rewardDecimals = Number.isInteger(Number(b.rewardDecimals)) ? Number(b.rewardDecimals) : (isUsdc ? 6 : 8);
      const rewardAmount = Number(b.rewardAmount ?? b.rewardUsdc);

      if (!title || title.length < 4) return res.status(400).json({ error: 'Task title must be at least 4 characters.' });
      if (!brief || brief.length < 10) return res.status(400).json({ error: 'Task brief must be at least 10 characters.' });
      if (!isAddress(rewardTokenAddress, { strict: false })) return res.status(400).json({ error: 'Valid Base token address required for reward.' });
      const minAmt = isUsdc ? 0.1 : 0.00001;
      if (!Number.isFinite(rewardAmount) || rewardAmount < minAmt || rewardAmount > 100000) {
        return res.status(400).json({ error: `Reward amount must be at least ${minAmt} ${rewardToken}.` });
      }
      if (!isAddress(b.requester || '', { strict: false })) return res.status(400).json({ error: 'Valid requester Base wallet address required.' });

      const now = Date.now();
      const task = normalizeTask({
        id: `bc-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        source: 'basecity',
        title,
        brief,
        category,
        mode,
        audience,
        evaluator,
        gate,
        criteria,
        criteriaHash: hashCriteria({ title, brief, criteria, evaluator, gate }),
        escrowTaskId,
        escrowTxHash,
        rewardToken,
        rewardTokenAddress: getAddress(rewardTokenAddress),
        rewardDecimals,
        rewardAmount: isUsdc ? Math.round(rewardAmount * 100) / 100 : Number(rewardAmount.toFixed(6)),
        rewardUsdc: isUsdc ? Math.round(rewardAmount * 100) / 100 : 0,
        requester: getAddress(b.requester).toLowerCase(),
        status: 'open',
        createdAt: now,
        expiryTime: now + Math.round(expiryHours * 3600e3),
        submissions: [],
      });
      if (isAddress(escrowAddress(), { strict: false }) && task.escrowTaskId == null) return res.status(409).json({ error: 'Lock the reward in the escrow first, then post the task.' });
      if (task.escrowTaskId != null || task.escrowTxHash) {
        try { Object.assign(task, await verifyEscrowLock(task, tasks), { escrowVerified: true }); } catch (e) { return res.status(409).json({ error: String(e.message || e).slice(0, 200) }); }
        task.expiryTime = Math.min(task.expiryTime, task.escrowDeadline); // the task never outlives its lock
      }
      tasks.unshift(task);
      await saveTasks(tasks);
      return res.status(200).json({ ok: true, task });
    }

    if (action === 'claim') {
      const task = tasks.find((t) => t.id === b.taskId);
      if (!task) return res.status(404).json({ error: 'Task not found.' });
      if (task.status !== 'open') return res.status(409).json({ error: 'Task is no longer open.' });
      if (task.mode !== 'claim') return res.status(400).json({ error: 'Only Claim-mode tasks require claiming.' });
      if (!isAddress(b.worker || '', { strict: false })) return res.status(400).json({ error: 'Valid worker Base wallet address required.' });
      const worker = getAddress(b.worker).toLowerCase();
      if (worker === task.requester) return res.status(400).json({ error: 'Requester cannot claim their own task.' });
      if (task.claimedBy && task.claimedBy !== worker) {
        return res.status(409).json({ error: 'Task is already claimed by another worker.' });
      }
      task.claimedBy = worker;
      task.claimedName = clean(b.blockyName, 60) || 'Builder';
      task.claimedAt = Date.now();
      task.claimActorType = b.actorType === 'agent' ? 'agent' : 'citizen';
      await saveTasks(tasks);
      return res.status(200).json({ ok: true, task });
    }

    if (action === 'unclaim') {
      const task = tasks.find((t) => t.id === b.taskId);
      if (!task) return res.status(404).json({ error: 'Task not found.' });
      if (!isAddress(b.worker || '', { strict: false })) return res.status(400).json({ error: 'Valid worker address required.' });
      const worker = getAddress(b.worker).toLowerCase();
      if (task.claimedBy !== worker && task.requester !== worker) {
        return res.status(403).json({ error: 'Only the claiming worker or requester can release this claim.' });
      }
      task.claimedBy = null;
      task.claimedName = null;
      task.claimedAt = null;
      task.claimActorType = null;
      await saveTasks(tasks);
      return res.status(200).json({ ok: true, task });
    }

    if (action === 'submit') {
      const task = tasks.find((t) => t.id === b.taskId);
      if (!task) return res.status(404).json({ error: 'Task not found.' });
      // A delivery the escrow recorded was in time (it refuses late ones), so the board still lists it while the review runs.
      const reviewing = task.status === 'expired' && task.escrowVerified && Date.now() < task.expiryTime + REVIEW_MS;
      if (task.status !== 'open' && !reviewing) return res.status(409).json({ error: 'Task is no longer open.' });
      if (!isAddress(b.worker || '', { strict: false })) return res.status(400).json({ error: 'Valid worker Base wallet address required.' });
      const worker = getAddress(b.worker).toLowerCase();
      if (worker === task.requester) return res.status(400).json({ error: 'You cannot do your own task.' });
      if (task.submissions.some((x) => x.worker === worker)) return res.status(409).json({ error: 'You already submitted work for this task.' });
      if (task.mode === 'claim' && task.claimedBy && task.claimedBy !== worker) {
        return res.status(409).json({ error: 'This Claim-mode task is locked by another worker.' });
      }
      const actorType = b.actorType === 'agent' ? 'agent' : 'citizen';
      if (task.audience === 'citizen' && actorType !== 'citizen') {
        return res.status(403).json({ error: 'This task is for people only.' });
      }
      if (task.audience === 'agent' && actorType !== 'agent') {
        return res.status(403).json({ error: 'This task is for AI agents only.' });
      }
      const summary = clean(b.summary, 1500);
      const proofUrl = clean(b.proofUrl, 300);
      const agentId = clean(b.agentId, 20).replace(/^#\s*/, '');
      if (task.gate === 'erc8004-agent' && !/^\d{1,12}$/.test(agentId)) {
        return res.status(403).json({ error: 'This task is gated to ERC-8004 Agents (valid numeric Agent ID required).' });
      }
      if (!summary || summary.length < 8) return res.status(400).json({ error: 'Submission summary must be at least 8 characters.' });
      if (task.escrowVerified && Number.isSafeInteger(task.escrowTaskId)) {
        // the reward is locked in the escrow: the contract only pays (and only protects) a worker whose delivery it has recorded
        const onChain = await deps.readEscrowSubmission(task.escrowTaskId, worker).catch(() => null);
        if (onChain == null) return res.status(503).json({ error: 'Could not read the escrow on Base. Try again in a few seconds.' });
        if (/^0x0*$/.test(String(onChain))) return res.status(409).json({ error: 'Record your delivery on the escrow first (the app asks your wallet for it), then submit.' });
      }

      if (task.mode === 'claim' && !task.claimedBy) {
        task.claimedBy = worker;
        task.claimedName = clean(b.blockyName, 60) || 'Builder';
        task.claimedAt = Date.now();
        task.claimActorType = actorType;
      }

      const sub = {
        id: `sub-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        worker,
        blockyName: clean(b.blockyName, 60) || (actorType === 'agent' ? 'AI agent' : 'Builder'),
        actorType,
        agentId: /^\d{1,12}$/.test(agentId) ? agentId : '',
        summary,
        proofUrl,
        deliveryHash: hashDelivery({ taskId: task.id, worker, summary, proofUrl }),
        createdAt: Date.now(),
        paid: false,
        payTxHash: null,
        evaluation: null,
      };
      if (task.evaluator && task.evaluator !== 'self') {
        sub.evaluation = await evaluateSubmission(task, sub).catch(() => null);
      }
      task.submissions = [sub, ...(task.submissions || [])].slice(0, 50);
      await saveTasks(tasks);
      return res.status(200).json({ ok: true, submission: sub, task });
    }

    if (action === 'evaluate') {
      const task = tasks.find((t) => t.id === b.taskId);
      if (!task) return res.status(404).json({ error: 'Task not found.' });
      const sub = (task.submissions || []).find((s) => s.id === b.submissionId);
      if (!sub) return res.status(404).json({ error: 'Submission not found.' });
      if (task.evaluator === 'self') return res.status(400).json({ error: 'This task uses Self-Approve rather than an automated Evaluator.' });
      sub.evaluation = await evaluateSubmission(task, sub);
      await saveTasks(tasks);
      return res.status(200).json({ ok: true, evaluation: sub.evaluation, submission: sub, task });
    }

    if (action === 'approve') {
      const task = tasks.find((t) => t.id === b.taskId);
      if (!task) return res.status(404).json({ error: 'Task not found.' });
      if (!isAddress(b.requester || '', { strict: false }) || getAddress(b.requester).toLowerCase() !== task.requester) {
        return res.status(403).json({ error: 'Only the task requester can approve and pay.' });
      }
      const sub = (task.submissions || []).find((s) => s.id === b.submissionId);
      if (!sub) return res.status(404).json({ error: 'Submission not found.' });
      const tx = clean(b.payTxHash, 80);
      if (!/^0x[0-9a-fA-F]{64}$/.test(tx)) return res.status(400).json({ error: 'Valid Base payment transaction hash required.' });

      if (task.status === 'paid') return res.status(409).json({ error: 'This task is already paid.' });
      if (task.status === 'cancelled') return res.status(409).json({ error: 'This task was cancelled.' });
      let paid;
      try { paid = await verifyPayout(task, sub, tx, tasks); } catch (e) { return res.status(409).json({ error: e.message }); }
      sub.paid = true;
      sub.payTxHash = tx;
      task.status = 'paid';
      task.paidAt = Date.now();
      task.payTxHash = tx;
      task.winner = sub.worker;
      task.paidVerified = true;
      task.paidUnits = String(paid.units);
      task.verifiedUsdc = await payoutUsd(task, paid);
      await saveTasks(tasks);
      return res.status(200).json({ ok: true, task });
    }

    if (action === 'cancel') {
      const task = tasks.find((t) => t.id === b.taskId);
      if (!task) return res.status(404).json({ error: 'Task not found.' });
      if (!isAddress(b.requester || '', { strict: false }) || getAddress(b.requester).toLowerCase() !== task.requester) {
        return res.status(403).json({ error: 'Only the task requester can cancel this task.' });
      }
      if (task.status === 'paid') return res.status(409).json({ error: 'Paid tasks cannot be cancelled.' });
      if (task.escrowVerified && task.submissions.length) return res.status(409).json({ error: 'Work was already submitted, so this task can no longer be cancelled.' });
      task.status = 'cancelled';
      await saveTasks(tasks);
      return res.status(200).json({ ok: true, task });
    }

    return res.status(400).json({ error: 'Unknown action.' });
  } catch (e) {
    return res.status(500).json({ error: e?.message || 'Task board error' });
  }
}
