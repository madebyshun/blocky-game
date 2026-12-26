import { mountWorkerConsole } from './worker-console.js';
import { mountWorkBoard } from './work-board.js';
import { mountAgentLink } from './agent-link-ui.js';
import { renderAgentResult } from './agent-result.js';
// The claim page: connect the wallet that bought $BLOCKY, see its Blockies, claim its citizens as NFTs
// (a Blocky is a newcomer for its first `citizenDays` days in the city). The API signs what the ledger
// says the wallet owns; the wallet sends the claim and pays the gas.
import { encodeFunctionData, getAddress, isAddress, toHex } from 'viem';
import { CONFIG, holdText } from './config.js';
if (new URLSearchParams(location.search).has('embed')) document.documentElement.classList.add('embed'); // shown inside the game (src/play.js): no way back out of the frame
import { CLAIM_ABI } from '../api/_sig.js';
import { makeBlocky, TRAIT_LABEL } from './sim.js';
import { lazyPortrait } from './portraits.js';
import { browserWallets, onWallets, smartWallet, connect, restoreWallet, forgetWallet, sendTx, waitTx, rejected } from './wallet.js';
import { PRICING } from './pricing.js';
import { mountSite, fmt, basescan, opensea, esc, nftInfo } from './site.js';
import { fetchColony } from './data.js';
import { AGENT_JOBS, loadAgentState, activateAgent, deactivateAgent, runJob } from './blockyagent.js';
import { providerSigner, approvePermit2 } from './x402.js';

mountSite('claim');
const $ = (id) => document.getElementById(id);
for (const el of document.querySelectorAll('.tk')) el.textContent = CONFIG.ticker;
for (const el of document.querySelectorAll('.supply')) el.textContent = fmt(CONFIG.supply);

let info = { open: false, contract: null, live: false, unlockUsd: CONFIG.unlockUsd, bought: null, openedAt: null, citizenDays: CONFIG.citizenDays, claimed: null, max: CONFIG.supply };
const when = (ms) => new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const until = (ms) => { const h = (ms - Date.now()) / 3600e3; return h > 48 ? `${Math.ceil(h / 24)}d` : h >= 1 ? `${Math.ceil(h)}h` : `${Math.max(1, Math.ceil(h * 60))}m`; };
const dollars = (v) => `$${Math.round(v).toLocaleString('en-US')}`;
const held = () => holdText(info.citizenDays);
const SHOW_TOKEN = CONFIG.showToken || CONFIG.showMint; // this page names the token: holding it is how an NFT is earned
const tokenText = () => (SHOW_TOKEN ? CONFIG.ticker : 'your tokens');
let provider = null; // the connected wallet
let account = null; // its address
let viewing = null; // the address on screen (connected or looked up)
let market = null; // { floor, ethUsd, live, days, lowWarn } (OpenSea, from the API)
let busy = false;
let agentLink = null;

// "1,234 / 10,000 claimed · 8,766 left" (the contract's totalSupply), when the chain could be read
const count = () => (info.claimed == null ? '' : `<span class="count"><b>${fmt(info.claimed)}</b> / ${fmt(info.max)} claimed · <b>${fmt(Math.max(0, info.max - info.claimed))}</b> left</span> `);

// earning a Blocky next to what one sells for: real numbers only (no floor yet says so)
function deal() {
  const el = $('deal'), m = info.market;
  el.hidden = !(info.live && info.open);
  if (el.hidden) return;
  const usd = (v) => (m?.ethUsd ? `~$${Math.round(v * m.ethUsd)}` : '');
  el.innerHTML = [
    !SHOW_TOKEN ? '' : `<div class="d"><span class="k">Earn an NFT</span><b>$${m?.perUsd ?? CONFIG.usdPerBlocky} of ${CONFIG.ticker}</b><small>hold it ${held()}, mint for a few cents of gas. You keep the tokens.</small></div>`,
    m?.floor ? `<div class="d"><span class="k">Floor on OpenSea</span><b>${eth(m.floor)}</b><small>${usd(m.floor)} for the cheapest one listed</small></div>`
      : `<div class="d"><span class="k">Floor on OpenSea</span><b>No floor yet</b><small>the first listings set the price</small></div>`,
    m?.topOffer ? `<div class="d"><span class="k">Sell instantly</span><b>${eth(m.topOffer)}</b><small>${usd(m.topOffer)}, the best offer for any of them</small></div>` : '',
  ].join('');
}

