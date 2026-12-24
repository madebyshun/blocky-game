// What each Glitch looks like and how it moves. Every kind has its own silhouette, so you can tell at a glance
// what is coming: the Rug Bug scuttles low, the FUD Wisp floats with one big eye, the Gas Golem lumbers with a
// tank on its back, the Exploit Mite spins and blinks before it blows, and The Rugger wears the crown.
//
// make(type, size) returns { group, body, bar, barG, mats, height, anim(st) }.
// anim(st) runs every frame: st = { t, dt, moving, wind (0..1 through a windup), kind (attack name), strike (1..0
// just after the hit lands), enraged }.
import * as THREE from 'three';

// Every block is shaded by hand: a bright top, sides that darken toward the ground, a dark underside. It reads as
// depth between the blocks (what a voxel model gets from baked ambient occlusion) for no cost at draw time.
function shade(geo) {
  const pos = geo.attributes.position, nor = geo.attributes.normal;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const ny = nor.getY(i);
    const v = ny > 0.5 ? 1.16 : ny < -0.5 ? 0.5 : pos.getY(i) > 0 ? 1 : 0.68;
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = v;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}
function P(w, h, d, color, { emissive = 0, opacity = 1 } = {}) {
  const m = new THREE.Mesh(
    shade(new THREE.BoxGeometry(w, h, d)),
    new THREE.MeshLambertMaterial({ color, emissive, transparent: opacity < 1, opacity, vertexColors: true }),
  );
  m.castShadow = opacity === 1;
  return m;
}
// a soft square of light in front of an eye or a vent: the part of a Glitch you find first in a crowd
function halo(size, color, opacity = 0.5) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  m.userData.halo = opacity;
  return m;
}
const at = (m, x, y, z) => { m.position.set(x, y, z); return m; };

function healthBar(y, scale, boss) {
  const barBg = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.12), new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.75, depthWrite: false, depthTest: false }));
  // the fill is drawn after its dark backing, or the backing would cover it. Neither is hidden by buildings:
  // out in the city a Glitch behind a wall still shows where it is
  const bar = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.12), new THREE.MeshBasicMaterial({ color: boss ? 0xffc83d : 0xff3b5c, transparent: true, depthWrite: false, depthTest: false }));
  bar.position.z = 0.02;
  barBg.renderOrder = 998; bar.renderOrder = 999;
  const barG = new THREE.Group(); barG.add(barBg, bar);
  barG.position.y = y; barG.scale.setScalar(scale);
  return { bar, barG };
}

