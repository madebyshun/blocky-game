// The city the game is played on: every building the crews put up, frozen (src/city-map.js). Nothing is simulated.
import { CONFIG } from './config.js';
import { CITY_MAP, LAND } from './city-map.js';
import { PROJECTS } from './projects.js';

export function createPlayableCity() {
  const standing = new Map();
  for (const [k, kind, type, x, z, w, d, h, color, name, project] of CITY_MAP) {
    const brand = project && PROJECTS.find((p) => p.id === project);
    if (project && !brand) continue; // a project that left the list leaves its lot empty
    standing.set(`${x},${z}`, { k, kind, type, name, lot: [x, z], w, d, h, color, at: 0, ...(brand ? { brand } : {}) });
  }
  return { land: LAND, standing, sites: [], done: [...standing.values()], events: [], placed: 0, now: 0, blOpen: CONFIG.showBaseLive, stOpen: true, metroBuilt: true };
}