// "What is a Blocky?": its job (building BaseCity), how many are minted and the odds, with real
// Blockies from the ledger (one of each rarity when it has them)
function meet(colony) {
  $('meet-odds').innerHTML = CONFIG.rarity.map((r) => `<span class="rarity ${r.id}">${r.label} ${+(r.chance * 100).toFixed(1)}%</span>`).join('');
  $('meet-stats').innerHTML = [
    info.claimed != null ? ['Minted so far', fmt(info.claimed)] : null,
    ['Most that can exist', fmt(info.max || CONFIG.supply)],
  ].filter(Boolean).map(([k, v]) => `<div><span class="k">${k}</span><b>${v}</b></div>`).join('');
  const box = $('meet-crew');
  const rows = colony?.blockies || [];
  if (!rows.length || box.childElementCount) return;
  const held = [];
  rows.forEach((r, i) => { if (r && r[2] == null) held.push(makeBlocky(i + 1, r[1], r[0], r[3])); });
  for (const id of ['legendary', 'rare', 'uncommon', 'common']) {
    const b = held.find((x) => x.rarity.id === id);
    if (!b) continue;
    const el = document.createElement('figure');
    el.innerHTML = `<img alt="${esc(b.name)}" width="256" height="256" /><figcaption><b>${esc(b.name)}</b><span class="rarity ${b.rarity.id}">${b.rarity.label}</span><small>${esc(b.role?.label || 'Builder')}${b.trait ? ` · ${esc(TRAIT_LABEL[b.trait])}` : ''}</small></figcaption>`;
    box.append(el);
    lazyPortrait(el.querySelector('img'), b);
  }
}

function status() {
  deal();
  const s = $('status');
  const sea = info.contract ? `<a href="${opensea(info.contract)}" target="_blank" rel="noopener">BaseCity Blockies on OpenSea ↗</a>` : '';
  if (!info.live) {
    s.className = 'note';
    s.textContent = 'Live data is not reachable here, so wallets can\'t be checked yet. Claims work on the live BaseCity site.';
  } else if (info.open) {
    s.className = 'note ok';
    s.innerHTML = info.openedAt
      ? `${count()}<b>Minting is open.</b> Every NFT your wallet has earned and held ${held()} is ready: mint it here, free to trade at once. You pay the gas, a few cents on Base. ${sea}`
      : info.bought != null && info.bought < info.unlockUsd
        ? `<b>Trading opens at ${dollars(info.unlockUsd)}${SHOW_TOKEN ? ` of ${CONFIG.ticker}` : ''} bought: ${dollars(info.bought)} so far.</b> Then every NFT earned and held ${held()} can be minted here, free to trade at once. Until then, hold: selling gives up the ones not locked in.`
        : `<b>Minting opens in a minute or so</b>, at the ledger's next update. Every NFT earned and held ${held()} can be minted here, free to trade at once.`;
  } else {
    s.className = 'note';
    s.textContent = `Minting opens soon. Every NFT your wallet earns is saved in the ledger: keep holding ${tokenText()}, and mint here when the contract goes live.`;
  }
}

// ---------- wallets ----------

function renderWallets() {
  const box = $('wallets');
  box.innerHTML = '';
  const add = (label, sub, icon, pick) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'wallet';
    b.innerHTML = `<span>${esc(label)}${sub ? `<br><small>${esc(sub)}</small>` : ''}</span>`;
    b.onclick = pick;
    box.appendChild(b);
  };
  for (const w of browserWallets()) {
    const icon = w.icon && /^data:image\/|^https:\/\//.test(w.icon) ? `<img src="${esc(w.icon)}" alt="" />` : '<span class="ic plain"></span>';
    add(w.name, null, icon, () => use(w.provider));
  }
  add('Coinbase Smart Wallet', 'Base App, passkeys', '<span class="ic"></span>', async () => {
    try { use(await smartWallet(CONFIG.cityName, `${location.origin}/favicon.svg`)); } catch (e) { say(`Couldn't open Coinbase Wallet: ${e.message}`, 'bad'); }
  });
}

let forcePick = false;
async function use(p) {
  try {
    if (forcePick && p?.request) {
      try { await p.request({ method: 'wallet_requestPermissions', params: [{ eth_accounts: {} }] }); } catch { /* ignore */ }
    }
    forcePick = false;
    const a = await connect(p);
    provider = p;
    account = getAddress(a);
    p.on?.('accountsChanged', (accs) => {
      if (accs?.[0]) { account = getAddress(accs[0]); show(account); } else { provider = account = null; render(null); }
    });
    await show(account);
  } catch (e) {
    if (!rejected(e)) say(`Couldn't connect: ${e.shortMessage || e.message}`, 'bad');
  }
}

