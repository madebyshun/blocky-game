// The Rift: where you fight. A cracked slab of the city torn loose and hanging in a violet void: a tiled floor
// with glowing fault lines, rune obelisks at the rim, pieces of BaseCity drifting past, and the tear itself
// splitting the sky behind The Rugger. Looks only: the fight still happens on a flat disc of radius R.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const CALM = { vein: new THREE.Color(0x9b6bff), tear: new THREE.Color(0xd23cff), key: new THREE.Color(0xf0d4ff) };
const BOSS = { vein: new THREE.Color(0xffa03a), tear: new THREE.Color(0xff4a2a), key: new THREE.Color(0xffd2b0) };

function rng(seed) { // the same Rift for everyone, every time
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// a box with baked colour: lit from above, dark underneath, so stacked blocks read as blocks
function cube(w, h, d, x, y, z, color, flat = false) {
  const g = new THREE.BoxGeometry(w, h, d);
  const c = new THREE.Color(color), n = g.attributes.normal, col = new Float32Array(n.count * 3);
  for (let i = 0; i < n.count; i++) {
    const ny = n.getY(i), k = flat ? 1 : ny > 0.5 ? 1.18 : ny < -0.5 ? 0.45 : n.getX(i) !== 0 ? 0.8 : 0.66;
    col[i * 3] = c.r * k; col[i * 3 + 1] = c.g * k; col[i * 3 + 2] = c.b * k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.translate(x, y, z);
  return g;
}

function floorTextures(R, rand) {
  const S = 1024, half = R + 0.6, px = S / (half * 2);
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = S; return c; };
  const at = (v) => (v + half) * px;

  // the slab: stone tiles, one block each, no two quite the same
  const base = mk(), b = base.getContext('2d');
  b.fillStyle = '#0d0920'; b.fillRect(0, 0, S, S);
  for (let x = -Math.ceil(half); x < half; x++) {
    for (let z = -Math.ceil(half); z < half; z++) {
      const r = Math.hypot(x + 0.5, z + 0.5), k = rand();
      const light = 10.5 + k * 6.5 + (1 - Math.min(1, r / R)) * 4 - (k > 0.9 ? 3 : 0);
      b.fillStyle = `hsl(${248 + k * 14}, ${22 + k * 12}%, ${light}%)`;
      b.fillRect(at(x) + 1, at(z) + 1, px - 2, px - 2);
      b.fillStyle = 'rgba(255,255,255,0.035)'; b.fillRect(at(x) + 1, at(z) + 1, px - 2, 2); b.fillRect(at(x) + 1, at(z) + 1, 2, px - 2);
      b.fillStyle = 'rgba(0,0,0,0.2)'; b.fillRect(at(x) + 1, at(z) + px - 3, px - 2, 2); b.fillRect(at(x) + px - 3, at(z) + 1, 2, px - 2);
    }
  }

  // what glows: fault lines that run along the tile joints, range rings, the edge, a sigil in the middle
  const glow = mk(), g = glow.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, S, S);
  g.lineCap = 'square'; g.lineJoin = 'miter';
  const line = (pts, w, a, blur) => {
    g.strokeStyle = `rgba(255,236,255,${a})`; g.lineWidth = w; g.shadowColor = 'rgba(255,220,255,0.9)'; g.shadowBlur = blur;
    g.beginPath(); pts.forEach(([x, z], i) => (i ? g.lineTo(at(x), at(z)) : g.moveTo(at(x), at(z)))); g.stroke();
  };
  const crack = (x, z, dir, len, w) => {
    const pts = [[x, z]];
    for (let i = 0; i < len && Math.hypot(x, z) < R - 0.4; i++) {
      const out = Math.atan2(z, x) + (rand() - 0.5) * 1.9; // mostly outward, one tile at a time
      if (Math.abs(Math.cos(out)) > Math.abs(Math.sin(out))) x += Math.sign(Math.cos(out)); else z += Math.sign(Math.sin(out));
      pts.push([x, z]);
      if (w > 2 && rand() < 0.16) crack(x, z, dir, Math.floor(len * 0.45), 1.6);
    }
    line(pts, w, w > 2 ? 0.95 : 0.6, w > 2 ? 9 : 5);
  };
  for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2 + rand() * 0.5; crack(Math.round(Math.cos(a) * 3), Math.round(Math.sin(a) * 3), a, 22, 3); }
  g.shadowBlur = 6;
  for (const r of [4, 8, 12]) { // how far is that Glitch: read it off the floor
    g.strokeStyle = 'rgba(255,236,255,0.42)'; g.lineWidth = 2; g.setLineDash([px * 0.5, px * 0.32]);
    g.beginPath(); g.arc(S / 2, S / 2, r * px, 0, Math.PI * 2); g.stroke();
  }
  g.setLineDash([]);
  g.strokeStyle = 'rgba(255,236,255,1)'; g.lineWidth = 7; g.shadowBlur = 16;
  g.beginPath(); g.arc(S / 2, S / 2, (R - 0.05) * px, 0, Math.PI * 2); g.stroke();
  g.lineWidth = 2; g.shadowBlur = 8;
  g.beginPath(); g.arc(S / 2, S / 2, (R - 0.7) * px, 0, Math.PI * 2); g.stroke();
  g.save(); g.translate(S / 2, S / 2); g.lineWidth = 2.5; g.shadowBlur = 10; g.strokeStyle = 'rgba(255,236,255,0.9)';
  for (const [r, rot] of [[2.4, Math.PI / 4], [2.4, 0], [1.3, Math.PI / 4]]) { g.save(); g.rotate(rot); g.strokeRect(-r * px, -r * px, r * 2 * px, r * 2 * px); g.restore(); }
  g.fillStyle = 'rgba(255,236,255,0.85)';
  for (let i = 0; i < 8; i++) { g.save(); g.rotate((i / 8) * Math.PI * 2); g.fillRect(3.1 * px, -0.12 * px, 0.5 * px, 0.24 * px); g.restore(); }
  g.restore();

  const tex = (c) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  return { map: tex(base), glow: tex(glow) };
}

