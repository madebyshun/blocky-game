// BaseCity Skate Park — Dedicated 48x48 Voxel Skate Playground (src/skate-plaza.js)
// - Wide-open 48x48 playground at (cx=46, cz=-46) with 5 distinct areas to freely explore:
//   1. Center Mega Funbox & Pyramid Plaza
//   2. North Halfpipe Bowl (28m wide curved quarter-pipe)
//   3. East Neon Rail Street (4 grind rails incl. Whale Mega-Rail 2x)
//   4. West Speed-Boost & Tabletop Jump Track (3 turbo pads + launch tabletop)
//   5. South Entrance Arch, Voxel Bleachers, Trees & Optional 60s Score Attack Kiosk
// - Simple street Skate mode works anywhere in BaseCity without heavy HUD;
//   Skate Park HUD & optional 60s Score Attack appear only inside Skate Park.
import * as THREE from 'three';
import { esc } from './names.js';
import { buildBlocky } from './citizens.js';

export const SKATE_PLAZA = {
  lot: [4, -4],
  cx: 0,
  cz: 0,
  half: 36,
  deckY: 0.24,
  spawn: [0, 22],
  enter: [28, -28],
};

const LB_STORAGE_KEY = 'basecity:skate:leaderboard:v1';
const RUN_DURATION = 60;
const COYOTE_MS = 120;
const BUFFER_MS = 120;
const HITSTOP_SEC = 0.04;
const COMBO_WINDOW = 2.6;

// 4 long grind rails across East Street Rail Plaza & North Bowl
const RAILS = [
  {
    id: 'onchain',
    name: 'ONCHAIN RAIL',
    ax: 16.0, az: -15.0,
    bx: 16.0, bz: 11.0,
    y: SKATE_PLAZA.deckY + 0.92,
    color: 0x0052ff,
    mult: 1,
  },
  {
    id: 'blocky-street',
    name: 'STOCK STREET RAIL',
    ax: 24.0, az: -12.0,
    bx: 24.0, bz: 14.0,
    y: SKATE_PLAZA.deckY + 1.12,
    color: 0x2ee87a,
    mult: 1,
  },
  {
    id: 'center-cross',
    name: 'PLAZA CROSS-RAIL',
    ax: -11.0, az: 14.5,
    bx: 11.0, bz: 14.5,
    y: SKATE_PLAZA.deckY + 0.88,
    color: 0xff5c5c,
    mult: 1,
  },
  {
    id: 'whale-mega',
    name: 'WHALE MEGA-RAIL',
    ax: -13.0, az: -16.5,
    bx: 13.0, bz: -16.5,
    y: SKATE_PLAZA.deckY + 1.32,
    color: 0xffc83d,
    mult: 2,
  },
];

// 3 Emerald Speed-Boost Pads on West Turbo Track & South Drop-In
const BOOST_PADS = [
  { x: -23.0, z: 16.0, hw: 2.8, hd: 3.4 },
  { x: -23.0, z: -15.0, hw: 2.8, hd: 3.4 },
  { x: 0.0, z: 24.0, hw: 3.2, hd: 2.4 },
];

// 32 Collectible Base Coins across all 5 zones of the 72x72 HD Skate Park
const COIN_SPOTS = [
  [16, SKATE_PLAZA.deckY + 1.7, -10], [16, SKATE_PLAZA.deckY + 1.7, -2], [16, SKATE_PLAZA.deckY + 1.7, 6],
  [24, SKATE_PLAZA.deckY + 1.9, -8], [24, SKATE_PLAZA.deckY + 1.9, 1], [24, SKATE_PLAZA.deckY + 1.9, 10],
  [-9, SKATE_PLAZA.deckY + 2.1, -16.5], [-3, SKATE_PLAZA.deckY + 2.1, -16.5], [3, SKATE_PLAZA.deckY + 2.1, -16.5], [9, SKATE_PLAZA.deckY + 2.1, -16.5],
  [-6, SKATE_PLAZA.deckY + 1.65, 14.5], [0, SKATE_PLAZA.deckY + 1.65, 14.5], [6, SKATE_PLAZA.deckY + 1.65, 14.5],
  [0, SKATE_PLAZA.deckY + 2.5, 0], [-5.5, SKATE_PLAZA.deckY + 1.35, -5.5], [5.5, SKATE_PLAZA.deckY + 1.35, -5.5], [-5.5, SKATE_PLAZA.deckY + 1.35, 5.5], [5.5, SKATE_PLAZA.deckY + 1.35, 5.5],
  [-12, SKATE_PLAZA.deckY + 3.0, -30.5], [-4, SKATE_PLAZA.deckY + 3.0, -30.5], [4, SKATE_PLAZA.deckY + 3.0, -30.5], [12, SKATE_PLAZA.deckY + 3.0, -30.5],
  [-23, SKATE_PLAZA.deckY + 1.0, 9], [-23, SKATE_PLAZA.deckY + 2.4, 2], [-23, SKATE_PLAZA.deckY + 2.6, -2], [-23, SKATE_PLAZA.deckY + 1.0, -9],
  [-30, SKATE_PLAZA.deckY + 1.2, 0], [-14, SKATE_PLAZA.deckY + 1.1, 0],
  [-11, SKATE_PLAZA.deckY + 1.0, 22], [11, SKATE_PLAZA.deckY + 1.0, 22], [29, SKATE_PLAZA.deckY + 1.0, -22], [-29, SKATE_PLAZA.deckY + 1.0, -22],
];

export function isInsideSkatePlaza(x, z, pad = 0) {
  return Math.abs(x - SKATE_PLAZA.cx) <= SKATE_PLAZA.half + pad
    && Math.abs(z - SKATE_PLAZA.cz) <= SKATE_PLAZA.half + pad;
}

/** Smooth heightfield for ramps, bowl, tabletop jump & central funbox inside Skate Park. */
export function getPlazaSurface(x, z, inPark = true) {
  if (!inPark) return { y: 0, slopeX: 0, slopeZ: 0, onRamp: false, inPlaza: false };
  const lx = x - SKATE_PLAZA.cx;
  const lz = z - SKATE_PLAZA.cz;
  if (Math.abs(lx) > SKATE_PLAZA.half || Math.abs(lz) > SKATE_PLAZA.half) {
    return { y: SKATE_PLAZA.deckY, slopeX: 0, slopeZ: 0, onRamp: false, inPlaza: false };
  }

  let y = SKATE_PLAZA.deckY;
  let slopeX = 0;
  let slopeZ = 0;
  let onRamp = false;

  // 1. North Pro Halfpipe Bowl (wide 36m curved quarter-pipe: lx in [-18, 18], lz in [-35, -25])
  if (Math.abs(lx) <= 18.0 && lz <= -25.0 && lz >= -35.2) {
    const u = Math.min(1, (-25.0 - lz) / 9.8);
    const h = u * u * 3.0;
    if (SKATE_PLAZA.deckY + h > y) {
      y = SKATE_PLAZA.deckY + h;
      slopeZ = -2 * u * 3.0 / 9.8;
      onRamp = true;
    }
  }

  // 2. East & West Side Carve Banks along outer edges
  if (Math.abs(lz) <= 16.0 && lx >= 29.5 && lx <= 35.2) {
    const u = Math.min(1, (lx - 29.5) / 5.5);
    const h = u * u * 2.0;
    if (SKATE_PLAZA.deckY + h > y) {
      y = SKATE_PLAZA.deckY + h;
      slopeX = 2 * u * 2.0 / 5.5;
      onRamp = true;
    }
  }
  if (Math.abs(lz) <= 16.0 && lx <= -29.5 && lx >= -35.2) {
    const u = Math.min(1, (-29.5 - lx) / 5.5);
    const h = u * u * 2.0;
    if (SKATE_PLAZA.deckY + h > y) {
      y = SKATE_PLAZA.deckY + h;
      slopeX = -2 * u * 2.0 / 5.5;
      onRamp = true;
    }
  }

  // 3. Center Mega Funbox / Pyramid (lx in [-7.2, 7.2], lz in [-7.2, 7.2], flat top [-3.0, 3.0])
  const ax = Math.abs(lx);
  const az = Math.abs(lz);
  if (ax <= 7.2 && az <= 7.2) {
    const edge = Math.max(ax, az);
    const u = edge <= 3.0 ? 1 : Math.max(0, 1 - (edge - 3.0) / 4.2);
    const h = u * 1.55;
    if (SKATE_PLAZA.deckY + h > y) {
      y = SKATE_PLAZA.deckY + h;
      if (edge > 3.0) {
        if (ax >= az) slopeX = -Math.sign(lx) * (1.55 / 4.2);
        else slopeZ = -Math.sign(lz) * (1.55 / 4.2);
        onRamp = true;
      }
    }
  }

  // 4. West Tabletop Launch Jump (lx in [-27.5, -18.5], lz in [-7.5, 7.5], flat crown [-2.8, 2.8])
  if (lx >= -27.5 && lx <= -18.5 && az <= 7.5) {
    const u = az <= 2.8 ? 1 : Math.max(0, 1 - (az - 2.8) / 4.7);
    const h = u * 1.65;
    if (SKATE_PLAZA.deckY + h > y) {
      y = SKATE_PLAZA.deckY + h;
      if (az > 2.8) {
        slopeZ = -Math.sign(lz) * (1.65 / 4.7);
        onRamp = true;
      }
    }
  }

  return { y, slopeX, slopeZ, onRamp, inPlaza: true };
}

/** Voxel Skateboard mesh attached under Blocky avatar in Skate Mode. */
export function makeSkateboardMesh() {
  const g = new THREE.Group();
  const box = (w, h, d, c, x, y, z, emissive = 0x000000) => {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshLambertMaterial({ color: c, emissive }),
    );
    m.position.set(x, y, z);
    m.castShadow = true;
    g.add(m);
    return m;
  };
  box(0.42, 0.05, 1.12, 0x14161b, 0, 0.14, 0);
  box(0.40, 0.03, 1.04, 0x0052ff, 0, 0.105, 0, 0x001b5e);
  box(0.36, 0.035, 0.16, 0xffc83d, 0, 0.115, 0.36);
  const nose = box(0.38, 0.045, 0.22, 0x0052ff, 0, 0.165, 0.62);
  nose.rotation.x = -0.32;
  const tail = box(0.38, 0.045, 0.22, 0x0052ff, 0, 0.165, -0.62);
  tail.rotation.x = 0.32;
  box(0.34, 0.05, 0.08, 0x94a3b8, 0, 0.075, 0.36);
  box(0.34, 0.05, 0.08, 0x94a3b8, 0, 0.075, -0.36);
  const wheels = [];
  for (const [wx, wz] of [[-0.2, 0.36], [0.2, 0.36], [-0.2, -0.36], [0.2, -0.36]]) {
    wheels.push(box(0.08, 0.11, 0.11, 0x2ee87a, wx, 0.055, wz));
  }
  g.userData.wheels = wheels;
  return g;
}