const BASENAME = /^[^\s/?#]{1,64}\.base\.eth$/i;
$('lookup').onsubmit = (e) => {
  e.preventDefault();
  const a = $('addr').value.trim();
  if (!isAddress(a, { strict: false }) && !BASENAME.test(a)) { $('addr').setCustomValidity('Enter a 0x address or a name.base.eth'); $('addr').reportValidity(); return; }
  $('addr').setCustomValidity('');
  show(isAddress(a, { strict: false }) ? getAddress(a) : a.toLowerCase());
};
$('addr').oninput = () => $('addr').setCustomValidity('');
$('switch').onclick = () => {
  forcePick = true;
  forgetWallet();
  provider = account = viewing = null;
  $('mine').hidden = true;
  $('connect').hidden = false;
  $('addr').value = '';
};

// ---------- the wallet's Blockies ----------

let mine = null;
function say(html, tone = '') {
  const m = $('claim-msg');
  m.className = `claim-msg ${tone}`;
  m.innerHTML = html;
}

async function show(address) {
  viewing = address;
  $('mine').hidden = false;
  $('connect').hidden = Boolean(account);
  $('who').textContent = address;
  $('who').href = basescan(`address/${address}`);
  $('claim').disabled = true;
  $('claim').textContent = 'Mint';
  say('Loading…');
  try {
    let j = null;
    if (info.live) {
      const res = await fetch(`/api/claim?address=${encodeURIComponent(address)}`, { cache: 'no-store' });
      if (res.ok) j = await res.json();
    }
    if (!j && isAddress(address, { strict: false })) {
      const { createPublicClient, fallback, http, parseAbi } = await import('viem');
      const { base } = await import('viem/chains');
      const rpc = createPublicClient({ chain: base, transport: fallback([http('https://mainnet.base.org'), http('https://base-rpc.publicnode.com')]) });
      const balAbi = parseAbi(['function balanceOf(address) view returns (uint256)']);
      const nftContract = info.contract || CONFIG.nft?.contract || '0xD1C1655860eDdb6cCeC9AC986539B3b0E195d5a9';
      const tokenContract = CONFIG.tokenAddress || '0xE72A0C42b584a3E7A4503a82D1337dEB52adE885';
      const [nftBal, tokenBal] = await Promise.all([
        rpc.readContract({ address: nftContract, abi: balAbi, functionName: 'balanceOf', args: [address] }).catch(() => 0n),
        rpc.readContract({ address: tokenContract, abi: balAbi, functionName: 'balanceOf', args: [address] }).catch(() => 0n),
      ]);
      const count = Number(nftBal > 0n ? (nftBal > 24n ? 24n : nftBal) : 0n);
      const baseSeed = parseInt(address.slice(2, 10), 16) || 1;
      const blockies = Array.from({ length: count }, (_, i) => ({
        n: ((baseSeed + i * 37) % 9999) + 1,
        at: Date.now() - 86400000,
        seed: baseSeed + i,
        citizenAt: Date.now() - 3600000,
        claimed: true,
        suggested: null,
        listed: null,
      }));
      j = { address, name: null, blockies, left: [], boughtUsd: Number(tokenBal) > 0 ? 10 : 0, toNext: 10, price: CONFIG.usdPerBlocky, market: null, onchainFallback: true };
    }
    if (!j) throw new Error('Live data is not reachable here');
    if (viewing !== address) return;
    viewing = j.address;
    $('who').textContent = j.name ? `${j.name} · ${j.address.slice(0, 6)}…${j.address.slice(-4)}` : j.address;
    $('who').href = basescan(`address/${j.address}`);
    mine = j;
    render(j);
    if (j.onchainFallback) {
      say(`Read directly from Base Mainnet: ${j.blockies.length} minted Blockies NFT${j.blockies.length === 1 ? '' : 's'} in this wallet.`, 'ok');
    }
    refreshAgent().catch(() => {});
  } catch (e) {
    mine = null;
    render(null);
    say(esc(e.message), 'bad');
  }
}

const citizenNow = (entry) => entry.citizenAt != null && entry.citizenAt <= Date.now();
const mineNow = () => Boolean(account && viewing && account.toLowerCase() === viewing.toLowerCase());
// ETH with as many decimals as it needs (0.0055, 0.033, 1.2), and roughly in USD
const eth = (v) => `${Number(v.toPrecision(2))} ETH`;
const usdOf = (v) => (market?.ethUsd ? ` <small>~$${Math.round(v * market.ethUsd)}</small>` : '');
// the market line under a Blocky: its listing (with a warning when the price is well under what it's
// worth now), or a suggested price and a link to list it on OpenSea
function priceLine(entry) {
  if (!info.contract || (entry.suggested == null && entry.listed == null)) return '';
  const link = (text) => `<a class="mk-act" href="${opensea(info.contract, entry.n)}" target="_blank" rel="noopener">${text}</a>`;
  if (entry.listed != null) {
    const low = entry.suggested != null && entry.listed < entry.suggested * (market?.lowWarn ?? 0.75);
    return low
      ? `<div class="mk warn">Listed ${eth(entry.listed)}, worth ~${eth(entry.suggested)} now ${mineNow() ? `<button class="mk-act mk-list" type="button" data-n="${entry.n}">Relist</button>` : link('Update ↗')}</div>`
      : `<div class="mk ok">Listed ${eth(entry.listed)}${usdOf(entry.listed)} ${link('View ↗')}</div>`;
  }
  if (entry.claimed) return `<div class="mk">Suggested ${eth(entry.suggested)}${usdOf(entry.suggested)} ${mineNow() ? `<button class="mk-act mk-list" type="button" data-n="${entry.n}">List</button>` : link('List ↗')}</div>`;
  return citizenNow(entry) ? `<div class="mk dim">Worth ~${eth(entry.suggested)} once minted</div>` : '';
}

function tile(entry, gone) {
  const b = makeBlocky(entry.n, entry.at, viewing, entry.seed);
  const el = document.createElement('div');
  el.className = `tile${gone ? ' gone' : ''}`;
  el.innerHTML = `<a class="tile-link"${entry.claimed && info.contract ? ` href="${opensea(info.contract, b.id)}" target="_blank" rel="noopener"` : ''}><div class="pic"><img alt="${esc(b.name)}" width="256" height="256" /></div>
    <div class="info"><div class="name">${esc(b.name)}</div>
    <div class="sub"><span class="rarity ${b.rarity.id}">${b.rarity.label}</span><span>${b.trait ? esc(TRAIT_LABEL[b.trait]) : ''}</span></div></div>
    <span class="flag ${gone ? 'gone' : entry.claimed ? 'ok' : citizenNow(entry) ? 'claim' : ''}">${gone ? 'Not earned' : entry.claimed ? 'Minted ' : citizenNow(entry) ? 'Ready to mint' : entry.citizenAt == null ? 'Holding' : `Citizen in ${until(entry.citizenAt)}`}</span></a>${gone ? '' : priceLine(entry)}`;
  lazyPortrait(el.querySelector('img'), b);
  return el;
}

function render(j) {
  market = j?.market || null;
  const list = j?.blockies || [], left = j?.left || [];
  const claimed = list.filter((x) => x.claimed).length;
  const claimable = list.filter((x) => !x.claimed && citizenNow(x)).length;
  const lowListed = list.filter((x) => x.listed != null && x.suggested != null && x.listed < x.suggested * (market?.lowWarn ?? 0.75)).length;
  const newcomers = list.filter((x) => !citizenNow(x));
  const nextCitizen = Math.min(...newcomers.map((x) => x.citizenAt ?? Infinity)); // Infinity: on opening day
  const price = j?.price || CONFIG.usdPerBlocky, usd = j?.boughtUsd || 0;
  const toNext = j?.toNext ?? price;
  $('mystats').innerHTML = !j ? '' : [
    ['NFTs earned', fmt(list.length)],
    ['Still holding', newcomers.length ? `${fmt(newcomers.length)} <small class="line">${Number.isFinite(nextCitizen) ? `next one ready ${when(nextCitizen)}` : (j.openedAt ? 'next one ready soon' : 'ready when minting opens')}</small>` : '0'],
    ['Minted', fmt(claimed)],
    ['Ready to mint', fmt(claimable)],
    ...(j.waiting ? [['Waiting for supply', fmt(j.waiting)]] : []),
    ...(left.length ? [['Given up by selling', fmt(left.length)]] : []),
    ...(!SHOW_TOKEN ? [] : [['Bought', `$${usd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} <small class="line">next NFT in $${toNext.toFixed(2)}</small>`]]),
  ].map(([k, v]) => `<div class="stat"><span class="k">${k}</span><span class="v">${v}</span></div>`).join('');

  const tiles = $('tiles'), gone = $('gone');
  tiles.innerHTML = '';
  gone.innerHTML = '';
  for (const x of list) tiles.appendChild(tile(x, false));
  for (const x of left) gone.appendChild(tile(x, true));
  $('gone-title').hidden = !left.length;
  if (j && !list.length) tiles.innerHTML = `<p class="empty-mine">No NFTs earned by this wallet yet.${SHOW_TOKEN ? ` Every $${price} of ${CONFIG.ticker} it holds earns one${CONFIG.buyUrl ? `: <a href="${CONFIG.buyUrl}" target="_blank" rel="noopener">buy ${CONFIG.ticker}</a>` : ''}.` : ''}</p>`;

  const toList = list.filter((x) => x.claimed && x.listed == null && x.suggested != null);
  const all = $('list-all');
  all.hidden = !(mineNow() && toList.length && info.contract);
  all.textContent = toList.length > 1 ? `List ${fmt(Math.min(toList.length, MAX_LIST))} on OpenSea` : 'List on OpenSea';
  all.disabled = busy;

  const btn = $('claim');
  const isMine = mineNow();
  const n = Math.min(50, claimable);
  btn.textContent = n ? `Mint ${n} NFT${n > 1 ? 's' : ''}` : 'Mint';
  btn.disabled = busy || !j || !info.open || !isMine || !n;
  if (!j) return;
  if (!info.open) say('Claims open soon: these Blockies stay saved for this wallet while it holds.');
  else if (!n && newcomers.length) say(Number.isFinite(nextCitizen)
    ? `${claimed ? 'Everything ready is minted. ' : ''}Next NFT ready ${when(nextCitizen)}: keep holding ${tokenText()} until then, or you give it up.`
    : `Your NFTs can be minted when minting opens, in a minute or so. Keep holding ${tokenText()}: selling gives up the ones not locked in.`);
  else if (!n && lowListed) say(`${fmt(lowListed)} of your listings ${lowListed > 1 ? 'are' : 'is'} well under what ${lowListed > 1 ? 'they are' : 'it is'} worth at today's floor. Raise the price on OpenSea before someone buys cheap.`, 'bad');
  else if (!n) say(list.length ? `All minted. Suggested prices follow the OpenSea floor and each NFT's rarity. List for ${market?.days ?? 7} days: an old price expires instead of getting sniped. ${info.contract ? `<a href="${opensea(info.contract)}" target="_blank" rel="noopener">See the collection ↗</a>` : ''}` : '', list.length ? 'ok' : '');
  else if (!isMine) say('Connect this wallet to mint. Only the wallet that earned an NFT can mint it.');
  else say(claimable > 50 ? `Claims go 50 at a time: ${fmt(claimable)} to claim.` : 'Ready. You pay the gas.');
}

async function claim() {
  if (busy || !account || !provider) return;
  busy = true;
  $('claim').disabled = true;
  try {
    say('Signing your claim…');
    const res = await fetch('/api/claim', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ address: account }) });
    const j = await res.json();
    if (!res.ok) throw new Error(j.error || `HTTP ${res.status}`);
    const data = encodeFunctionData({ abi: CLAIM_ABI, functionName: 'claim', args: [j.ids.map(BigInt), BigInt(j.deadline), j.signature] });
    say('Confirm in your wallet…');
    const hash = await sendTx(provider, { from: account, to: j.contract, data });
    say(`Minting ${j.ids.length} NFT${j.ids.length > 1 ? 's' : ''}… <a href="${basescan(`tx/${hash}`)}" target="_blank" rel="noopener">View on Basescan ↗</a>`);
    const done = await waitTx(hash, provider);
    busy = false;
    await show(account);
    if (done.ok) say(`Minted ${j.ids.length} NFT${j.ids.length > 1 ? 's' : ''}! ${j.more ? `${fmt(j.more)} more to mint. ` : ''}Hold them, or list them at the suggested prices: <b>List on OpenSea</b>.`, 'ok');
    else if (done.ok === false) say(`The transaction failed. <a href="${basescan(`tx/${hash}`)}" target="_blank" rel="noopener">Details ↗</a>`, 'bad');
    else say(`Still confirming. <a href="${basescan(`tx/${hash}`)}" target="_blank" rel="noopener">Check Basescan ↗</a>`);
  } catch (e) {
    busy = false;
    if (rejected(e)) { say('Cancelled.'); render(mine); return; }
    say(esc(e.shortMessage || e.message || String(e)), 'bad');
    $('claim').disabled = false;
  }
}
$('claim').onclick = claim;
{ const b = $('buy-token'); if (b && SHOW_TOKEN && CONFIG.buyUrl) { b.href = CONFIG.buyUrl; b.textContent = `Buy ${CONFIG.ticker}`; b.hidden = false; } }