const SKY_VERT = /* glsl */`
  varying vec3 vDir;
  void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const SKY_FRAG = /* glsl */`
  precision highp float;
  varying vec3 vDir;
  uniform float uT; uniform vec3 uTear; uniform float uPower;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
  float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 4; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; } return s; }
  void main() {
    vec3 d = normalize(vDir);
    float el = asin(clamp(d.y, -1.0, 1.0));
    float az = atan(d.x, -d.z); // 0 looks straight at the tear
    vec2 p = floor(d.xz / (1.25 + d.y) * 46.0) / 46.0; // the sky is made of blocks too

    vec3 col = mix(vec3(0.012, 0.0, 0.035), vec3(0.05, 0.015, 0.12), smoothstep(-1.2, 0.9, el));
    col += vec3(0.2, 0.04, 0.32) * exp(-(el / 0.2) * (el / 0.2)) * 0.3; // no pow(): a negative base is NaN on some GPUs, and one NaN blacks out the bloom // a band of light where the void meets the sky
    float n = fbm(p * 2.6 + vec2(uT * 0.012, 0.0)), n2 = fbm(p * 4.6 - vec2(uT * 0.02, 3.0));
    col += vec3(0.3, 0.05, 0.46) * smoothstep(0.5, 0.9, n) * 0.34;
    col += vec3(0.03, 0.2, 0.36) * smoothstep(0.58, 0.92, n2) * 0.26;

    vec2 sc = floor(d.xz / (1.25 + d.y) * 150.0);
    float s = hash(sc);
    col += vec3(0.9, 0.85, 1.0) * step(0.9962, s) * (0.55 + 0.45 * sin(uT * 2.0 + s * 40.0)) * step(-0.15, el);

    // the tear: a stepped bolt of white, a hot halo around it
    float yq = floor(el * 44.0) / 44.0;
    float jag = (noise(vec2(yq * 7.0, 1.3)) - 0.5) * 0.5 + (noise(vec2(yq * 23.0, 7.1)) - 0.5) * 0.15;
    float span = smoothstep(-0.4, -0.05, el) * (1.0 - smoothstep(0.7, 1.1, el));
    float dx = abs(az - jag);
    float width = 0.017 * span * (0.75 + 0.25 * sin(uT * 1.7 + yq * 9.0));
    col += uTear * (exp(-dx / 0.07) * 0.9 + exp(-dx / 0.42) * 0.16) * span * uPower;
    col = mix(col, vec3(1.9, 1.75, 1.9), step(dx, width) * step(0.001, width));

    if (d.y < 0.0) { // far below: the maelstrom the slab hangs over
      float rr = length(d.xz) / max(0.05, -d.y);
      float arms = sin(atan(d.z, d.x + 1e-5) * 3.0 + log(rr + 0.2) * 5.0 - uT * 0.45);
      col += uTear * smoothstep(0.25, 1.0, arms) * exp(-rr * 0.55) * 0.4 * uPower;
      col += uTear * exp(-rr * 2.4) * 0.55;
    }
    gl_FragColor = vec4(clamp(col, 0.0, 4.0), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const VEIL_VERT = /* glsl */`
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const VEIL_FRAG = /* glsl */`
  precision highp float;
  varying vec2 vUv;
  uniform float uT; uniform vec3 uColor;
  float hash(float n) { return fract(sin(n * 91.3458) * 47453.5453); }
  void main() {
    float colm = floor(vUv.x * 140.0);
    float rise = fract(vUv.y * 2.0 - uT * (0.12 + hash(colm) * 0.2) + hash(colm + 7.0)); // pixels climbing the wall
    float bits = step(0.86, rise) * step(0.55, hash(colm * 1.7));
    float fade = pow(clamp(1.0 - vUv.y, 0.0, 1.0), 2.2);
    gl_FragColor = vec4(uColor * (fade * 0.16 + bits * fade * 0.7), 1.0);
  }`;

const MOTE_VERT = /* glsl */`
  attribute vec4 seed; // speed, sway, size, tint
  uniform float uT; uniform float uScale;
  varying float vTint; varying float vFade;
  void main() {
    vec3 p = position;
    float h = 26.0;
    p.y = mod(p.y + uT * (0.5 + seed.x * 1.6), h) - 5.0;
    p.x += sin(uT * 0.5 + seed.y * 30.0) * 0.8;
    p.z += cos(uT * 0.4 + seed.y * 17.0) * 0.8;
    vTint = seed.w;
    vFade = smoothstep(-5.0, -1.0, p.y) * (1.0 - smoothstep(14.0, 21.0, p.y));
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = max(1.5, (0.03 + seed.z * 0.05) * uScale / -mv.z);
    gl_Position = projectionMatrix * mv;
  }`;
const MOTE_FRAG = /* glsl */`
  precision highp float;
  uniform vec3 uA; uniform vec3 uB;
  varying float vTint; varying float vFade;
  void main() { gl_FragColor = vec4(mix(uA, uB, vTint) * vFade * 1.3, 1.0); }`; // square: a block of light

export function createRiftArena({ R, lite = false }) {
  const rand = rng(0xba5ec17);
  const pick = (list) => list[Math.floor(rand() * list.length)];
  const span = (a, b) => a + rand() * (b - a);
  const group = new THREE.Group();
  const uT = { value: 0 };
  const stone = new THREE.MeshLambertMaterial({ vertexColors: true });

  // ---------- the slab ----------
  const tex = floorTextures(R, rand);
  const floorMat = new THREE.MeshLambertMaterial({ map: tex.map, emissive: CALM.vein.clone(), emissiveMap: tex.glow, emissiveIntensity: 1 });
  const floor = new THREE.Mesh(new THREE.CircleGeometry(R + 0.6, 72), floorMat);
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true;
  const body = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.6, R - 0.6, 1.4, 72, 1, true), new THREE.MeshLambertMaterial({ color: 0x1a1236 }));
  body.position.y = -0.71;
  const root = new THREE.Mesh(new THREE.ConeGeometry(R - 0.6, 20, 12), new THREE.MeshLambertMaterial({ color: 0x0c0818, flatShading: true }));
  root.rotation.x = Math.PI; root.position.y = -11.4;
  group.add(floor, body, root);

  // the broken edge: blocks that have started to come away
  {
    const parts = [];
    const steps = lite ? 60 : 104;
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2 + span(-0.02, 0.02);
      for (let layer = 0; layer < 2; layer++) {
        if (rand() < (layer ? 0.5 : 0.14)) continue;
        const s = span(0.8, 1.7), r = R + 0.75 + layer * span(0.9, 1.6) + s * 0.3;
        const y = layer ? span(-2.6, 0.5) : span(-0.75, -0.2);
        const gm = cube(s, span(0.7, 1.9), s, 0, 0, 0, pick([0x2a2152, 0x352a66, 0x231a47, 0x3d2f72]));
        gm.rotateY(a + span(-0.4, 0.4)); if (layer) gm.rotateZ(span(-0.3, 0.3));
        gm.translate(Math.cos(a) * r, y, Math.sin(a) * r);
        parts.push(gm);
      }
    }
    const rim = new THREE.Mesh(mergeGeometries(parts), stone);
    rim.receiveShadow = true;
    group.add(rim);
  }

  // where the slab ends: a low wall of light, so you feel the edge before you reach it
  const veilMat = new THREE.ShaderMaterial({ uniforms: { uT, uColor: { value: CALM.vein.clone() } }, vertexShader: VEIL_VERT, fragmentShader: VEIL_FRAG, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const veil = new THREE.Mesh(new THREE.CylinderGeometry(R + 0.3, R + 0.3, 3, 72, 1, true), veilMat);
  veil.position.y = 1.5;
  group.add(veil);

  // ---------- rune obelisks at the rim (they step aside when one stands between you and the camera) ----------
  const pillars = [], crystals = [];
  const runeMat = new THREE.MeshBasicMaterial({ color: CALM.vein.clone() });
  const crystalMat = new THREE.MeshBasicMaterial({ color: 0xffe9ff });
  const beamMat = new THREE.MeshBasicMaterial({ color: CALM.tear.clone(), transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6, h = 5.5 + (i % 2) * 2.2;
    const ob = new THREE.Group();
    ob.position.set(Math.cos(a) * (R + 0.2), 0, Math.sin(a) * (R + 0.2));
    ob.rotation.y = -a + Math.PI / 2;
    const rock = [cube(2.2, 0.5, 2.2, 0, 0.25, 0, 0x2b2157), cube(1.7, 0.45, 1.7, 0, 0.72, 0, 0x372b6d), cube(1.15, h, 1.15, 0, 0.95 + h / 2, 0, 0x43357f),
      cube(1.4, 0.35, 1.4, 0, 0.95 + h * 0.62, 0, 0x2f2562), cube(1.35, 0.4, 1.35, 0, 1.15 + h, 0, 0x372b6d)];
    const chip = cube(0.9, 0.7, 0.9, 0.18, 1.95 + h, -0.12, 0x43357f); chip.rotateZ(0.12); rock.push(chip); // the cap has cracked off and hangs there
    const shaft = new THREE.Mesh(mergeGeometries(rock), stone);
    shaft.castShadow = !lite;
    const runes = [];
    for (let k = 0; k < 4; k++) {
      const y = 1.5 + (k / 4) * (h - 1.2);
      runes.push(cube(0.5, 0.14, 1.19, 0, y, 0, 0xffffff, true), cube(1.19, 0.14, 0.3, 0, y + 0.34, 0, 0xffffff, true), cube(0.16, 0.5, 1.19, k % 2 ? 0.2 : -0.2, y + 0.75, 0, 0xffffff, true));
    }
    const runeMesh = new THREE.Mesh(mergeGeometries(runes), runeMat);
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.62, 0), crystalMat);
    crystal.position.y = h + 3.6; crystal.scale.y = 1.5;
    crystal.userData = { y: crystal.position.y, ph: i * 1.1 };
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.34, 46, 6, 1, true), beamMat);
    beam.position.y = h + 4 + 23;
    ob.add(shaft, runeMesh, crystal, beam);
    crystals.push(crystal);
    pillars.push(ob);
    group.add(ob);
  }

  // ---------- pieces of the city, adrift ----------
  const ruins = [];
  const litMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const WALLS = [0x3a3f63, 0x4b3f73, 0x2c4868, 0x5a4a82, 0x33355a], LIGHTS = [0xffd27a, 0x7dd3fc, 0xf0abfc, 0xffffff];
  function ruin(kind) {
    const dark = [], lit = [];
    const underside = (w, d) => { let y = -0.3; for (let k = 0; k < 4; k++) { const s = 1 - k * 0.22, hh = span(0.9, 1.8); dark.push(cube(w * s, hh, d * s, span(-0.4, 0.4), y - hh / 2, span(-0.4, 0.4), pick([0x241a3d, 0x2e2250, 0x1c1431]))); y -= hh; } };
    if (kind === 'tower') {
      const w = span(3, 4.6), d = span(3, 4.6), h = span(5, 12), wall = pick(WALLS);
      dark.push(cube(w + 2.4, 0.6, d + 2.4, 0, 0, 0, 0x1d2036));
      underside(w + 1.6, d + 1.6);
      dark.push(cube(w, h, d, 0, 0.3 + h / 2, 0, wall), cube(w * 0.7, 1.1, d * 0.6, -w * 0.15, 0.3 + h + 0.55, d * 0.1, wall), cube(w * 0.35, 1, d * 0.35, -w * 0.3, 0.3 + h + 1.6, d * 0.2, wall));
      const tint = pick(LIGHTS);
      for (let y = 1.2; y < h - 0.4; y += 1.3) {
        for (let x = -w / 2 + 0.7; x <= w / 2 - 0.6; x += 1) { for (const s of [1, -1]) if (rand() < 0.42) lit.push(cube(0.5, 0.7, 0.08, x, 0.3 + y, s * (d / 2 + 0.02), tint, true)); }
        for (let z = -d / 2 + 0.7; z <= d / 2 - 0.6; z += 1) { for (const s of [1, -1]) if (rand() < 0.42) lit.push(cube(0.08, 0.7, 0.5, s * (w / 2 + 0.02), 0.3 + y, z, tint, true)); }
      }
    } else if (kind === 'road') {
      const len = span(8, 13);
      dark.push(cube(len, 0.5, 4.2, 0, 0, 0, 0x1a1c2c), cube(len, 0.18, 0.7, 0, 0.3, 2.3, 0x4a4f6a), cube(len, 0.18, 0.7, 0, 0.3, -2.3, 0x4a4f6a));
      underside(len * 0.7, 3.4);
      for (let x = -len / 2 + 1; x < len / 2 - 1; x += 2.2) lit.push(cube(1, 0.04, 0.2, x, 0.27, 0, 0x8f93b8, true));
      const lx = span(-len / 3, len / 3);
      dark.push(cube(0.22, 3.4, 0.22, lx, 1.95, 2.3, 0x2b2d44), cube(1, 0.18, 0.22, lx - 0.4, 3.65, 2.3, 0x2b2d44));
      lit.push(cube(0.55, 0.22, 0.4, lx - 0.75, 3.5, 2.3, 0xffd27a, true));
    } else { // a shard of bedrock with Rift crystal growing out of it
      const s = span(2.4, 4.4);
      dark.push(cube(s, s * 0.7, s, 0, 0, 0, 0x2a2050), cube(s * 0.7, s * 0.5, s * 0.75, s * 0.2, s * 0.55, -s * 0.1, 0x33276a));
      underside(s * 0.8, s * 0.8);
      for (let k = 0; k < 3; k++) { const c = cube(0.4, span(1.2, 2.6), 0.4, span(-s / 3, s / 3), s * 0.6, span(-s / 3, s / 3), pick([0xf0abfc, 0xc084fc, 0x67e8f9]), true); lit.push(c); }
    }
    const g = new THREE.Group();
    g.add(new THREE.Mesh(mergeGeometries(dark), stone));
    if (lit.length) g.add(new THREE.Mesh(mergeGeometries(lit), litMat));
    return g;
  }
  {
    const count = lite ? 9 : 17, kinds = ['tower', 'tower', 'road', 'shard', 'tower', 'shard'];
    for (let i = 0; i < count; i++) {
      // spread round the slab, but keep the view of the tear (straight ahead, -z) clear
      let a = (i / count) * Math.PI * 2 + span(-0.12, 0.12);
      const toTear = Math.atan2(Math.sin(a + Math.PI / 2), Math.cos(a + Math.PI / 2));
      if (Math.abs(toTear) < 0.34) a += Math.sign(toTear || 1) * 0.36;
      const g = ruin(kinds[i % kinds.length]);
      const r = span(40, 84), y = span(-14, 13);
      g.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
      g.rotation.set(span(-0.35, 0.35), span(0, 6.28), span(-0.35, 0.35));
      g.scale.setScalar(span(1.1, 2.1));
      g.userData = { y, ph: span(0, 6.28), bob: span(0.5, 1.4), spin: span(-0.03, 0.03) };
      ruins.push(g);
      group.add(g);
    }
  }

  // loose blocks circling the slab, and shards of light among them
  const dummy = new THREE.Object3D();
  function belt(n, mat, sizes, colors) {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, n);
    const data = [], c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      data.push({ r: span(R + 4, R + 46), a: span(0, 6.28), y: span(-13, 19), s: span(sizes[0], sizes[1]), w: span(0.006, 0.03) * (rand() < 0.5 ? 1 : -1), rx: span(0, 6.28), rs: span(-0.4, 0.4) });
      mesh.setColorAt(i, c.set(pick(colors)));
    }
    mesh.instanceColor.needsUpdate = true;
    mesh.frustumCulled = false;
    mesh.userData.data = data;
    group.add(mesh);
    return mesh;
  }
  const rocks = belt(lite ? 60 : 150, new THREE.MeshLambertMaterial(), [0.4, 1.7], [0x2a2152, 0x352a66, 0x4a2a70, 0x1f1a40]);
  const sparks = belt(lite ? 20 : 46, new THREE.MeshBasicMaterial(), [0.16, 0.42], [0xf0abfc, 0xc084fc, 0x67e8f9, 0xffffff]);
  function spinBelt(mesh, t) {
    const data = mesh.userData.data;
    for (let i = 0; i < data.length; i++) {
      const b = data[i], a = b.a + t * b.w;
      dummy.position.set(Math.cos(a) * b.r, b.y + Math.sin(t * 0.3 + b.rx) * 0.8, Math.sin(a) * b.r);
      dummy.rotation.set(b.rx + t * b.rs, a, b.rx * 0.5);
      dummy.scale.setScalar(b.s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  // motes of light rising through the fight
  const moteMat = new THREE.ShaderMaterial({ uniforms: { uT, uScale: { value: 900 }, uA: { value: CALM.vein.clone() }, uB: { value: new THREE.Color(0x67e8f9) } }, vertexShader: MOTE_VERT, fragmentShader: MOTE_FRAG, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  {
    const n = lite ? 140 : 420, pos = new Float32Array(n * 3), seed = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const a = span(0, 6.28), r = Math.sqrt(rand()) * (R + 14);
      pos.set([Math.cos(a) * r, span(0, 26), Math.sin(a) * r], i * 3);
      seed.set([rand(), rand(), rand(), rand() < 0.3 ? 1 : rand() * 0.4], i * 4);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
    const motes = new THREE.Points(g, moteMat);
    motes.frustumCulled = false;
    group.add(motes);
  }

  // ---------- the sky, and the tear in it ----------
  const skyMat = new THREE.ShaderMaterial({ uniforms: { uT, uTear: { value: CALM.tear.clone() }, uPower: { value: 1 } }, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false, fog: false });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(230, 32, 20), skyMat);
  sky.renderOrder = -2; sky.frustumCulled = false;
  group.add(sky);

  // ---------- light: the tear lights the fight from behind the boss, the void fills in from below ----------
  const hemi = new THREE.HemisphereLight(0xcfc0ff, 0x2a1b5e, 1.25);
  const key = new THREE.DirectionalLight(CALM.key.clone(), 2.1);
  key.position.set(-9, 30, -26);
  if (!lite) {
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -R - 4, right: R + 4, top: R + 4, bottom: -R - 4, near: 4, far: 80 });
    key.shadow.bias = -0.0006; key.shadow.normalBias = 0.03;
  }
  const fill = new THREE.DirectionalLight(0x67e8f9, 0.55);
  fill.position.set(12, 8, 22);
  const heart = new THREE.PointLight(CALM.vein.clone(), 0, 30, 1.6); // flares from the sigil when a wave lands
  heart.position.set(0, 2.2, 0);
  group.add(hemi, key, key.target, fill, heart);

  let mood = CALM, flare = 0, blend = 0, lastT = 0;
  const lerp3 = (target, from, to, k) => target.copy(from).lerp(to, k);

  function update(t) {
    const dt = Math.min(0.1, Math.max(0, t - lastT)); lastT = t;
    uT.value = t;
    blend += ((mood === BOSS ? 1 : 0) - blend) * Math.min(1, dt * 1.6);
    flare = Math.max(0, flare - dt * 1.4);
    const beat = 0.5 + 0.5 * Math.sin(t * (1.6 + blend * 2.2));
    lerp3(floorMat.emissive, CALM.vein, BOSS.vein, blend);
    floorMat.emissiveIntensity = 0.85 + beat * 0.3 + blend * 0.25 + flare * 1.6;
    lerp3(runeMat.color, CALM.vein, BOSS.vein, blend).multiplyScalar(1.1 + beat * 0.5 + flare);
    lerp3(veilMat.uniforms.uColor.value, CALM.vein, BOSS.vein, blend);
    lerp3(moteMat.uniforms.uA.value, CALM.vein, BOSS.vein, blend);
    lerp3(skyMat.uniforms.uTear.value, CALM.tear, BOSS.tear, blend);
    skyMat.uniforms.uPower.value = 1 + blend * 0.5 + flare * 0.6 + Math.sin(t * 7.3) * 0.04;
    lerp3(beamMat.color, CALM.tear, BOSS.tear, blend);
    beamMat.opacity = 0.13 + beat * 0.07 + flare * 0.2;
    lerp3(key.color, CALM.key, BOSS.key, blend);
    lerp3(heart.color, CALM.vein, BOSS.vein, blend);
    heart.intensity = flare * 60;
    for (const c of crystals) { c.position.y = c.userData.y + Math.sin(t * 1.3 + c.userData.ph) * 0.3; c.rotation.y = t * 0.9 + c.userData.ph; }
    for (const g of ruins) { const u = g.userData; g.position.y = u.y + Math.sin(t * 0.25 + u.ph) * u.bob; g.rotation.y += u.spin * dt; }
    spinBelt(rocks, t); spinBelt(sparks, t);
  }

  return {
    group, pillars, update,
    setMood({ boss = false } = {}) { mood = boss ? BOSS : CALM; },
    reset() { mood = CALM; blend = 0; flare = 0; },
    pulse(k = 1) { flare = Math.max(flare, k); },
    setViewHeight(h) { moteMat.uniforms.uScale.value = h; }, // points are sized in pixels: keep them the same size on any screen
  };
}
