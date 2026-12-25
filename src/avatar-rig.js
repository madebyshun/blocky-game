// The player's body in Game Mode: more joints and the poses that use them.
// A Blocky is built as a torso with two arms and two legs that swing from the shoulder and the hip
// (src/citizens.js). Here the same boxes are taken apart once more, so the player also has knees, elbows, a waist
// and a neck, and every frame the joints ease toward a pose for what the player is doing: walking, standing,
// jumping, landing, swinging, aiming, dashing, waving, driving, skating. Looks only: nothing here moves the player.
import * as THREE from 'three';
import { bakeBlockyPart } from './citizens.js';

const HIP = 0.38, NECK = 0.8, KNEE = -0.19, ELBOW = -0.2, SEG = 0.19;
const box = new THREE.Box3();

// Cut a limb's boxes at height y: what is below goes into a new group that turns around that height.
function joint(limb, y) {
  const lower = new THREE.Group();
  lower.position.set(0, y, 0);
  for (const m of [...limb.children]) {
    if (!m.isMesh) continue;
    const h = m.scale.y, top = m.position.y + h / 2, bottom = m.position.y - h / 2;
    if (bottom >= y - 1e-4) continue;
    if (top > y + 1e-4) { // spans the joint: the top half stays, a copy becomes the bottom half
      const low = m.clone();
      low.scale.y = y - bottom; low.position.y = (bottom + y) / 2 - y;
      lower.add(low);
      m.scale.y = top - y; m.position.y = (top + y) / 2;
    } else { limb.remove(m); m.position.y -= y; lower.add(m); }
  }
  limb.add(lower);
  return lower;
}

