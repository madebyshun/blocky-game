// Season rules, shared by the game (src/combat.js, src/season.js) and the server (api/season.js), so the
// score a player sees is the score the server counts.
//
// A run is a Rift (6 waves, the last is the boss) or a Night Shift (5 waves on your own plot). Each UTC day,
// a player's 3 best runs add to their season points, whatever mode they came from. Points never come
// from buying anything.

export const SEASON = {
  id: 's1',
  name: 'Season 1 · Glitch Winter',
  startsAt: Date.UTC(2026, 11, 17),
  endsAt: Date.UTC(2027, 0, 31, 23, 59, 59),
  bestPerDay: 3,
};

export const MODES = {
  rift: { waves: 6, bossWave: 6, label: 'Rift' },
  night: { waves: 5, bossWave: 0, label: 'Night Shift' },
};

// What a wave sends at you: [rug bugs, fud wisps, gas golems]. The boss wave adds The Rugger.
export function waveMix(mode, wave) {
  if (mode === 'night') return [2 + wave, wave >= 2 ? wave - 1 : 0, wave >= 3 ? wave - 2 : 0];
  if (wave >= MODES.rift.bossWave) return [3, 2, 0];
  return [3 + wave, wave >= 2 ? wave : 0, wave >= 3 ? wave - 2 : 0];
}

export function maxKills(mode, waves) {
  let n = 0;
  for (let w = 1; w <= waves; w++) {
    const [a, b, c] = waveMix(mode, w);
    n += a + b + c + (mode === 'rift' && w === MODES.rift.bossWave ? 1 + 9 : 0); // the boss and the bugs it calls
  }
  return n;
}

export const MIN_WAVE_MS = 8000; // nobody clears a wave faster than this

// Points for a run, and whether it could have happened in the time it took.
export function scoreRun({ mode, kills = 0, waves = 0, boss = false, durationMs = 0 }) {
  const m = MODES[mode];
  if (!m) return { ok: false, reason: 'mode' };
  kills = Math.floor(Number(kills) || 0); waves = Math.floor(Number(waves) || 0);
  if (waves < 0 || waves > m.waves || kills < 0) return { ok: false, reason: 'range' };
  if (kills > maxKills(mode, Math.min(m.waves, waves + 1))) return { ok: false, reason: 'kills' };
  if (durationMs < waves * MIN_WAVE_MS) return { ok: false, reason: 'too fast' };
  if (kills > Math.max(4, durationMs / 700)) return { ok: false, reason: 'kill rate' };
  const bossDown = Boolean(boss) && mode === 'rift' && waves >= m.bossWave;
  if (boss && !bossDown) return { ok: false, reason: 'boss' };
  const points = kills * 10 + waves * 100 + (bossDown ? 1000 : 0) + (waves >= m.waves ? 250 : 0);
  return { ok: true, points, kills, waves, boss: bossDown };
}

// The season total from each day's scores: the best `bestPerDay` of every day, added up.
export function dayTotal(scores = []) {
  return [...scores].sort((a, b) => b - a).slice(0, SEASON.bestPerDay).reduce((s, x) => s + x, 0);
}

export const cleanTag = (v) => {
  const t = String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
  return t.length >= 2 ? t : '';
};
export const cleanName = (v) => String(v || '').replace(/[<>"'`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 18);

// The whole city's daily goal: every glitch anyone clears counts.
export const CITY_GOAL = 2500;
export const utcDay = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
