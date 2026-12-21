// A week of a busy city against the real season API (in memory). Run: node test/sim-crowd.mjs [players...]
// Shows what the shared goals do at each crowd size, and how many store commands the API sends.
import handler, { resetMemory, storeOps } from '../api/season.js';
import { _testAdd } from '../api/game-access.js';
import { maxKills, raidState, goalStage, raidShares, RAID } from '../src/season-rules.js';

let clock = Date.UTC(2026, 11, 21); // a Monday, so the week is whole
Date.now = () => clock;
const call = async (method, { body, pass, ip } = {}) => {
  let status = 200, out = null;
  const res = { setHeader() {}, status(s) { status = s; return this; }, json(j) { out = j; return this; } };
  await handler({ method, body, query: {}, headers: { 'x-real-ip': ip, ...(pass ? { 'x-game-pass': pass } : {}) } }, res);
  return { status, ...out };
};
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

async function week(N) {
  resetMemory(); storeOps.n = 0; clock = Date.UTC(2026, 11, 21);
  // 60% play a run a day, 30% three, 10% six; skill decides how far a run gets
  const players = [];
  for (let i = 0; i < N; i++) {
    const pass = `sim${String(i).padStart(40, '0')}`;
    await _testAdd(`x:${i}`, { x: { id: String(i), handle: `p${i}`, name: `P${i}` }, status: 'approved' }, pass);
    const r = rnd();
    players.push({ pass, ip: `10.${(i >> 16) & 255}.${(i >> 8) & 255}.${i & 255}`, runs: r < 0.6 ? 1 : r < 0.9 ? 3 : 6, skill: rnd(), tier: 1, crew: i % 4 === 0 ? `C${(i >> 2) % Math.max(1, Math.round(N / 40))}` : '' });
  }
  for (const p of players) if (p.crew) await call('POST', { body: { action: 'crew', tag: p.crew }, pass: p.pass, ip: p.ip });
  let errors = 0, runs = 0, views = 0, firstGoal = null, firstRaid = null;
  const setup = storeOps.n; storeOps.n = 0;
  const days = [];
  for (let day = 0; day < 7; day++) {
    const dayStart = Date.UTC(2026, 11, 21 + day);
    for (let slot = 0; slot < 6; slot++) { // six sittings a day; a player's runs are spread over them
      clock = dayStart + slot * 4 * 3600e3;
      for (const p of players) {
        if (slot >= p.runs) continue;
        if (rnd() < 0.5) { await call('GET', { pass: p.pass, ip: p.ip }); views++; } // half open the Season tab first
        const s = await call('POST', { body: { action: 'start', mode: 'rift', tier: p.tier }, pass: p.pass, ip: p.ip });
        if (s.status !== 200) { errors++; continue; }
        const waves = Math.min(6, 1 + Math.floor((p.skill * 1.4 + day * 0.08) * 6 / (0.6 + p.tier * 0.4)));
        const boss = waves >= 6;
        clock += 5 * 60e3;
        const f = await call('POST', { body: { action: 'finish', runId: s.runId, kills: Math.floor(maxKills('rift', Math.min(waves, 5), p.tier) * 0.9), waves, boss }, pass: p.pass, ip: p.ip });
        clock -= 5 * 60e3;
        if (f.status !== 200) { errors++; continue; }
        runs++;
        if (f.unlocked) p.tier = f.unlocked;
        if (firstGoal == null && f.cityCleared >= 800) firstGoal = `day ${day + 1}, sitting ${slot + 1}`;
        if (firstRaid == null && f.raid.cleared > 0) firstRaid = `day ${day + 1}, sitting ${slot + 1}`;
      }
    }
    clock = dayStart + 23 * 3600e3;
    const v = await call('GET', { ip: '9.9.9.9' });
    days.push({ day: day + 1, goal: v.goal.cleared, stage: v.goal.stage, whale: `Lv.${v.raid.level}`, 'whale hp': `${v.raid.hp}/${v.raid.max}` });
  }
  const v = await call('GET', { ip: '9.9.9.9' });
  const dealt = await Promise.all(players.map(async (p) => (await call('GET', { pass: p.pass, ip: p.ip })).me.raidDealt));
  const shares = dealt.map((d) => raidShares(v.raid.cleared, d));
  const paid = shares.filter((x) => x > 0).length;
  console.log(`\n=== ${N} players, one week ===`);
  console.table(days);
  console.log({
    runs, errors, 'first goal': firstGoal ?? 'never', 'whale first falls': firstRaid ?? 'never', 'whale falls in week': v.raid.cleared,
    'players with a raid share': `${paid}/${N} (${Math.round((paid / N) * 100)}%)`,
    'median shares': shares.sort((a, b) => a - b)[N >> 1], 'top shares': shares[N - 1],
    'store commands': storeOps.n, 'per run (start+finish+views)': +(storeOps.n / runs).toFixed(1), 'per day': Math.round(storeOps.n / 7),
    'board payload bytes': JSON.stringify(v).length,
  });
}
// the old rule, for comparison: one fixed 40,000 bar and one 800 goal
console.log('Old rule: Whale 40,000 HP once a week, goal 800 a day. New rule: levels and stages.');
for (const n of (process.argv.slice(2).map(Number).filter(Boolean).length ? process.argv.slice(2).map(Number) : [5, 50, 500, 5000])) await week(n);
