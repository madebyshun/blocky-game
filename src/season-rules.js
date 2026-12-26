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

// The Rift Cup: one week inside the season. Season points a player adds with Rift runs between these two moments
// are their cup score, so the cup follows the season's own limits (the best 3 runs of a day). Prizes are looks only.
export const CUP = {
  id: 'cup1',
  name: 'Rift Cup',
  startsAt: Date.UTC(2026, 11, 28),
  endsAt: Date.UTC(2027, 0, 3, 23, 59, 59),
  top: 10, // the top 10 take the cup's fight colour
  podium: 3, // the top 3 carry a cup mark on the season board
  skin: 'cup',
};
export const cupPhase = (t = Date.now()) => (t < CUP.startsAt ? 'soon' : t <= CUP.endsAt ? 'live' : 'ended');

export const MODES = {
  rift: { waves: 6, bossWave: 6, label: 'Rift' },
  night: { waves: 5, bossWave: 0, label: 'Night Shift' },
};

// The Rift has tiers. Beating The Rugger on a tier opens the next one: tougher Glitches, Exploit Mites, more
// loot and more season points. Tier 1 is the Rift as it always was.
export const MAX_TIER = 5;
export const cleanTier = (v) => Math.min(MAX_TIER, Math.max(1, Math.floor(Number(v) || 1)));
export const tierPoints = (tier) => 1 + (cleanTier(tier) - 1) * 0.5; // x1, x1.5, x2, x2.5, x3
export const tierLoot = (tier) => 1 + (cleanTier(tier) - 1) * 0.2; // loot: x1, x1.2, x1.4, x1.6, x1.8

// What a wave sends at you: [rug bugs, fud wisps, gas golems, exploit mites]. The boss wave adds The Rugger.
export function waveMix(mode, wave, tier = 1) {
  if (mode === 'night') return [2 + wave, wave >= 2 ? wave - 1 : 0, wave >= 3 ? wave - 2 : 0, 0];
  const mites = tier >= 2 ? Math.min(6, tier - 1 + Math.floor(wave / 2)) : 0;
  if (wave >= MODES.rift.bossWave) return [3, 2, 0, mites ? 2 : 0];
  return [3 + wave, wave >= 2 ? wave : 0, wave >= 3 ? wave - 2 : 0, mites];
}

export function maxKills(mode, waves, tier = 1) {
  let n = 0;
  for (let w = 1; w <= waves; w++) {
    const [a, b, c, d] = waveMix(mode, w, tier);
    n += a + b + c + d + (mode === 'rift' && w === MODES.rift.bossWave ? 1 + 9 : 0); // the boss and the bugs it calls
  }
  return n;
}

export const MIN_WAVE_MS = 8000; // nobody clears a wave faster than this

// Points for a run, and whether it could have happened in the time it took.
export function scoreRun({ mode, kills = 0, waves = 0, boss = false, durationMs = 0, tier = 1 }) {
  const m = MODES[mode];
  if (!m) return { ok: false, reason: 'mode' };
  kills = Math.floor(Number(kills) || 0); waves = Math.floor(Number(waves) || 0);
  if (waves < 0 || waves > m.waves || kills < 0) return { ok: false, reason: 'range' };
  tier = mode === 'rift' ? cleanTier(tier) : 1;
  if (kills > maxKills(mode, Math.min(m.waves, waves + 1), tier)) return { ok: false, reason: 'kills' };
  if (durationMs < waves * MIN_WAVE_MS) return { ok: false, reason: 'too fast' };
  if (kills > Math.max(4, durationMs / 700)) return { ok: false, reason: 'kill rate' };
  const bossDown = Boolean(boss) && mode === 'rift' && waves >= m.bossWave;
  if (boss && !bossDown) return { ok: false, reason: 'boss' };
  const points = Math.round((kills * 10 + waves * 100 + (bossDown ? 1000 : 0) + (waves >= m.waves ? 250 : 0)) * tierPoints(tier));
  return { ok: true, points, kills, waves, boss: bossDown, tier };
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
export const CITY_GOAL = 800; // within reach of a handful of players in a day; raise it as the city fills up
// Past the first goal the city can push on: more players, higher stages, a bigger bonus for everyone that day.
export const GOAL_STAGES = [{ at: 800, bonus: 1.25 }, { at: 3000, bonus: 1.35 }, { at: 10000, bonus: 1.5 }];
export function goalStage(cleared = 0) {
  const done = GOAL_STAGES.filter((g) => cleared >= g.at);
  const next = GOAL_STAGES[done.length] || null;
  return { stage: done.length, bonus: done.length ? done[done.length - 1].bonus : 1, next, target: (next || GOAL_STAGES[GOAL_STAGES.length - 1]).at };
}
// One player can move the things the whole city shares only so far in a day, however many runs they send.
export const GOAL_DAILY_CAP = 600; // glitches a day from one player toward the city goal
export const RAID_DAILY_CAP = 24000; // raid damage a day from one player (about three strong Tier 5 runs)
export const CREW_SWITCH_S = 12 * 3600; // after joining a crew, the wait before joining another
export const utcDay = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);