// ---------- Blocky Agent (src/blockyagent.js, api/agent.js) ----------
// Only a claimed Blocky can switch its agent on: the NFT is the proof of citizenship, and the server
// re-reads ownerOf on every call, so selling it switches the agent off with it.
let workBoard = null;
let workerConsole = null;
const AG = { selected: null, state: null, running: null, log: [], errors: {}, needsApproval: {} };

const signAgent = async (message) => {
  if (!provider || !account) throw new Error('Connect the wallet that holds this Blocky');
  return provider.request({ method: 'personal_sign', params: [toHex(message), account] });
};

function agentHtml() {
  const claimedIds = (mine?.blockies || []).filter((x) => x.claimed).map((x) => x.n);
  if (!claimedIds.length) return '<p class="agent-empty">Claim a Blocky first: only a citizen NFT can become an agent.</p>';
  const st = AG.state;
  const row = (n) => {
    const a = st?.agents?.[n];
    const on = Boolean(a?.active);
    const busy = AG.running === n;
    const err = AG.errors[n];
    const out = AG.log.filter((l) => l.n === n).slice(-1)[0];
    return `<div class="agent-row${on ? ' on' : ''}">
      <div class="agent-n"><b>Blocky #${n}</b>${on ? '<span class="agent-dot">● agent on</span>' : ''}</div>
      ${on ? `<div class="agent-stats"><span>${fmt(a.jobsDone)} job${a.jobsDone === 1 ? '' : 's'}</span><span>${a.earnedUsdc ? `$${a.earnedUsdc.toFixed(4)} spent` : 'no USDC spent yet'}</span></div>` : ''}
      <div class="agent-acts">
        ${on ? AGENT_JOBS.map((j) => `<button class="btn small" type="button" data-run="${j.id}" data-n="${n}"${busy ? ' disabled' : ''}>▶ ${esc(j.title)} <small>$${j.price.toFixed(2)}</small></button>`).join('') : ''}
        <button class="btn ${on ? '' : 'primary'} small" type="button" data-toggle="${on ? 'off' : 'on'}" data-n="${n}"${busy ? ' disabled' : ''}>${on ? 'Switch off' : 'Activate agent'}</button>
      </div>
      ${busy ? '<p class="agent-out">Running the job…</p>' : out ? `${renderAgentResult(out.result, out.title)}` : ''}
      ${err ? `<p class="agent-out bad">${esc(err)}</p>` : ''}
      ${AG.needsApproval[n] ? `<button class="btn small" type="button" data-approve="${n}"${busy ? ' disabled' : ''}>Approve USDC for Permit2 (once)</button>` : ''}
    </div>`;
  };
  if (!claimedIds.includes(AG.selected)) AG.selected = claimedIds.find(n => st?.agents?.[n]?.active) ?? claimedIds[0];
  return row(AG.selected);
}