function makeBoardSignTexture(topScore, topName) {
  const cv = document.createElement('canvas');
  cv.width = 360;
  cv.height = 192;
  const g = cv.getContext('2d');
  g.fillStyle = '#0d0e11';
  g.fillRect(0, 0, 360, 192);
  g.strokeStyle = '#0052ff';
  g.lineWidth = 6;
  g.strokeRect(4, 4, 352, 184);

  g.fillStyle = '#0052ff';
  g.fillRect(20, 20, 22, 22);
  g.fillStyle = '#ffffff';
  g.font = '700 22px Silkscreen, Inter, sans-serif';
  g.textAlign = 'left';
  g.fillText('BASECITY SKATE PARK', 52, 39);

  g.fillStyle = '#ffc83d';
  g.fillRect(20, 52, 320, 3);

  g.fillStyle = '#9aa6b8';
  g.font = '700 13px "JetBrains Mono", monospace';
  g.fillText('OPEN SKATE PLAYGROUND · 5 ZONES', 20, 78);

  g.fillStyle = '#2ee87a';
  g.font = '700 32px "JetBrains Mono", monospace';
  g.fillText(topScore > 0 ? `${topScore.toLocaleString('en-US')} PTS` : 'FREE EXPLORE', 20, 126);

  g.fillStyle = '#e2e8f0';
  g.font = '700 14px Inter, sans-serif';
  g.fillText(topScore > 0 ? `TOP RUN: ${String(topName || 'BUILDER').slice(0, 18)}` : 'BOWL · RAILS · BOOST TRACK · FUNBOX', 20, 158);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeArchBannerTexture() {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 96;
  const g = cv.getContext('2d');
  g.fillStyle = '#0d0e11';
  g.fillRect(0, 0, 512, 96);
  g.strokeStyle = '#0052ff';
  g.lineWidth = 6;
  g.strokeRect(4, 4, 504, 88);
  g.fillStyle = '#0052ff';
  g.fillRect(26, 30, 34, 34);
  g.fillStyle = '#ffffff';
  g.font = '700 30px Silkscreen, Inter, sans-serif';
  g.textAlign = 'left';
  g.fillText('BASECITY SKATE PARK', 76, 58);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function loadLeaderboard() {
  try {
    const raw = JSON.parse(localStorage.getItem(LB_STORAGE_KEY) || '[]');
    if (Array.isArray(raw)) return raw.slice(0, 10);
  } catch { /* ignore */ }
  return [];
}

function saveLeaderboardEntry(entry) {
  const list = loadLeaderboard();
  list.push(entry);
  list.sort((a, b) => (b.score || 0) - (a.score || 0));
  const trimmed = list.slice(0, 10);
  try { localStorage.setItem(LB_STORAGE_KEY, JSON.stringify(trimmed)); } catch { /* ignore */ }
  return trimmed;
}

export function createSkatePlaza({
  city,
  scene,
  renderer,
  audio,
  toast,
  getPlayerName,
  onRunFinished,
  onToggleSkateMode,
  onExitPark,
  onTeleportToPlaza,
}) {
  const group = new THREE.Group();
  group.name = 'basecity-skate-park';
  group.visible = false;

  const box = (parent, w, h, d, color, x, y, z, emissive = 0x000000) => {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshLambertMaterial({ color, emissive }),
    );
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };

  const cx = SKATE_PLAZA.cx;
  const cz = SKATE_PLAZA.cz;
  const dy = SKATE_PLAZA.deckY;
  const H = SKATE_PLAZA.half; // 36 -> 72x72 dedicated HD sunlit Skate Park world

  // Procedural HD sunlit concrete texture (warm light gray + expansion seams)
  const concreteTex = (() => {
    const cv = document.createElement('canvas');
    cv.width = 512; cv.height = 512;
    const g = cv.getContext('2d');
    g.fillStyle = '#dde4ee'; g.fillRect(0, 0, 512, 512);
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        g.fillStyle = ((r + c) % 2 === 0) ? '#e5ebf4' : '#d8e1ed';
        g.fillRect(c * 128 + 2, r * 128 + 2, 124, 124);
      }
    }
    g.strokeStyle = '#b6c4d8'; g.lineWidth = 3;
    for (let i = 0; i <= 512; i += 128) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 512); g.stroke();
      g.beginPath(); g.moveTo(0, i); g.lineTo(512, i); g.stroke();
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(9, 9);
    return tex;
  })();

  // Procedural bright park grass texture for surrounding amusement park meadow
  const grassTex = (() => {
    const cv = document.createElement('canvas');
    cv.width = 256; cv.height = 256;
    const g = cv.getContext('2d');
    g.fillStyle = '#5bb865'; g.fillRect(0, 0, 256, 256);
    g.fillStyle = '#51aa5b'; g.fillRect(0, 0, 128, 128); g.fillRect(128, 128, 128, 128);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(18, 18);
    return tex;
  })();

  // 0. Scenic 170x170 Green Park Meadow + Distant Rolling Voxel Hills
  const meadow = new THREE.Mesh(new THREE.PlaneGeometry(170, 170), new THREE.MeshLambertMaterial({ map: grassTex }));
  meadow.rotation.x = -Math.PI / 2;
  meadow.position.set(0, -0.02, 0);
  meadow.receiveShadow = true;
  group.add(meadow);
  for (const [hx, hz, hw, hh, hd] of [[-56, -54, 24, 5.5, 18], [0, -60, 34, 7.0, 18], [54, -52, 26, 6.0, 20], [-60, 10, 20, 4.5, 28], [60, 10, 20, 5.0, 28]]) {
    box(group, hw, hh, hd, 0x4ca658, hx, hh / 2, hz);
    box(group, hw * 0.65, hh * 0.55, hd * 0.65, 0x5ec26a, hx, hh + hh * 0.275, hz);
  }

  // 1. Wide 72x72 HD Sunlit Concrete Skate Deck + Painted Zone Lines + White/Blue Curb Walls
  const deckMesh = new THREE.Mesh(new THREE.BoxGeometry(H * 2, dy, H * 2), new THREE.MeshLambertMaterial({ map: concreteTex }));
  deckMesh.position.set(cx, dy / 2, cz);
  deckMesh.receiveShadow = true;
  group.add(deckMesh);

  // Crisp painted lane markings on sunlit concrete
  box(group, 0.34, 0.02, 48, 0x2ee87a, -28.5, dy + 0.01, 0);
  box(group, 0.34, 0.02, 48, 0x2ee87a, -17.5, dy + 0.01, 0);
  box(group, 0.34, 0.02, 42, 0x0052ff, 12.5, dy + 0.01, 2);
  box(group, 0.34, 0.02, 42, 0xffc83d, 28.5, dy + 0.01, 2);
  box(group, H * 2 - 2, 0.02, 0.42, 0x0052ff, 0, dy + 0.01, -H + 1.2);
  box(group, H * 2 - 2, 0.02, 0.42, 0x0052ff, 0, dy + 0.01, H - 1.2);

  // Clean white architectural perimeter curbs with Base Blue & Gold coping
  box(group, H * 2 + 1.0, 1.0, 0.7, 0xf1f5f9, 0, dy + 0.5, -H - 0.35);
  box(group, H * 2 + 1.0, 0.22, 0.85, 0x0052ff, 0, dy + 1.1, -H - 0.35);
  box(group, 0.7, 1.0, H * 2 + 1.0, 0xf1f5f9, -H - 0.35, dy + 0.5, 0);
  box(group, 0.85, 0.22, H * 2 + 1.0, 0x0052ff, -H - 0.35, dy + 1.1, 0);
  box(group, 0.7, 1.0, H * 2 + 1.0, 0xf1f5f9, H + 0.35, dy + 0.5, 0);
  box(group, 0.85, 0.22, H * 2 + 1.0, 0x0052ff, H + 0.35, dy + 1.1, 0);
  box(group, 25, 1.0, 0.7, 0xf1f5f9, -23.5, dy + 0.5, H + 0.35);
  box(group, 25, 0.22, 0.85, 0xffc83d, -23.5, dy + 1.1, H + 0.35);
  box(group, 25, 1.0, 0.7, 0xf1f5f9, 23.5, dy + 0.5, H + 0.35);
  box(group, 25, 0.22, 0.85, 0xffc83d, 23.5, dy + 1.1, H + 0.35);

  // 4 White/Blue Stadium Floodlight Towers + 14 Lush Park Trees around outer lawn
  for (const [sx, sz] of [[-H - 1.4, -H - 1.4], [H + 1.4, -H - 1.4], [-H - 1.4, H + 1.4], [H + 1.4, H + 1.4]]) {
    box(group, 0.55, 11.0, 0.55, 0xe2e8f0, sx, 5.5, sz);
    box(group, 2.2, 0.65, 0.7, 0x0052ff, sx, 11.2, sz);
    box(group, 1.8, 0.35, 0.8, 0xfffae0, sx, 10.8, sz, 0x7a7040);
  }
  for (const [tx, tz] of [[-44, -28], [-44, -8], [-44, 12], [-44, 30], [44, -28], [44, -8], [44, 12], [44, 30], [-28, -44], [-10, -44], [10, -44], [28, -44], [-34, 42], [34, 42]]) {
    box(group, 0.75, 2.4, 0.75, 0x8b5a2b, tx, 1.2, tz);
    box(group, 3.4, 2.2, 3.4, 0x22c55e, tx, 3.3, tz);
    box(group, 2.4, 1.6, 2.4, 0x4ade80, tx, 5.0, tz);
  }

  // 2. ZONE 1: Center Mega Funbox / Pyramid (Bright Sunlit Concrete + Base Blue & Gold Coping)
  for (let s = 0; s < 6; s++) {
    const size = 14.4 - s * 1.65;
    const h = 0.26;
    const col = s === 5 ? 0xe2e8f0 : (s % 2 === 0 ? 0xcbd5e1 : 0xd5deea);
    box(group, size, h, size, col, 0, dy + s * h + h / 2, 0);
  }
  box(group, 6.2, 0.14, 0.24, 0x0052ff, 0, dy + 1.58, -3.0);
  box(group, 6.2, 0.14, 0.24, 0x0052ff, 0, dy + 1.58, 3.0);
  box(group, 0.24, 0.14, 6.2, 0xffc83d, -3.0, dy + 1.58, 0);
  box(group, 0.24, 0.14, 6.2, 0xffc83d, 3.0, dy + 1.58, 0);

  // 3. ZONE 2: North 36m Pro Halfpipe Bowl (Bright Curved Concrete + Blue Coping)
  {
    const steps = 10;
    const width = 36.0;
    for (let s = 0; s < steps; s++) {
      const u1 = (s + 1) / steps;
      const h = u1 * u1 * 3.0;
      const sliceD = 9.8 / steps;
      const zPos = -(25.0 + (s + 0.5) * sliceD);
      const col = s % 2 === 0 ? 0xd4dde9 : 0xcbd5e1;
      box(group, width, h, sliceD + 0.08, col, 0, dy + h / 2, zPos);
    }
    box(group, width + 0.4, 0.22, 0.36, 0x0052ff, 0, dy + 3.06, -34.9);
    box(group, width + 0.4, 3.05, 1.2, 0xe2e8f0, 0, dy + 1.52, -35.6);
  }

  // Side Carve Banks (East & West bright concrete)
  for (const signX of [-1, 1]) {
    const steps = 6;
    for (let s = 0; s < steps; s++) {
      const u1 = (s + 1) / steps;
      const h = u1 * u1 * 2.0;
      const sliceW = 5.5 / steps;
      const xPos = signX * (29.5 + (s + 0.5) * sliceW);
      const col = s % 2 === 0 ? 0xd4dde9 : 0xcbd5e1;
      box(group, sliceW + 0.08, h, 32.0, col, xPos, dy + h / 2, 0);
    }
    box(group, 0.26, 0.18, 32.2, signX < 0 ? 0x2ee87a : 0xffc83d, signX * 35.1, dy + 2.06, 0);
  }

  // 4. ZONE 3: East Street Rail Plaza (4 High-Contrast Colored Steel Grind Rails)
  const railMeshes = [];
  for (const r of RAILS) {
    const len = Math.hypot(r.bx - r.ax, r.bz - r.az);
    const mx = (r.ax + r.bx) / 2;
    const mz = (r.az + r.bz) / 2;
    const ang = Math.atan2(r.bx - r.ax, r.bz - r.az);
    const rg = new THREE.Group();
    rg.position.set(mx, 0, mz);
    rg.rotation.y = ang;
    const barMat = new THREE.MeshLambertMaterial({ color: r.color, emissive: r.color, emissiveIntensity: 0.14 });
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.16, len), barMat);
    bar.position.set(0, r.y, 0);
    bar.castShadow = true;
    rg.add(bar);
    for (const pz of [-len * 0.45, -len * 0.15, len * 0.15, len * 0.45]) {
      box(rg, 0.16, r.y - dy, 0.16, 0x475569, 0, dy + (r.y - dy) / 2, pz);
    }
    group.add(rg);
    railMeshes.push({ rail: r, barMat });
  }

  // 5. ZONE 4: West Speed-Boost & Mega Tabletop Launch Jump Track
  for (let s = 0; s < 6; s++) {
    const lenZ = 15.0 - s * 1.85;
    const h = 0.275;
    const col = s === 5 ? 0xe2e8f0 : (s % 2 === 0 ? 0xcbd5e1 : 0xd5deea);
    box(group, 9.0, h, lenZ, col, -23.0, dy + s * h + h / 2, 0);
  }
  box(group, 9.2, 0.14, 0.24, 0x2ee87a, -23.0, dy + 1.68, 2.8);
  box(group, 9.2, 0.14, 0.24, 0x2ee87a, -23.0, dy + 1.68, -2.8);
  const boostPadMeshes = [];
  for (const bp of BOOST_PADS) {
    const padMat = new THREE.MeshLambertMaterial({ color: 0x2ee87a, emissive: 0x0f7a3a });
    const pad = new THREE.Mesh(new THREE.BoxGeometry(bp.hw * 2, 0.08, bp.hd * 2), padMat);
    pad.position.set(bp.x, dy + 0.04, bp.z);
    group.add(pad);
    for (const oz of [-bp.hd * 0.45, 0, bp.hd * 0.45]) {
      box(group, bp.hw * 1.35, 0.1, 0.26, 0xffc83d, bp.x, dy + 0.05, bp.z + oz, 0x5c4200);
    }
    boostPadMeshes.push(padMat);
  }

  // 6. ZONE 5: South Welcome Arch, Bleachers & Pro Shop Kiosk
  const arch = new THREE.Group();
  arch.position.set(0, dy, H - 1.2);
  box(arch, 1.1, 6.0, 1.1, 0x0052ff, -6.2, 3.0, 0);
  box(arch, 1.1, 6.0, 1.1, 0x0052ff, 6.2, 3.0, 0);
  box(arch, 14.0, 1.8, 0.85, 0x0f172a, 0, 6.2, 0);
  const archBanner = new THREE.Mesh(
    new THREE.PlaneGeometry(13.2, 1.5),
    new THREE.MeshBasicMaterial({ map: makeArchBannerTexture(), side: THREE.DoubleSide }),
  );
  archBanner.position.set(0, 6.2, 0.45);
  arch.add(archBanner);
  const archBannerBack = archBanner.clone();
  archBannerBack.position.z = -0.45;
  archBannerBack.rotation.y = Math.PI;
  arch.add(archBannerBack);
  group.add(arch);

  for (const bx of [-20, 20]) {
    for (let tier = 0; tier < 3; tier++) {
      box(group, 11.0, 0.5, 1.1, tier % 2 === 0 ? 0x0052ff : 0xf1f5f9, bx, dy + 0.25 + tier * 0.5, H + 2.8 + tier * 1.1);
    }
  }

  // 3D Leaderboard Kiosk near South Entrance
  const kiosk = new THREE.Group();
  kiosk.position.set(11.5, dy, 28.5);
  kiosk.rotation.y = -Math.PI * 0.16;
  box(kiosk, 3.0, 0.4, 1.0, 0x1c2029, 0, 0.2, 0);
  box(kiosk, 2.7, 2.1, 0.5, 0x14161b, 0, 1.45, 0);
  box(kiosk, 2.85, 0.16, 0.6, 0x0052ff, 0, 2.58, 0, 0x002680);
  const lbInit = loadLeaderboard();
  const signMat = new THREE.MeshBasicMaterial({ map: makeBoardSignTexture(lbInit[0]?.score || 0, lbInit[0]?.name || '') });
  const signMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 1.38), signMat);
  signMesh.position.set(0, 1.5, 0.27);
  kiosk.add(signMesh);
  group.add(kiosk);

  // 7. Floating Voxel Base Coins (32)
  const coinGeo = new THREE.BoxGeometry(0.46, 0.46, 0.18);
  const coinMat = new THREE.MeshLambertMaterial({ color: 0xffc83d, emissive: 0x6b4f00 });
  const coins = COIN_SPOTS.map(([x, y, z], idx) => {
    const m = new THREE.Mesh(coinGeo, coinMat);
    m.position.set(x, y, z);
    m.castShadow = true;
    group.add(m);
    return { mesh: m, x, y, z, collected: false, phase: idx * 0.35 };
  });

  // 8. Single-draw-call InstancedMesh VFX Pool (120 cubes)
  const MAX_PARTICLES = 120;
  const pGeo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
  const pMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const pMesh = new THREE.InstancedMesh(pGeo, pMat, MAX_PARTICLES);
  pMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  pMesh.frustumCulled = false;
  const particles = Array.from({ length: MAX_PARTICLES }, () => ({
    alive: false, life: 0, maxLife: 0.4,
    x: 0, y: -99, z: 0, vx: 0, vy: 0, vz: 0, size: 1, color: new THREE.Color(0xffc83d),
  }));
  let pCursor = 0;
  const dummy = new THREE.Object3D();
  for (let i = 0; i < MAX_PARTICLES; i++) {
    dummy.position.set(0, -99, 0);
    dummy.scale.setScalar(0.001);
    dummy.updateMatrix();
    pMesh.setMatrixAt(i, dummy.matrix);
    pMesh.setColorAt(i, new THREE.Color(0xffc83d));
  }
  pMesh.instanceMatrix.needsUpdate = true;
  if (pMesh.instanceColor) pMesh.instanceColor.needsUpdate = true;
  group.add(pMesh);

  const landRing = new THREE.Mesh(
    new THREE.RingGeometry(0.32, 0.58, 20),
    new THREE.MeshBasicMaterial({ color: 0x0052ff, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }),
  );
  landRing.rotation.x = -Math.PI / 2;
  landRing.visible = false;
  group.add(landRing);
  let ringLife = 0;

  // Mount completely isolated Skate Park world directly on `scene` (separate from city.root!)
  scene.add(group);
  function syncHiddenSolids() { /* isolated world — city.root is hidden while inside Skate Park */ }

  // ---------- VFX Spawners ----------
  function spawnParticles(x, y, z, count, hexColor, speed = 3.8, upBias = 2.6, life = 0.42, size = 1) {
    for (let i = 0; i < count; i++) {
      const p = particles[pCursor];
      pCursor = (pCursor + 1) % MAX_PARTICLES;
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.4 + Math.random() * 0.85);
      p.alive = true;
      p.life = life * (0.7 + Math.random() * 0.5);
      p.maxLife = p.life;
      p.x = x + (Math.random() - 0.5) * 0.25;
      p.y = y + Math.random() * 0.15;
      p.z = z + (Math.random() - 0.5) * 0.25;
      p.vx = Math.cos(a) * sp;
      p.vy = upBias * (0.5 + Math.random() * 0.9);
      p.vz = Math.sin(a) * sp;
      p.size = size * (0.7 + Math.random() * 0.6);
      p.color.setHex(hexColor);
    }
  }

  function triggerLandingRing(x, y, z, colorHex = 0x0052ff) {
    landRing.position.set(x, y + 0.05, z);
    landRing.material.color.setHex(colorHex);
    landRing.scale.setScalar(0.5);
    landRing.material.opacity = 0.85;
    landRing.visible = true;
    ringLife = 0.32;
  }

  // ---------- Skate Park State ----------
  let runActive = false;
  let runTimeLeft = RUN_DURATION;
  let score = 0;
  let bestScore = lbInit[0]?.score || 0;
  let comboScore = 0;
  let comboMult = 0;
  let comboTimer = 0;
  let maxCombo = 1;
  let bestTrick = 'Ollie';
  let bestTrickPts = 0;
  let coinsCollected = 0;
  let tricksLanded = 0;

  let airborne = false;
  let coyoteMs = 0;
  let jumpBufferMs = 0;
  let hitstop = 0;
  let shake = 0;
  let squash = 1;
  let boostTimer = 0;
  let activeRail = null;
  let railDir = 1;
  let grindTick = 0;
  let sparkAcc = 0;
  let trailAcc = 0;
  let trickAnim = { kind: '', t: 0, dur: 0.42 };
  let lastSnapshot = '';
  let calloutTimer = null;

  // ---------- Clean Minimal Skate Park HUD (ONLY visible inside Skate Park) ----------
  const skateHud = document.createElement('div');
  skateHud.id = 'skate-hud';
  skateHud.className = 'sk-hud';
  skateHud.hidden = true;
  skateHud.innerHTML = `
    <div class="sk-bar">
      <div class="sk-cell">
        <span>PARK</span>
        <b id="sk-mode-lbl">FREE EXPLORE</b>
      </div>
      <div class="sk-cell sk-time-cell" id="sk-time-cell" hidden>
        <span>TIME</span>
        <b id="sk-time">60.0s</b>
      </div>
      <div class="sk-cell">
        <span>SCORE</span>
        <b id="sk-score">0</b>
      </div>
      <div class="sk-cell sk-combo-cell" id="sk-combo-cell" hidden>
        <span>COMBO</span>
        <b id="sk-combo">0 x1</b>
      </div>
      <div class="sk-cell">
        <span>BEST</span>
        <b id="sk-best">${bestScore.toLocaleString('en-US')}</b>
      </div>
      <button type="button" class="sk-run-btn" id="sk-run-btn">Start 60s Run</button>
      <button type="button" class="sk-exit-btn" id="sk-exit-btn">Back to City</button>
    </div>
    <div class="sk-controls-hint" id="sk-hint">WASD Explore · Space Ollie · J Kickflip · K 360 · Esc Back to City</div>
    <div class="sk-minimap" id="sk-minimap">
      <div class="sk-mm-head"><span>SKATE PARK MAP</span><b id="sk-zone-lbl">ENTRANCE</b></div>
      <canvas id="sk-mm-canvas" width="168" height="168"></canvas>
    </div>
    <div class="sk-callout" id="sk-callout" hidden></div>
    <div class="sk-touch" id="sk-touch">
      <button type="button" class="sk-tbtn pri" data-skbtn="ollie">OLLIE</button>
      <button type="button" class="sk-tbtn" data-skbtn="flip">FLIP</button>
      <button type="button" class="sk-tbtn gold" data-skbtn="spin">360</button>
    </div>`;
  document.body.appendChild(skateHud);

  // ---------- Optional Viral Snap Run Card Summary Modal ----------
  const summaryWrap = document.createElement('div');
  summaryWrap.className = 'gm-modal-wrap';
  summaryWrap.hidden = true;
  summaryWrap.innerHTML = `
    <div class="td sk-summary" role="dialog" aria-modal="true" aria-label="BaseCity Skate Park Run Summary">
      <div class="td-head">
        <div class="td-title">
          <b>BASECITY SKATE PARK · 60S RUN COMPLETE</b>
          <span id="sk-sum-sub">Download your Run Card or flex on X</span>
        </div>
        <button type="button" class="td-x" id="sk-sum-close">Close</button>
      </div>
      <div class="sk-card-preview">
        <canvas id="sk-card-canvas" width="1200" height="630"></canvas>
      </div>
      <div class="sk-sum-kpis" id="sk-sum-kpis"></div>
      <div class="sk-sum-acts">
        <button type="button" class="btn primary" id="sk-again">Play Again (60s)</button>
        <button type="button" class="btn" id="sk-dl">Download PNG</button>
        <a class="btn sk-xbtn" id="sk-share-x" target="_blank" rel="noopener">Share on X</a>
      </div>
      <div class="sk-lb" id="sk-lb"></div>
    </div>`;
  document.body.appendChild(summaryWrap);

  const elMode = skateHud.querySelector('#sk-mode-lbl');
  const elTimeCell = skateHud.querySelector('#sk-time-cell');
  const elTime = skateHud.querySelector('#sk-time');
  const elScore = skateHud.querySelector('#sk-score');
  const elComboCell = skateHud.querySelector('#sk-combo-cell');
  const elCombo = skateHud.querySelector('#sk-combo');
  const elBest = skateHud.querySelector('#sk-best');
  const elRunBtn = skateHud.querySelector('#sk-run-btn');
  const elCallout = skateHud.querySelector('#sk-callout');

  function showCallout(text, accent = '#ffc83d') {
    if (skateHud.hidden) return;
    elCallout.textContent = text;
    elCallout.style.borderColor = accent;
    elCallout.style.color = accent;
    elCallout.hidden = false;
    elCallout.classList.remove('pop');
    void elCallout.offsetWidth;
    elCallout.classList.add('pop');
    clearTimeout(calloutTimer);
    calloutTimer = setTimeout(() => { elCallout.hidden = true; }, 1650);
  }

  function refreshSignBoard() {
    const lb = loadLeaderboard();
    bestScore = lb[0]?.score || bestScore;
    if (signMat.map) signMat.map.dispose();
    signMat.map = makeBoardSignTexture(lb[0]?.score || 0, lb[0]?.name || '');
    signMat.needsUpdate = true;
    elBest.textContent = bestScore.toLocaleString('en-US');
  }

  function resetCoins() {
    for (const c of coins) {
      c.collected = false;
      c.mesh.visible = true;
    }
  }

  function addTrickPoints(name, pts, accent = '#ffc83d') {
    comboScore += pts;
    comboMult = Math.min(10, comboMult + 1);
    comboTimer = COMBO_WINDOW;
    if (comboMult > maxCombo) maxCombo = comboMult;
    if (pts >= bestTrickPts) {
      bestTrickPts = pts;
      bestTrick = name;
    }
    tricksLanded += 1;
    showCallout(`${name} +${pts}  x${comboMult}`, accent);
  }

  function bankCombo(pos) {
    if (comboScore <= 0) return;
    const mult = Math.max(1, comboMult);
    const total = comboScore * mult;
    score += total;
    if (score > bestScore) {
      bestScore = score;
      elBest.textContent = bestScore.toLocaleString('en-US');
    }
    const big = mult >= 4;
    showCallout(`BANKED +${total.toLocaleString('en-US')} (x${mult})`, big ? '#2ee87a' : '#60a5fa');
    audio?.skateBank?.(big);
    if (big && pos) {
      hitstop = Math.max(hitstop, HITSTOP_SEC);
      shake = Math.max(shake, 0.22);
      spawnParticles(pos.x, pos.y + 0.6, pos.z, 22, 0xffc83d, 6.2, 5.2, 0.65, 1.35);
      spawnParticles(pos.x, pos.y + 0.6, pos.z, 16, 0x0052ff, 5.4, 4.8, 0.6, 1.2);
    }
    comboScore = 0;
    comboMult = 0;
    comboTimer = 0;
    syncHud();
  }

  function syncHud() {
    elMode.textContent = runActive ? '60S ARCADE' : 'FREE EXPLORE';
    elTimeCell.hidden = !runActive;
    if (runActive) {
      elTime.textContent = `${Math.max(0, runTimeLeft).toFixed(1)}s`;
      elTime.style.color = runTimeLeft <= 10 ? '#ff5c5c' : '#ffc83d';
    }
    elScore.textContent = score.toLocaleString('en-US');
    elComboCell.hidden = comboScore <= 0;
    if (comboScore > 0) {
      elCombo.textContent = `${comboScore.toLocaleString('en-US')} x${Math.max(1, comboMult)}`;
    }
    elRunBtn.textContent = runActive ? 'End Run' : 'Start 60s Run';
  }

  function startRun() {
    summaryWrap.hidden = true;
    runActive = true;
    runTimeLeft = RUN_DURATION;
    score = 0;
    comboScore = 0;
    comboMult = 0;
    comboTimer = 0;
    maxCombo = 1;
    bestTrick = 'Ollie';
    bestTrickPts = 0;
    coinsCollected = 0;
    tricksLanded = 0;
    activeRail = null;
    boostTimer = 0;
    lastSnapshot = '';
    resetCoins();
    onToggleSkateMode?.(true);
    onTeleportToPlaza?.(SKATE_PLAZA.cx, SKATE_PLAZA.cz + 18.0);
    syncHud();
    showCallout('60S RUN · GO!', '#2ee87a');
    audio?.skateBank?.(true);
  }

  function renderRunCard({ finalScore, rankPos, playerName, xpGain }) {
    const cv = summaryWrap.querySelector('#sk-card-canvas');
    const g = cv.getContext('2d');
    const W = cv.width;
    const H = cv.height;

    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#0052ff';
    g.fillRect(0, 0, W, 14);

    g.fillStyle = '#0052ff';
    g.fillRect(54, 52, 28, 28);
    g.fillStyle = '#0b1426';
    g.font = '700 24px Silkscreen, Inter, sans-serif';
    g.textAlign = 'left';
    g.fillText('BASECITY SKATE PARK', 94, 74);

    g.fillStyle = '#475569';
    g.font = '700 18px "JetBrains Mono", monospace';
    g.fillText('60S SCORE ATTACK · ONCHAIN PLAYGROUND', 54, 114);

    g.fillStyle = '#0052ff';
    g.font = '800 84px Inter, sans-serif';
    g.fillText(finalScore.toLocaleString('en-US'), 54, 212);

    g.fillStyle = '#0b1426';
    g.font = '800 22px "JetBrains Mono", monospace';
    g.fillText(`POINTS · RANK #${rankPos}`, 54, 248);

    const stats = [
      ['SKATER', String(playerName || 'BUILDER').slice(0, 16)],
      ['MAX COMBO', `x${maxCombo}`],
      ['BEST TRICK', bestTrick.toUpperCase()],
      ['COINS', `${coinsCollected}/${coins.length}`],
    ];
    stats.forEach(([k, v], i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const sx = 54 + col * 260;
      const sy = 290 + row * 102;
      g.fillStyle = '#f1f5f9';
      g.fillRect(sx, sy, 242, 84);
      g.strokeStyle = '#cbd5e1';
      g.lineWidth = 2;
      g.strokeRect(sx, sy, 242, 84);
      g.fillStyle = '#64748b';
      g.font = '700 13px "JetBrains Mono", monospace';
      g.fillText(k, sx + 16, sy + 28);
      g.fillStyle = '#0b1426';
      g.font = '800 24px Inter, sans-serif';
      g.fillText(v, sx + 16, sy + 62);
    });

    g.fillStyle = '#0052ff';
    g.fillRect(54, 558, 18, 18);
    g.fillStyle = '#0b1426';
    g.font = '700 18px "JetBrains Mono", monospace';
    g.fillText('basecity.space', 82, 574);

    if (xpGain > 0) {
      g.fillStyle = '#16a34a';
      g.font = '800 16px "JetBrains Mono", monospace';
      g.fillText(`+${xpGain} CITIZEN XP EARNED`, 280, 574);
    }

    const rx = 594, ry = 56, rw = 552, rh = 518;
    g.fillStyle = '#0d0e11';
    g.fillRect(rx, ry, rw, rh);
    g.strokeStyle = '#0052ff';
    g.lineWidth = 6;
    g.strokeRect(rx, ry, rw, rh);

    const drawOverlay = () => {
      g.fillStyle = 'rgba(13, 14, 17, 0.85)';
      g.fillRect(rx + 18, ry + rh - 64, rw - 36, 46);
      g.fillStyle = '#ffc83d';
      g.font = '700 16px "JetBrains Mono", monospace';
      g.fillText('LIVE SNAPSHOT · BASECITY SKATE PARK', rx + 34, ry + rh - 35);
    };

    if (lastSnapshot) {
      const img = new Image();
      img.onload = () => {
        const sRatio = img.width / Math.max(1, img.height);
        const dRatio = rw / rh;
        let sx = 0, sy = 0, sw = img.width, sh = img.height;
        if (sRatio > dRatio) {
          sw = img.height * dRatio;
          sx = (img.width - sw) / 2;
        } else {
          sh = img.width / dRatio;
          sy = (img.height - sh) / 2;
        }
        g.drawImage(img, sx, sy, sw, sh, rx + 3, ry + 3, rw - 6, rh - 6);
        drawOverlay();
      };
      img.src = lastSnapshot;
    } else {
      drawOverlay();
    }
  }

  function finishRun(pos) {
    if (!runActive) return;
    bankCombo(pos);
    runActive = false;
    activeRail = null;

    try { lastSnapshot = renderer.domElement.toDataURL('image/png'); } catch { lastSnapshot = ''; }

    const playerName = getPlayerName?.() || 'Default Builder';
    const finalScore = score;
    const lb = saveLeaderboardEntry({
      name: playerName,
      score: finalScore,
      maxCombo,
      bestTrick,
      at: Date.now(),
    });
    const rankPos = Math.max(1, lb.findIndex((e) => e.score === finalScore && e.name === playerName) + 1);
    refreshSignBoard();

    const xpGain = Number(onRunFinished?.({ score: finalScore, maxCombo, coinsCollected, tricksLanded }) || 0);

    summaryWrap.querySelector('#sk-sum-sub').textContent = xpGain > 0
      ? `Rank #${rankPos} · +${xpGain} Citizen XP · Saved to Skate Park Leaderboard`
      : `Rank #${rankPos} · Download your Run Card or challenge friends on X`;
    summaryWrap.querySelector('#sk-sum-kpis').innerHTML = `
      <div class="gmu-kpi"><span>Final Score</span><b style="color:#ffc83d">${finalScore.toLocaleString('en-US')}</b></div>
      <div class="gmu-kpi"><span>Max Combo</span><b>x${maxCombo}</b></div>
      <div class="gmu-kpi"><span>Best Trick</span><b>${esc(bestTrick)}</b></div>
      <div class="gmu-kpi"><span>Base Coins</span><b style="color:#2ee87a">${coinsCollected}/${coins.length}</b></div>`;

    summaryWrap.querySelector('#sk-lb').innerHTML = `
      <div class="gm-sec-title" style="margin-top:10px">SKATE PARK LEADERBOARD (LOCAL TOP 5)</div>
      <div class="rk-list" style="max-height:170px">${lb.slice(0, 5).map((r, i) => `
        <div class="rk-row${i === 0 ? ' top1' : ''}">
          <div class="rk-pos">#${i + 1}</div>
          <div class="rk-main"><b>${esc(r.name)}</b><small>Max x${r.maxCombo || 1} · ${esc(r.bestTrick || 'Ollie')}</small></div>
          <div class="rk-val">${Number(r.score || 0).toLocaleString('en-US')} PTS</div>
        </div>`).join('')}</div>`;

    const shareText = `Just shredded ${finalScore.toLocaleString('en-US')} PTS (x${maxCombo} combo · ${bestTrick}) at BaseCity Skate Park on @base. Can you beat my 60s run? https://basecity.space`;
    summaryWrap.querySelector('#sk-share-x').href = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}`;

    renderRunCard({ finalScore, rankPos, playerName, xpGain });
    summaryWrap.hidden = false;
    syncHud();
  }

  elRunBtn.onclick = () => {
    if (runActive) finishRun(null);
    else startRun();
  };
  skateHud.querySelector('#sk-exit-btn').onclick = () => {
    if (runActive) runActive = false;
    activeRail = null;
    summaryWrap.hidden = true;
    onExitPark?.();
  };
  summaryWrap.querySelector('#sk-sum-close').onclick = () => { summaryWrap.hidden = true; };
  summaryWrap.addEventListener('click', (e) => { if (e.target === summaryWrap) summaryWrap.hidden = true; });
  summaryWrap.querySelector('#sk-again').onclick = () => startRun();
  summaryWrap.querySelector('#sk-dl').onclick = () => {
    const cv = summaryWrap.querySelector('#sk-card-canvas');
    const a = document.createElement('a');
    a.href = cv.toDataURL('image/png');
    a.download = `basecity-skate-${score}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast?.('RUN CARD SAVED', `${score.toLocaleString('en-US')} PTS`, 'Ready to post on X');
  };

  skateHud.querySelector('#sk-touch').addEventListener('pointerdown', (e) => {
    const b = e.target.closest('[data-skbtn]')?.dataset.skbtn;
    if (!b) return;
    e.preventDefault();
    if (b === 'ollie') requestOllie();
    else if (b === 'flip') requestAirTrick('kickflip');
    else if (b === 'spin') requestAirTrick('spin360');
  });

  function requestOllie() {
    jumpBufferMs = BUFFER_MS;
  }

  function requestAirTrick(kind) {
    if (!airborne && !activeRail) return false;
    if (trickAnim.t > 0) return false;
    if (kind === 'kickflip') {
      trickAnim = { kind: 'kickflip', t: 0.42, dur: 0.42 };
      if (!skateHud.hidden) addTrickPoints('KICKFLIP', 250, '#38bdf8');
      audio?.skateTrick?.('flip');
      return true;
    }
    if (kind === 'spin360') {
      trickAnim = { kind: 'spin360', t: 0.48, dur: 0.48 };
      if (!skateHud.hidden) addTrickPoints('360 SHUVIT', 350, '#ffc83d');
      audio?.skateTrick?.('spin');
      return true;
    }
    return false;
  }

  /** Step skate physics & VFX. Simple in city streets; full rails, boost pads, coins & combos inside Skate Park. */
  function stepSkate({ t, dt, pos, vy, grounded, speedCur, yaw, avatar, boardMesh, sprint, inPark = false }) {
    if (hitstop > 0) {
      hitstop = Math.max(0, hitstop - dt);
      return { vy, grounded, fovBoost: 4, shakeAmt: shake, squashY: squash, trickRoll: 0, trickYaw: 0, onRail: Boolean(activeRail), speedBoost: boostTimer > 0 ? 1.55 : 1 };
    }

    const surf = getPlazaSurface(pos.x, pos.z, inPark);
    const floorY = surf.inPlaza ? surf.y : 0;

    if (boostTimer > 0) boostTimer = Math.max(0, boostTimer - dt);

    if (runActive && inPark) {
      runTimeLeft -= dt;
      if (runTimeLeft <= 0) {
        runTimeLeft = 0;
        finishRun(pos);
      }
    }

    if (inPark && comboTimer > 0 && grounded && !activeRail) {
      comboTimer -= dt;
      if (comboTimer <= 0) bankCombo(pos);
    }

    if (grounded || activeRail) coyoteMs = COYOTE_MS;
    else coyoteMs = Math.max(0, coyoteMs - dt * 1000);

    if (jumpBufferMs > 0) jumpBufferMs = Math.max(0, jumpBufferMs - dt * 1000);

    // Execute Ollie
    if (jumpBufferMs > 0 && coyoteMs > 0) {
      jumpBufferMs = 0;
      coyoteMs = 0;
      const rampBoost = surf.onRamp ? Math.min(3.8, speedCur * 0.32) : 0;
      const railBoost = activeRail ? 1.2 : 0;
      vy = 7.4 + rampBoost + railBoost;
      grounded = false;
      airborne = true;
      squash = 1.24;
      if (inPark) {
        if (activeRail) {
          activeRail = null;
          addTrickPoints('RAIL POP', 150, '#2ee87a');
        } else if (surf.onRamp) {
          addTrickPoints('BIG AIR', 200, '#ffc83d');
        } else {
          addTrickPoints('OLLIE', 100, '#60a5fa');
        }
        spawnParticles(pos.x, pos.y + 0.1, pos.z, 8, 0x0052ff, 2.4, 1.8, 0.3, 0.85);
      } else {
        activeRail = null;
      }
      audio?.skateOllie?.();
    }

    // Rail Grinding (inside Skate Park)
    if (inPark && activeRail) {
      const r = activeRail;
      const dx = r.bx - r.ax;
      const dz = r.bz - r.az;
      const len = Math.hypot(dx, dz) || 1;
      const ux = dx / len;
      const uz = dz / len;
      const grindSpeed = Math.max(7.4, speedCur);
      pos.x += ux * railDir * grindSpeed * dt;
      pos.z += uz * railDir * grindSpeed * dt;
      pos.y = r.y;
      vy = 0;
      grounded = false;
      airborne = false;

      const proj = (pos.x - r.ax) * ux + (pos.z - r.az) * uz;
      if (proj < -0.25 || proj > len + 0.25) {
        activeRail = null;
        vy = 2.8;
        airborne = true;
      } else {
        if (avatar) avatar.group.rotation.y = Math.atan2(ux * railDir, uz * railDir);
        grindTick += dt;
        if (grindTick >= 0.12) {
          grindTick = 0;
          comboScore += 20 * r.mult;
          comboTimer = COMBO_WINDOW;
        }
        sparkAcc += dt;
        if (sparkAcc >= 0.03) {
          sparkAcc = 0;
          spawnParticles(pos.x, r.y + 0.04, pos.z, 3, r.color, 3.4, 2.4, 0.28, 0.75);
          spawnParticles(pos.x, r.y + 0.04, pos.z, 2, 0xffc83d, 2.8, 2.2, 0.24, 0.65);
        }
        audio?.skateGrind?.(true);
      }
    } else {
      audio?.skateGrind?.(false);
      if (!grounded || pos.y > floorY + 0.04) {
        airborne = true;
        vy -= 18.5 * dt;
        pos.y += vy * dt;

        if (inPark && vy <= 1.2) {
          for (const r of RAILS) {
            const dx = r.bx - r.ax;
            const dz = r.bz - r.az;
            const len = Math.hypot(dx, dz) || 1;
            const ux = dx / len;
            const uz = dz / len;
            const proj = (pos.x - r.ax) * ux + (pos.z - r.az) * uz;
            if (proj >= -0.2 && proj <= len + 0.2) {
              const cxR = r.ax + ux * Math.max(0, Math.min(len, proj));
              const czR = r.az + uz * Math.max(0, Math.min(len, proj));
              const distXZ = Math.hypot(pos.x - cxR, pos.z - czR);
              if (distXZ < 0.9 && Math.abs(pos.y - r.y) < 0.7) {
                activeRail = r;
                pos.x = cxR;
                pos.z = czR;
                pos.y = r.y;
                vy = 0;
                const fwdX = avatar ? Math.sin(avatar.group.rotation.y) : -Math.sin(yaw);
                const fwdZ = avatar ? Math.cos(avatar.group.rotation.y) : -Math.cos(yaw);
                railDir = (fwdX * ux + fwdZ * uz) >= 0 ? 1 : -1;
                hitstop = HITSTOP_SEC;
                shake = Math.max(shake, 0.14);
                addTrickPoints(r.mult > 1 ? `${r.name} 2X` : `${r.name} GRIND`, 180 * r.mult, r.mult > 1 ? '#ffc83d' : '#2ee87a');
                spawnParticles(pos.x, r.y + 0.05, pos.z, 12, r.color, 4.2, 2.8, 0.35, 0.9);
                break;
              }
            }
          }
        }

        if (!activeRail && pos.y <= floorY) {
          pos.y = floorY;
          const impact = Math.abs(vy);
          vy = 0;
          grounded = true;
          airborne = false;
          squash = 0.78;
          if (impact > 4.5) {
            shake = Math.max(shake, Math.min(0.18, impact * 0.016));
            if (inPark) {
              triggerLandingRing(pos.x, floorY, pos.z, comboMult >= 3 ? 0xffc83d : 0x0052ff);
              spawnParticles(pos.x, floorY + 0.08, pos.z, 8, 0x38bdf8, 2.8, 1.4, 0.3, 0.75);
            }
            audio?.step?.('pavement', true);
          }
        }
      } else {
        pos.y = floorY;
        grounded = true;
        airborne = false;
      }
    }

    // West Track Speed-Boost Pads (inside Skate Park)
    if (inPark && grounded && !activeRail) {
      for (const bp of BOOST_PADS) {
        if (Math.abs(pos.x - bp.x) <= bp.hw && Math.abs(pos.z - bp.z) <= bp.hd) {
          if (boostTimer < 0.8) {
            boostTimer = 1.6;
            showCallout('TURBO BOOST!', '#2ee87a');
            audio?.skateTrick?.('spin');
            spawnParticles(pos.x, pos.y + 0.2, pos.z, 14, 0x2ee87a, 4.5, 2.2, 0.38, 1.0);
          }
          break;
        }
      }
    }

    // Coin collection inside Skate Park
    if (inPark && surf.inPlaza) {
      let remaining = 0;
      for (const c of coins) {
        if (c.collected) continue;
        remaining++;
        const d = Math.hypot(pos.x - c.x, pos.y + 0.75 - c.y, pos.z - c.z);
        if (d < 1.35) {
          c.collected = true;
          c.mesh.visible = false;
          remaining--;
          coinsCollected += 1;
          score += 50;
          if (score > bestScore) {
            bestScore = score;
            elBest.textContent = bestScore.toLocaleString('en-US');
          }
          comboTimer = Math.max(comboTimer, COMBO_WINDOW * 0.7);
          spawnParticles(c.x, c.y, c.z, 10, 0xffc83d, 3.6, 2.8, 0.38, 0.95);
          audio?.skateCoin?.();
        }
      }
      if (!runActive && remaining === 0) {
        resetCoins();
        showCallout('ALL 32 COINS CLEARED! RESPAWNED', '#ffc83d');
      }
    }

    // High-speed wheel trail particles (inside Skate Park)
    if (inPark && grounded && (speedCur > 5.5 || boostTimer > 0) && !activeRail) {
      trailAcc += dt;
      if (trailAcc >= 0.04) {
        trailAcc = 0;
        spawnParticles(pos.x, pos.y + 0.08, pos.z, 1, boostTimer > 0 ? 0x2ee87a : sprint ? 0xffc83d : 0x0052ff, 0.4, 0.25, 0.25, 0.7);
      }
    }

    if (boardMesh?.userData?.wheels) {
      const spinAmt = speedCur * dt * 5.2;
      for (const w of boardMesh.userData.wheels) w.rotation.x += spinAmt;
    }

    let trickRoll = 0;
    let trickYaw = 0;
    if (trickAnim.t > 0) {
      trickAnim.t = Math.max(0, trickAnim.t - dt);
      const p = 1 - trickAnim.t / trickAnim.dur;
      if (trickAnim.kind === 'kickflip') trickRoll = p * Math.PI * 2;
      else if (trickAnim.kind === 'spin360') trickYaw = p * Math.PI * 2;
    }

    squash += (1 - squash) * Math.min(1, dt * 12);
    shake = Math.max(0, shake - dt * 1.4);

    if (inPark) {
      syncHud();
      const mmCv = skateHud.querySelector('#sk-mm-canvas');
      const mmG = mmCv?.getContext('2d');
      if (mmG && mmCv) {
        const W = mmCv.width;
        const S = W / (H * 2);
        const toM = (wx, wz) => [(wx + H) * S, (wz + H) * S];
        mmG.fillStyle = '#e5ebf4';
        mmG.fillRect(0, 0, W, W);
        mmG.strokeStyle = '#0052ff';
        mmG.lineWidth = 3;
        mmG.strokeRect(2, 2, W - 4, W - 4);
        mmG.fillStyle = 'rgba(0, 82, 255, 0.24)';
        const [hx, hy] = toM(-18, -35);
        mmG.fillRect(hx, hy, 36 * S, 10 * S);
        mmG.fillStyle = 'rgba(15, 23, 42, 0.22)';
        const [fx, fy] = toM(-7.2, -7.2);
        mmG.fillRect(fx, fy, 14.4 * S, 14.4 * S);
        mmG.fillStyle = 'rgba(46, 232, 122, 0.25)';
        const [tx, ty] = toM(-27.5, -18);
        mmG.fillRect(tx, ty, 9 * S, 36 * S);
        mmG.lineWidth = 2.5;
        for (const r of RAILS) {
          const [x1, y1] = toM(r.ax, r.az);
          const [x2, y2] = toM(r.bx, r.bz);
          mmG.strokeStyle = `#${r.color.toString(16).padStart(6, '0')}`;
          mmG.beginPath(); mmG.moveTo(x1, y1); mmG.lineTo(x2, y2); mmG.stroke();
        }
        mmG.fillStyle = '#d97706';
        for (const c of coins) {
          if (c.collected) continue;
          const [cxM, cyM] = toM(c.x, c.z);
          mmG.fillRect(cxM - 1.5, cyM - 1.5, 3, 3);
        }
        mmG.fillStyle = '#0f172a';
        mmG.font = '800 8px Inter, sans-serif';
        mmG.textAlign = 'center';
        mmG.fillText('HALFPIPE', W / 2, 16);
        mmG.fillText('FUNBOX', W / 2, W / 2 + 3);
        mmG.fillText('BOOST', 26, W / 2);
        mmG.fillText('RAILS', W - 26, W / 2);
        const [mx, my] = toM(pos.x, pos.z);
        const ang = avatar ? avatar.group.rotation.y : 0;
        mmG.save();
        mmG.translate(mx, my);
        mmG.rotate(Math.PI - ang);
        mmG.fillStyle = '#0052ff';
        mmG.strokeStyle = '#ffffff';
        mmG.lineWidth = 1.5;
        mmG.beginPath();
        mmG.moveTo(0, -6); mmG.lineTo(4.5, 5); mmG.lineTo(0, 2.5); mmG.lineTo(-4.5, 5); mmG.closePath();
        mmG.fill(); mmG.stroke();
        mmG.restore();
        const zEl = skateHud.querySelector('#sk-zone-lbl');
        if (zEl) zEl.textContent = pos.z <= -24 ? 'HALFPIPE BOWL' : (Math.abs(pos.x) <= 8 && Math.abs(pos.z) <= 8) ? 'MEGA FUNBOX' : pos.x <= -17 ? 'TURBO TRACK' : pos.x >= 13 ? 'RAIL STREET' : pos.z >= 20 ? 'ENTRANCE' : 'OPEN DECK';
      }
    }
    const fovBoost = THREE.MathUtils.clamp((speedCur - 5) * 1.15 + (airborne ? 3.2 : 0) + (boostTimer > 0 ? 4.5 : 0), 0, 11);
    return { vy, grounded, fovBoost, shakeAmt: shake, squashY: squash, trickRoll, trickYaw, onRail: Boolean(activeRail), speedBoost: boostTimer > 0 ? 1.55 : 1 };
  }

  function updateVisuals(t, dt) {
    if (!group.visible) return;
    for (const c of coins) {
      if (c.collected) continue;
      c.mesh.rotation.y = t * 2.6 + c.phase;
      c.mesh.position.y = c.y + Math.sin(t * 3.2 + c.phase) * 0.12;
    }
    for (const rm of railMeshes) {
      if (rm.rail.mult > 1) {
        rm.barMat.emissiveIntensity = 0.28 + Math.sin(t * 4.2) * 0.16;
      }
    }
    const bpGlow = 0.45 + Math.sin(t * 5) * 0.2;
    for (const pm of boostPadMeshes) pm.emissiveIntensity = bpGlow;

    if (ringLife > 0) {
      ringLife = Math.max(0, ringLife - dt);
      const p = 1 - ringLife / 0.32;
      landRing.scale.setScalar(0.5 + p * 2.1);
      landRing.material.opacity = (1 - p) * 0.85;
      if (ringLife === 0) landRing.visible = false;
    }
    let dirty = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = particles[i];
      if (!p.alive) continue;
      dirty = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.alive = false;
        dummy.position.set(0, -99, 0);
        dummy.scale.setScalar(0.001);
        dummy.updateMatrix();
        pMesh.setMatrixAt(i, dummy.matrix);
        continue;
      }
      p.vy -= 11 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const s = p.size * (p.life / p.maxLife);
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(p.life * 8, p.life * 6, 0);
      dummy.scale.setScalar(Math.max(0.01, s));
      dummy.updateMatrix();
      pMesh.setMatrixAt(i, dummy.matrix);
      pMesh.setColorAt(i, p.color);
    }
    if (dirty) {
      pMesh.instanceMatrix.needsUpdate = true;
      if (pMesh.instanceColor) pMesh.instanceColor.needsUpdate = true;
    }
  }

  function setVisible(on) {
    group.visible = Boolean(on);
    syncHiddenSolids(Boolean(on));
    if (!on) {
      skateHud.hidden = true;
      summaryWrap.hidden = true;
      runActive = false;
      activeRail = null;
      boostTimer = 0;
      audio?.skateGrind?.(false);
    }
  }

  function setHudVisible(on) {
    skateHud.hidden = !on;
    if (on) syncHud();
  }

  function onEnterZone() {
    activeRail = null;
    boostTimer = 0;
    if (!runActive && coins.every((c) => c.collected)) resetCoins();
    syncHud();
    showCallout('BASECITY SKATE PARK · FREE EXPLORE', '#0052ff');
  }

  // test hooks: on a developer's machine only, never on the live site
  if (typeof window !== 'undefined' && import.meta.env?.DEV) {
    window.__BASECITY_SKATE_TEST__ = {
      teleportToPlaza: () => {
        onToggleSkateMode?.(true);
        onTeleportToPlaza?.(SKATE_PLAZA.cx, SKATE_PLAZA.cz + 18.0);
        return { cx: SKATE_PLAZA.cx, cz: SKATE_PLAZA.cz, half: SKATE_PLAZA.half };
      },
      startRun: () => startRun(),
      triggerOllie: () => requestOllie(),
      triggerTrick: (kind = 'kickflip') => {
        airborne = true;
        return requestAirTrick(kind);
      },
      finishRunNow: () => finishRun({ x: SKATE_PLAZA.cx, y: SKATE_PLAZA.deckY, z: SKATE_PLAZA.cz }),
      getState: () => ({
        visible: group.visible,
        hudVisible: !skateHud.hidden,
        summaryOpen: !summaryWrap.hidden,
        runActive,
        runTimeLeft: Number(runTimeLeft.toFixed(1)),
        score,
        bestScore,
        comboScore,
        comboMult,
        maxCombo,
        coinsCollected,
        tricksLanded,
      }),
    };
  }

  return {
    group,
    setVisible,
    setHudVisible,
    onEnterZone,
    startRun,
    finishRun,
    requestOllie,
    requestAirTrick,
    stepSkate,
    updateVisuals,
    closeSummary: () => { summaryWrap.hidden = true; },
    get runActive() { return runActive; },
    get summaryOpen() { return !summaryWrap.hidden; },
  };
}

