// What a player earns and spends over a season, from the game's own tables. Run: node test/sim-economy.mjs
// Three kinds of player by minutes a day. Each spends on the cheapest next gear level as soon as it can.
import { FAB_RECIPES, FX_SKINS, trophyCost, RIG_CAP } from '../src/game-world.js';
import { waveMix, MODES, RAID, tierLoot } from '../src/season-rules.js';

const LOOT = { bug: [3.5, 0.5, 0.03], wisp: [2, 1.5, 0.05], golem: [8, 3, 0.3], mite: [2, 0.5, 0.04], boss: [50, 25, 1] }; // averages of TYPES.loot in src/combat.js
const DAILY = { si: 138, chips: 66, cores: 5 }; // the six city contracts
const add = (a, b, k = 1) => { a.si += b.si * k; a.chips += b.chips * k; a.cores += b.cores * k; };
const lootOf = (mix, mult) => {
  const o = { si: 0, chips: 0, cores: 0 };
  ['bug', 'wisp', 'golem', 'mite'].forEach((t, i) => add(o, { si: LOOT[t][0], chips: LOOT[t][1], cores: LOOT[t][2] }, mix[i] * mult));
  return o;
};

// one Rift run: waves cleared depends on how gear compares with the tier
function rift(tier, gear) {
  const need = 3 + tier * 3; // total gear levels to clear the tier comfortably
  const won = gear >= need;
  const waves = won ? 6 : Math.max(1, Math.min(5, Math.round((gear / need) * 5)));
  const mult = 1.3 * tierLoot(tier);
  const o = { si: 0, chips: 0, cores: 0, won, minutes: 1 + waves * 0.9 };
  for (let w = 1; w <= waves; w++) add(o, lootOf(waveMix('rift', w, tier), mult));
  if (won) { add(o, { si: LOOT.boss[0], chips: LOOT.boss[1], cores: LOOT.boss[2] }, mult); add(o, { si: 40 * tier, chips: 30 * tier, cores: tier }); }
  return o;
}
function night() {
  const o = { si: 30, chips: 25, cores: 2, minutes: 5 };
  for (let w = 1; w <= MODES.night.waves; w++) add(o, lootOf(waveMix('night', w), 1));
  return o;
}
const OUTBREAK = { si: 90 + 8 * 4 + 14, chips: 45 + 3 * 4 + 3, cores: 2 + 0.3 * 4 + 0.15, minutes: 3 };

const gearList = () => FAB_RECIPES.filter((r) => r.levels).flatMap((r) => r.levels.map((c, lv) => c && { id: r.id, lv, ...c })).filter(Boolean)
  .sort((a, b) => (a.si + a.chips * 2 + a.cores * 30) - (b.si + b.chips * 2 + b.cores * 30));

function simulate(name, minutes, days = 45) {
  const bal = { si: 20, chips: 8, cores: 0 };
  const todo = gearList(), skins = FX_SKINS.filter((s) => s.si > 0).map((s) => ({ si: s.si, chips: 0, cores: s.cores }));
  let gear = 1, tier = 1, rigs = 0, trophies = 0, maxedDay = null, skinsDay = null;
  const rows = [];
  for (let day = 1; day <= days; day++) {
    let left = minutes;
    // idle income first: the chip rigs fill up while you are away (cap 400)
    const before = { ...bal };
    add(bal, { si: 0, chips: Math.min(RIG_CAP, 24 * [0, 12, 34, 70][rigs]), cores: 0 });
    if (rigs < 3 && bal.si >= 60 && bal.chips >= 30) { bal.si -= 60; bal.chips -= 30; rigs++; }
    // the day's contracts, if there is time to do them (about 12 minutes of play covers all six)
    add(bal, DAILY, Math.min(1, minutes / 25));
    // three Rift runs count for the board; a regular player does those first
    for (let i = 0; i < 3 && left > 6; i++) { const r = rift(tier, gear); add(bal, r); left -= r.minutes; if (r.won && tier < 5) tier++; }
    if (left > 5) { add(bal, night()); left -= 5; }
    for (let h = 0; h < Math.floor(minutes / 60) + 1 && left > 3; h++) { add(bal, OUTBREAK); left -= 3; }
    // the rest of the session: digging with Glitches around (2 digs and 1.5 kills a minute once the bar is spent)
    const digs = Math.min(left * 4, 33 + left * 2);
    add(bal, { si: digs * 6 + left * 1.5 * 3.2, chips: left * 1.5 * 0.8, cores: digs * 0.07 + left * 1.5 * 0.04 });
    if (day % 7 === 0) add(bal, { si: RAID.reward.silicon, chips: RAID.reward.chips, cores: RAID.reward.cores }); // the city takes The Whale down once a week
    const earned = { si: Math.round(bal.si - before.si), chips: Math.round(bal.chips - before.chips), cores: Math.round(bal.cores - before.cores) };
    // spend: chips are refined from silicon when short; cores are forged when the rest is covered
    const pay = (c) => {
      const needChips = Math.max(0, c.chips - bal.chips);
      const si = c.si + Math.ceil(needChips / 4) * 10;
      const needCores = Math.max(0, c.cores - bal.cores);
      const total = { si: si + needCores * 120, chips: c.chips + needCores * 40 };
      if (bal.si < total.si || bal.chips + Math.ceil(needChips / 4) * 4 < total.chips) return false;
      bal.si -= total.si; bal.chips += Math.ceil(needChips / 4) * 4 - total.chips; bal.cores -= c.cores - needCores; return true;
    };
    while (todo.length && pay(todo[0])) { todo.shift(); gear++; }
    if (!todo.length && maxedDay == null) maxedDay = day;
    while (!todo.length && skins.length && pay(skins[0])) skins.shift();
    if (!skins.length && skinsDay == null && !todo.length) skinsDay = day;
    // the long tail: trophies, each dearer than the last
    while (!process.env.NO_TROPHY && !todo.length && !skins.length && pay(trophyCost(trophies))) trophies++;
    if ([1, 3, 7, 14, 30, 45].includes(day)) rows.push({ day, gear, tier, trophies, 'earned today': `${earned.si} Si / ${earned.chips} Ch / ${earned.cores} Co`, si: Math.round(bal.si), chips: Math.round(bal.chips), cores: Math.round(bal.cores) });
  }
  console.log(`\n${name} (${minutes} min/day): gear maxed on day ${maxedDay ?? '—'}, all colours on day ${skinsDay ?? '—'}`);
  console.table(rows);
}

simulate('Casual', 15);
simulate('Regular', 45);
simulate('Hardcore', 120);
