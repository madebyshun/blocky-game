// Talks to /api/season. Calls carry the game pass from the X sign-in (x-game-pass): runs count for that X account,
// no wallet needed. A wallet's save session (x-rpg-token) rides along when there is one, so what that wallet earned
// before moves to the X account.
export function createSeasonClient({ getToken = async () => null, getAccount = () => '', getName = () => '', getPass = () => '' } = {}) {
  let cache = null, cacheAt = 0;
  const cfg = { getToken, getAccount, getName, getPass };
  const passHeader = () => { const p = cfg.getPass(); return p ? { 'x-game-pass': p } : {}; };

  async function post(payload, ask = false) {
    const token = await cfg.getToken(ask);
    const r = await fetch('/api/season', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { 'x-rpg-token': token } : {}), ...passHeader() },
      body: JSON.stringify(payload),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error || 'The season board did not answer.'); e.status = r.status; e.needsSession = j.needsSession; throw e; }
    return j;
  }

  return {
    configure(o) { Object.assign(cfg, o); },
    start: (mode, tier = 1) => post({ action: 'start', mode, tier }),
    finish: (runId, run) => post({ action: 'finish', runId, ...run, name: cfg.getName() }),
    kills: (n) => post({ action: 'kills', n }),
    crew: (tag, name = '') => post({ action: 'crew', tag, name }, true),
    raidClaim: () => post({ action: 'raidclaim' }),
    async view(force = false) {
      if (!force && cache && Date.now() - cacheAt < 15000) return cache;
      const a = cfg.getAccount();
      const r = await fetch(`/api/season${a ? `?address=${encodeURIComponent(a.toLowerCase())}` : ''}`, { headers: passHeader() });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'The season board did not answer.');
      cache = j; cacheAt = Date.now();
      return j;
    },
    get cached() { return cache; },
    // runs reach the board: a wallet, or an accepted X sign-in on this browser
    get signedIn() { return Boolean(cfg.getAccount() || cfg.getPass()); },
  };
}