// ---------- Rug Bug: a low beetle with a rolled rug for a shell ----------
function bug(s) {
  const body = new THREE.Group();
  body.position.y = s * 0.42;
  const shell = P(s * 1.05, s * 0.42, s * 1.25, 0x9f1239, { emissive: 0x2a0410 });
  body.add(shell);
  for (let i = -1; i <= 1; i++) body.add(at(P(s * 1.08, s * 0.07, s * 0.16, i ? 0xfbbf24 : 0xf472b6, { emissive: i ? 0x3a2a00 : 0x4a0a2a }), 0, s * 0.2, i * s * 0.38));
  // the shell is stepped, like a rolled rug seen end-on: three layers, each smaller and darker
  body.add(at(P(s * 0.82, s * 0.16, s * 1.0, 0x881337, { emissive: 0x2a0410 }), 0, s * 0.29, -s * 0.04));
  body.add(at(P(s * 0.52, s * 0.13, s * 0.66, 0x6b0f2a, { emissive: 0x2a0410 }), 0, s * 0.43, -s * 0.08));
  for (const sx of [-1, 1]) { const sp = at(P(s * 0.13, s * 0.3, s * 0.13, 0xfbbf24, { emissive: 0x3a2a00 }), sx * s * 0.3, s * 0.18, -s * 0.66); sp.rotation.x = -0.7; body.add(sp); }
  const head = at(P(s * 0.62, s * 0.34, s * 0.4, 0x4c0519), 0, -s * 0.03, s * 0.8);
  body.add(head);
  for (const sx of [-1, 1]) head.add(at(P(s * 0.15, s * 0.15, 0.05, 0xfde047, { emissive: 0xfde047 }), sx * s * 0.17, s * 0.05, s * 0.2));
  head.add(at(halo(s * 0.7, 0xfde047, 0.4), 0, s * 0.05, s * 0.235));
  const jaws = [-1, 1].map((sx) => { const j = at(P(s * 0.1, s * 0.1, s * 0.34, 0xf8fafc), sx * s * 0.19, -s * 0.1, s * 0.32); head.add(j); return j; });
  for (const sx of [-1, 1]) { const a = at(P(0.04, s * 0.42, 0.04, 0x1f2937), sx * s * 0.2, s * 0.32, s * 0.1); a.rotation.set(0.5, 0, sx * -0.35); head.add(a); }
  const legs = [];
  for (const sx of [-1, 1]) for (let i = -1; i <= 1; i++) { const l = at(P(s * 0.12, s * 0.42, s * 0.12, 0x4c0519), sx * s * 0.62, -s * 0.22, i * s * 0.4); l.rotation.z = sx * 0.5; body.add(l); legs.push(l); }
  const shard = at(P(s * 0.24, s * 0.24, s * 0.24, 0xf0abfc, { emissive: 0x6b21a8 }), s * 0.3, s * 0.5, -s * 0.3);
  body.add(shard);
  return {
    body, height: s * 0.9,
    anim({ t, moving, wind, strike }) {
      for (let i = 0; i < legs.length; i++) legs[i].rotation.x = moving ? Math.sin(t * 20 + i * 2.1) * 0.7 : 0;
      const open = wind > 0 ? 0.6 * wind : 0.15 + Math.sin(t * 9) * 0.12;
      jaws[0].rotation.y = open; jaws[1].rotation.y = -open;
      body.position.z = -wind * s * 0.5 + strike * s * 1.1; // rears back, then pounces
      body.scale.y = 1 - wind * 0.25 + strike * 0.15;
      body.position.y = s * 0.42 + (moving ? Math.abs(Math.sin(t * 20)) * 0.04 : 0);
      shard.position.y = s * 0.5 + Math.sin(t * 9) * 0.08; shard.rotation.y = t * 3;
      if (Math.random() < 0.02) shard.position.x = -shard.position.x; // the glitch flicker
    },
  };
}