// avatar: what buildBlocky(b, { merge: false }) returned, not yet placed in the world.
export function rigAvatar(avatar) {
  const g = avatar.group, s = g.scale.y || 1;
  g.updateMatrixWorld(true);
  // the block a Blocky carries to a building site is not part of the player's body
  if (avatar.carry) { avatar.carry.parent?.remove(avatar.carry); avatar.carry.visible = false; }
  const torso = new THREE.Group(), head = new THREE.Group();
  torso.position.set(0, HIP, 0);
  head.position.set(0, NECK - HIP, 0);
  for (const o of [...g.children]) {
    if (avatar.legs.includes(o)) continue;
    const isHead = !avatar.arms.includes(o) && box.setFromObject(o).min.y / s >= NECK - 0.03;
    g.remove(o);
    o.position.y -= isHead ? NECK : HIP;
    (isHead ? head : torso).add(o);
  }
  torso.add(head);
  g.add(torso);
  const shins = avatar.legs.map((l) => joint(l, KNEE));
  const fore = avatar.arms.map((a) => joint(a, ELBOW));
  for (const part of [torso, head, ...avatar.legs, ...avatar.arms, ...shins, ...fore]) bakeBlockyPart(part, avatar.grain === true);

  // every joint angle, by name; `c` is where it is now, `w` where the pose wants it
  const N = ['legL', 'legR', 'kneeL', 'kneeR', 'armLx', 'armRx', 'armLz', 'armRz', 'elbL', 'elbR', 'tx', 'ty', 'tz', 'hx', 'hy', 'hz', 'sink'];
  const c = {}, w = {};
  for (const n of N) c[n] = 0;
  let wasGrounded = true, landT = 0, idleT = 0;

  function update(dt, t, st) {
    for (const n of N) w[n] = 0;
    const { mode = 'walk', walking = false, stride = 0, speed = 0, grounded = true, vy = 0 } = st;
    const sn = Math.sin(stride), cs = Math.cos(stride);
    let rate = 14;
    if (grounded && !wasGrounded && mode === 'walk') landT = 0.24;
    wasGrounded = grounded;
    landT = Math.max(0, landT - dt);
    idleT = walking || !grounded || st.swing > 0 || st.dashing ? 0 : idleT + dt;

    if (mode === 'car') { // sitting at the wheel
      w.legL = w.legR = -1.25; w.kneeL = w.kneeR = 1.2;
      w.armLx = w.armRx = -1.05; w.elbL = w.elbR = -0.45;
      w.armLz = -0.12; w.armRz = 0.12;
      w.tx = -0.06; w.hy = Math.sin(t * 0.7) * 0.12;
    } else if (mode === 'skate') { // low on the board, arms out for balance
      const sway = Math.sin(t * 2.2) * 0.12;
      w.legL = -0.35; w.legR = -0.15; w.kneeL = 0.75; w.kneeR = 0.55;
      w.armLx = -0.25 + sway; w.armRx = 0.25 - sway; w.armLz = -0.95; w.armRz = 0.95;
      w.elbL = w.elbR = -0.25;
      w.tx = 0.22; w.ty = 0.35; w.hy = -0.3;
    } else if (!grounded) { // in the air: tuck on the way up, reach for the ground on the way down
      const up = vy > 0 ? 1 : 0;
      w.legL = up ? -0.75 : -0.25; w.kneeL = up ? 1.25 : 0.35;
      w.legR = up ? -0.2 : 0.2; w.kneeR = up ? 0.95 : 0.5;
      w.armLx = w.armRx = up ? -0.5 : -1.2;
      w.armLz = up ? -0.5 : -1.15; w.armRz = -w.armLz;
      w.elbL = w.elbR = -0.3;
      w.tx = up ? 0.1 : -0.06; w.hx = up ? -0.15 : 0.18;
      rate = 16;
    } else if (walking) {
      const run = Math.min(1, speed / 7); // 0 at a stroll, 1 flat out
      const A = 0.6 + 0.3 * run;
      w.legL = sn * A; w.legR = -sn * A;
      // a knee folds while its leg comes forward, and straightens to plant
      w.kneeL = 0.1 + (0.85 + 0.4 * run) * Math.max(0, -cs);
      w.kneeR = 0.1 + (0.85 + 0.4 * run) * Math.max(0, cs);
      w.armLx = -sn * (0.55 + 0.35 * run); w.armRx = sn * (0.55 + 0.35 * run);
      w.elbL = -(0.3 + 0.55 * run + 0.4 * Math.max(0, sn));
      w.elbR = -(0.3 + 0.55 * run + 0.4 * Math.max(0, -sn));
      w.armLz = -0.06; w.armRz = 0.06;
      w.tx = 0.06 + 0.16 * run; w.ty = sn * 0.16; w.tz = cs * 0.035;
      w.hy = -sn * 0.12; w.hx = -0.04 * run;
      rate = 20;
    } else { // standing: breathing, shifting weight, looking around after a while
      const br = Math.sin(t * 1.9);
      w.tx = 0.015 + br * 0.012; w.tz = Math.sin(t * 0.55) * 0.025;
      w.armLz = -0.07 - br * 0.02; w.armRz = 0.07 + br * 0.02;
      w.armLx = Math.sin(t * 0.9) * 0.04; w.armRx = -w.armLx;
      w.elbL = w.elbR = -0.14 - br * 0.02;
      w.kneeL = 0.05 + Math.max(0, Math.sin(t * 0.55)) * 0.08; w.kneeR = 0.05 + Math.max(0, -Math.sin(t * 0.55)) * 0.08;
      if (idleT > 2.5) { w.hy = Math.sin(t * 0.43) * 0.38 + Math.sin(t * 0.97) * 0.1; w.hx = Math.sin(t * 0.31) * 0.07; w.ty = w.hy * 0.18; }
      rate = 9;
    }

    if (mode === 'walk') {
      if (landT > 0 && grounded) { // touching down: the knees take it
        const k = landT / 0.24;
        w.legL -= 0.5 * k; w.legR -= 0.5 * k; w.kneeL += 1.0 * k; w.kneeR += 1.0 * k;
        w.tx += 0.28 * k; w.armLx += 0.5 * k; w.armRx += 0.5 * k; w.armLz -= 0.4 * k; w.armRz += 0.4 * k;
        rate = 26;
      }
      if (st.dashing && !st.lunging) { // a dodge: thrown forward, arms trailing
        w.tx = 0.62; w.hx = -0.4;
        w.armLx = w.armRx = 1.15; w.elbL = w.elbR = -0.15; w.armLz = -0.25; w.armRz = 0.25;
        w.legL = -0.85; w.kneeL = 0.35; w.legR = 0.75; w.kneeR = 0.95;
        rate = 30;
      }
      if (st.lunging) { // running at a Glitch, weapon up over the shoulder
        w.armLx = -2.45; w.elbL = -0.75; w.armLz = 0.1;
        w.armRx = 0.85; w.elbR = -0.55;
        w.tx = 0.34; w.ty = -0.38; w.hy = 0.3; w.hx = -0.2;
        rate = 26;
      } else if (st.swing > 0) {
        const k = Math.min(1, st.swing / (st.swingLen || 0.22)); // 1 as it starts, 0 as it lands
        if (st.aiming) { // a shot: arm straight out, the other hand steadying, a little kick
          w.armLx = -1.57 - k * 0.28; w.elbL = 0; w.armLz = 0.12;
          w.armRx = -1.25; w.armRz = -0.55; w.elbR = -0.55;
          w.ty = 0.3; w.hy = -0.26; w.tx = -0.05 * k;
        } else { // a chop: wound up behind the shoulder, then the whole body turns into it
          const hit = 1 - k;
          w.armLx = -2.75 * k + 0.35; w.elbL = -1.15 * k - 0.05; w.armLz = 0.25 * k;
          w.armRx = 0.75 * hit - 0.2 * k; w.elbR = -0.6; w.armRz = 0.2;
          w.ty = -0.55 * k + 0.6 * hit; w.tx = 0.08 + 0.34 * hit; w.hy = -(w.ty * 0.55); w.hx = -0.1 * hit;
          w.legL = -0.55 * hit; w.kneeL = 0.3 * hit; w.legR = 0.4 * hit; w.kneeR = 0.25 + 0.2 * hit;
        }
        rate = 34;
      }
      if (st.wave) { // gm: the forearm does the waving
        w.armLx = -2.65; w.armLz = -0.25 + Math.sin(t * 15) * 0.22; w.elbL = -0.45 + Math.sin(t * 15) * 0.4;
        w.hz = 0.14; w.ty += 0.12;
        rate = 22;
      }
    }

    const a = Math.min(1, dt * rate);
    for (const n of N) if (n !== 'sink') c[n] += (w[n] - c[n]) * a;
    // keep the lower foot on the ground however the legs are bent
    const foot = (leg, knee) => SEG * (1 - Math.cos(leg)) + SEG * (1 - Math.cos(leg + knee));
    const sink = grounded && mode !== 'car' ? Math.min(foot(c.legL, c.kneeL), foot(c.legR, c.kneeR)) : 0;
    c.sink += (sink - c.sink) * Math.min(1, dt * 24);

    avatar.legs[0].rotation.x = c.legL; avatar.legs[1].rotation.x = c.legR;
    shins[0].rotation.x = c.kneeL; shins[1].rotation.x = c.kneeR;
    avatar.legs[0].position.y = avatar.legs[1].position.y = HIP - c.sink;
    avatar.arms[0].rotation.set(c.armLx, 0, c.armLz); avatar.arms[1].rotation.set(c.armRx, 0, c.armRz);
    fore[0].rotation.x = c.elbL; fore[1].rotation.x = c.elbR;
    torso.position.y = HIP - c.sink;
    torso.rotation.set(c.tx, c.ty, c.tz);
    head.rotation.set(c.hx, c.hy, c.hz);
  }

  return { torso, head, shins, fore, hand: fore[0], elbowY: ELBOW, update };
}
