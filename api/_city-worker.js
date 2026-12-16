// The automatic worker's side of the task board: picks an open BaseCity task, researches it, submits the report.
// Kept out of city-tasks.js so the board itself depends on nothing from the worker or Blue Agent.
import { getAddress, isAddress } from 'viem';
import { client } from './_store.js';
import { read as readWorker, writeIf as writeWorkerIf, lock as lockWorker } from './_worker-store.js';
import { assertOwners, log as logWorker } from './_worker-engine.js';
import { researchExit } from './_worker-research.js';
import { researchStock } from './_worker-stock.js';
import { linksOf } from './agent-link.js';
import { recordWork } from './_workfeed.js';
import { bumpJobsPaid } from './_profile.js';
import { evaluateSubmission } from './_evaluator.js';
import { hashDelivery } from '../src/task-escrow.js';
import { clean, loadCityTasks, loadTasks, normalizeTask, saveTasks } from './city-tasks.js';

export async function submitAgentCityTask({ taskId, worker, blockyName, agentId, summary, proofUrl = '' }) {
  const rawTasks = await loadTasks();
  const tasks = rawTasks.map(normalizeTask);
  const task = tasks.find((t) => t.id === taskId);
  if (!task) throw new Error('City task not found.');
  if (task.status !== 'open') throw new Error('City task is no longer open.');
  if (task.audience === 'citizen') throw new Error('City task is restricted to Citizens.');
  if (!isAddress(worker || '', { strict: false })) throw new Error('Valid worker Base wallet address required.');
  const addr = getAddress(worker).toLowerCase();
  if (addr === task.requester) throw new Error('Worker cannot submit to own task.');
  if (task.mode === 'claim' && task.claimedBy && task.claimedBy.toLowerCase() !== addr) {
    throw new Error('City task is already claimed by another worker.');
  }
  if ((task.submissions || []).some((s) => s.worker?.toLowerCase() === addr)) {
    throw new Error('Worker already submitted to this task.');
  }
  const cleanSummary = clean(summary, 1500);
  if (!cleanSummary || cleanSummary.length < 8) throw new Error('Submission summary too short.');
  const cleanAgent = clean(agentId, 20).replace(/^#\s*/, '');
  const cleanName = clean(blockyName, 60) || 'AI agent';

  if (task.mode === 'claim' && !task.claimedBy) {
    task.claimedBy = addr;
    task.claimedName = cleanName;
    task.claimedAt = Date.now();
    task.claimActorType = 'agent';
  }
  const sub = {
    id: `sub-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    worker: addr,
    blockyName: cleanName,
    actorType: 'agent',
    agentId: /^\d{1,12}$/.test(cleanAgent) ? cleanAgent : '',
    summary: cleanSummary,
    proofUrl: clean(proofUrl, 300),
    deliveryHash: hashDelivery({ taskId: task.id, worker: addr, summary: cleanSummary, proofUrl: clean(proofUrl, 300) }),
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
  return { ok: true, submission: sub, task };
}

const TICKER_RE = /\b\$?(NVDA|TSLA|AAPL|MSFT|AMZN|GOOGL|META|MSTR|COIN|SNDK|SPCX|PLTR|AMD|NFLX|CRCL|HOOD|SPY|QQQ|SLV|GLD)c?\b/i;

export function inferCityTaskSkill(task) {
  const text = `${task?.title || ''} ${task?.brief || ''}`;
  if (/exit\s*screen|trending\s+tokens\s+on\s+base/i.test(text)) {
    return { skill: 'base-token-exit-screen', ticker: null };
  }
  const explicit = (/ticker\s*:\s*\$?([A-Z]{2,6})c?\b/i.exec(text) || [])[1];
  const matched = explicit ? explicit.toUpperCase().replace(/C$/, '') : ((TICKER_RE.exec(text) || [])[1] || '').toUpperCase();
  if (!matched) return null;
  if (/weekend|friday\s+close|gap/i.test(text)) return { skill: 'stock-weekend-gap', ticker: matched };
  if (/after[\s-]?hours|volume|transfers?/i.test(text)) return { skill: 'stock-after-hours-volume', ticker: matched };
  return { skill: 'stock-nav-premium', ticker: matched };
}

export function eligibleCityTask(task, s) {
  if (!task || task.status !== 'open') return false;
  if (task.audience === 'citizen') return false;
  if (task.requester?.toLowerCase() === s.owner) return false;
  if (task.claimedBy && task.claimedBy.toLowerCase() !== s.owner) return false;
  if ((task.submissions || []).some((sub) => sub.worker?.toLowerCase() === s.owner)) return false;
  if ((s.items || []).some((d) => d.jobId === task.id && d.status !== 'Skipped')) return false;
  return !!inferCityTaskSkill(task);
}

async function syncCityItems(s, cityTasks) {
  let changed = false;
  for (const item of (s.items || []).filter((i) => i.source === 'basecity' && !i.receipt && i.status !== 'Skipped')) {
    const ct = cityTasks.find((t) => t.id === item.jobId);
    if (ct && ct.status === 'paid' && ct.paidVerified && ct.winner?.toLowerCase() === s.owner && ct.payTxHash) {
      item.receipt = {
        tx: ct.payTxHash,
        amountUnits: Math.round((Number(ct.verifiedUsdc) || 0) * 1e6),
        verifiedAt: new Date().toISOString(),
      };
      item.status = 'Paid';
      changed = true;
      logWorker(s, 'Paid', `BaseCity ${ct.id}: ${ct.rewardAmount} ${ct.rewardToken}`);
      await bumpJobsPaid(item.tokenId || s.settings.tokenId).catch(() => {});
      if (Number(ct.verifiedUsdc) > 0) await recordWork({
        kind: 'job-paid',
        blocky: item.tokenId || s.settings.tokenId,
        agentId: item.agentId || s.settings.agentId,
        usd: Number(ct.verifiedUsdc),
        tx: ct.payTxHash,
        title: item.title,
      }).catch(() => {});
    }
  }
  return changed;
}

export async function tickCityTasks(owner) {
  const release = await lockWorker(owner);
  if (!release) return null;
  try {
    const s = await readWorker(owner);
    if (!s) return null;
    const version = s.version;
    const cityTasks = await loadCityTasks().catch(() => []);
    const synced = await syncCityItems(s, cityTasks);
    if (!s.enabled || Date.now() > Date.parse(s.expiresAt)) {
      if (synced) await writeWorkerIf(s, version);
      return await readWorker(owner);
    }

    const pending = (s.items || []).filter((i) => !['Paid', 'Failed', 'Skipped'].includes(i.status));
    const day = new Date().toISOString().slice(0, 10);
    const today = (s.items || []).filter((i) => i.createdAt?.startsWith(day));
    if (pending.length >= s.settings.maxPending || today.length >= s.settings.maxJobsDaily) {
      if (synced) await writeWorkerIf(s, version);
      return await readWorker(owner);
    }

    const cityTask = cityTasks.find((t) => eligibleCityTask(t, s));
    if (!cityTask) {
      if (synced) await writeWorkerIf(s, version);
      return await readWorker(owner);
    }

    const fleet = s.settings.fleet === false
      ? [{ blocky: s.settings.tokenId, agentId: String(s.settings.agentId) }]
      : await linksOf(owner)
          .then((l) => (l.length ? l : [{ blocky: s.settings.tokenId, agentId: String(s.settings.agentId) }]))
          .catch(() => [{ blocky: s.settings.tokenId, agentId: String(s.settings.agentId) }]);
    const per = s.settings.perBlockyDaily || 2;
    const load = (p) => today.filter((i) => String(i.agentId || s.settings.agentId) === p.agentId).length;
    const pair = fleet.filter((p) => load(p) < per).sort((a, b) => load(a) - load(b))[0];
    if (!pair) {
      if (synced) await writeWorkerIf(s, version);
      return await readWorker(owner);
    }

    const before = await readWorker(owner);
    if (!before || before.version !== version || !before.enabled) return before;

    const inferred = inferCityTaskSkill(cityTask);
    const item = {
      jobId: cityTask.id,
      source: 'basecity',
      title: cityTask.title,
      createdAt: new Date().toISOString(),
      status: 'Researching',
      costUnits: 0,
      tokenId: Number(pair.blocky),
      agentId: pair.agentId,
    };
    s.items.push(item);
    logWorker(s, 'Researching', `BaseCity A2A Blocky #${pair.blocky}: ${cityTask.title}`);
    if (!(await writeWorkerIf(s, version))) return await readWorker(owner);

    try {
      await assertOwners(s.owner, pair.blocky, pair.agentId);
      const pseudoJob = {
        id: cityTask.id,
        title: cityTask.title,
        brief: cityTask.brief,
        contract: {
          skill: inferred.skill,
          chainId: 8453,
          inputs: { ticker: inferred.ticker, chainId: 8453 },
        },
      };
      const report = inferred.skill === 'base-token-exit-screen'
        ? await researchExit(client)
        : await researchStock(pseudoJob, { client });

      Object.assign(item, { ...report, status: 'Needs review' });
      delete item.evidence;

      const current = await readWorker(owner);
      if (!current || current.version !== version || !current.enabled) return current;

      const summaryText = `${report.preview}\n\n${report.result}`.slice(0, 1500);
      const submitted = await submitAgentCityTask({
        taskId: cityTask.id,
        worker: s.owner,
        blockyName: `Blocky #${pair.blocky}`,
        agentId: pair.agentId,
        summary: summaryText,
        proofUrl: '/api/stocks',
      });
      item.deliveryId = submitted.submission.id;
      item.status = 'Submitted';
      await recordWork({
        kind: 'job-delivered',
        blocky: item.tokenId,
        agentId: item.agentId,
        title: cityTask.title,
      }).catch(() => {});
      logWorker(s, 'Submitted', `BaseCity A2A: ${cityTask.title}`);
    } catch (e) {
      item.status = 'Failed';
      item.error = String(e.shortMessage || e.message).slice(0, 500);
      logWorker(s, 'Failed', `BaseCity A2A: ${item.error}`);
    }

    const latest = await readWorker(owner);
    if (latest && latest.version === version && latest.enabled) await writeWorkerIf(s, version);
    return await readWorker(owner);
  } finally {
    await release();
  }
}