// ---------- FUD Wisp: a floating eye in a tattered hood, with doubts circling it ----------
function wisp(s, fly) {
  const body = new THREE.Group();
  body.position.y = fly + s * 0.45;
  const core = P(s * 0.8, s * 0.8, s * 0.8, 0xa855f7, { emissive: 0x581c87, opacity: 0.9 });
  core.rotation.z = Math.PI / 4;
  body.add(core);
  body.add(at(P(s * 0.46, s * 0.46, 0.06, 0xffffff, { emissive: 0xffffff }), 0, 0, s * 0.44));
  const pupil = at(P(s * 0.2, s * 0.2, 0.07, 0x1e1b4b), 0, 0, s * 0.47);
  body.add(pupil);
  body.add(at(halo(s * 0.85, 0xe9d5ff, 0.26), 0, 0, s * 0.43));
  // the hood: a dark cap with a torn brim, so the eye looks out from under something
  body.add(at(P(s * 0.92, s * 0.2, s * 0.92, 0x3b0764, { emissive: 0x1e0338 }), 0, s * 0.56, -s * 0.06));
  body.add(at(P(s * 0.6, s * 0.18, s * 0.6, 0x2e0550, { emissive: 0x1e0338 }), 0, s * 0.74, -s * 0.1));
  for (const sx of [-1, 1]) body.add(at(P(s * 0.16, s * 0.34, s * 0.16, 0x3b0764, { emissive: 0x1e0338 }), sx * s * 0.5, s * 0.34, s * 0.1));
  const tail = [0, 1, 2].map((i) => { const m = at(P(s * (0.62 - i * 0.16), s * 0.16, s * (0.62 - i * 0.16), 0x7e22ce, { emissive: 0x3b0764, opacity: 0.75 - i * 0.18 }), 0, -s * (0.62 + i * 0.26), 0); body.add(m); return m; });
  const orbs = [0, 1, 2].map(() => { const m = P(s * 0.2, s * 0.2, s * 0.2, 0xf0abfc, { emissive: 0xa21caf }); body.add(m); return m; });
  const charge = at(P(s * 0.3, s * 0.3, s * 0.3, 0xf5d0fe, { emissive: 0xf0abfc }), 0, 0, s * 0.9);
  charge.scale.setScalar(0.01); body.add(charge);
  return {
    body, height: fly + s * 1.1,
    anim({ t, wind, strike }) {
      body.position.y = fly + s * 0.45 + Math.sin(t * 3 + s) * 0.2;
      body.position.z = -strike * s * 0.6; // kicks back as it fires
      core.rotation.y = Math.sin(t * 1.5) * 0.2;
      for (let i = 0; i < 3; i++) { tail[i].position.x = Math.sin(t * 4 + i) * 0.07 * (i + 1); tail[i].rotation.y = t * (1 + i * 0.5); }
      const r = s * (0.95 - wind * 0.45), sp = t * (2 + wind * 9);
      for (let i = 0; i < 3; i++) { const a = sp + (i / 3) * Math.PI * 2; orbs[i].position.set(Math.cos(a) * r, Math.sin(a * 0.7) * s * 0.25, Math.sin(a) * r); orbs[i].rotation.set(a, a, 0); }
      charge.scale.setScalar(Math.max(0.01, wind * 1.8)); charge.rotation.set(t * 8, t * 6, 0);
      pupil.scale.setScalar(1 + wind * 0.9);
    },
  };
}

