// These landmarks are part of the map. Player construction is managed by the Plot Studio.
const landmarks = [
  ['square', 'Town Square', 0, 0, 5, 1],
  ['cottage', 'Riverside Cottage', 0, -1, 4, 3],
  ['house', 'Builder House', -1, 0, 4, 4],
  ['cafe', 'Corner Café', -1, 1, 4, 3],
  ['park', 'River Park', 1, 1, 5, 1],
];

export function createPlayableCity() {
  const standing = new Map(landmarks.map(([type, name, x, z, w, h], k) => [
    `${x},${z}`, { k, type, name, kind: type === 'square' ? 'landmark' : 'building', lot: [x, z], w, d: w, h, color: 0x799cc7 },
  ]));
  return { land: 4, standing, sites: [], done: [...standing.values()], events: [], placed: 0 };
}
