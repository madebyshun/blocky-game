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
const save = (v) => { memory = v; try { if (v) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY); } catch { /* this visit only */ } };
const post = (body) => fetch('/api/game-access', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });

// 'approved' | 'pending' | 'rejected' | 'none' (no request from this browser) | 'offline' (couldn't ask)
async function check() {
  const mine = load();
  if (!mine?.pass) return 'none';
  try {
    const res = await post({ pass: mine.pass });
    if (res.status === 404) { save(null); return 'none'; }
    if (!res.ok) return 'offline';
    const { status } = await res.json();
    save({ ...mine, ok: status === 'approved' });
    return status;
  } catch { return 'offline'; }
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
    function form(problem = '') {
      clearTimeout(timer);
      dlg.innerHTML = `
        <form novalidate>
          <h2 id="ga-title">Request access</h2>
          <p>BaseCity is opening to a small group first. Sign in with X and we'll review your request. No wallet needed.</p>
          <p id="ga-msg" class="ga-msg" role="alert"></p>
          <button type="submit" class="btn primary ga-x">${X}<span>Continue with X</span></button>
          ${later}
          <small>We get your public X profile (name, handle, photo) to manage access, and a Base wallet is made for you. We can't post for you.</small>
        </form>`;
      const go = dlg.querySelector('[type=submit]'), label = go.querySelector('span');
      dlg.querySelector('.ga-msg').textContent = problem;
      dlg.querySelector('form').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (go.disabled) return;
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
    const plain = (err) => (err.name === 'TimeoutError' || err instanceof TypeError ? 'No connection. Try again.' : err.ours ? err.message : 'X sign-in didn\'t work. Try again.');
    async function send(token) {
      const res = await post({ token });
      const j = await res.json().catch(() => ({}));
      if (!res.ok || !j.pass) throw Object.assign(new Error(j.error || 'Could not send your request. Try again.'), { ours: true });
      save({ pass: j.pass, ok: j.status === 'approved', handle: j.handle });
      if (!finished) show(j.status);
    }
    // back from x.com
    async function finish() {
      dlg.innerHTML = '<div class="ga-wait" tabindex="-1" role="status"><h2 id="ga-title">Signing you in</h2><p class="ga-dots"><i></i>Checking your X account</p></div>';
      try {
        const token = await finishXSignIn();
        if (token) await send(token); else form('X sign-in wasn\'t finished. Try again.');
      } catch (err) { if (!finished) form(plain(err)); }
    }

    function show(state) {
      clearTimeout(timer);
      if (state === 'approved') return done(true);
      if (state === 'none') return form();
      const no = state === 'rejected', handle = load()?.handle;
      dlg.innerHTML = `
        <div class="ga-wait" tabindex="-1" role="status">
          <h2 id="ga-title">${no ? 'Not this time' : 'Request sent'}</h2>
          ${handle ? '<p class="ga-who"></p>' : ''}
          <p>${no ? 'This request wasn\'t accepted.' : 'We review each request by hand. The game opens here as soon as yours is accepted. You can close this page and come back later: sign in with the same X account on any device.'}</p>
          ${no ? '' : '<p class="ga-dots"><i></i>Waiting for approval</p>'}
          <button type="button" class="btn ga-again">Use another X account</button>
          ${later}
        </div>`;
      if (handle) dlg.querySelector('.ga-who').textContent = `Signed in as @${handle}`;
      dlg.querySelector('.ga-again').addEventListener('click', async (e) => { // the old request stays valid until a new one is sent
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