// ---------- things the whole city shares, worked out from the clock so every player sees the same ----------
export const utcWeek = (t = Date.now()) => Math.floor((t - Date.UTC(2026, 11, 14)) / (7 * 86400e3)); // weeks turn over on Monday 00:00 UTC

// This week's mutation in the Rift: the same for everyone, a new one every Monday.
export const MUTATIONS = [
  { id: 'frenzy', name: 'Frenzy', desc: 'Glitches move 20% faster' },
  { id: 'storm', name: 'FUD Storm', desc: 'Wisps fire three orbs at once' },
  { id: 'thick', name: 'Thick Skin', desc: 'Glitches have 25% more health' },
  { id: 'volatile', name: 'Volatile', desc: 'Glitches burst when they fall: step back' },
];
export const weekMutation = (t = Date.now()) => MUTATIONS[((utcWeek(t) % MUTATIONS.length) + MUTATIONS.length) % MUTATIONS.length];

// The weekly raid: one boss with one health bar for the whole city. Every point anyone scores in a run is damage.
export const RAID = { name: 'The Whale', hp: 40000, reward: { silicon: 300, chips: 120, cores: 5 } };
// The Whale comes back stronger each time the city takes it down in a week, so the raid fits five players or five
// thousand: level L has hp x1.5^(L-1). `cleared` is how many times it has fallen this week.
export function raidState(damage = 0) {
  let left = Math.max(0, Math.floor(Number(damage) || 0)), level = 1, max = RAID.hp;
  while (left >= max && level < 60) { left -= max; level++; max = Math.round(RAID.hp * 1.5 ** (level - 1)); }
  return { level, max, hp: max - left, cleared: level - 1 };
}
// A share of the reward for each time it fell, as far as your own damage carries: one share per 1,000 dealt.
export const RAID_SHARE = 1000;
export const raidShares = (cleared, dealt) => Math.max(0, Math.min(cleared, Math.floor((Number(dealt) || 0) / RAID_SHARE)));


// An outbreak: every hour Glitches break out somewhere in the outer districts. Clear it for a chest.
export const OUTBREAK_SPOTS = [ // street corners next to each place (lots sit 8 apart), so there is room to fight
  { id: 'woods', name: 'West Woods', x: -36, z: 20 },
  { id: 'field', name: 'the East Soccer Field', x: 36, z: -12 },
  { id: 'park', name: 'Central Park', x: -12, z: 4 },
  { id: 'south', name: 'the South Field', x: 36, z: 44 },
  { id: 'westfield', name: 'the West Soccer Field', x: -52, z: 12 },
];
export function outbreakAt(t = Date.now()) {
  const slot = Math.floor(t / 3600e3);
  const spot = OUTBREAK_SPOTS[(slot * 7 + 3) % OUTBREAK_SPOTS.length];
  return { slot, ...spot, endsAt: (slot + 1) * 3600e3 };
}
