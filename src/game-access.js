// Game Mode's door: sign in with X, wait for the team to accept you (/approve), then play. Signing in leaves for
// x.com and comes back to this page; the server (api/game-access.js) checks who it was and gives this browser a
// secret pass to ask again with.
import { finishXSignIn, forgetXSignIn, loginWithPrivyOAuth, xToken } from './privy.js';
const LEFT = 'basecity:gate:x'; // this tab went to x.com and should be coming back
const KEY = 'basecity:gamePass'; // { pass, ok } - ok: it was accepted last time we asked
const EVERY = 10000; // how often a waiting page asks again
let memory = null; // browsers that block storage: for this visit
let open = false;
let asking = null;

const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || memory; } catch { return memory; } };
export const PASS_EVENT = 'basecity:pass'; // a pass was kept or changed: Game Mode reads that X account's progress
const save = (v) => {
  memory = v;
  try { if (v) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY); } catch { /* this visit only */ }
  try { window.dispatchEvent(new Event(PASS_EVENT)); } catch { /* not in a browser */ }
};
// this browser's pass, once it was accepted: the season board counts runs for that X account with it
// the X handle of that pass, for showing who played
export const gameHandle = () => { const m = load(); return m?.ok && m.handle ? m.handle : ''; };
export const gamePass = () => { const m = load(); return m?.ok && m.pass ? m.pass : ''; };
// the Base wallet made for that X account at sign-in: Game Mode's progress is kept under it
export const gameWallet = () => { const m = load(); return m?.ok && /^0x[0-9a-fA-F]{40}$/.test(m.wallet || '') ? m.wallet : ''; };
// Inside another site's window (Quadra's): X refuses to be framed and this frame's storage is not the site's, so the
// sign-in happens in a window of its own (/signin, src/signin.js) and this page collects its pass with a claim.
export const framed = () => { try { return window.self !== window.top; } catch { return true; } };
const POLL = 2000; // how often a framed page asks whether its sign-in window has finished
const CLAIM_MS = 600000; // as long as the server keeps a claim
const GONE = 3; // asks after its window closed before giving up
const randomHex = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, '0')).join('');
export const signinUrl = (claim, fresh = false) => `/signin#claim=${claim}${fresh ? '&fresh=1' : ''}`;
const post = (body) => fetch('/api/game-access', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });

// 'approved' | 'pending' | 'rejected' | 'none' (no request from this browser) | 'offline' (couldn't ask)
async function check() {
  const mine = load();
  if (!mine?.pass) return 'none';
  try {
    const res = await post({ pass: mine.pass });
    if (res.status === 404) { save(null); return 'none'; }
    if (!res.ok) return 'offline';
    const { status, handle, name, avatar, wallet } = await res.json();
    save({ ...mine, ok: status === 'approved', ...(handle !== undefined && { handle, name, avatar, wallet: wallet || '' }) });
    if (status === 'approved' && handle !== undefined && !wallet) giveWallet();
    return status;
  } catch { return 'offline'; }
}

// A player accepted before wallets came with the sign-in has none on the list. If this browser is still signed in
// with X, make the wallet now and tell the server, quietly: nothing here may get in the way of playing. Inside
// another site's window Privy cannot run, so that player gets theirs the next time they sign in.
let gaveWallet = false;
async function giveWallet() {
  if (gaveWallet || framed()) return;
  gaveWallet = true;
  try {
    const token = await xToken();
    if (!token) return;
    const res = await post({ token });
    const j = await res.json().catch(() => ({}));
    if (res.ok && j.pass && j.wallet) save({ pass: j.pass, ok: j.status === 'approved', handle: j.handle, name: j.name, avatar: j.avatar, wallet: j.wallet });
  } catch { /* the next sign-in makes it */ }
}

// Resolves true once the visitor may play, false if they closed it (canClose: there is a city to go back to).
export function askGameAccess({ canClose = true } = {}) {
  if (open) return Promise.resolve(true);
  asking ||= (async () => {
    const wasOk = load()?.ok;
    const status = await check();
    // somebody already accepted isn't locked out by a bad connection
    open = status === 'approved' || (status === 'offline' && Boolean(wasOk)) || await ask(canClose, status);
    return open;
  })().finally(() => { asking = null; });
  return asking;
}