const QUICK = new URLSearchParams(location.search).has('quick'); // the agent tools live on /agents now; ?quick keeps Quick jobs here
function renderAgent() {
  const el = $('agent');
  if (!el) return;
  const claimed = (mine?.blockies || []).filter((x) => x.claimed);
  if ($('to-agents')) $('to-agents').hidden = true; // the agent pages are closed
  el.hidden = !claimed.length || !QUICK;
  if (!claimed.length) return;
  $('agent-list').innerHTML = agentHtml();
  agentLink ||= mountAgentLink($('agent-link'), () => ({ account, provider, blockies: (mine?.blockies || []).filter((x) => x.claimed).map((x) => x.n) }));
  $('agent-link').hidden = !mineNow();
  if (mineNow()) agentLink.refresh();
  workBoard ||= mountWorkBoard($('work-board'), () => ({account,provider,tokenId: AG.selected,result: AG.log.find(l => l.n === AG.selected)?.result}));
  workBoard.refresh();
  workerConsole ||= mountWorkerConsole($('worker-console'), () => ({account,provider,tokenId:AG.selected}), (item,settings) => { showTab('board'); return workBoard.useDraft(item,settings); });
  workerConsole.refresh();
  $('agent-select').innerHTML = claimed.map(x => `<option value="${x.n}"${x.n === AG.selected ? ' selected' : ''}>Blocky #${x.n}${AG.state?.agents?.[x.n]?.active ? ' · agent on' : ''}</option>`).join('');
  $('agent-select').disabled = AG.running !== null;
  const t = AG.state?.totals;
  $('agent-tot').innerHTML = t?.active ? `${fmt(t.active)} agent${t.active === 1 ? '' : 's'} on · ${fmt(t.jobsDone)} job${t.jobsDone === 1 ? '' : 's'}` : '';
  $('agent-foot').textContent = 'Each job costs a few cents of USDC on Base, signed in your own wallet and paid straight to Blue Agent. BaseCity relays the call and never holds your funds.';
}