/** Builds the standalone HD sunlit 72x72 Skate Park on an isolated THREE.Scene. */
function buildSkateRoomWorld(scene) {
  scene.background = new THREE.Color(0x87cefa);
  scene.fog = new THREE.Fog(0x9bd7ff, 78, 195);

  const hemi = new THREE.HemisphereLight(0xe6f4ff, 0x5bb865, 1.05);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff7e6, 1.35);
  sun.position.set(36, 58, 32);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -46;
  sun.shadow.camera.right = 46;
  sun.shadow.camera.top = 46;
  sun.shadow.camera.bottom = -46;
  sun.shadow.camera.near = 5;
  sun.shadow.camera.far = 160;
  scene.add(sun);

  const group = new THREE.Group();
  scene.add(group);
  const dy = SKATE_PLAZA.deckY;
  const H = SKATE_PLAZA.half;

  const box = (parent, w, h, d, color, x, y, z, emissive = 0x000000) => {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshLambertMaterial({ color, emissive }),
    );
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };

  // Sunlit concrete deck canvas texture
  const concreteTex = (() => {
    const cv = document.createElement('canvas');
    cv.width = 512; cv.height = 512;
    const g = cv.getContext('2d');
    g.fillStyle = '#dde4ee'; g.fillRect(0, 0, 512, 512);
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) {
        g.fillStyle = (r + c) % 2 === 0 ? '#e6ecf5' : '#d7e0ec';
        g.fillRect(c * 128 + 2, r * 128 + 2, 124, 124);
      }
    }
    g.strokeStyle = '#b4c2d6'; g.lineWidth = 3;
    for (let i = 0; i <= 512; i += 128) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 512); g.stroke();
      g.beginPath(); g.moveTo(0, i); g.lineTo(512, i); g.stroke();
    }
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(9, 9);
    return tex;
  })();

  // Bright park grass texture
  const grassTex = (() => {
    const cv = document.createElement('canvas');
    cv.width = 256; cv.height = 256;
    const g = cv.getContext('2d');
    g.fillStyle = '#5bb865'; g.fillRect(0, 0, 256, 256);
    g.fillStyle = '#51aa5b'; g.fillRect(0, 0, 128, 128); g.fillRect(128, 128, 128, 128);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(18, 18);
    return tex;
  })();

  // 0. Scenic 180x180 park meadow + rolling voxel hills + trees
  const meadow = new THREE.Mesh(new THREE.PlaneGeometry(180, 180), new THREE.MeshLambertMaterial({ map: grassTex }));
  meadow.rotation.x = -Math.PI / 2;
  meadow.position.set(0, -0.02, 0);
  meadow.receiveShadow = true;
  group.add(meadow);

  for (const [hx, hz, hw, hh, hd] of [[-56, -54, 24, 5.5, 18], [0, -60, 34, 7.0, 18], [54, -52, 26, 6.0, 20], [-60, 10, 20, 4.5, 28], [60, 10, 20, 5.0, 28]]) {
    box(group, hw, hh, hd, 0x4ca658, hx, hh / 2, hz);
    box(group, hw * 0.65, hh * 0.55, hd * 0.65, 0x5ec26a, hx, hh + hh * 0.275, hz);
  }
  for (const [tx, tz] of [[-44, -28], [-44, -8], [-44, 12], [-44, 30], [44, -28], [44, -8], [44, 12], [44, 30], [-28, -44], [-10, -44], [10, -44], [28, -44], [-34, 42], [34, 42]]) {
    box(group, 0.75, 2.4, 0.75, 0x8b5a2b, tx, 1.2, tz);
    box(group, 3.4, 2.2, 3.4, 0x22c55e, tx, 3.3, tz);
    box(group, 2.4, 1.6, 2.4, 0x4ade80, tx, 5.0, tz);
  }

  // 1. 72x72 HD Sunlit Concrete Deck + painted lane lines + white/blue perimeter curbs
  const deckMesh = new THREE.Mesh(new THREE.BoxGeometry(H * 2, dy, H * 2), new THREE.MeshLambertMaterial({ map: concreteTex }));
  deckMesh.position.set(0, dy / 2, 0);
  deckMesh.receiveShadow = true;
  group.add(deckMesh);

  box(group, 0.34, 0.02, 48, 0x2ee87a, -28.5, dy + 0.01, 0);
  box(group, 0.34, 0.02, 48, 0x2ee87a, -17.5, dy + 0.01, 0);
  box(group, 0.34, 0.02, 42, 0x0052ff, 12.5, dy + 0.01, 2);
  box(group, 0.34, 0.02, 42, 0xffc83d, 28.5, dy + 0.01, 2);
  box(group, H * 2 - 2, 0.02, 0.42, 0x0052ff, 0, dy + 0.01, -H + 1.2);
  box(group, H * 2 - 2, 0.02, 0.42, 0x0052ff, 0, dy + 0.01, H - 1.2);

  box(group, H * 2 + 1.0, 1.0, 0.7, 0xf1f5f9, 0, dy + 0.5, -H - 0.35);
  box(group, H * 2 + 1.0, 0.22, 0.85, 0x0052ff, 0, dy + 1.1, -H - 0.35);
  box(group, 0.7, 1.0, H * 2 + 1.0, 0xf1f5f9, -H - 0.35, dy + 0.5, 0);
  box(group, 0.85, 0.22, H * 2 + 1.0, 0x0052ff, -H - 0.35, dy + 1.1, 0);
  box(group, 0.7, 1.0, H * 2 + 1.0, 0xf1f5f9, H + 0.35, dy + 0.5, 0);
  box(group, 0.85, 0.22, H * 2 + 1.0, 0x0052ff, H + 0.35, dy + 1.1, 0);
  box(group, 25, 1.0, 0.7, 0xf1f5f9, -23.5, dy + 0.5, H + 0.35);
  box(group, 25, 0.22, 0.85, 0xffc83d, -23.5, dy + 1.1, H + 0.35);
  box(group, 25, 1.0, 0.7, 0xf1f5f9, 23.5, dy + 0.5, H + 0.35);
  box(group, 25, 0.22, 0.85, 0xffc83d, 23.5, dy + 1.1, H + 0.35);

  for (const [sx, sz] of [[-H - 1.4, -H - 1.4], [H + 1.4, -H - 1.4], [-H - 1.4, H + 1.4], [H + 1.4, H + 1.4]]) {
    box(group, 0.55, 11.0, 0.55, 0xe2e8f0, sx, 5.5, sz);
    box(group, 2.2, 0.65, 0.7, 0x0052ff, sx, 11.2, sz);
    box(group, 1.8, 0.35, 0.8, 0xfffae0, sx, 10.8, sz, 0x7a7040);
  }

  // 2. Center Mega Funbox
  for (let s = 0; s < 6; s++) {
    const size = 14.4 - s * 1.65;
    const h = 0.26;
    const col = s === 5 ? 0xe2e8f0 : (s % 2 === 0 ? 0xcbd5e1 : 0xd5deea);
    box(group, size, h, size, col, 0, dy + s * h + h / 2, 0);
  }
  box(group, 6.2, 0.14, 0.24, 0x0052ff, 0, dy + 1.58, -3.0);
  box(group, 6.2, 0.14, 0.24, 0x0052ff, 0, dy + 1.58, 3.0);
  box(group, 0.24, 0.14, 6.2, 0xffc83d, -3.0, dy + 1.58, 0);
  box(group, 0.24, 0.14, 6.2, 0xffc83d, 3.0, dy + 1.58, 0);

  // 3. North 36m Halfpipe Bowl + East/West Carve Banks
  for (let s = 0; s < 10; s++) {
    const u1 = (s + 1) / 10;
    const h = u1 * u1 * 3.0;
    const sliceD = 9.8 / 10;
    const zPos = -(25.0 + (s + 0.5) * sliceD);
    box(group, 36.0, h, sliceD + 0.08, s % 2 === 0 ? 0xd4dde9 : 0xcbd5e1, 0, dy + h / 2, zPos);
  }
  box(group, 36.4, 0.22, 0.36, 0x0052ff, 0, dy + 3.06, -34.9);
  box(group, 36.4, 3.05, 1.2, 0xe2e8f0, 0, dy + 1.52, -35.6);

  for (const signX of [-1, 1]) {
    for (let s = 0; s < 6; s++) {
      const u1 = (s + 1) / 6;
      const h = u1 * u1 * 2.0;
      const sliceW = 5.5 / 6;
      const xPos = signX * (29.5 + (s + 0.5) * sliceW);
      box(group, sliceW + 0.08, h, 32.0, s % 2 === 0 ? 0xd4dde9 : 0xcbd5e1, xPos, dy + h / 2, 0);
    }
    box(group, 0.26, 0.18, 32.2, signX < 0 ? 0x2ee87a : 0xffc83d, signX * 35.1, dy + 2.06, 0);
  }

  // 4. East Street Rails
  const railMeshes = [];
  for (const r of RAILS) {
    const len = Math.hypot(r.bx - r.ax, r.bz - r.az);
    const rg = new THREE.Group();
    rg.position.set((r.ax + r.bx) / 2, 0, (r.az + r.bz) / 2);
    rg.rotation.y = Math.atan2(r.bx - r.ax, r.bz - r.az);
    const barMat = new THREE.MeshLambertMaterial({ color: r.color, emissive: r.color, emissiveIntensity: 0.15 });
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.16, len), barMat);
    bar.position.set(0, r.y, 0);
    bar.castShadow = true;
    rg.add(bar);
    for (const pz of [-len * 0.45, -len * 0.15, len * 0.15, len * 0.45]) {
      box(rg, 0.16, r.y - dy, 0.16, 0x475569, 0, dy + (r.y - dy) / 2, pz);
    }
    group.add(rg);
    railMeshes.push({ rail: r, barMat });
  }

  // 5. West Speed-Boost & Tabletop Jump
  for (let s = 0; s < 6; s++) {
    const lenZ = 15.0 - s * 1.85;
    const h = 0.275;
    box(group, 9.0, h, lenZ, s === 5 ? 0xe2e8f0 : (s % 2 === 0 ? 0xcbd5e1 : 0xd5deea), -23.0, dy + s * h + h / 2, 0);
  }
  box(group, 9.2, 0.14, 0.24, 0x2ee87a, -23.0, dy + 1.68, 2.8);
  box(group, 9.2, 0.14, 0.24, 0x2ee87a, -23.0, dy + 1.68, -2.8);
  const boostPadMeshes = [];
  for (const bp of BOOST_PADS) {
    const padMat = new THREE.MeshLambertMaterial({ color: 0x2ee87a, emissive: 0x0f7a3a });
    const pad = new THREE.Mesh(new THREE.BoxGeometry(bp.hw * 2, 0.08, bp.hd * 2), padMat);
    pad.position.set(bp.x, dy + 0.04, bp.z);
    group.add(pad);
    for (const oz of [-bp.hd * 0.45, 0, bp.hd * 0.45]) {
      box(group, bp.hw * 1.35, 0.1, 0.26, 0xffc83d, bp.x, dy + 0.05, bp.z + oz, 0x5c4200);
    }
    boostPadMeshes.push(padMat);
  }

  // 6. South Welcome Arch + Bleachers
  const arch = new THREE.Group();
  arch.position.set(0, dy, H - 1.2);
  box(arch, 1.1, 6.0, 1.1, 0x0052ff, -6.2, 3.0, 0);
  box(arch, 1.1, 6.0, 1.1, 0x0052ff, 6.2, 3.0, 0);
  box(arch, 14.0, 1.8, 0.85, 0x0f172a, 0, 6.2, 0);
  const archBanner = new THREE.Mesh(
    new THREE.PlaneGeometry(13.2, 1.5),
    new THREE.MeshBasicMaterial({ map: makeArchBannerTexture(), side: THREE.DoubleSide }),
  );
  archBanner.position.set(0, 6.2, 0.45);
  arch.add(archBanner);
  const archBack = archBanner.clone();
  archBack.position.z = -0.45;
  archBack.rotation.y = Math.PI;
  arch.add(archBack);
  group.add(arch);
  for (const bx of [-20, 20]) {
    for (let tier = 0; tier < 3; tier++) {
      box(group, 11.0, 0.5, 1.1, tier % 2 === 0 ? 0x0052ff : 0xf1f5f9, bx, dy + 0.25 + tier * 0.5, H + 2.8 + tier * 1.1);
    }
  }

  // 7. 32 Collectible Base Coins
  const coinGeo = new THREE.BoxGeometry(0.46, 0.46, 0.18);
  const coinMat = new THREE.MeshLambertMaterial({ color: 0xffc83d, emissive: 0x6b4f00 });
  const coins = COIN_SPOTS.map(([x, y, z], idx) => {
    const m = new THREE.Mesh(coinGeo, coinMat);
    m.position.set(x, y, z);
    m.castShadow = true;
    group.add(m);
    return { mesh: m, x, y, z, collected: false, phase: idx * 0.35 };
  });

  // 8. InstancedMesh VFX Pool (80 cubes) + Landing Ring
  const MAX_P = 80;
  const pMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.14, 0.14, 0.14), new THREE.MeshBasicMaterial({ color: 0xffffff }), MAX_P);
  pMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  pMesh.frustumCulled = false;
  const particles = Array.from({ length: MAX_P }, () => ({
    alive: false, life: 0, maxLife: 0.4, x: 0, y: -99, z: 0, vx: 0, vy: 0, vz: 0, size: 1, color: new THREE.Color(0xffc83d),
  }));
  let pCursor = 0;
  const dummy = new THREE.Object3D();
  for (let i = 0; i < MAX_P; i++) {
    dummy.position.set(0, -99, 0); dummy.scale.setScalar(0.001); dummy.updateMatrix();
    pMesh.setMatrixAt(i, dummy.matrix);
    pMesh.setColorAt(i, new THREE.Color(0xffc83d));
  }
  pMesh.instanceMatrix.needsUpdate = true;
  if (pMesh.instanceColor) pMesh.instanceColor.needsUpdate = true;
  group.add(pMesh);

  const landRing = new THREE.Mesh(
    new THREE.RingGeometry(0.32, 0.58, 20),
    new THREE.MeshBasicMaterial({ color: 0x0052ff, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }),
  );
  landRing.rotation.x = -Math.PI / 2;
  landRing.visible = false;
  group.add(landRing);
  let ringLife = 0;

  function spawnParticles(x, y, z, count, hexColor, speed = 3.8, upBias = 2.6, life = 0.42, size = 1) {
    for (let i = 0; i < count; i++) {
      const p = particles[pCursor];
      pCursor = (pCursor + 1) % MAX_P;
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.4 + Math.random() * 0.85);
      p.alive = true;
      p.life = life * (0.7 + Math.random() * 0.5);
      p.maxLife = p.life;
      p.x = x + (Math.random() - 0.5) * 0.25;
      p.y = y + Math.random() * 0.15;
      p.z = z + (Math.random() - 0.5) * 0.25;
      p.vx = Math.cos(a) * sp;
      p.vy = upBias * (0.5 + Math.random() * 0.9);
      p.vz = Math.sin(a) * sp;
      p.size = size * (0.7 + Math.random() * 0.6);
      p.color.setHex(hexColor);
    }
  }

  function triggerLandingRing(x, y, z, colorHex = 0x0052ff) {
    landRing.position.set(x, y + 0.05, z);
    landRing.material.color.setHex(colorHex);
    landRing.scale.setScalar(0.5);
    landRing.material.opacity = 0.85;
    landRing.visible = true;
    ringLife = 0.32;
  }

  function resetCoins() {
    for (const c of coins) { c.collected = false; c.mesh.visible = true; }
  }

  function updateVisuals(t, dt) {
    for (const c of coins) {
      if (c.collected) continue;
      c.mesh.rotation.y = t * 2.6 + c.phase;
      c.mesh.position.y = c.y + Math.sin(t * 3.2 + c.phase) * 0.12;
    }
    for (const rm of railMeshes) {
      if (rm.rail.mult > 1) rm.barMat.emissiveIntensity = 0.28 + Math.sin(t * 4.2) * 0.16;
    }
    const bpGlow = 0.45 + Math.sin(t * 5) * 0.2;
    for (const pm of boostPadMeshes) pm.emissiveIntensity = bpGlow;
    if (ringLife > 0) {
      ringLife = Math.max(0, ringLife - dt);
      const pr = 1 - ringLife / 0.32;
      landRing.scale.setScalar(0.5 + pr * 2.1);
      landRing.material.opacity = (1 - pr) * 0.85;
      if (ringLife === 0) landRing.visible = false;
    }
    let dirty = false;
    for (let i = 0; i < MAX_P; i++) {
      const p = particles[i];
      if (!p.alive) continue;
      dirty = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.alive = false;
        dummy.position.set(0, -99, 0); dummy.scale.setScalar(0.001); dummy.updateMatrix();
        pMesh.setMatrixAt(i, dummy.matrix);
        continue;
      }
      p.vy -= 11 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(p.life * 8, p.life * 6, 0);
      dummy.scale.setScalar(Math.max(0.01, p.size * (p.life / p.maxLife)));
      dummy.updateMatrix();
      pMesh.setMatrixAt(i, dummy.matrix);
      pMesh.setColorAt(i, p.color);
    }
    if (dirty) {
      pMesh.instanceMatrix.needsUpdate = true;
      if (pMesh.instanceColor) pMesh.instanceColor.needsUpdate = true;
    }
  }

  return { coins, spawnParticles, triggerLandingRing, resetCoins, updateVisuals };
}

