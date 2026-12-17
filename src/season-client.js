// Talks to /api/season. Signed-in calls carry the save session (x-rpg-token) that cloud saves already use.
export function createSeasonClient({ getToken = async () => null, getAccount = () => '', getName = () => '' } = {}) {
  let cache = null, cacheAt = 0;
  const cfg = { getToken, getAccount, getName };

  async function post(payload, ask = false) {
    const token = await cfg.getToken(ask);
    const r = await fetch('/api/season', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(token ? { 'x-rpg-token': token } : {}) },
      body: JSON.stringify(payload),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { const e = new Error(j.error || 'The season board did not answer.'); e.status = r.status; e.needsSession = j.needsSession; throw e; }
    return j;
  }

  return {
    configure(o) { Object.assign(cfg, o); },
    start: (mode) => post({ action: 'start', mode }),
    finish: (runId, run) => post({ action: 'finish', runId, ...run, name: cfg.getName() }),
    kills: (n) => post({ action: 'kills', n }),
    crew: (tag, name = '') => post({ action: 'crew', tag, name }, true),
    async view(force = false) {
      if (!force && cache && Date.now() - cacheAt < 15000) return cache;
      const a = cfg.getAccount();
      const r = await fetch(`/api/season${a ? `?address=${encodeURIComponent(a.toLowerCase())}` : ''}`);
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'The season board did not answer.');
      cache = j; cacheAt = Date.now();
      return j;
    },
    get cached() { return cache; },
  };
}