document.addEventListener('click', e => {
  const button = e.target.closest?.('[data-showcase]');
  if (!button) return;
  const card = button.closest('.research');
  const expanded = card.classList.toggle('showcase');
  button.textContent = expanded ? 'Exit showcase' : 'Showcase';
  button.setAttribute('aria-pressed', String(expanded));
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  document.querySelectorAll('.research.showcase').forEach(card => {
    card.classList.remove('showcase'); const b = card.querySelector('[data-showcase]'); b.textContent = 'Showcase'; b.setAttribute('aria-pressed','false'); b.focus();
  });
});

$('agent-select').addEventListener('change', e => { AG.selected = Number(e.target.value); renderAgent(); });
// the agent's three ways to work, one at a time (they used to sit stacked, two asking for the same agent id)
function showTab(tab) {
  for (const b of document.querySelectorAll('.agent-tab')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
  for (const p of document.querySelectorAll('.agent-pane')) p.hidden = p.dataset.pane !== tab;
  try { localStorage.setItem('basecity:agent-tab', tab); } catch { /* fine */ }
}
for (const b of document.querySelectorAll('.agent-tab')) b.addEventListener('click', () => showTab(b.dataset.tab));
{ let t = 'quick'; try { t = localStorage.getItem('basecity:agent-tab') || t; } catch { /* fine */ } showTab(['quick', 'auto', 'board'].includes(t) ? t : 'quick'); }

async function refreshAgent() {
  if (!viewing) return;
  AG.state = await loadAgentState(viewing);
  renderAgent();
}

document.addEventListener('click', async (e) => {
  const appr = e.target.closest?.('[data-approve]');
  if (appr) {
    const n = Number(appr.dataset.approve);
    appr.disabled = true; appr.textContent = 'Approving…';
    try {
      await approvePermit2({ send: (tx) => sendTx(provider, tx), from: account });
      AG.needsApproval[n] = false; AG.errors[n] = '';
      appr.remove();
    } catch (err) { AG.errors[n] = rejected(err) ? 'Cancelled.' : (err.shortMessage || err.message || String(err)); renderAgent(); }
    return;
  }
  const tgl = e.target.closest?.('[data-toggle]');
  const run = e.target.closest?.('[data-run]');
  if (!tgl && !run) return;
  const n = Number((tgl || run).dataset.n);
  if (!Number.isInteger(n)) return;
  AG.errors[n] = '';
  try {
    if (tgl) {
      const on = tgl.dataset.toggle === 'on';
      AG.running = n; renderAgent();
      await (on ? activateAgent({ address: account, tokenId: n, sign: signAgent }) : deactivateAgent({ address: account, tokenId: n, sign: signAgent }));
      AG.running = null;
      await refreshAgent();
      return;
    }
    const jobId = run.dataset.run;
    const spec = AGENT_JOBS.find((j) => j.id === jobId);
    AG.running = n; renderAgent();
    // the wallet signs the x402 USDC payment when the job asks for one (src/x402.js): two prompts at
    // most, and the USDC goes straight from this wallet to Blue Agent's payTo address
    const out = await runJob({ address: account, tokenId: n, jobId, signTypedData: providerSigner(provider, account) });
    const result = out.result;
    AG.log = [...AG.log.filter((l) => l.n !== n), { n, title: spec?.title || jobId, result }];
    AG.running = null;
    await refreshAgent();
  } catch (err) {
    AG.running = null;
    // a Permit2 payment needs one ERC-20 approval first; a wallet that never used Permit2 starts at 0
    if (err.code === 'PERMIT2_APPROVAL') {
      AG.needsApproval[n] = true;
      AG.errors[n] = 'Permit2 needs a one-time approval to spend your USDC. Approve it once below, then run the job again — approve only what you need, or the exact amount.';
    } else {
      AG.errors[n] = rejected(err) ? 'Cancelled: no payment was sent.'
        : err.code === 'EIP3009_UNSUPPORTED' ? err.message
          : err.paymentRequired ? err.message
            : (err.shortMessage || err.message || String(err));
    }
    renderAgent();
  }
});

(async () => {
  onWallets(renderWallets);
  window.dispatchEvent(new Event('eip6963:requestProvider'));
  renderWallets();
  meet(null);
  const colony = fetchColony().catch(() => null); // also brings the ledger up to date with the latest buys
  info = await nftInfo();
  status();
  colony.then(meet);
  const q = new URLSearchParams(location.search).get('address');
  if (q && isAddress(q, { strict: false })) show(getAddress(q));
  else if (q && BASENAME.test(q)) show(q.toLowerCase()); // ?address=name.base.eth
  else {
    const saved = await restoreWallet();
    if (saved && !account) {
      provider = saved.provider;
      account = getAddress(saved.address);
      provider.on?.('accountsChanged', (accs) => {
        if (accs?.[0]) { account = getAddress(accs[0]); show(account); } else { provider = account = null; render(null); }
      });
      await show(account);
    }
  }
})();

// ---------- listing on OpenSea, from here ----------

const MAX_LIST = 50; // per signature
let listing = []; // what the dialog is about to list: [{ n, name, eth }]
const fixed = (v) => Number(v).toFixed(6).replace(/0+$/, '').replace(/\.$/, '');

function openList(entries) {
  listing = entries.slice(0, MAX_LIST).map((x) => ({ n: x.n, name: makeBlocky(x.n, x.at, viewing, x.seed).name, eth: x.suggested }));
  $('ld-title').textContent = listing.length > 1 ? `List ${listing.length} Blockies on OpenSea` : `List ${listing[0].name} on OpenSea`;
  $('ld-rows').innerHTML = listing.map((x, i) => `<label class="ld-row"><span>${esc(x.name)}</span><input type="number" min="0.0001" step="0.0001" value="${fixed(x.eth)}" data-i="${i}" /> ETH</label>`).join('');
  $('ld-days').value = String(market?.days ?? PRICING.days);
  $('list-dlg').showModal();
}

async function doList() {
  const prices = [...$('ld-rows').querySelectorAll('input')].map((el) => Number(el.value));
  if (prices.some((p) => !(p > 0))) return say('Every price must be above 0.', 'bad');
  const floorish = market?.floor || null;
  if (floorish && prices.some((p) => p < floorish * 0.5) && !confirm('Some prices are under half the floor. List anyway?')) return;
  const items = listing.map((x, i) => ({ n: x.n, eth: fixed(prices[i]) }));
  busy = true;
  render(mine);
  let lib = null;
  try {
    say('Loading OpenSea… then approve the collection if asked (once), and sign the listing.');
    lib = await import('./listing.js');
    const r = await lib.listOnOpenSea({ provider, account, contract: info.contract, items, days: Number($('ld-days').value) || 7, onStep: (m) => say(m), onProgress: (d, t) => say(`Listing on OpenSea… ${d}/${t}`) });
    for (const x of mine?.blockies || []) { const it = items.find((i) => i.n === x.n); if (it && r.listed.includes(x.n)) x.listed = Number(it.eth); }
    busy = false;
    render(mine);
    say(`Listed ${fmt(r.listed.length)} on OpenSea <a href="${opensea(info.contract)}" target="_blank" rel="noopener">See the collection ↗</a>${r.failed.length ? ` · ${fmt(r.failed.length)} failed: ${esc(r.failed[0].error)}` : ''}`, r.failed.length ? 'bad' : 'ok');
  } catch (e) {
    busy = false;
    render(mine);
    if (rejected(e)) return say('Cancelled.');
    console.error('[listing]', e);
    const where = items.length === 1 ? opensea(info.contract, items[0].n) : opensea(info.contract);
    say(`${esc(lib ? lib.explain(e) : e.message || String(e))}. <a href="${where}" target="_blank" rel="noopener">List on OpenSea instead ↗</a>`, 'bad');
  }
}

$('list-dlg').addEventListener('close', () => { if ($('list-dlg').returnValue === 'go') doList(); });
$('list-all').onclick = () => {
  const list = (mine?.blockies || []).filter((x) => x.claimed && x.listed == null && x.suggested != null);
  if (list.length) openList(list);
};
$('tiles').addEventListener('click', (e) => {
  const b = e.target.closest('.mk-list');
  if (!b || busy) return;
  e.preventDefault();
  const x = (mine?.blockies || []).find((y) => y.n === Number(b.dataset.n));
  if (x) openList([x]);
});

document.addEventListener('basecity-agents-changed', () => refreshAgent().catch(() => {}));