/** Fullscreen isolated HD Skate Park room (same overlay architecture as Cinema Room). */
export function createSkateRoom({ audio, toast, getBlocky, onRunFinished } = {}) {
  const root = document.createElement('div');
  root.className = 'skate-room';
  root.hidden = true;
  root.innerHTML = `
    <canvas class="sr-canvas"></canvas>
    <div class="sk-bar sr-bar">
      <div class="sk-cell"><span>PARK</span><b data-sr="mode">FREE EXPLORE</b></div>
      <div class="sk-cell sk-time-cell" data-sr="timeCell" hidden><span>TIME</span><b data-sr="time">60.0s</b></div>
      <div class="sk-cell"><span>SCORE</span><b data-sr="score">0</b></div>
      <div class="sk-cell sk-combo-cell" data-sr="comboCell" hidden><span>COMBO</span><b data-sr="combo">0 x1</b></div>
      <div class="sk-cell"><span>BEST</span><b data-sr="best">0</b></div>
      <button type="button" class="sk-run-btn" data-sr="runBtn">Start 60s Run</button>
      <button type="button" class="sk-exit-btn" data-sr="exitBtn">Back to City</button>
    </div>
    <div class="sk-controls-hint">WASD Explore · Shift Boost · Space Ollie · J Kickflip · K 360 · Drag Look · Esc Back to City</div>
    <div class="sk-minimap">
      <div class="sk-mm-head"><span>SKATE PARK MAP</span><b data-sr="zone">ENTRANCE</b></div>
      <canvas data-sr="mm" width="168" height="168"></canvas>
    </div>
    <div class="gm-speed sr-speed"><b data-sr="spd">0</b><span>KM/H</span></div>
    <div class="sk-callout" data-sr="callout" hidden></div>
    <div class="sk-touch" data-sr="touch">
      <button type="button" class="sk-tbtn pri" data-skbtn="ollie">OLLIE</button>
      <button type="button" class="sk-tbtn" data-skbtn="flip">FLIP</button>
      <button type="button" class="sk-tbtn gold" data-skbtn="spin">360</button>
    </div>`;
  document.body.appendChild(root);

  const canvas = root.querySelector('.sr-canvas');
  const q = (k) => root.querySelector(`[data-sr="${k}"]`);
  const elMode = q('mode');
  const elTimeCell = q('timeCell');
  const elTime = q('time');
  const elScore = q('score');
  const elComboCell = q('comboCell');
  const elCombo = q('combo');
  const elBest = q('best');
  const elRunBtn = q('runBtn');
  const elExitBtn = q('exitBtn');
  const elZone = q('zone');
  const elSpd = q('spd');
  const elCallout = q('callout');
  const mmCanvas = q('mm');
  const mmCtx = mmCanvas.getContext('2d');

  let open = false;
  let rafId = 0;
  let lastT = 0;
  let elapsed = 0;
  let roomRenderer = null;
  let roomScene = null;
  let roomCam = null;
  let world = null;
  let avatar = null;
  let boardMesh = null;

  const pos = new THREE.Vector3(0, SKATE_PLAZA.deckY, 22);
  const camTarget = new THREE.Vector3();
  const camWant = new THREE.Vector3();
  const lookAt = new THREE.Vector3();
  const keys = new Set();

  let yaw = 0;
  let pitch = 0.42;
  let vy = 0;
  let speedCur = 0;
  let grounded = true;
  let airborne = false;
  let coyoteMs = 0;
  let jumpBufferMs = 0;
  let boostTimer = 0;
  let hitstop = 0;
  let shake = 0;
  let squash = 1;
  let activeRail = null;
  let railDir = 1;
  let grindTick = 0;
  let sparkAcc = 0;
  let trailAcc = 0;
  let trickAnim = { kind: '', t: 0, dur: 0.42 };
  let dragging = false;
  let lastPtr = [0, 0];

  let runActive = false;
  let runTimeLeft = RUN_DURATION;
  let score = 0;
  let bestScore = loadLeaderboard()[0]?.score || 0;
  let comboScore = 0;
  let comboMult = 0;
  let comboTimer = 0;
  let maxCombo = 1;
  let bestTrick = 'Ollie';
  let bestTrickPts = 0;
  let coinsCollected = 0;
  let tricksLanded = 0;
  let calloutTimer = null;

  elBest.textContent = bestScore.toLocaleString('en-US');

  function showCallout(text, accent = '#ffc83d') {
    if (!open) return;
    elCallout.textContent = text;
    elCallout.style.borderColor = accent;
    elCallout.style.color = accent;
    elCallout.hidden = false;
    elCallout.classList.remove('pop');
    void elCallout.offsetWidth;
    elCallout.classList.add('pop');
    clearTimeout(calloutTimer);
    calloutTimer = setTimeout(() => { elCallout.hidden = true; }, 1600);
  }

  function syncHud() {
    elMode.textContent = runActive ? '60S ARCADE' : 'FREE EXPLORE';
    elTimeCell.hidden = !runActive;
    if (runActive) {
      elTime.textContent = `${Math.max(0, runTimeLeft).toFixed(1)}s`;
      elTime.style.color = runTimeLeft <= 10 ? '#ff5c5c' : '#ffc83d';
    }
    elScore.textContent = score.toLocaleString('en-US');
    elComboCell.hidden = comboScore <= 0;
    if (comboScore > 0) elCombo.textContent = `${comboScore.toLocaleString('en-US')} x${Math.max(1, comboMult)}`;
    elBest.textContent = bestScore.toLocaleString('en-US');
    elRunBtn.textContent = runActive ? 'End Run' : 'Start 60s Run';
  }

  function addTrick(name, pts, accent = '#ffc83d') {
    comboScore += pts;
    comboMult = Math.min(10, comboMult + 1);
    comboTimer = COMBO_WINDOW;
    if (comboMult > maxCombo) maxCombo = comboMult;
    if (pts >= bestTrickPts) { bestTrickPts = pts; bestTrick = name; }
    tricksLanded += 1;
    showCallout(`${name} +${pts}  x${comboMult}`, accent);
  }

  function bankCombo() {
    if (comboScore <= 0) return;
    const mult = Math.max(1, comboMult);
    const total = comboScore * mult;
    score += total;
    if (score > bestScore) bestScore = score;
    const big = mult >= 4;
    showCallout(`BANKED +${total.toLocaleString('en-US')} (x${mult})`, big ? '#2ee87a' : '#60a5fa');
    audio?.skateBank?.(big);
    if (big && world) {
      hitstop = Math.max(hitstop, HITSTOP_SEC);
      shake = Math.max(shake, 0.22);
      world.spawnParticles(pos.x, pos.y + 0.6, pos.z, 20, 0xffc83d, 6.0, 5.0, 0.6, 1.3);
    }
    comboScore = 0; comboMult = 0; comboTimer = 0;
    syncHud();
  }

  function startRun() {
    runActive = true;
    runTimeLeft = RUN_DURATION;
    score = 0; comboScore = 0; comboMult = 0; comboTimer = 0;
    maxCombo = 1; bestTrick = 'Ollie'; bestTrickPts = 0;
    coinsCollected = 0; tricksLanded = 0;
    activeRail = null; boostTimer = 0;
    pos.set(0, SKATE_PLAZA.deckY, 22);
    vy = 0; grounded = true; speedCur = 0; yaw = 0;
    world?.resetCoins();
    syncHud();
    showCallout('60S RUN · GO!', '#2ee87a');
    audio?.skateBank?.(true);
  }

  function finishRun() {
    if (!runActive) return;
    bankCombo();
    runActive = false;
    activeRail = null;
    const playerName = getBlocky?.()?.name || 'Default Builder';
    const lb = saveLeaderboardEntry({ name: playerName, score, maxCombo, bestTrick, at: Date.now() });
    bestScore = lb[0]?.score || bestScore;
    const xp = Number(onRunFinished?.({ score, maxCombo, coinsCollected, tricksLanded }) || 0);
    toast?.('SKATE RUN COMPLETE', `${score.toLocaleString('en-US')} PTS · Max x${maxCombo}`, xp > 0 ? `+${xp} Citizen XP earned` : `Best trick: ${bestTrick}`);
    showCallout(`RUN COMPLETE · ${score.toLocaleString('en-US')} PTS`, '#2ee87a');
    syncHud();
  }

  function requestOllie() { jumpBufferMs = BUFFER_MS; }

  function requestAirTrick(kind) {
    if ((!airborne && !activeRail) || trickAnim.t > 0) return;
    if (kind === 'kickflip') {
      trickAnim = { kind: 'kickflip', t: 0.42, dur: 0.42 };
      addTrick('KICKFLIP', 250, '#38bdf8');
      audio?.skateTrick?.('flip');
    } else if (kind === 'spin360') {
      trickAnim = { kind: 'spin360', t: 0.48, dur: 0.48 };
      addTrick('360 SHUVIT', 350, '#ffc83d');
      audio?.skateTrick?.('spin');
    }
  }

  function drawMinimap() {
    const W = mmCanvas.width;
    const H = SKATE_PLAZA.half;
    const S = W / (H * 2);
    const toM = (wx, wz) => [(wx + H) * S, (wz + H) * S];
    mmCtx.fillStyle = '#e5ebf4';
    mmCtx.fillRect(0, 0, W, W);
    mmCtx.strokeStyle = '#0052ff';
    mmCtx.lineWidth = 3;
    mmCtx.strokeRect(2, 2, W - 4, W - 4);
    mmCtx.fillStyle = 'rgba(0, 82, 255, 0.24)';
    const [hx, hy] = toM(-18, -35);
    mmCtx.fillRect(hx, hy, 36 * S, 10 * S);
    mmCtx.fillStyle = 'rgba(15, 23, 42, 0.22)';
    const [fx, fy] = toM(-7.2, -7.2);
    mmCtx.fillRect(fx, fy, 14.4 * S, 14.4 * S);
    mmCtx.fillStyle = 'rgba(46, 232, 122, 0.25)';
    const [tx, ty] = toM(-27.5, -18);
    mmCtx.fillRect(tx, ty, 9 * S, 36 * S);
    mmCtx.lineWidth = 2.5;
    for (const r of RAILS) {
      const [x1, y1] = toM(r.ax, r.az);
      const [x2, y2] = toM(r.bx, r.bz);
      mmCtx.strokeStyle = `#${r.color.toString(16).padStart(6, '0')}`;
      mmCtx.beginPath(); mmCtx.moveTo(x1, y1); mmCtx.lineTo(x2, y2); mmCtx.stroke();
    }
    if (world) {
      mmCtx.fillStyle = '#d97706';
      for (const c of world.coins) {
        if (c.collected) continue;
        const [cxM, cyM] = toM(c.x, c.z);
        mmCtx.fillRect(cxM - 1.5, cyM - 1.5, 3, 3);
      }
    }
    mmCtx.fillStyle = '#0f172a';
    mmCtx.font = '800 8px Inter, sans-serif';
    mmCtx.textAlign = 'center';
    mmCtx.fillText('HALFPIPE', W / 2, 16);
    mmCtx.fillText('FUNBOX', W / 2, W / 2 + 3);
    mmCtx.fillText('BOOST', 26, W / 2);
    mmCtx.fillText('RAILS', W - 26, W / 2);
    const [mx, my] = toM(pos.x, pos.z);
    const ang = avatar ? avatar.group.rotation.y : Math.PI;
    mmCtx.save();
    mmCtx.translate(mx, my);
    mmCtx.rotate(Math.PI - ang);
    mmCtx.fillStyle = '#0052ff';
    mmCtx.strokeStyle = '#ffffff';
    mmCtx.lineWidth = 1.5;
    mmCtx.beginPath();
    mmCtx.moveTo(0, -6); mmCtx.lineTo(4.5, 5); mmCtx.lineTo(0, 2.5); mmCtx.lineTo(-4.5, 5); mmCtx.closePath();
    mmCtx.fill(); mmCtx.stroke();
    mmCtx.restore();
    elZone.textContent = pos.z <= -24 ? 'HALFPIPE BOWL' : (Math.abs(pos.x) <= 8 && Math.abs(pos.z) <= 8) ? 'MEGA FUNBOX' : pos.x <= -17 ? 'TURBO TRACK' : pos.x >= 13 ? 'RAIL STREET' : pos.z >= 20 ? 'ENTRANCE' : 'OPEN DECK';
  }

  function resizeRoom() {
    if (!roomRenderer || !roomCam) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    roomCam.aspect = w / Math.max(1, h);
    roomCam.updateProjectionMatrix();
    roomRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    roomRenderer.setSize(w, h, false);
  }

  function ensureScene() {
    if (roomRenderer) return;
    roomRenderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    roomRenderer.shadowMap.enabled = true;
    roomRenderer.shadowMap.type = THREE.PCFSoftShadowMap;
    roomRenderer.outputColorSpace = THREE.SRGBColorSpace;
    roomScene = new THREE.Scene();
    roomCam = new THREE.PerspectiveCamera(60, window.innerWidth / Math.max(1, window.innerHeight), 0.1, 320);
    world = buildSkateRoomWorld(roomScene);
    boardMesh = makeSkateboardMesh();
    roomScene.add(boardMesh);
    resizeRoom();
  }

  function mountAvatar() {
    if (!roomScene) return;
    if (avatar?.group?.parent) avatar.group.parent.remove(avatar.group);
    const b = getBlocky?.() || {
      id: 'default-builder', n: 0, kind: 'default', name: 'Default Builder',
      role: { id: 'default', label: 'BaseCity Builder', hat: 0x0052ff },
      skin: 0xf2cfa0, shirt: 0x2563eb,
      custom: { skin: 0xf2cfa0, shirt: 0x2563eb, pants: 0x334155, hairColor: 0x2b1d14, hatStyle: 'cap', hatColor: 0x0052ff },
    };
    avatar = buildBlocky(b);
    avatar.group.position.set(pos.x, pos.y + 0.17, pos.z);
    avatar.group.rotation.y = Math.PI;
    roomScene.add(avatar.group);
  }

  function tick(nowMs) {
    if (!open) return;
    rafId = requestAnimationFrame(tick);
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - lastT) / 1000));
    lastT = nowMs;
    elapsed += dt;

    if (hitstop > 0) {
      hitstop = Math.max(0, hitstop - dt);
      roomRenderer.render(roomScene, roomCam);
      return;
    }

    const f = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const r = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight');

    if (boostTimer > 0) boostTimer = Math.max(0, boostTimer - dt);
    const boostMult = boostTimer > 0 ? 1.55 : 1;
    const maxSpeed = (sprint ? 12.2 : 9.0) * boostMult;

    let mx = 0, mz = 0, moving = false;
    if (f !== 0 || r !== 0) {
      mx = -Math.sin(yaw) * f + Math.cos(yaw) * r;
      mz = -Math.cos(yaw) * f - Math.sin(yaw) * r;
      moving = true;
    }
    speedCur += ((moving ? maxSpeed : 0) - speedCur) * Math.min(1, dt * (moving ? 6.0 : 2.6));
    elSpd.textContent = String(Math.round(speedCur * 4.5));

    let skateLean = 0;
    if (moving && speedCur > 0.05 && !activeRail) {
      const len = Math.hypot(mx, mz) || 1;
      mx /= len; mz /= len;
      const lim = SKATE_PLAZA.half - 0.85;
      pos.x = THREE.MathUtils.clamp(pos.x + mx * speedCur * dt, -lim, lim);
      pos.z = THREE.MathUtils.clamp(pos.z + mz * speedCur * dt, -lim, lim);
      const targetRot = Math.atan2(mx, mz);
      let diff = targetRot - avatar.group.rotation.y;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      avatar.group.rotation.y += diff * Math.min(1, dt * 10);
      skateLean = THREE.MathUtils.clamp(-diff * 0.16, -0.18, 0.18);
    }

    const surf = getPlazaSurface(pos.x, pos.z, true);
    const floorY = surf.y;

    if (runActive) {
      runTimeLeft -= dt;
      if (runTimeLeft <= 0) { runTimeLeft = 0; finishRun(); }
    }
    if (comboTimer > 0 && grounded && !activeRail) {
      comboTimer -= dt;
      if (comboTimer <= 0) bankCombo();
    }

    coyoteMs = (grounded || activeRail) ? COYOTE_MS : Math.max(0, coyoteMs - dt * 1000);
    if (jumpBufferMs > 0) jumpBufferMs = Math.max(0, jumpBufferMs - dt * 1000);

    if (jumpBufferMs > 0 && coyoteMs > 0) {
      jumpBufferMs = 0; coyoteMs = 0;
      const rampBoost = surf.onRamp ? Math.min(3.8, speedCur * 0.32) : 0;
      vy = 7.6 + rampBoost + (activeRail ? 1.2 : 0);
      grounded = false; airborne = true; squash = 1.24;
      if (activeRail) { activeRail = null; addTrick('RAIL POP', 150, '#2ee87a'); }
      else if (surf.onRamp) addTrick('BIG AIR', 200, '#ffc83d');
      else addTrick('OLLIE', 100, '#60a5fa');
      world.spawnParticles(pos.x, pos.y + 0.1, pos.z, 8, 0x0052ff, 2.4, 1.8, 0.3, 0.85);
      audio?.skateOllie?.();
    }

    if (activeRail) {
      const rl = activeRail;
      const dx = rl.bx - rl.ax;
      const dz = rl.bz - rl.az;
      const len = Math.hypot(dx, dz) || 1;
      const ux = dx / len;
      const uz = dz / len;
      const gs = Math.max(8.0, speedCur);
      pos.x += ux * railDir * gs * dt;
      pos.z += uz * railDir * gs * dt;
      pos.y = rl.y;
      vy = 0; grounded = false; airborne = false;
      const proj = (pos.x - rl.ax) * ux + (pos.z - rl.az) * uz;
      if (proj < -0.25 || proj > len + 0.25) {
        activeRail = null; vy = 2.8; airborne = true;
      } else {
        avatar.group.rotation.y = Math.atan2(ux * railDir, uz * railDir);
        grindTick += dt;
        if (grindTick >= 0.12) { grindTick = 0; comboScore += 20 * rl.mult; comboTimer = COMBO_WINDOW; }
        sparkAcc += dt;
        if (sparkAcc >= 0.03) {
          sparkAcc = 0;
          world.spawnParticles(pos.x, rl.y + 0.04, pos.z, 3, rl.color, 3.4, 2.4, 0.28, 0.75);
          world.spawnParticles(pos.x, rl.y + 0.04, pos.z, 2, 0xffc83d, 2.8, 2.2, 0.24, 0.65);
        }
        audio?.skateGrind?.(true);
      }
    } else {
      audio?.skateGrind?.(false);
      if (!grounded || pos.y > floorY + 0.04) {
        airborne = true;
        vy -= 18.5 * dt;
        pos.y += vy * dt;
        if (vy <= 1.2) {
          for (const rl of RAILS) {
            const dx = rl.bx - rl.ax;
            const dz = rl.bz - rl.az;
            const len = Math.hypot(dx, dz) || 1;
            const ux = dx / len;
            const uz = dz / len;
            const proj = (pos.x - rl.ax) * ux + (pos.z - rl.az) * uz;
            if (proj >= -0.2 && proj <= len + 0.2) {
              const cxR = rl.ax + ux * Math.max(0, Math.min(len, proj));
              const czR = rl.az + uz * Math.max(0, Math.min(len, proj));
              if (Math.hypot(pos.x - cxR, pos.z - czR) < 0.9 && Math.abs(pos.y - rl.y) < 0.7) {
                activeRail = rl;
                pos.set(cxR, rl.y, czR);
                vy = 0;
                const fwdX = Math.sin(avatar.group.rotation.y);
                const fwdZ = Math.cos(avatar.group.rotation.y);
                railDir = (fwdX * ux + fwdZ * uz) >= 0 ? 1 : -1;
                hitstop = HITSTOP_SEC;
                shake = Math.max(shake, 0.14);
                addTrick(rl.mult > 1 ? `${rl.name} 2X` : `${rl.name} GRIND`, 180 * rl.mult, rl.mult > 1 ? '#ffc83d' : '#2ee87a');
                world.spawnParticles(pos.x, rl.y + 0.05, pos.z, 12, rl.color, 4.2, 2.8, 0.35, 0.9);
                break;
              }
            }
          }
        }
        if (!activeRail && pos.y <= floorY) {
          pos.y = floorY;
          const impact = Math.abs(vy);
          vy = 0; grounded = true; airborne = false; squash = 0.78;
          if (impact > 4.5) {
            shake = Math.max(shake, Math.min(0.18, impact * 0.016));
            world.triggerLandingRing(pos.x, floorY, pos.z, comboMult >= 3 ? 0xffc83d : 0x0052ff);
            world.spawnParticles(pos.x, floorY + 0.08, pos.z, 8, 0x38bdf8, 2.8, 1.4, 0.3, 0.75);
            audio?.step?.('pavement', true);
          }
        }
      } else {
        pos.y = floorY; grounded = true; airborne = false;
      }
    }

    if (grounded && !activeRail) {
      for (const bp of BOOST_PADS) {
        if (Math.abs(pos.x - bp.x) <= bp.hw && Math.abs(pos.z - bp.z) <= bp.hd && boostTimer < 0.8) {
          boostTimer = 1.6;
          showCallout('TURBO BOOST!', '#2ee87a');
          audio?.skateTrick?.('spin');
          world.spawnParticles(pos.x, pos.y + 0.2, pos.z, 14, 0x2ee87a, 4.5, 2.2, 0.38, 1.0);
          break;
        }
      }
    }

    let remaining = 0;
    for (const c of world.coins) {
      if (c.collected) continue;
      remaining++;
      if (Math.hypot(pos.x - c.x, pos.y + 0.75 - c.y, pos.z - c.z) < 1.4) {
        c.collected = true;
        c.mesh.visible = false;
        remaining--;
        coinsCollected += 1;
        score += 50;
        if (score > bestScore) bestScore = score;
        comboTimer = Math.max(comboTimer, COMBO_WINDOW * 0.7);
        world.spawnParticles(c.x, c.y, c.z, 10, 0xffc83d, 3.6, 2.8, 0.38, 0.95);
        audio?.skateCoin?.();
      }
    }
    if (!runActive && remaining === 0) {
      world.resetCoins();
      showCallout('ALL 32 COINS CLEARED! RESPAWNED', '#ffc83d');
    }

    if (grounded && (speedCur > 5.5 || boostTimer > 0) && !activeRail) {
      trailAcc += dt;
      if (trailAcc >= 0.04) {
        trailAcc = 0;
        world.spawnParticles(pos.x, pos.y + 0.08, pos.z, 1, boostTimer > 0 ? 0x2ee87a : sprint ? 0xffc83d : 0x0052ff, 0.4, 0.25, 0.25, 0.7);
      }
    }

    if (boardMesh?.userData?.wheels) {
      const spinAmt = speedCur * dt * 5.2;
      for (const w of boardMesh.userData.wheels) w.rotation.x += spinAmt;
    }

    let trickRoll = 0, trickYaw = 0;
    if (trickAnim.t > 0) {
      trickAnim.t = Math.max(0, trickAnim.t - dt);
      const p = 1 - trickAnim.t / trickAnim.dur;
      if (trickAnim.kind === 'kickflip') trickRoll = p * Math.PI * 2;
      else if (trickAnim.kind === 'spin360') trickYaw = p * Math.PI * 2;
    }

    squash += (1 - squash) * Math.min(1, dt * 12);
    shake = Math.max(0, shake - dt * 1.4);

    const invSq = 1 / Math.sqrt(Math.max(0.5, squash));
    avatar.group.scale.set(invSq, squash, invSq);
    avatar.group.position.set(pos.x, pos.y + 0.17, pos.z);
    avatar.legs[0].rotation.x = 0.18;
    avatar.legs[1].rotation.x = -0.18;
    avatar.arms[0].rotation.x = -0.35;
    avatar.arms[1].rotation.x = 0.35;
    avatar.arms[0].rotation.z = 0.45;
    avatar.arms[1].rotation.z = -0.45;

    boardMesh.position.set(pos.x, pos.y, pos.z);
    const boardYaw = avatar.group.rotation.y + trickYaw;
    boardMesh.rotation.set(
      surf.onRamp ? -surf.slopeZ * Math.cos(boardYaw) - surf.slopeX * Math.sin(boardYaw) : 0,
      boardYaw,
      skateLean + trickRoll,
    );

    world.updateVisuals(elapsed, dt);

    const fovBoost = THREE.MathUtils.clamp((speedCur - 5) * 1.1 + (airborne ? 3.0 : 0) + (boostTimer > 0 ? 4.5 : 0), 0, 11);
    const wantFov = 61 + fovBoost;
    if (Math.abs(roomCam.fov - wantFov) > 0.05) {
      roomCam.fov += (wantFov - roomCam.fov) * (1 - Math.exp(-dt * 5));
      roomCam.updateProjectionMatrix();
    }
    const sx = shake > 0.005 ? (Math.random() - 0.5) * shake : 0;
    const sy = shake > 0.005 ? (Math.random() - 0.5) * shake : 0;
    const dist = 8.4;
    camTarget.set(pos.x + sx, pos.y + 1.55 + sy, pos.z);
    camWant.set(
      camTarget.x + Math.sin(yaw) * Math.cos(pitch) * dist,
      camTarget.y + Math.sin(pitch) * dist + 0.6,
      camTarget.z + Math.cos(yaw) * Math.cos(pitch) * dist,
    );
    roomCam.position.lerp(camWant, 1 - Math.exp(-dt * 10));
    lookAt.set(pos.x, pos.y + 1.3, pos.z);
    roomCam.lookAt(lookAt);

    syncHud();
    drawMinimap();
    roomRenderer.render(roomScene, roomCam);
  }

  function show() {
    if (open) return;
    ensureScene();
    mountAvatar();
    open = true;
    root.hidden = false;
    pos.set(0, SKATE_PLAZA.deckY, 22);
    vy = 0; grounded = true; airborne = false; speedCur = 0;
    yaw = 0; pitch = 0.42; activeRail = null; boostTimer = 0;
    runActive = false; comboScore = 0; comboMult = 0; comboTimer = 0;
    keys.clear();
    if (world.coins.every((c) => c.collected)) world.resetCoins();
    resizeRoom();
    roomCam.position.set(0, 5.2, 30.2);
    roomCam.lookAt(0, 1.5, 22);
    syncHud();
    showCallout('BASECITY SKATE PARK · FREE EXPLORE', '#0052ff');
    lastT = performance.now();
    rafId = requestAnimationFrame(tick);
  }

  function close() {
    if (!open) return;
    open = false;
    runActive = false;
    activeRail = null;
    dragging = false;
    keys.clear();
    cancelAnimationFrame(rafId);
    audio?.skateGrind?.(false);
    root.hidden = true;
  }

  elRunBtn.onclick = () => (runActive ? finishRun() : startRun());
  elExitBtn.onclick = () => close();
  q('touch').addEventListener('pointerdown', (e) => {
    const b = e.target.closest('[data-skbtn]')?.dataset.skbtn;
    if (!b) return;
    e.preventDefault();
    if (b === 'ollie') requestOllie();
    else if (b === 'flip') requestAirTrick('kickflip');
    else if (b === 'spin') requestAirTrick('spin360');
  });

  canvas.addEventListener('pointerdown', (e) => {
    if (!open) return;
    dragging = true;
    lastPtr = [e.clientX, e.clientY];
  });
  window.addEventListener('pointermove', (e) => {
    if (!open || !dragging) return;
    const dx = e.clientX - lastPtr[0];
    const dy = e.clientY - lastPtr[1];
    lastPtr = [e.clientX, e.clientY];
    yaw -= dx * 0.006;
    pitch = THREE.MathUtils.clamp(pitch + dy * 0.005, 0.14, 1.08);
  });
  window.addEventListener('pointerup', () => { dragging = false; });
  window.addEventListener('resize', () => { if (open) resizeRoom(); });

  window.addEventListener('keydown', (e) => {
    if (!open) return;
    if (e.code === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (e.target.closest?.('input, textarea, select')) return;
    keys.add(e.code);
    if (e.code === 'Space') { e.preventDefault(); requestOllie(); }
    if (e.code === 'KeyJ') requestAirTrick('kickflip');
    if (e.code === 'KeyK') requestAirTrick('spin360');
  }, true);
  window.addEventListener('keyup', (e) => { if (open) keys.delete(e.code); }, true);

  return {
    show,
    close,
    get open() { return open; },
  };
}
