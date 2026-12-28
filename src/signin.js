// The sign-in window of a BaseCity running inside another site's window (Quadra's). There, signing in with X
// cannot happen: x.com refuses to be framed, and the frame's storage is not this site's. So the framed game opens
// this page in a window of its own (src/game-access.js), with a claim in the address's #fragment: a random secret
// it made, which never reaches a server in an address. Here, at the top of the browser, X and Privy work as on
// basecity.space; the server (api/game-access.js) keeps the sign-in under the claim, and the framed game collects
// its own pass with it.
//
// Only a BaseCity page may have opened this window: its opener must be this same site, read at the first load. A
// page anywhere else that opened it with a claim of its own would otherwise collect the pass of whoever signs in.
import { finishXSignIn, forgetXSignIn, loginWithPrivyOAuth, xToken } from './privy.js';

const KEY = 'basecity:signin:claim'; // this window's claim, kept while it is away at x.com
const CLAIM = /^[0-9a-f]{64}$/;
const $ = (id) => document.getElementById(id);

export function say(title, line) {
  $('signin-title').textContent = title;
  $('signin-line').textContent = line;
}

// The claim this window was opened with, or '' when it was not opened by a BaseCity page.
export function claimOf({ location, opener, storage }) {
  const fromHash = new URLSearchParams(location.hash.slice(1)).get('claim') || '';
  if (fromHash) {
    let ours = false;
    try { ours = Boolean(opener) && opener.location.origin === location.origin; } catch { ours = false; } // another site's page: unreadable
    if (!ours || !CLAIM.test(fromHash)) return '';
    try { storage.setItem(KEY, fromHash); } catch { /* storage blocked: this load only */ }
    return fromHash;
  }
  try { const kept = storage.getItem(KEY) || ''; return CLAIM.test(kept) ? kept : ''; } catch { return ''; }
}

async function send(token, claim) {
  const res = await fetch('/api/game-access', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token, claim }), signal: AbortSignal.timeout(15000) });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.pass) throw Object.assign(new Error(j.error || 'Could not finish signing in. Try again.'), { ours: true });
  return j;
}

export async function run(env = { location: window.location, opener: window.opener, storage: sessionStorage }) {
  const claim = claimOf(env);
  const fresh = new URLSearchParams(env.location.hash.slice(1)).get('fresh') === '1';
  // the claim stays out of the address before anything leaves for X
  if (env.location.hash) history.replaceState(null, '', env.location.pathname + env.location.search);
  if (!claim) return say('Open BaseCity first', 'This window signs in a BaseCity game that is open somewhere else. Open basecity.space to play.');
  const back = new URLSearchParams(env.location.search).has('privy_oauth_code');

  try {
    say(back ? 'Signing you in' : 'Sign in with X', back ? 'This takes a few seconds.' : 'One moment.');
    // "use another X account": the X account this browser is signed in with here is forgotten first
    if (fresh && !back) await forgetXSignIn().catch(() => {});
    const token = back ? await finishXSignIn() : await xToken();
    if (!token) {
      if (back) return again(claim, 'X sign-in wasn\'t finished. Try again.');
      say('Sign in with X', 'Opening X…');
      return await loginWithPrivyOAuth('twitter', { returnToPlay: false });
    }
    const j = await send(token, claim);
    try { env.storage.removeItem(KEY); } catch { /* none */ }
    say(j.handle ? `Signed in as @${j.handle}` : 'Signed in', 'Go back to the game: it carries on by itself. This window closes now.');
    setTimeout(() => window.close(), 1500);
  } catch (err) {
    again(claim, err.ours ? err.message : err.name === 'TimeoutError' || err instanceof TypeError ? 'No connection. Try again.' : 'X sign-in didn\'t work. Try again.');
  }
}

function again(claim, problem) {
  say('Sign in with X', problem);
  const go = $('signin-go');
  go.hidden = false;
  go.onclick = () => { go.hidden = true; loginWithPrivyOAuth('twitter', { returnToPlay: false }).catch(() => again(claim, 'X sign-in didn\'t work. Try again.')); };
}

if (typeof document !== 'undefined' && document.getElementById('signin-title')) run();
