// What a fight looks like: shards, shockwave rings, impact flashes, the pickaxe's slash, lightning, afterimages,
// and the warnings drawn on the ground before a big hit lands. combat.js decides what happens; this draws it.
// Everything here is short-lived and is cleaned up by update().
import * as THREE from 'three';

const rnd = (a, b) => a + Math.random() * (b - a);

export function createCombatFx({ cam, rootFor }) {
  const live = []; // { m, t, dur, step(k, dt), shared }
  const add = (m, dur, step, root = rootFor(), shared = false) => { root.add(m); live.push({ m, t: 0, dur, step, shared }); return m; };
  const basic = (color, opacity = 1, extra = {}) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, ...extra });
  const glow = (color, opacity = 1) => basic(color, opacity, { blending: THREE.AdditiveBlending });

  const shardGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
  const shardMats = new Map();
  const unitRing = new THREE.RingGeometry(0.92, 1, 48);
  const unitDisc = new THREE.CircleGeometry(1, 40);
  const unitPlane = new THREE.PlaneGeometry(1, 1);
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  let shards = 0;
  const MAX_SHARDS = 260;

  // voxel shards that fly out and fall
  function burst(x, y, z, color, n = 8, root = rootFor(), { speed = 4, up = 6, size = 1, life = 0.6 } = {}) {
    if (!shardMats.has(color)) shardMats.set(color, new THREE.MeshBasicMaterial({ color }));
    for (let i = 0; i < n && shards < MAX_SHARDS; i++) {
      const m = new THREE.Mesh(shardGeo, shardMats.get(color));
      m.position.set(x, y, z);
      const v = new THREE.Vector3(rnd(-speed, speed), rnd(up * 0.35, up), rnd(-speed, speed));
      const spin = rnd(-9, 9);
      shards++;
      add(m, life * rnd(0.7, 1.2), (k, dt) => {
        v.y -= 14 * dt; m.position.addScaledVector(v, dt);
        if (m.position.y < 0.09) { m.position.y = 0.09; v.y *= -0.35; v.x *= 0.6; v.z *= 0.6; } // they bounce once and settle
        m.rotation.x += spin * dt; m.rotation.z += spin * dt;
        m.scale.setScalar(Math.max(0.01, size * (1 - k * k)));
      }, root, true).userData.shard = true;
    }
  }

  // a ring on the ground that runs outward and fades
  function ring(x, z, color, r0, r1, dur = 0.4, root = rootFor(), y = 0.07) {
    const m = new THREE.Mesh(unitRing, basic(color, 0.75));
    m.rotation.x = -Math.PI / 2; m.position.set(x, y, z);
    return add(m, dur, (k) => { const e = 1 - (1 - k) * (1 - k); m.scale.setScalar(r0 + (r1 - r0) * e); m.material.opacity = 0.75 * (1 - k); }, root);
  }

  // a quick bright pop where something lands, always facing the camera
  function flash(x, y, z, color, size = 1, dur = 0.14, root = rootFor()) {
    const g = new THREE.Group();
    const mat = glow(color, 0.85);
    const a = new THREE.Mesh(unitPlane, mat), b = new THREE.Mesh(unitPlane, mat);
    a.scale.set(1, 0.16, 1); b.scale.set(0.16, 1, 1);
    g.add(a, b); g.position.set(x, y, z);
    const spin = rnd(0, Math.PI);
    return add(g, dur, (k) => { g.quaternion.copy(cam.quaternion); g.rotateZ(spin + k * 1.5); g.scale.setScalar(size * 0.7 * (0.5 + k * 1.1)); mat.opacity = 0.85 * (1 - k); }, root);
  }

  // sparks thrown one way: the direction a hit travelled
  function spray(x, y, z, dx, dz, color, n = 5, root = rootFor()) {
    if (!shardMats.has(color)) shardMats.set(color, new THREE.MeshBasicMaterial({ color }));
    for (let i = 0; i < n && shards < MAX_SHARDS; i++) {
      const m = new THREE.Mesh(shardGeo, shardMats.get(color));
      m.position.set(x, y, z);
      const sp = rnd(5, 11);
      const v = new THREE.Vector3(dx * sp + rnd(-2.5, 2.5), rnd(1.5, 6), dz * sp + rnd(-2.5, 2.5));
      shards++;
      add(m, rnd(0.25, 0.45), (k, dt) => {
        v.y -= 16 * dt; m.position.addScaledVector(v, dt);
        if (m.position.y < 0.09) { m.position.y = 0.09; v.y *= -0.3; }
        m.lookAt(m.position.x + v.x, m.position.y + v.y, m.position.z + v.z);
        m.scale.set(0.5 * (1 - k), 0.5 * (1 - k), 2.4 * (1 - k * k)); // stretched along its flight: a streak, not a cube
      }, root, true).userData.shard = true;
    }
  }

  // what is left of a Glitch: a few blocks of its body that tumble, bounce and shrink away
  function chunks(x, y, z, color, n = 4, size = 1, root = rootFor()) {
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(unitBox, new THREE.MeshLambertMaterial({ color, emissive: color, emissiveIntensity: 0.35 }));
      const s0 = rnd(0.22, 0.42) * Math.max(0.7, size);
      m.position.set(x + rnd(-0.3, 0.3) * size, y + rnd(-0.2, 0.4), z + rnd(-0.3, 0.3) * size);
      const v = new THREE.Vector3(rnd(-4, 4), rnd(4, 8), rnd(-4, 4));
      const spin = new THREE.Vector3(rnd(-8, 8), rnd(-8, 8), rnd(-8, 8));
      add(m, rnd(0.7, 1.05), (k, dt) => {
        v.y -= 18 * dt; m.position.addScaledVector(v, dt);
        if (m.position.y < s0 / 2) { m.position.y = s0 / 2; v.y *= -0.42; v.x *= 0.55; v.z *= 0.55; spin.multiplyScalar(0.5); }
        m.rotation.x += spin.x * dt; m.rotation.y += spin.y * dt; m.rotation.z += spin.z * dt;
        m.scale.setScalar(s0 * (k < 0.6 ? 1 : Math.max(0.01, 1 - (k - 0.6) / 0.4)));
      }, root);
    }
  }

  // a dark mark on the ground where a Glitch fell: it fades in a few seconds
  function scorch(x, z, color, r = 1, root = rootFor()) {
    const m = new THREE.Mesh(unitDisc, basic(0x0b0614, 0.32));
    const rim = new THREE.Mesh(unitRing, basic(color, 0.6));
    const g = new THREE.Group();
    m.rotation.x = rim.rotation.x = -Math.PI / 2; rim.position.y = 0.005;
    g.add(m, rim); g.position.set(x, 0.045, z); g.scale.setScalar(r);
    return add(g, 2.6, (k) => { m.material.opacity = 0.32 * (1 - k); rim.material.opacity = 0.6 * Math.max(0, 1 - k * 2.5); }, root);
  }

  // the pickaxe's slash: a bright arc in front of you; a full circle for the spin
  function slash(x, z, face, { range = 2.6, arc = 1.15, color = 0xbfdbfe, y = 1.0, dur = 0.2, tilt = 0 } = {}) {
    const g = new THREE.Group();
    g.position.set(x, y, z); g.rotation.y = face;
    const from = Math.PI / 2 - arc, sweep = arc * 2;
    const m = new THREE.Mesh(new THREE.RingGeometry(range * 0.5, range, 32, 1, from, sweep), glow(color, 0.6));
    const edge = new THREE.Mesh(new THREE.RingGeometry(range * 0.93, range * 1.02, 32, 1, from, sweep), basic(0xffffff, 0.95));
    // a wide soft wake behind the blade, and a second thin arc a little lower: the swing has depth
    const wake = new THREE.Mesh(new THREE.RingGeometry(range * 0.3, range * 1.14, 32, 1, from, sweep), glow(color, 0.28));
    const under = new THREE.Mesh(new THREE.RingGeometry(range * 0.78, range * 0.86, 32, 1, from, sweep), glow(0xffffff, 0.5));
    for (const q of [m, edge, wake, under]) q.rotation.x = -Math.PI / 2 + tilt;
    edge.position.y = 0.01; wake.position.y = -0.02; under.position.y = -0.35;
    g.add(wake, m, under, edge);
    // RingGeometry sweeps in the XY plane from +X; laid flat, +Y becomes -Z, so mirror it to point along +Z (your front)
    g.scale.z = -1;
    return add(g, dur, (k) => {
      const s = 0.7 + (1 - (1 - k) * (1 - k)) * 0.48;
      g.scale.set(s, 1, -s);
      m.material.opacity = 0.6 * (1 - k); edge.material.opacity = 0.95 * (1 - k * k);
      wake.material.opacity = 0.28 * (1 - k); under.material.opacity = 0.5 * (1 - k);
      g.rotation.y = face + (arc > 3 ? k * 2.4 : (k - 0.5) * 0.7);
    });
  }

  // lightning through a list of points: it re-forks every frame while it lasts
  function bolt(pts, { color = 0xddd6fe, width = 0.09, dur = 0.2, jitter = 0.45 } = {}) {
    const g = new THREE.Group();
    const core = basic(0xffffff, 1), halo = basic(color, 0.4);
    const segs = [];
    const per = 5;
    for (let i = 0; i < (pts.length - 1) * per; i++) { const a = new THREE.Mesh(unitBox, core), b = new THREE.Mesh(unitBox, halo); g.add(a, b); segs.push([a, b]); }
    const p0 = new THREE.Vector3(), p1 = new THREE.Vector3();
    const reshape = () => {
      let n = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        p0.copy(pts[i]);
        for (let j = 1; j <= per; j++) {
          p1.lerpVectors(pts[i], pts[i + 1], j / per);
          if (j < per) { p1.x += rnd(-jitter, jitter); p1.y += rnd(-jitter, jitter) * 0.6; p1.z += rnd(-jitter, jitter); }
          const len = p0.distanceTo(p1);
          for (const [k, m] of segs[n].entries()) { m.position.lerpVectors(p0, p1, 0.5); m.lookAt(p1); m.scale.set(width * (k ? 2.1 : 0.8), width * (k ? 2.1 : 0.8), len); }
          p0.copy(p1); n++;
        }
      }
    };
    reshape();
    let acc = 0;
    return add(g, dur, (k, dt) => { acc += dt; if (acc > 0.035) { acc = 0; reshape(); } core.opacity = 1 - k * k; halo.opacity = 0.4 * (1 - k); });
  }

  // a straight beam (the Blaster's overcharge)
  function beam(from, to, { color = 0x38bdf8, width = 0.5, dur = 0.25 } = {}) {
    const g = new THREE.Group();
    const a = new THREE.Mesh(unitBox, basic(0xffffff, 1)), b = new THREE.Mesh(unitBox, basic(color, 0.5));
    const len = from.distanceTo(to);
    g.position.lerpVectors(from, to, 0.5); g.lookAt(to);
    g.add(a, b);
    return add(g, dur, (k) => { const w = width * (1 - k); a.scale.set(w * 0.4, w * 0.4, len); b.scale.set(w * 1.6, w * 1.6, len); a.material.opacity = 1 - k; b.material.opacity = 0.5 * (1 - k); });
  }

  // a fading copy of where you just were (the dash)
  function ghost(x, z, face, color = 0x60a5fa) {
    const m = new THREE.Mesh(unitBox, basic(color, 0.35));
    m.position.set(x, 0.95, z); m.rotation.y = face; m.scale.set(0.7, 1.7, 0.45);
    return add(m, 0.28, (k) => { m.material.opacity = 0.35 * (1 - k); m.scale.set(0.7 * (1 - k * 0.4), 1.7, 0.45); });
  }

  // a small thing that trails behind a shot
  function puff(x, y, z, color, size = 0.22, dur = 0.3) {
    const m = new THREE.Mesh(unitBox, basic(color, 0.7));
    m.position.set(x, y, z); m.rotation.set(rnd(0, 3), rnd(0, 3), 0);
    return add(m, dur, (k) => { m.scale.setScalar(size * (1 - k)); m.material.opacity = 0.7 * (1 - k); });
  }

  // a column of light (a chest, a level of the Rift opening, the storm)
  function pillar(x, z, color, { h = 9, w = 0.9, dur = 0.5 } = {}) {
    const m = new THREE.Mesh(unitBox, basic(color, 0.45));
    m.position.set(x, h / 2, z);
    return add(m, dur, (k) => { const s = w * 0.5 * (1 - k * 0.8); m.scale.set(s, h, s); m.material.opacity = 0.45 * (1 - k); });
  }

  // ---------- warnings on the ground: they stay until the caller ends them ----------
  // A circle that fills from the middle: when the fill meets the rim, the hit lands.
  function warnCircle(x, z, r, color = 0xff1744, root = rootFor()) {
    const g = new THREE.Group();
    const rim = new THREE.Mesh(unitRing, basic(color, 0.9));
    const fill = new THREE.Mesh(unitDisc, basic(color, 0.28));
    rim.rotation.x = fill.rotation.x = -Math.PI / 2;
    rim.scale.setScalar(r); fill.position.y = -0.01;
    g.add(rim, fill); g.position.set(x, 0.06, z); root.add(g);
    return {
      set(k) { fill.scale.setScalar(Math.max(0.01, r * Math.min(1, k))); rim.material.opacity = 0.55 + Math.sin(k * 40) * 0.35; },
      move(nx, nz) { g.position.set(nx, 0.06, nz); },
      end() { g.parent?.remove(g); rim.material.dispose(); fill.material.dispose(); },
    };
  }
  // A lane from a point in a direction: the charge runs down it.
  function warnLane(x, z, dirX, dirZ, len, width, color = 0xff1744, root = rootFor()) {
    const g = new THREE.Group();
    const lane = new THREE.Mesh(unitPlane, basic(color, 0.22));
    const fill = new THREE.Mesh(unitPlane, basic(color, 0.4));
    lane.rotation.x = fill.rotation.x = -Math.PI / 2;
    lane.scale.set(width, len, 1); lane.position.z = len / 2;
    fill.position.y = 0.01;
    g.add(lane, fill);
    g.position.set(x, 0.06, z); g.rotation.y = Math.atan2(dirX, dirZ); root.add(g);
    return {
      set(k) { const l = Math.max(0.01, len * Math.min(1, k)); fill.scale.set(width, l, 1); fill.position.z = l / 2; },
      end() { g.parent?.remove(g); lane.material.dispose(); fill.material.dispose(); },
    };
  }
  // A cloud that hangs over a spot for a while (the golem's gas)
  function cloud(x, z, r, dur, color = 0x4ade80, root = rootFor()) {
    const g = new THREE.Group();
    const floor = new THREE.Mesh(unitDisc, basic(color, 0.22));
    floor.rotation.x = -Math.PI / 2; floor.scale.setScalar(r); g.add(floor);
    const bits = [];
    for (let i = 0; i < 9; i++) { const m = new THREE.Mesh(unitBox, basic(color, 0.35)); const a = rnd(0, 6.28), rr = rnd(0, r * 0.8); m.position.set(Math.cos(a) * rr, rnd(0.3, 1.3), Math.sin(a) * rr); m.scale.setScalar(rnd(0.5, 1.1)); g.add(m); bits.push(m); }
    g.position.set(x, 0.05, z);
    return add(g, dur, (k, dt) => {
      const fade = k < 0.1 ? k / 0.1 : k > 0.8 ? (1 - k) / 0.2 : 1;
      floor.material.opacity = 0.22 * fade;
      for (const [i, m] of bits.entries()) { m.position.y += Math.sin(k * 20 + i) * dt * 0.4; m.rotation.y += dt * (0.5 + i * 0.1); m.material.opacity = 0.35 * fade; }
    }, root);
  }

  function dispose(o) {
    o.traverse?.((m) => {
      if (!m.isMesh) return;
      if (![shardGeo, unitRing, unitDisc, unitPlane, unitBox].includes(m.geometry)) m.geometry.dispose();
      if (!m.userData.shard) m.material.dispose();
    });
  }

  function update(dt) {
    for (let i = live.length - 1; i >= 0; i--) {
      const f = live[i];
      f.t += dt;
      const k = Math.min(1, f.t / f.dur);
      f.step(k, dt);
      if (k >= 1) { f.m.parent?.remove(f.m); if (f.m.userData.shard) shards--; dispose(f.m); live.splice(i, 1); }
    }
  }
  function clear() { for (const f of live) { f.m.parent?.remove(f.m); if (f.m.userData.shard) shards--; dispose(f.m); } live.length = 0; }

  return { burst, spray, chunks, scorch, ring, flash, slash, bolt, beam, ghost, puff, pillar, warnCircle, warnLane, cloud, update, clear };
}
