// Freezes the city the crews built into src/city-map.js, the fixed map the game is played on.
//   node scripts/build-city-map.mjs colony.json     (colony.json: a saved answer of /api/colony)
// Only the buildings are kept: no wallets, owners, buys or builders.
import fs from 'node:fs';
import { CitySim, cityCrew, makeBlocky } from '../src/sim.js';

const s = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), t0 = s.cityStart;
const crew = [...cityCrew(t0), ...s.blockies.map(([from, at, left, seed], i) => {
  const b = makeBlocky(i + 1, Math.max(t0, at ?? t0), from, seed);
  if (left != null) b.leftAt = Math.max(b.arrivedAt, left);
  return b;
})];
const sim = new CitySim(t0);
sim.setCrew(crew, s.whales || []);
sim.advance(s.updatedAt);

const NAMES = { liberty: 'City Statue', hq: 'Task Hall' };
const rows = [...sim.standing.values()].map((p) => {
  if (p.kind === 'wonder') return [p.k, 'building', 'flowergarden', ...p.lot, 6, 6, 1, 0x2f8f46, 'Fountain Garden'];
  return [p.k, p.kind, p.type, ...p.lot, p.w, p.d, p.h, p.color, NAMES[p.type] || p.name.replace(/ #\d+$/, ''), ...(p.brand ? [p.brand.id] : [])];
});
fs.writeFileSync(new URL('../src/city-map.js', import.meta.url), `// Made by scripts/build-city-map.mjs from the city as it stood on ${new Date(s.updatedAt).toISOString().slice(0, 10)}. Don't edit by hand.
// [look number, kind, type, lot x, lot z, width, depth, height, color, name, project id]
export const LAND = ${sim.land};
export const CITY_MAP = [
${rows.map((r) => `  ${JSON.stringify(r)},`).join('\n')}
];
`);
console.log(`${rows.length} buildings on land ${sim.land}`);