// ---------- Gas Golem: a slab of fees on two legs, a leaking tank on its back ----------
function golem(s) {
  const body = new THREE.Group();
  const legs = [-1, 1].map((sx) => { const l = at(P(s * 0.38, s * 0.5, s * 0.42, 0x92400e), sx * s * 0.25, s * 0.25, 0); body.add(l); return l; });
  const torso = new THREE.Group(); torso.position.y = s * 0.5; body.add(torso);
  torso.add(at(P(s * 1.05, s * 0.75, s * 0.75, 0xf59e0b, { emissive: 0x3a1c00 }), 0, s * 0.38, 0));
  torso.add(at(P(s * 0.52, s * 0.24, 0.06, 0x1c1917), 0, s * 0.36, s * 0.39));
  for (let i = -1; i <= 1; i++) torso.add(at(P(s * 0.08, s * 0.16, 0.07, 0x4ade80, { emissive: 0x22c55e }), i * s * 0.15, s * 0.36, s * 0.4));
  const head = at(P(s * 0.45, s * 0.35, s * 0.45, 0xb45309), 0, s * 0.9, s * 0.05);
  torso.add(head);
  for (const sx of [-1, 1]) head.add(at(P(s * 0.1, s * 0.08, 0.05, 0xfb923c, { emissive: 0xfb923c }), sx * s * 0.11, s * 0.02, s * 0.23));
  head.add(at(halo(s * 0.5, 0xfb923c, 0.4), 0, s * 0.02, s * 0.26));
  torso.add(at(halo(s * 0.8, 0x4ade80, 0.3), 0, s * 0.36, s * 0.44));
  // the slab is cracked: gas shows through
  const crack = at(P(s * 0.06, s * 0.3, 0.06, 0xbbf7d0, { emissive: 0x4ade80 }), -s * 0.32, s * 0.28, s * 0.385); crack.rotation.z = 0.4; torso.add(crack);
  torso.add(at(P(s * 0.05, s * 0.2, 0.06, 0xbbf7d0, { emissive: 0x4ade80 }), s * 0.36, s * 0.5, s * 0.385));
  torso.add(at(P(s * 1.12, s * 0.12, s * 0.82, 0x92400e), 0, s * 0.06, 0)); // a belt of darker stone
  const arms = [-1, 1].map((sx) => {
    const a = new THREE.Group(); a.position.set(sx * s * 0.72, s * 0.68, 0);
    a.add(at(P(s * 0.46, s * 0.2, s * 0.5, 0x78350f), 0, s * 0.08, 0)); // shoulder plate
    a.add(at(P(s * 0.3, s * 0.7, s * 0.32, 0xd97706), 0, -s * 0.3, 0));
    a.add(at(P(s * 0.42, s * 0.36, s * 0.44, 0x78350f), 0, -s * 0.76, 0));
    torso.add(a); return a;
  });
  const tank = at(P(s * 0.5, s * 0.62, s * 0.3, 0x16a34a, { emissive: 0x14532d }), 0, s * 0.42, -s * 0.52);
  torso.add(tank);
  torso.add(at(P(s * 0.2, s * 0.12, s * 0.2, 0x334155), 0, s * 0.78, -s * 0.52));
  torso.add(at(P(s * 0.08, s * 0.08, s * 0.4, 0x334155), s * 0.2, s * 0.7, -s * 0.3));
  return {
    body, height: s * 1.6, tank,
    anim({ t, moving, wind, strike }) {
      const step = moving ? Math.sin(t * 6) : 0;
      legs[0].position.z = step * s * 0.18; legs[1].position.z = -step * s * 0.18;
      torso.position.y = s * 0.5 + (moving ? Math.abs(step) * 0.05 : Math.sin(t * 2) * 0.02);
      torso.rotation.x = -wind * 0.25 + strike * 0.45; // leans back, then throws itself forward
      const up = wind > 0 ? -2.7 * wind : strike > 0 ? 0.5 * strike : 0;
      arms[0].rotation.x = up + (wind || strike ? 0 : step * 0.35);
      arms[1].rotation.x = up - (wind || strike ? 0 : step * 0.35);
      tank.material.emissive.setHex(Math.sin(t * 5) > 0.2 ? 0x22c55e : 0x14532d);
    },
  };
}

// ---------- Exploit Mite: a spinning shard that runs at you and blows up ----------
function mite(s) {
  const body = new THREE.Group();
  body.position.y = s * 0.7;
  const core = P(s, s, s, 0x22d3ee, { emissive: 0x0e7490 });
  body.add(core);
  for (const [x, y, z] of [[1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1], [0, 1, 0]]) core.add(at(P(s * 0.22, s * 0.22, s * 0.22, 0xf8fafc, { emissive: 0x67e8f9 }), x * s * 0.6, y * s * 0.6, z * s * 0.6));
  const legs = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => { const l = at(P(s * 0.12, s * 0.5, s * 0.12, 0x155e75), x * s * 0.4, -s * 0.55, z * s * 0.4); body.add(l); return l; });
  return {
    body, height: s * 1.4,
    anim({ t, moving, wind }) {
      core.rotation.set(Math.PI / 4, t * (4 + wind * 22), Math.PI / 4);
      for (let i = 0; i < 4; i++) legs[i].rotation.x = moving ? Math.sin(t * 26 + i * 1.6) * 0.8 : 0;
      const blink = wind > 0 && Math.sin(t * (18 + wind * 40)) > 0;
      core.material.emissive.setHex(blink ? 0xffffff : 0x0e7490);
      body.scale.setScalar(1 + wind * 0.55 + (blink ? 0.08 : 0));
    },
  };
}

