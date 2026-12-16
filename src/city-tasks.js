// The task board's data and actions (screen: src/task-board.js, server: api/city-tasks.js).
// One kind of task: the reward is locked in USDC on Base first, anyone submits work, the poster picks a winner
// and the escrow pays them. Steps that follow a transaction are kept in this browser until they are recorded,
// so a closed tab or a refused signature never strands the money.
import { toHex } from 'viem';
import { BASE_USDC } from './swap-base.js';
import { taskMessage } from './signed.js';
import {
  cancelEscrowOnchain, completeEscrowOnchain, escrowConfigured, escrowLockOf, escrowPayoutOf, hashCriteria, hashDelivery,
  lockTaskEscrow, refundExpiredEscrowOnchain, settleDefaultEscrowOnchain, submitWorkEscrowOnchain,
} from './task-escrow.js';

export const REVIEW_MS = 3 * 86400e3; // after the deadline, the poster's time to pick a winner
const PENDING_POST = 'basecity:task-post:v1';
const payKey = (id) => `basecity:task-pay:${id}`;

const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } },
  set(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
};

export function formatTaskReward(t) {
  const sym = String(t?.rewardToken || 'USDC').toUpperCase();
  const amt = Number(t?.rewardAmount ?? t?.rewardUsdc ?? 0);
  return sym === 'USDC' ? `$${amt.toFixed(2)}` : `${Number(amt.toFixed(5))} ${sym}`;
}

export async function fetchCityTasks() {
  const r = await fetch('/api/city-tasks', { cache: 'no-store', signal: AbortSignal.timeout(8000) });
  const j = await r.json().catch(() => null);
  if (!r.ok || !Array.isArray(j?.tasks)) throw new Error('The task board did not answer. Try again in a moment.');
  return j.tasks;
}

async function callBoard(body) {
  let r;
  try { r = await fetch('/api/city-tasks', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); }
  catch { throw new Error('The task board could not be reached. Check your connection and try again.'); }
  const j = await r.json().catch(() => null);
  if (!r.ok || !j) throw new Error(j?.error || `The task board answered ${r.status}. Try again.`);
  return j;
}
// signed by the wallet that takes the action: a message, no transaction, no gas
async function signedCall({ provider, account }, action, body) {
  const issuedAt = new Date().toISOString();
  const full = { ...body, action };
  const signature = await provider.request({ method: 'personal_sign', params: [toHex(taskMessage(action, full, issuedAt)), account] });
  return callBoard({ ...full, issuedAt, signature });
}

// ---------- posting: lock the reward, then list the task ----------
export const pendingPost = (account) => { const p = store.get(PENDING_POST); return p && p.account === account?.toLowerCase() ? p : null; };

export async function postTask(wallet, { title, brief, criteria = '', rewardAmount, expiryHours = 72, onStatus }) {
  if (!escrowConfigured()) throw new Error('Posting is closed: the reward escrow is not set up here.');
  if (pendingPost(wallet.account)) throw new Error('Finish your last post first: its reward is already locked.');
  const amount = Math.round(Number(String(rewardAmount).replace(',', '.')) * 100) / 100;
  if (!(amount >= 0.1)) throw new Error('The reward must be at least 0.10 USDC.');
  const task = {
    title: title.trim(), brief: brief.trim(), criteria: criteria.trim(), category: 'Builder', mode: 'bounty', audience: 'all',
    evaluator: 'self', gate: 'open', expiryHours: Number(expiryHours), rewardToken: 'USDC', rewardTokenAddress: BASE_USDC,
    rewardDecimals: 6, rewardAmount: amount, rewardUsdc: amount, requester: wallet.account,
  };
  const pending = { account: wallet.account.toLowerCase(), task, tx: null, escrowTaskId: null };
  let reverted = false;
  try {
    pending.escrowTaskId = (await lockTaskEscrow({
      ...wallet, tokenAddress: BASE_USDC, amount, decimals: 6, evaluatorAddress: wallet.account, expiryHours: task.expiryHours,
      criteriaHash: hashCriteria(task), onStatus,
      onSent: (tx) => { pending.tx = tx; store.set(PENDING_POST, pending); },
      onReverted: () => { reverted = true; },
    })).escrowTaskId;
  } finally { if (reverted) store.set(PENDING_POST, null); }
  store.set(PENDING_POST, pending);
  return finishPost(wallet, { onStatus });
}

