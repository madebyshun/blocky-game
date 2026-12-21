// The task board inside the game (Tasks window, "Earn USDC"): find a task, do it, post one, pay the winner.
import { esc } from './names.js';
import { rejected, restoreWallet } from './wallet.js';
import { escrowConfigured, escrowFeeBps } from './task-escrow.js';
import { REVIEW_MS, abandonPost, clearListedPost, closeTask, fetchCityTasks, finishPost, formatTaskReward, payTask, pendingPost, postTask, settleTask, submitTask } from './city-tasks.js';

const short = (a) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : '');
const scan = (tx) => `https://basescan.org/tx/${encodeURIComponent(tx)}`;
const safeLink = (u) => (/^https?:\/\//i.test(u || '') ? u : '');
const TABS = [['open', 'Open'], ['mine', 'Mine'], ['done', 'Paid'], ['post', 'Post a task']];

export function timeLeft(ms) {
  const min = Math.ceil(ms / 60e3);
  if (min <= 0) return 'Ended';
  if (min < 60) return `${min}m left`;
  const h = Math.floor(min / 60);
  return h < 24 ? `${h}h left` : `${Math.floor(h / 24)}d ${h % 24}h left`;
}
// what this wallet can do with a task right now
export function taskView(t, me, now = Date.now()) {
  const subs = t.submissions || [];
  const poster = Boolean(me) && t.requester === me;
  const mySub = me ? subs.find((s) => s.worker === me) : null;
  const ended = now > t.expiryTime;
  const live = t.status === 'open' || t.status === 'expired';
  const locked = t.escrowVerified === true && t.escrowTaskId != null;
  return {
    poster, mySub,
    listed: live && !ended && locked,
    mine: poster || Boolean(mySub),
    canSubmit: live && !ended && locked && !poster && !mySub,
    canPay: live && locked && poster && subs.length > 0,
    canClose: live && locked && poster && subs.length === 0,
    canSettle: live && locked && subs.length > 0 && now > (t.escrowDeadline || t.expiryTime) + REVIEW_MS && (poster || Boolean(mySub)),
    state: t.status === 'paid' ? 'Paid' : t.status === 'cancelled' ? 'Closed' : !ended ? timeLeft(t.expiryTime - now) : subs.length ? 'In review' : 'Ended',
  };
}

export function createTaskBoard({ onConnect, getName, toast }) {
  const el = document.createElement('div');
  el.className = 'tb';
  let wallet = null, tasks = null, loadErr = '', tab = 'open', openId = '', busy = false, msg = null, fee = null;
  const drafts = {}; // what is typed in each form, kept through redraws and wallet sign-in

  const me = () => wallet?.account.toLowerCase() || '';
  const draft = (form, name, fallback = '') => esc(drafts[form]?.[name] ?? fallback);
  const say = (text, kind = '') => { msg = text ? { text, kind } : null; const m = el.querySelector('.tb-msg'); if (m) { m.hidden = !msg; m.className = `tb-msg lp-msg ${kind}`; m.textContent = text || ''; } };

  async function load() {
    try { tasks = await fetchCityTasks(); loadErr = ''; clearListedPost(me(), tasks); }
    catch (e) { loadErr = e.message; }
    draw();
  }
  async function readWallet() {
    const w = await restoreWallet().catch(() => null);
    if (w?.address && !wallet) { wallet = { account: w.address, provider: w.provider }; draw(); }
  }
  addEventListener('basecity:wallet-changed', (e) => {
    const d = e.detail || {};
    wallet = d.address && d.provider ? { account: d.address, provider: d.provider } : null;
    say(''); draw();
  });

  async function run(work, done) {
    if (busy) return;
    if (!wallet) { onConnect?.(); return; }
    busy = true; draw(); say('Working…');
    try {
      await work((text) => say(text));
      say(done, 'ok'); toast?.('TASK BOARD', done, '');
    } catch (e) { say(rejected(e) ? 'Cancelled in your wallet.' : String(e.shortMessage || e.message || e).slice(0, 240), 'err'); }
    busy = false;
    await load();
  }

  const dis = () => (busy ? ' disabled' : '');
  function details(t, v) {
    const subs = t.submissions || [];
    const seen = v.poster ? subs : v.mySub ? [v.mySub] : [];
    return `<div class="tm-expand">
      <p class="tb-text">${esc(t.brief)}</p>
      ${t.criteria ? `<p class="tb-text"><b>Done when:</b> ${esc(t.criteria)}</p>` : ''}
      ${v.canSubmit ? `<form class="lp-form" data-form="work:${esc(t.id)}">
        <label class="lp-field"><span class="lp-lbl">Your work</span><textarea name="summary" rows="4" required minlength="8" maxlength="1500" placeholder="What you did, and the result">${draft(`work:${t.id}`, 'summary')}</textarea></label>
        <label class="lp-field"><span class="lp-lbl">Link (optional)</span><input name="proofUrl" type="url" maxlength="300" value="${draft(`work:${t.id}`, 'proofUrl')}" placeholder="https://"></label>
        <button type="submit" class="btn primary"${dis()}>${wallet ? 'Submit work' : 'Connect wallet to submit'}</button>
        <small class="tb-note">Your work is public on the board. If the poster picks nobody within 3 days after the deadline, the first person who submitted can collect the reward.</small>
      </form>` : ''}
      ${seen.map((s) => `<div class="tb-sub">
        <b>${s.worker === me() ? 'Your work' : `${esc(s.blockyName || 'Builder')} · ${esc(short(s.worker))}`}</b>
        <p class="tb-text">${esc(s.summary)}</p>
        ${safeLink(s.proofUrl) ? `<a href="${esc(s.proofUrl)}" target="_blank" rel="noopener noreferrer nofollow">${esc(s.proofUrl)}</a>` : ''}
        ${v.canPay ? `<button type="button" class="btn primary" data-pay="${esc(t.id)}" data-sub="${esc(s.id)}"${dis()}>Pick as winner and pay</button>` : ''}
      </div>`).join('')}
      ${v.mySub && !v.poster && t.status !== 'paid' && !v.canSettle ? '<small class="tb-note">Sent. The poster has until 3 days after the deadline to pick a winner.</small>' : ''}
      ${t.status === 'paid' && t.payTxHash && t.winner && t.winner === me() ? `<a class="btn primary" target="_blank" rel="noopener" href="https://x.com/intent/post?text=${encodeURIComponent(`I got paid ${formatTaskReward(t)} for a task in BaseCity. The payment, on Base:`)}&url=${encodeURIComponent(scan(t.payTxHash))}">Share the payment on X</a>` : ''}
      ${v.canSettle ? `<button type="button" class="btn" data-settle="${esc(t.id)}"${dis()}>Review time is over: pay the first submitter</button>` : ''}
      ${v.canClose ? `<button type="button" class="btn" data-close="${esc(t.id)}"${dis()}>Close and take back ${esc(formatTaskReward(t))}</button>` : ''}
      <small class="tb-note">Posted by ${v.poster ? 'you' : esc(short(t.requester))}${t.escrowTxHash ? ` · <a href="${scan(t.escrowTxHash)}" target="_blank" rel="noopener">Locked reward</a>` : ''}${t.payTxHash ? ` · <a href="${scan(t.payTxHash)}" target="_blank" rel="noopener">Payment</a>` : ''}</small>
    </div>`;
  }
  function card(t) {
    const v = taskView(t, me()), n = (t.submissions || []).length, open = openId === t.id;
    return `<article class="tm-card${t.status === 'paid' ? ' paid' : ''}">
      <button type="button" class="tb-row" data-toggle="${esc(t.id)}" aria-expanded="${open}">
        <span><b>${esc(t.title)}</b><small>${esc(v.state)} · ${n} submitted${v.poster ? ' · yours' : ''}</small></span>
        <strong>${esc(formatTaskReward(t))}</strong>
      </button>${open ? details(t, v) : ''}</article>`;
  }
  function list() {
    if (!tasks) return loadErr ? `<p class="lp-desc">${esc(loadErr)}</p><button type="button" class="btn" data-reload>Try again</button>` : '<p class="lp-desc">Loading tasks…</p>';
    if (tab === 'mine' && !wallet) return '<p class="lp-desc">Connect your wallet to see the tasks you posted or worked on.</p><button type="button" class="btn primary" data-connect>Connect wallet</button>';
    const shown = tasks.filter((t) => { const v = taskView(t, me()); return tab === 'open' ? v.listed : tab === 'mine' ? v.mine : t.status === 'paid'; });
    if (shown.length) return `<div class="tm-list">${shown.map(card).join('')}</div>`;
    if (tab === 'open') return '<p class="lp-desc">No paid task is open right now. A task shows up here once someone has locked its USDC reward on Base, so every reward you see is really there. Need something done? Post the first one.</p><button type="button" class="btn primary" data-tab="post">Post a task</button>';
    return `<p class="lp-desc">${tab === 'mine' ? 'You have not posted or worked on a task yet.' : 'No task has been paid yet.'}</p>`;
  }
  function postForm() {
    const p = pendingPost(wallet?.account);
    if (p) return `<div class="tb-sub"><b>Finish posting “${esc(p.task.title)}”</b>
      <p class="tb-text">$${Number(p.task.rewardAmount).toFixed(2)} is locked, but the task is not on the board yet.</p>
      <div class="tb-acts"><button type="button" class="btn primary" data-finish${dis()}>Finish posting</button><button type="button" class="btn" data-abandon${dis()}>Take my USDC back</button></div></div>`;
    if (!escrowConfigured()) return '<p class="lp-desc">Posting is closed here: the reward escrow is not set up.</p>';
    const hours = drafts.post?.expiryHours || '72';
    return `<form class="lp-form" data-form="post">
      <label class="lp-field"><span class="lp-lbl">What do you need?</span><input name="title" required minlength="4" maxlength="120" value="${draft('post', 'title')}" placeholder="e.g. Write a thread about our launch"></label>
      <label class="lp-field"><span class="lp-lbl">Details</span><textarea name="brief" rows="3" required minlength="10" maxlength="1200" placeholder="Everything someone needs to start">${draft('post', 'brief')}</textarea></label>
      <label class="lp-field"><span class="lp-lbl">Done when (optional)</span><input name="criteria" maxlength="1000" value="${draft('post', 'criteria')}" placeholder="e.g. 5 posts, published, link included"></label>
      <div class="lp-grid">
        <label class="lp-field"><span class="lp-lbl">Reward (USDC)</span><input name="rewardAmount" type="number" required min="0.1" max="100000" step="0.01" value="${draft('post', 'rewardAmount', '5')}"></label>
        <label class="lp-field"><span class="lp-lbl">Time to submit</span><select name="expiryHours">${[['24', '1 day'], ['72', '3 days'], ['168', '7 days'], ['336', '14 days']].map(([h, l]) => `<option value="${h}"${h === hours ? ' selected' : ''}>${l}</option>`).join('')}</select></label>
      </div>
      <small class="tb-note">The reward is locked on Base when you post${fee == null ? '' : ` and the winner gets ${100 - fee / 100}% of it (${fee / 100}% fee)`}. You can take it back until someone submits work; after that, it goes to the person you pick, or to the first who submitted if you pick nobody within 3 days after the deadline.</small>
      <button type="submit" class="btn primary"${dis()}>${wallet ? 'Lock reward and post' : 'Connect wallet to post'}</button>
    </form>`;
  }
  function draw() {
    if (!el.isConnected) return;
    const active = el.contains(document.activeElement) ? document.activeElement : null;
    const focus = active?.name && [active.closest('form')?.dataset.form, active.name];
    const scroll = el.querySelector('.tm-list')?.scrollTop || 0;
    el.innerHTML = `
      <nav class="lp-seg" aria-label="Task board">${TABS.map(([id, label]) => `<button type="button" class="lp-seg-btn${tab === id ? ' on' : ''}" data-tab="${id}">${label}</button>`).join('')}</nav>
      <div class="tb-msg lp-msg ${msg?.kind || ''}" role="status"${msg ? '' : ' hidden'}>${esc(msg?.text || '')}</div>
      <div class="tb-body">${tab === 'post' ? postForm() : list()}</div>
      <div class="tb-foot">${wallet ? `<span>${esc(short(wallet.account))}</span><button type="button" data-connect>Wallet</button>` : '<button type="button" data-connect>Connect wallet</button>'}</div>`;
    const l = el.querySelector('.tm-list'); if (l) l.scrollTop = scroll;
    if (focus) [...el.querySelectorAll('form')].find((f) => f.dataset.form === focus[0])?.elements[focus[1]]?.focus();
  }

  el.addEventListener('input', (e) => { const f = e.target.closest('form'); if (f && e.target.name) (drafts[f.dataset.form] ||= {})[e.target.name] = e.target.value; });
  el.addEventListener('submit', (e) => {
    e.preventDefault();
    const key = e.target.dataset.form, f = Object.fromEntries(new FormData(e.target));
    drafts[key] = f;
    if (key === 'post') {
      run(async (onStatus) => { const t = await postTask(wallet, { ...f, onStatus }); delete drafts.post; tab = 'mine'; openId = t.id; }, 'Your task is on the board.');
    } else {
      const t = tasks.find((x) => `work:${x.id}` === key);
      if (t) run(async (onStatus) => { await submitTask(wallet, t, { ...f, name: getName?.() || 'Builder', onStatus }); delete drafts[key]; }, 'Your work was sent to the poster.');
    }
  });
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || b.type === 'submit') return;
    const d = b.dataset, find = (id) => tasks?.find((t) => t.id === id);
    if (d.tab) { tab = d.tab; say(''); draw(); }
    else if (d.toggle) { openId = openId === d.toggle ? '' : d.toggle; draw(); }
    else if ('connect' in d) onConnect?.();
    else if ('reload' in d) load();
    else if (d.pay) { const t = find(d.pay), s = t?.submissions.find((x) => x.id === d.sub); if (s) run((onStatus) => payTask(wallet, t, s, { onStatus }), 'Winner paid on Base.'); }
    else if (d.settle) { const t = find(d.settle); if (t) run((onStatus) => settleTask(wallet, t, { onStatus }), 'The first submitter was paid on Base.'); }
    else if (d.close) { const t = find(d.close); if (t) run((onStatus) => closeTask(wallet, t, { onStatus }), 'Task closed. Your USDC is back in your wallet.'); }
    else if ('finish' in d) run(async (onStatus) => { const t = await finishPost(wallet, { onStatus }); delete drafts.post; tab = 'mine'; openId = t.id; }, 'Your task is on the board.');
    else if ('abandon' in d) run((onStatus) => abandonPost(wallet, { onStatus }), 'Your USDC is back in your wallet.');
  });

  return {
    el,
    show() { draw(); load(); if (!wallet) readWallet(); if (escrowConfigured()) escrowFeeBps().then((v) => { if (v !== fee) { fee = v; if (tab === 'post') draw(); } }); },
  };
}