// ---------- The Rugger: crown, suit, red tie, and the rug it pulled over one shoulder ----------
function boss(s) {
  const body = new THREE.Group();
  const legs = [-1, 1].map((sx) => { const l = at(P(s * 0.26, s * 0.5, s * 0.3, 0x111827), sx * s * 0.2, s * 0.25, 0); body.add(l); return l; });
  const torso = new THREE.Group(); torso.position.y = s * 0.5; body.add(torso);
  torso.add(at(P(s * 0.85, s * 0.7, s * 0.5, 0x1f2937, { emissive: 0x12060a }), 0, s * 0.35, 0));
  torso.add(at(P(s * 0.1, s * 0.42, 0.05, 0xff1744, { emissive: 0xff1744 }), 0, s * 0.42, s * 0.26));
  for (const sx of [-1, 1]) { const lap = at(P(s * 0.06, s * 0.36, 0.05, 0xffc83d, { emissive: 0x6b4f00 }), sx * s * 0.13, s * 0.46, s * 0.256); lap.rotation.z = sx * 0.28; torso.add(lap); }
  const head = at(P(s * 0.5, s * 0.42, s * 0.46, 0xff1744, { emissive: 0x4a0612 }), 0, s * 0.92, 0);
  torso.add(head);
  const eyes = [-1, 1].map((sx) => { const e = at(P(s * 0.11, s * 0.07, 0.05, 0xffffff, { emissive: 0xffffff }), sx * s * 0.12, s * 0.04, s * 0.235); e.rotation.z = sx * -0.3; head.add(e); return e; });
  head.add(at(P(s * 0.3, s * 0.05, 0.05, 0x111111), 0, -s * 0.1, s * 0.235));
  head.add(at(halo(s * 0.6, 0xff8a9b, 0.4), 0, s * 0.04, s * 0.25));
  head.add(at(P(s * 0.56, s * 0.1, s * 0.52, 0xffc83d, { emissive: 0x6b4f00 }), 0, s * 0.26, 0));
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 1]]) head.add(at(P(s * 0.1, s * 0.16, s * 0.1, 0xffc83d, { emissive: 0x6b4f00 }), x * s * 0.22, s * 0.38, z * s * 0.2));
  const arms = [-1, 1].map((sx) => {
    const a = new THREE.Group(); a.position.set(sx * s * 0.57, s * 0.64, 0);
    a.add(at(P(s * 0.24, s * 0.62, s * 0.26, 0x1f2937), 0, -s * 0.27, 0));
    a.add(at(P(s * 0.32, s * 0.3, s * 0.34, 0xff1744, { emissive: 0x4a0612 }), 0, -s * 0.66, 0));
    torso.add(a); return a;
  });
  const rug = at(P(s * 0.3, s * 0.3, s * 1.25, 0xb91c1c, { emissive: 0x3a0606 }), s * 0.42, s * 0.82, -s * 0.05);
  torso.add(rug);
  for (const z of [-1, 1]) rug.add(at(P(s * 0.32, s * 0.32, s * 0.06, 0xffc83d, { emissive: 0x6b4f00 }), 0, 0, z * s * 0.62));
  const cape = [0, 1, 2, 3].map((i) => { const c = at(P(s * 0.8, s * 0.24, 0.07, i % 2 ? 0x991b1b : 0x7f1d1d), 0, s * (0.6 - i * 0.22), -s * 0.3); torso.add(c); return c; });
  const aura = new THREE.Mesh(new THREE.RingGeometry(s * 0.7, s * 0.82, 32), new THREE.MeshBasicMaterial({ color: 0xff1744, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
  aura.rotation.x = -Math.PI / 2; aura.position.y = 0.06; body.add(aura);
  return {
    body, height: s * 1.75,
    anim({ t, dt, moving, wind, kind, strike, enraged }) {
      const step = moving ? Math.sin(t * 7) : 0;
      legs[0].position.z = step * s * 0.16; legs[1].position.z = -step * s * 0.16;
      torso.position.y = s * 0.5 + Math.sin(t * 2.2) * 0.03;
      for (let i = 0; i < 4; i++) { cape[i].position.z = -s * 0.3 - (i + 1) * 0.05 * (1 + Math.sin(t * 5 + i) * (moving ? 1 : 0.4)); cape[i].rotation.x = 0.1 * (i + 1) * (moving ? 1.5 : 0.6); }
      let l = step * 0.4, r = -step * 0.4, lean = 0;
      if (kind === 'slam') { l = r = -2.8 * wind + strike * 0.6; lean = -wind * 0.2 + strike * 0.4; }
      else if (kind === 'pull') { r = 1.2 * wind - strike * 2; l = -0.6 * wind; lean = -wind * 0.35 + strike * 0.5; }
      else if (kind === 'barrage') { l = r = -1.5; torso.rotation.y += dt * 9; }
      else if (kind === 'swipe') { r = -2.2 * wind + strike * 1.2; lean = strike * 0.3; }
      if (kind !== 'barrage') torso.rotation.y *= 0.8;
      arms[0].rotation.x = l; arms[1].rotation.x = r; torso.rotation.x = lean;
      arms[0].rotation.z = kind === 'barrage' ? -1.2 : 0; arms[1].rotation.z = kind === 'barrage' ? 1.2 : 0;
      for (const e of eyes) e.material.emissive.setHex(enraged ? 0xfde047 : 0xffffff);
      aura.material.opacity = enraged ? 0.45 + Math.sin(t * 8) * 0.25 : 0;
      aura.scale.setScalar(1 + (enraged ? Math.sin(t * 4) * 0.08 : 0));
    },
  };
}

const BUILD = { bug, wisp, golem, mite, boss };

// `lite` is for the small ones of a pack: no cast shadow (a dark patch under them does that job), so thirty of
// them on screen cost what ten did
export function makeGlitch(type, T, { elite = false, lite = false } = {}) {
  const s = T.size * (elite ? 1.35 : 1);
  const g = new THREE.Group();
  const v = BUILD[type](s, T.fly || 0);
  g.add(v.body);
  if (lite) v.body.traverse((m) => { if (m.isMesh) m.castShadow = false; });
  // on the ground under it: a dark patch that ties it to the floor, and a ring in its own colour so you can
  // tell the kinds apart from above, in a crowd
  const foot = type === 'boss' ? s * 0.62 : type === 'golem' ? s * 0.7 : s * 0.8;
  const patch = new THREE.Mesh(new THREE.CircleGeometry(foot, 20), new THREE.MeshBasicMaterial({ color: 0x05030a, transparent: true, opacity: T.fly ? 0.26 : 0.4, depthWrite: false }));
  patch.rotation.x = -Math.PI / 2; patch.position.y = 0.035; g.add(patch);
  if (!lite) {
    const mark = new THREE.Mesh(new THREE.RingGeometry(foot * 1.02, foot * 1.14, 24), new THREE.MeshBasicMaterial({ color: elite ? 0xffc83d : T.accent, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }));
    mark.rotation.x = -Math.PI / 2; mark.position.y = 0.04; g.add(mark);
  }
  const mats = []; // every material, with the glow it goes back to after a hit flash
  v.body.traverse((m) => { if (m.isMesh && m.material.emissive) mats.push({ m: m.material, base: m.material.emissive.getHex() }); });
  if (elite) { // a gold crest marks an elite from far off
    const crest = at(P(s * 0.3, s * 0.3, s * 0.3, 0xffc83d, { emissive: 0xb8860b }), 0, v.height + 0.25, 0);
    crest.rotation.set(0.6, 0.6, 0); g.add(crest); v.crest = crest;
  }
  const { bar, barG } = healthBar(v.height + 0.55 + (elite ? 0.4 : 0), type === 'boss' ? 2.4 : Math.max(0.8, s), type === 'boss' || elite);
  g.add(barG);
  return { group: g, body: v.body, bar, barG, mats, height: v.height, anim: v.anim, crest: v.crest || null };
}
