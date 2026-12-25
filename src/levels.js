// Citizen levels, shared by the game (src/game-world.js) and the server (api/rpg-state.js), so the level on the
// Top Citizens board is worked out from saved XP and never taken from the browser's word.
export function levelFromXp(totalXp = 0) {
  let lv = 1;
  let rem = Math.max(0, Math.floor(Number(totalXp) || 0));
  while (lv < 50) {
    const need = 100 + (lv - 1) * 40;
    if (rem < need) return { level: lv, xpInLevel: rem, xpForNext: need, pct: Math.round((rem / need) * 100) };
    rem -= need;
    lv += 1;
  }
  return { level: 50, xpInLevel: 1, xpForNext: 1, pct: 100 };
}

export function rankTitleForLevel(lv = 1) {
  if (lv >= 35) return 'CITY MAYOR';
  if (lv >= 20) return 'CITY TYCOON';
  if (lv >= 10) return 'BASE CITIZEN';
  if (lv >= 5) return 'STOCK BUILDER';
  if (lv >= 3) return 'PLOT ARCHITECT';
  return 'NEWCOMER';
}