async function pendingLock(wallet) {
  const p = pendingPost(wallet.account);
  if (!p) throw new Error('There is no unfinished post in this browser.');
  if (p.escrowTaskId == null) {
    const lock = await escrowLockOf(p.tx);
    if (lock.reverted) { store.set(PENDING_POST, null); throw new Error('That transaction failed on Base, so no reward was locked. You can post again.'); }
    if (lock.escrowTaskId == null) throw new Error('Base has not confirmed your lock yet. Try again in a minute.');
    p.escrowTaskId = lock.escrowTaskId; store.set(PENDING_POST, p);
  }
  return p;
}
export async function finishPost(wallet, { onStatus } = {}) {
  const p = await pendingLock(wallet);
  onStatus?.('Reward locked. Sign to list your task (no gas)…');
  const { task } = await signedCall(wallet, 'create', { ...p.task, escrowTaskId: p.escrowTaskId, escrowTxHash: p.tx });
  store.set(PENDING_POST, null);
  return task;
}
export async function abandonPost(wallet, { onStatus } = {}) {
  const p = await pendingLock(wallet);
  await cancelEscrowOnchain({ ...wallet, escrowTaskId: p.escrowTaskId, onStatus });
  store.set(PENDING_POST, null);
}
// the listing went through but its answer was lost: the board already shows it
export function clearListedPost(account, tasks) {
  const p = pendingPost(account);
  if (p && tasks.some((t) => (p.escrowTaskId != null && t.escrowTaskId === p.escrowTaskId) || (p.tx && t.escrowTxHash === p.tx))) store.set(PENDING_POST, null);
}

// ---------- working ----------
export async function submitTask(wallet, task, { name, summary, proofUrl = '', onStatus }) {
  const work = { taskId: task.id, worker: wallet.account, blockyName: name, actorType: 'citizen', agentId: '', summary: summary.trim(), proofUrl: proofUrl.trim() };
  if (task.escrowTaskId != null) await submitWorkEscrowOnchain({ ...wallet, escrowTaskId: task.escrowTaskId, deliveryHash: hashDelivery(work), onStatus });
  onStatus?.('Sign to send your work to the poster (no gas)…');
  return (await signedCall(wallet, 'submit', work)).task;
}

// ---------- paying and closing ----------
// Each payout is remembered as soon as it is sent. A retry records that payment instead of sending another.
async function payout(task, send, onStatus) {
  const key = payKey(task.id);
  let tx = store.get(key);
  if (tx && (await escrowPayoutOf(tx)).reverted) { store.set(key, null); tx = null; }
  if (!tx) tx = await send((hash) => store.set(key, hash));
  onStatus?.('Checking the payment on Base…');
  const { winner, reverted } = await escrowPayoutOf(tx);
  if (reverted) { store.set(key, null); throw new Error('That payment failed on Base. Nothing was paid; you can try again.'); }
  if (!winner) throw new Error('Base has not confirmed the payment yet. Press the button again in a minute; it will not pay twice.');
  const sub = task.submissions.find((s) => s.worker === winner);
  if (!sub) throw new Error('The winner was paid on Base, but the board has no matching submission to record.');
  const { task: paid } = await callBoard({ action: 'approve', taskId: task.id, submissionId: sub.id, requester: task.requester, payTxHash: tx });
  store.set(key, null);
  return paid;
}
export const payTask = (wallet, task, submission, { onStatus } = {}) => payout(task,
  (onSent) => completeEscrowOnchain({ ...wallet, escrowTaskId: task.escrowTaskId, winner: submission.worker, onStatus, onSent }), onStatus);
// The poster never decided: 3 days after the deadline anyone can have the escrow pay the first person who submitted.
export const settleTask = (wallet, task, { onStatus } = {}) => payout(task,
  (onSent) => settleDefaultEscrowOnchain({ ...wallet, escrowTaskId: task.escrowTaskId, onStatus, onSent }), onStatus);

// The escrow returns the money; the board reads that from the chain, so closing needs no second signature.
export async function closeTask(wallet, task, { onStatus } = {}) {
  if (task.escrowTaskId == null) return (await signedCall(wallet, 'cancel', { taskId: task.id, requester: wallet.account })).task;
  const key = `basecity:task-close:${task.id}`;
  if (!store.get(key)) {
    const close = Date.now() > (task.escrowDeadline || task.expiryTime) ? refundExpiredEscrowOnchain : cancelEscrowOnchain;
    store.set(key, await close({ ...wallet, escrowTaskId: task.escrowTaskId, onStatus }));
  }
  onStatus?.('Money returned. Closing the task…');
  const { task: closed } = await callBoard({ action: 'cancel', taskId: task.id, requester: wallet.account });
  store.set(key, null);
  return closed;
}
