// Game Mode's door: ask with an email, wait for the team to accept it (/approve), then play. The server
// (api/game-access.js) gives this browser a secret pass for its request; the email itself isn't kept here.
const KEY = 'basecity:gamePass'; // { pass, ok } - ok: it was accepted last time we asked
const EVERY = 10000; // how often a waiting page asks again
let memory = null; // browsers that block storage: for this visit
let open = false;
let asking = null;

const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || memory; } catch { return memory; } };
const save = (v) => { memory = v; try { if (v) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY); } catch { /* this visit only */ } };
const post = (body) => fetch('/api/game-access', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });

// 'approved' | 'pending' | 'rejected' | 'none' (no request from this browser) | 'offline' (couldn't ask)
async function check() {
  const mine = load();
  if (!mine?.pass) return 'none';
  try {
    const res = await post({ pass: mine.pass });
    if (res.status === 404) { save(null); return 'none'; }
    if (!res.ok) return 'offline';
    const { status } = await res.json();
    save({ pass: mine.pass, ok: status === 'approved' });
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

    function form() {
      clearTimeout(timer);
      dlg.innerHTML = `
        <form novalidate>
          <h2 id="ga-title">Request access</h2>
          <p>BaseCity is opening to a small group first. Leave your email and we'll review it. No wallet needed.</p>
          <label for="ga-email">Email</label>
          <input id="ga-email" name="email" type="email" autocomplete="email" inputmode="email" maxlength="254" placeholder="you@example.com" required aria-describedby="ga-msg" />
          <p id="ga-msg" class="ga-msg" role="alert"></p>
          <button type="submit" class="btn primary">Request access</button>
          ${later}
          <small>We keep your email to manage access and send BaseCity news. We don't share it.</small>
        </form>`;
      const input = dlg.querySelector('input'), msg = dlg.querySelector('.ga-msg'), go = dlg.querySelector('[type=submit]');
      const fail = (text) => { msg.textContent = text; input.setAttribute('aria-invalid', 'true'); input.focus(); };
      input.addEventListener('input', () => { msg.textContent = ''; input.removeAttribute('aria-invalid'); });
      dlg.querySelector('form').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (go.disabled) return;
        const email = input.value.trim();
        if (!email || !input.checkValidity()) return fail('Enter a valid email address.');
        go.disabled = true;
        go.textContent = 'Sending…';
        try {
          const res = await post({ email });
          const j = await res.json().catch(() => ({}));
          if (!res.ok || !j.pass) throw new Error(j.error || 'Could not send your request. Try again.');
          save({ pass: j.pass, ok: false });
          if (!finished) show('pending');
        } catch (err) {
          go.disabled = false;
          go.textContent = 'Request access';
          fail(err.name === 'TimeoutError' || err instanceof TypeError ? 'No connection. Try again.' : err.message);
        }
      });
      if (dlg.open) input.focus();
    }

    function show(state) {
      clearTimeout(timer);
      if (state === 'approved') return done(true);
      if (state === 'none') return form();
      const no = state === 'rejected';
      dlg.innerHTML = `
        <div class="ga-wait" tabindex="-1" role="status">
          <h2 id="ga-title">${no ? 'Not this time' : 'Request sent'}</h2>
          <p>${no ? 'This request wasn\'t accepted.' : 'We review each request by hand. The game opens here as soon as yours is accepted. You can also close this page and come back later in this same browser.'}</p>
          ${no ? '' : '<p class="ga-dots"><i></i>Waiting for approval</p>'}
          <button type="button" class="btn ga-again">Use another email</button>
          ${later}
        </div>`;
      dlg.querySelector('.ga-again').addEventListener('click', form); // the old request stays valid until a new one is sent
      if (dlg.open) dlg.querySelector('.ga-wait').focus();
      if (!no) wait();
    }
    function wait() {
      timer = setTimeout(async () => {
        const mine = timer;
        const s = document.hidden ? 'pending' : await check();
        if (finished || mine !== timer) return; // closed, or on to another email, meanwhile
        if (s === 'pending' || s === 'offline') wait(); else show(s);
      }, EVERY);
    }

    dlg.addEventListener('keydown', (e) => e.stopPropagation()); // typing "g" or "m" is not a city shortcut
    dlg.addEventListener('click', (e) => { if (e.target.closest('.ga-close')) done(false); });
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); if (canClose) done(false); });
    // a second Esc closes a dialog whatever the page says: with no city behind it, it comes back
    dlg.addEventListener('close', () => { if (finished) return; if (canClose) done(false); else dlg.showModal(); });
    show(status === 'offline' ? (load()?.pass ? 'pending' : 'none') : status);
    dlg.showModal();
    (dlg.querySelector('input') || dlg.querySelector('.ga-wait')).focus();
  });
}