function ask(canClose, status) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'game-access';
    dlg.setAttribute('aria-labelledby', 'ga-title');
    document.body.appendChild(dlg);
    let finished = false, timer = 0;
    const done = (ok) => { finished = true; clearTimeout(timer); dlg.close(); dlg.remove(); resolve(ok); };
    const later = canClose ? '<button type="button" class="btn ga-close">Not now</button>' : '';

    const X = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M18.2 2.3h3.4l-7.4 8.4L23 21.8h-6.8l-5.3-7-6.1 7H1.4l7.9-9L1 2.3h7l4.8 6.4zm-1.2 17.5h1.9L7.1 4.2h-2z"/></svg>';
    // Every state is the same thing: a pass to the city, blank, being checked, or with your name on it.
    const FACE = '<svg viewBox="8 8 48 48" aria-hidden="true"><rect x="8" y="8" width="48" height="48" fill="#12317a"/><path fill="#2a56c4" d="M18 24h28v22H18zM14 46h36v10H14z"/><path fill="#12317a" d="M24 31h5v7h-5zM35 31h5v7h-5z"/></svg>';
    function pass({ stamp, tone = '' }) {
      return `
        <div class="ga-pass ${tone}">
          <div class="ga-top"><span>City pass</span><span>Base</span></div>
          <div class="ga-id">
            <div class="ga-face">${FACE}</div>
            <div class="ga-name"><b></b><span></span></div>
          </div>
          <div class="ga-stamp"><i></i><span>${stamp}</span></div>
        </div>`;
    }
    function fill(who) { // names and photos are strangers' words: text and checked addresses only
      const name = dlg.querySelector('.ga-name');
      name.querySelector('b').textContent = who?.name || who?.handle || 'Your name here';
      name.querySelector('span').textContent = who?.handle ? `@${who.handle}` : 'Sign in to claim it';
      if (!/^https:\/\/pbs\.twimg\.com\//.test(who?.avatar || '')) return;
      const img = new Image();
      img.alt = ''; img.referrerPolicy = 'no-referrer';
      img.onload = () => dlg.querySelector('.ga-face')?.replaceChildren(img);
      img.src = who.avatar.replace('_normal.', '_200x200.'); // X's small photo is 48 px
    }
    const head = (title, line) => `<p class="ga-brand">BaseCity</p><h2 id="ga-title">${title}</h2><p class="ga-line">${line}</p>`;
    function form(problem = '') {
      clearTimeout(timer);
      dlg.innerHTML = `
        <form novalidate>
          ${head('Get your city pass', 'Mine, build your plot, and fight off the Glitches. We\'re letting people in a few at a time.')}
          ${pass({ stamp: 'Not claimed yet', tone: 'blank' })}
          <p id="ga-msg" class="ga-msg" role="alert"></p>
          <button type="submit" class="btn primary ga-x">${X}<span>Continue with X</span></button>
          ${later}
          <small>We get your public X profile (name, handle, photo), and a Base wallet is made for you. We can't post for you.</small>
        </form>`;
      fill(null);
      const go = dlg.querySelector('[type=submit]'), label = go.querySelector('span');
      dlg.querySelector('.ga-msg').textContent = problem;
      dlg.querySelector('form').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (go.disabled) return;
        if (framed()) return fromFrame(false);
        go.disabled = true; label.textContent = 'Opening X…';
        dlg.querySelector('.ga-msg').textContent = '';
        try {
          const token = await xToken(); // already signed in with X here
          if (token) return await send(token);
          try { sessionStorage.setItem(LEFT, '1'); } catch { /* the page asks again on return */ }
          await loginWithPrivyOAuth('twitter');
        } catch (err) {
          try { sessionStorage.removeItem(LEFT); } catch { /* none */ }
          if (!finished) form(plain(err));
        }
      });
      if (dlg.open) go.focus();
    }
    // the sign-in window: opened inside the click, then this page asks the server for its pass until it is done
    function fromFrame(fresh) {
      const claim = randomHex(32);
      const win = window.open(signinUrl(claim, fresh), 'basecity-signin', 'popup,width=480,height=700');
      if (!win) return form('Your browser blocked the sign-in window. Allow pop-ups for this page, or open BaseCity in a new tab.');
      clearTimeout(timer);
      dlg.innerHTML = `
        <div class="ga-wait" tabindex="-1" role="status">
          ${head('Finish in the X window', 'Sign in with X in the window that opened. The game carries on here by itself.')}
          ${pass({ stamp: 'Waiting for X', tone: 'blank busy' })}
          <button type="button" class="ga-again">Back</button>
          ${later}
        </div>`;
      fill({ name: 'Your pass' });
      dlg.querySelector('.ga-name span').textContent = 'Printing when you sign in';
      dlg.querySelector('.ga-again').addEventListener('click', () => { clearTimeout(timer); try { win.close(); } catch { /* not ours to close */ } form(); });
      if (dlg.open) dlg.querySelector('.ga-wait').focus();
      const until = Date.now() + CLAIM_MS;
      let gone = 0;
      const ask = () => {
        timer = setTimeout(async () => {
          const mine = timer;
          let j = null;
          try {
            const res = await post({ claim });
            if (res.ok) j = await res.json();
            else if (res.status !== 404) throw Object.assign(new Error((await res.json().catch(() => ({}))).error || 'Could not finish signing in. Try again.'), { ours: true });
          } catch (err) { if (err.ours) { if (!finished && mine === timer) form(err.message); return; } }
          if (finished || mine !== timer) return; // closed, or on to another try, meanwhile
          if (j?.pass) { save({ pass: j.pass, ok: j.status === 'approved', handle: j.handle, name: j.name, avatar: j.avatar, wallet: j.wallet || '' }); return show(j.status); }
          if (win.closed) gone += 1;
          if (gone > GONE) return form('The X window was closed before you signed in. Try again.');
          if (Date.now() > until) return form('That took too long. Try again.');
          ask();
        }, POLL);
      };
      ask();
    }
    const plain = (err) => (err.name === 'TimeoutError' || err instanceof TypeError ? 'No connection. Try again.' : err.ours ? err.message : 'X sign-in didn\'t work. Try again.');
    async function send(token) {
      const res = await post({ token });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.pass) throw Object.assign(new Error(j.error || 'Could not send your request. Try again.'), { ours: true });
      save({ pass: j.pass, ok: j.status === 'approved', handle: j.handle, name: j.name, avatar: j.avatar, wallet: j.wallet || '' });
      if (!finished) show(j.status);
    }
    // back from x.com
    async function finish() {
      dlg.innerHTML = `<div class="ga-wait" tabindex="-1" role="status">${head('Signing you in', 'This takes a few seconds.')}${pass({ stamp: 'Checking your X account', tone: 'blank busy' })}</div>`;
      fill({ name: 'One moment' });
      dlg.querySelector('.ga-name span').textContent = 'Printing your pass';
      try {
        const token = await finishXSignIn();
        if (token) await send(token); else form('X sign-in wasn\'t finished. Try again.');
      } catch (err) { if (!finished) form(plain(err)); }
    }

    function show(state) {
      clearTimeout(timer);
      if (state === 'approved') return done(true);
      if (state === 'none') return form();
      const no = state === 'rejected', mine = load();
      dlg.innerHTML = `
        <div class="ga-wait" tabindex="-1" role="status">
          ${no ? head('Not this time', 'This request wasn\'t accepted.') : head('You\'re in line', 'We check every request by hand. Keep this page open and the game starts the moment you\'re accepted.')}
          ${pass({ stamp: no ? 'Not accepted' : 'Waiting for approval', tone: no ? 'no' : 'busy' })}
          ${no ? '' : '<p class="ga-tip">Closing the page is fine. Sign in with the same X account later, on any device.</p>'}
          <button type="button" class="ga-again">Use another X account</button>
          ${later}
        </div>`;
      fill(mine?.handle ? mine : { name: 'Your request' });
      if (!mine?.handle) dlg.querySelector('.ga-name span').textContent = 'Sent from this browser';
      dlg.querySelector('.ga-again').addEventListener('click', async (e) => { // the old request stays valid until a new one is sent
        if (framed()) { clearTimeout(timer); return fromFrame(true); } // its sign-in window forgets the last X account
        e.target.disabled = true; clearTimeout(timer);
        await forgetXSignIn().catch(() => {});
        if (!finished) form();
      });
      if (dlg.open) dlg.querySelector('.ga-wait').focus();
      if (!no) wait();
    }
    function wait() {
      timer = setTimeout(async () => {
        const mine = timer;
        const s = document.hidden ? 'pending' : await check();
        if (finished || mine !== timer) return; // closed, or on to another account, meanwhile
        if (s === 'pending' || s === 'offline') wait(); else show(s);
      }, EVERY);
    }

    dlg.addEventListener('keydown', (e) => e.stopPropagation()); // typing "g" or "m" is not a city shortcut
    dlg.addEventListener('click', (e) => { if (e.target.closest('.ga-close')) done(false); });
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); if (canClose) done(false); });
    // a second Esc closes a dialog whatever the page says: with no city behind it, it comes back
    dlg.addEventListener('close', () => { if (finished) return; if (canClose) done(false); else dlg.showModal(); });
    let back = false;
    try { back = sessionStorage.getItem(LEFT) === '1'; sessionStorage.removeItem(LEFT); } catch { /* none */ }
    if (back) finish(); else show(status === 'offline' ? (load()?.pass ? 'pending' : 'none') : status);
    dlg.showModal();
    (dlg.querySelector('[type=submit]') || dlg.querySelector('.ga-wait')).focus();
  });
}
