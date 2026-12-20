// Combat for Game Mode: Glitches at the River Quarry, the Night Shift on your plot, and the Rift.
//
// Core loop: mine and craft to arm yourself and fortify your plot; Glitches come for the quarry, your plot and
// the city; beating them drops Cores (only fights drop them), which make the best weapons and armor and score
// season points. Losing a Night Shift breaks structures, and you repair them with silicon and chips.
//
// Everything a player does goes through play.js (input, movement, camera); this file owns enemies, weapons,
// health, waves and the combat HUD. Numbers are tuned constants at the top.
import * as THREE from 'three';
import { WEAPON_DMG } from './game-world.js';
import { MODES, waveMix, scoreRun } from './season-rules.js';

const QUARRY = { x: 17, z: 0, r: 12, leash: 18 }; // your plot and the Chip Fab stay outside it: building is calm
const PLOT_C = { x: 24, z: 8 };
const NIGHT_SPAWNS = [[24, -5], [37, 8], [24, 21], [11, 8]];
const ARENA_R = 17;
const REGEN_DELAY = 5; // seconds out of a fight before HP comes back
const REGEN_RATE = 6; // HP per second

const TYPES = {
  bug: { name: 'Rug Bug', hp: 30, speed: 3.3, dmg: 8, reach: 1.5, windup: 0.45, cd: 1.3, color: 0xff3b5c, size: 0.75, loot: [2, 5, 0, 1, 0.03], xp: 4 },
  wisp: { name: 'FUD Wisp', hp: 22, speed: 2.5, dmg: 7, reach: 9, ranged: true, windup: 0.7, cd: 2.4, color: 0xa855f7, size: 0.62, fly: 1.4, loot: [1, 3, 1, 2, 0.05], xp: 5 },
  golem: { name: 'Gas Golem', hp: 130, speed: 1.7, dmg: 18, reach: 2.0, windup: 0.85, cd: 2.1, color: 0xf59e0b, size: 1.35, loot: [6, 10, 2, 4, 0.3], xp: 14 },
  boss: { name: 'The Rugger', hp: 1100, speed: 2.1, dmg: 20, reach: 2.6, windup: 0.75, cd: 1.5, color: 0xff1744, size: 2.5, boss: true, loot: [40, 60, 20, 30, 1], xp: 150 },
};
const WEAPONS = {
  pickaxe: { label: 'Pickaxe', cd: 0.42, range: 2.5, arc: 1.15 },
  blaster: { label: 'Blaster', cd: 0.3, range: 16, ammo: 1 },
  arc: { label: 'Arc Staff', cd: 0.85, range: 12, energy: 5, chain: 3 },
};
const KILL_ENERGY = 4; // fighting keeps the Arc Staff and the dash going
const DASH = { energy: 12, time: 0.17, speed: 26, iframes: 0.32, cd: 0.6 };

const rnd = (a, b) => a + Math.random() * (b - a);
const irnd = (a, b) => Math.floor(rnd(a, b + 1));

function box(w, h, d, color, emissive = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color, emissive }));
  m.castShadow = true;
  return m;
}

// A Glitch: a voxel body that flickers, two eyes, a health bar that faces the camera.
function makeGlitch(type) {
  const T = TYPES[type];
  const g = new THREE.Group();
  const s = T.size;
  const body = box(s, s * (type === 'golem' ? 1.15 : 0.85), s, T.color, 0x220008);
  body.position.y = s * 0.45 + (T.fly || 0);
  g.add(body);
  const eyeL = box(s * 0.18, s * 0.18, 0.05, 0xffffff, 0xffffff); eyeL.position.set(-s * 0.2, s * 0.15, s * 0.51);
  const eyeR = eyeL.clone(); eyeR.position.x = s * 0.2;
  body.add(eyeL, eyeR);
  const shard = box(s * 0.35, s * 0.35, s * 0.35, 0xf0abfc, 0x6b21a8); shard.position.set(s * 0.45, s * 0.45, 0);
  body.add(shard);
  if (type === 'bug' || type === 'golem') for (const sx of [-1, 1]) { const leg = box(s * 0.2, s * 0.35, s * 0.2, 0x7f1d1d); leg.position.set(sx * s * 0.32, -s * 0.5, 0); body.add(leg); }
  if (type === 'boss') {
    const crown = box(s * 0.7, s * 0.22, s * 0.7, 0xffc83d, 0x6b4f00); crown.position.y = s * 0.55; body.add(crown);
    const label = box(s * 0.9, s * 0.25, 0.06, 0x111111); label.position.set(0, -s * 0.1, s * 0.52); body.add(label);
  }
  const barBg = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.12), new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.75, depthWrite: false }));
  const bar = new THREE.Mesh(new THREE.PlaneGeometry(1, 0.12), new THREE.MeshBasicMaterial({ color: type === 'boss' ? 0xffc83d : 0xff3b5c, depthWrite: false }));
  bar.position.z = 0.001;
  const barG = new THREE.Group(); barG.add(barBg, bar);
  barG.position.y = body.position.y + s * 0.75 + 0.35;
  barG.scale.setScalar(type === 'boss' ? 2.4 : Math.max(0.8, s));
  barG.renderOrder = 4;
  g.add(barG);
  return { group: g, body, shard, bar, barG };
}

export function createCombat({ city, scene, cam, hud, world, toast, audio, getPlayer, season, hooks = {} }) {
  const fx = audio?.fx || {};
  const enemies = [];
  const shots = []; // enemy orbs and player bolts
  const bursts = [];
  const nums = [];
  let active = false;
  let hp = 100, maxHp = 100, lastHurt = -99, iframes = 0, dead = false, respawnT = 0;
  let cd = 0, dashT = 0, dashCd = 0, swingT = 0, trauma = 0, hitstop = 0, clock = 0;
  const dashDir = new THREE.Vector2();
  let quarryCd = 2, quarryKills = 0, killBatch = 0, killSendT = 0;
  let run = null; // { mode, wave, kills, startedAt, runId, waveT, spawnQueue, boss, between, structures }
  const tmp = new THREE.Vector3();

  // ---------- the Rift arena: a platform floating in a purple void, drawn only while you're in it ----------
  const arena = new THREE.Group();
  arena.visible = false;
  const pillars = [];
  {
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(ARENA_R + 1, ARENA_R - 1, 1.2, 48), new THREE.MeshLambertMaterial({ color: 0x4c3fa8, emissive: 0x1a1450 }));
    floor.position.y = -0.6; floor.receiveShadow = true; arena.add(floor);
    const grid = new THREE.Mesh(new THREE.RingGeometry(ARENA_R - 0.1, ARENA_R + 0.5, 48), new THREE.MeshBasicMaterial({ color: 0xc026d3, side: THREE.DoubleSide }));
    grid.rotation.x = -Math.PI / 2; grid.position.y = 0.02; arena.add(grid);
    for (const r of [4, 8, 12]) { // rings on the floor: you can read distance at a glance
      const line = new THREE.Mesh(new THREE.RingGeometry(r - 0.06, r + 0.06, 48), new THREE.MeshBasicMaterial({ color: 0x8b7ff0, transparent: true, opacity: 0.5, side: THREE.DoubleSide }));
      line.rotation.x = -Math.PI / 2; line.position.y = 0.015; arena.add(line);
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      const pillar = box(1.2, 5 + (i % 2) * 2, 1.2, 0x5b4fc7, 0x2e1065);
      pillar.position.set(Math.cos(a) * (ARENA_R + 0.2), 2.5, Math.sin(a) * (ARENA_R + 0.2)); arena.add(pillar);
      const crystal = box(0.7, 0.7, 0.7, 0xf0abfc, 0xa21caf); crystal.position.set(pillar.position.x, 6 + (i % 2) * 2, pillar.position.z); crystal.rotation.set(0.6, a, 0.6); arena.add(crystal);
      pillars.push(pillar, crystal);
    }
    for (let i = 0; i < 40; i++) { // floating debris
      const d = box(rnd(0.4, 1.6), rnd(0.4, 1.6), rnd(0.4, 1.6), i % 3 ? 0x312e81 : 0x86198f, 0x1e0533);
      const a = rnd(0, Math.PI * 2), r = rnd(ARENA_R + 6, ARENA_R + 40);
      d.position.set(Math.cos(a) * r, rnd(-14, 18), Math.sin(a) * r); d.rotation.set(rnd(0, 3), rnd(0, 3), 0); arena.add(d);
    }
    const sky = new THREE.Mesh(new THREE.SphereGeometry(160, 24, 12), new THREE.MeshBasicMaterial({ color: 0x14052e, side: THREE.BackSide, fog: false }));
    arena.add(sky);
    arena.add(new THREE.HemisphereLight(0xf3e8ff, 0x4338ca, 2));
    scene.add(arena);
  }

  // ---------- landmarks in the city: the Rift tear by the soccer field, the Night Shift beacon by your plot ----------
  const portal = new THREE.Group();
  {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.7, 0.22, 8, 28), new THREE.MeshBasicMaterial({ color: 0xc026d3 }));
    const core = new THREE.Mesh(new THREE.CircleGeometry(1.55, 28), new THREE.MeshBasicMaterial({ color: 0x2e1065, transparent: true, opacity: 0.85, side: THREE.DoubleSide }));
    const glow = new THREE.Mesh(new THREE.CircleGeometry(0.9, 20), new THREE.MeshBasicMaterial({ color: 0xf0abfc, transparent: true, opacity: 0.5, side: THREE.DoubleSide }));
    glow.position.z = 0.02;
    portal.add(ring, core, glow);
    for (let i = 0; i < 8; i++) { const sh = box(0.25, 0.25, 0.25, 0xf0abfc, 0xa21caf); sh.userData.a = (i / 8) * Math.PI * 2; portal.add(sh); }
    portal.position.set(-24, 2.1, -13.6);
    portal.userData.glow = glow;
    city.root.add(portal);
  }
  const beacon = new THREE.Group();
  {
    const base = box(0.9, 0.4, 0.9, 0x334155);
    const pole = box(0.25, 2.2, 0.25, 0x1e293b); pole.position.y = 1.3;
    const lamp = box(0.55, 0.55, 0.55, 0xef4444, 0x7f1d1d); lamp.position.y = 2.6;
    beacon.add(base, pole, lamp);
    beacon.userData.lamp = lamp;
    beacon.position.set(26.2, 0.2, 4);
    city.root.add(beacon);
  }
  function animateLandmarks(t) {
    if (run?.mode === 'rift') { // a pillar between the camera and you steps aside
      const { pos } = getPlayer();
      const reach = Math.hypot(cam.position.x - pos.x, cam.position.z - pos.z) + 3;
      for (const m of pillars) m.visible = Math.hypot(cam.position.x - m.position.x, cam.position.z - m.position.z) > reach;
    }
    portal.visible = !run || run.mode !== 'rift';
    portal.rotation.y = Math.sin(t * 0.4) * 0.25;
    portal.userData.glow.scale.setScalar(0.85 + Math.sin(t * 3) * 0.15);
    for (const c of portal.children) if (c.userData.a != null) { const a = c.userData.a + t * 1.2; c.position.set(Math.cos(a) * 2.1, Math.sin(a) * 2.1, 0); c.rotation.set(t, a, 0); }
    beacon.userData.lamp.material.emissive.setHex(run?.mode === 'night' ? ((t * 4) % 1 < 0.5 ? 0xff0000 : 0x330000) : 0x7f1d1d);
  }

  // ---------- telegraph rings (boss slam) and bolt lines ----------
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xff1744, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false });
  const slamRing = new THREE.Mesh(new THREE.RingGeometry(0.2, 1, 40), ringMat);
  slamRing.rotation.x = -Math.PI / 2; slamRing.visible = false;
  const lineMat = new THREE.LineBasicMaterial({ color: 0xc4b5fd });
  const zapLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), lineMat);
  zapLine.visible = false; zapLine.frustumCulled = false;
  let zapT = 0;
  const rootFor = () => (run?.mode === 'rift' ? arena : city.root);
  const attachFx = () => { const r = rootFor(); if (slamRing.parent !== r) r.add(slamRing); if (zapLine.parent !== r) r.add(zapLine); };

  // ---------- HUD ----------
  const bar = document.createElement('div');
  bar.className = 'cb-bar';
  bar.innerHTML = `
    <div class="cb-hp"><i></i><b>100 / 100</b></div>
    <div class="cb-en"><i></i></div>
    <div class="cb-row"><span class="cb-weapon"></span><span class="cb-kits"></span><span class="cb-cores"></span></div>`;
  const banner = document.createElement('div');
  banner.className = 'cb-banner'; banner.hidden = true;
  const bossBar = document.createElement('div');
  bossBar.className = 'cb-boss'; bossBar.hidden = true;
  bossBar.innerHTML = '<span>THE RUGGER</span><div><i></i></div>';
  const runBox = document.createElement('div');
  runBox.className = 'cb-run'; runBox.hidden = true;
  const pad = document.createElement('div');
  pad.className = 'cb-pad';
  pad.innerHTML = `
    <button type="button" class="cb-btn cb-attack" data-cb="attack" aria-label="Attack">ATTACK<i class="key-hint"> F</i></button>
    <button type="button" class="cb-btn" data-cb="dash" aria-label="Dash">DASH<i class="key-hint"> Q</i></button>
    <button type="button" class="cb-btn" data-cb="swap" aria-label="Switch weapon">SWAP<i class="key-hint"> R</i></button>
    <button type="button" class="cb-btn" data-cb="heal" aria-label="Use a Patch Kit">HEAL<i class="key-hint"> H</i></button>`;
  const numLayer = document.createElement('div');
  numLayer.className = 'cb-nums';
  const veil = document.createElement('div');
  veil.className = 'cb-veil'; veil.hidden = true;
  hud?.append(bar, banner, bossBar, runBox, pad, numLayer, veil);
  let holdAttack = false;
  pad.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('[data-cb]')?.dataset.cb;
    if (!b) return;
    e.preventDefault();
    if (b === 'attack') { holdAttack = true; attack(); }
    if (b === 'dash') dash();
    if (b === 'swap') swapWeapon();
    if (b === 'heal') world.useConsumable('patch-kit');
  });
  const release = () => { holdAttack = false; };
  pad.addEventListener('pointerup', release); pad.addEventListener('pointercancel', release); pad.addEventListener('pointerleave', release);

  let bannerT = 0;
  function say(title, sub = '', secs = 2.4) {
    banner.innerHTML = `<b>${title}</b>${sub ? `<span>${sub}</span>` : ''}`;
    banner.hidden = false; banner.classList.remove('in'); void banner.offsetWidth; banner.classList.add('in');
    bannerT = secs;
  }

  function syncHud() {
    const p = world.getCombatProfile();
    if (p.maxHp !== maxHp) { hp = Math.min(p.maxHp, hp + Math.max(0, p.maxHp - maxHp)); maxHp = p.maxHp; }
    bar.querySelector('.cb-hp i').style.width = `${(hp / maxHp) * 100}%`;
    bar.querySelector('.cb-hp b').textContent = `${Math.ceil(hp)} / ${maxHp}`;
    bar.querySelector('.cb-hp').classList.toggle('low', hp / maxHp < 0.3);
    bar.querySelector('.cb-en i').style.width = `${(p.energy / Math.max(1, p.maxEnergy)) * 100}%`;
    const w = WEAPONS[p.weapon];
    bar.querySelector('.cb-weapon').textContent = `${w.label} Lv.${p.weapons[p.weapon]}${p.weapon === 'blaster' ? ` · ${p.silicon} Si` : ''}${p.overdrive ? ' · 2× DMG' : ''}`;
    bar.querySelector('.cb-kits').textContent = `${p.kits} Kit${p.kits === 1 ? '' : 's'}`;
    bar.querySelector('.cb-cores').textContent = `${p.cores} Core${p.cores === 1 ? '' : 's'}`;
  }

  // ---------- damage numbers ----------
  function pop(x, y, z, text, kind = '') {
    let n = nums.find((q) => q.t <= 0);
    if (!n) { const el = document.createElement('span'); numLayer.appendChild(el); n = { el, t: 0 }; nums.push(n); }
    n.el.className = `cb-num ${kind}`; n.el.textContent = text;
    n.pos = new THREE.Vector3(x, y, z); n.t = 0.9; n.vy = 1.6;
  }
  const shardGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
  const shardMats = new Map();
  function burst(x, y, z, color, n = 8, root = rootFor()) {
    if (!shardMats.has(color)) shardMats.set(color, new THREE.MeshBasicMaterial({ color }));
    for (let i = 0; i < n && bursts.length < 120; i++) {
      const m = new THREE.Mesh(shardGeo, shardMats.get(color));
      m.position.set(x, y, z); root.add(m);
      bursts.push({ m, v: new THREE.Vector3(rnd(-4, 4), rnd(2, 6), rnd(-4, 4)), t: 0.6 });
    }
  }

  // ---------- enemies ----------
  function spawn(type, x, z, extra = {}) {
    const T = TYPES[type];
    const v = makeGlitch(type);
    v.group.position.set(x, 0, z);
    rootFor().add(v.group);
    // later waves bring tougher Glitches; The Rugger's health is set on its own (TYPES.boss), not scaled again on top
    const scale = run && !T.boss ? 1 + (run.wave - 1) * (run.mode === 'rift' ? 0.12 : 0.15) : 1;
    // the first Rift waves hit softer, so a new player with a level 1 pickaxe learns the fight before it turns hard
    const soft = run?.mode === 'rift' ? [0.55, 0.7, 0.85][run.wave - 1] ?? 1 : 1;
    const e = { type, T, ...v, dmg: Math.max(1, Math.round(T.dmg * soft)), hp: Math.round(T.hp * scale), max: Math.round(T.hp * scale), atkT: 0, cdT: rnd(0.3, 1), hitT: 0, spawnT: 0.5, aggro: Boolean(run), ...extra };
    v.group.scale.setScalar(0.01);
    burst(x, 0.6, z, 0xf0abfc, 6);
    enemies.push(e);
    return e;
  }
  function removeEnemy(e) {
    e.group.parent?.remove(e.group);
    e.group.traverse((m) => { if (m.isMesh) { m.geometry.dispose(); m.material.dispose(); } });
    enemies.splice(enemies.indexOf(e), 1);
  }
  function clearEnemies() { while (enemies.length) removeEnemy(enemies[0]); for (const s of shots) s.m.parent?.remove(s.m); shots.length = 0; slamRing.visible = false; }

  function hurtEnemy(e, dmg, { crit = false, knock = 0, from = null } = {}) {
    if (e.hp <= 0) return;
    e.hp -= dmg; e.hitT = 0.12; e.aggro = true;
    const p = e.group.position;
    pop(p.x, p.y + e.T.size + 1.1 + (e.T.fly || 0), p.z, String(Math.round(dmg)), crit ? 'crit' : '');
    if (knock && from && !e.T.boss) { tmp.set(p.x - from.x, 0, p.z - from.z).normalize().multiplyScalar(knock); p.add(tmp); }
    hitstop = Math.max(hitstop, crit ? 0.07 : 0.04);
    trauma = Math.min(1, trauma + (crit ? 0.22 : 0.12));
    fx.hit?.(crit);
    if (e.hp <= 0) kill(e);
  }

  function kill(e) {
    const p = e.group.position;
    burst(p.x, 0.6 + (e.T.fly || 0), p.z, e.T.color, e.T.boss ? 30 : 10);
    fx.kill?.(e.T.boss);
    trauma = Math.min(1, trauma + (e.T.boss ? 0.9 : 0.15));
    const prof = world.getCombatProfile();
    const [s0, s1, c0, c1, coreP] = e.T.loot;
    const mult = prof.lootMult * (run?.mode === 'rift' ? 1.3 : 1);
    const loot = { silicon: irnd(s0, s1) * mult, chips: irnd(c0, c1) * mult, cores: e.T.boss ? 3 : Math.random() < coreP ? 1 : 0, xp: e.T.xp };
    world.grantLoot(loot);
    world.grantEnergy(KILL_ENERGY);
    world.recordKills(1, { boss: Boolean(e.T.boss) });
    pop(p.x, 1.6, p.z, `+${Math.round(loot.silicon)} Si${loot.chips ? ` +${Math.round(loot.chips)} Chips` : ''}`, 'loot');
    if (loot.cores) { pop(p.x, 2.4, p.z, `+${loot.cores} CORE`, 'core'); fx.loot?.(); }
    if (run) { run.kills++; if (e.T.boss) run.boss = true; }
    else { quarryKills++; killBatch++; }
    removeEnemy(e);
    if (e.T.boss) { // the rest go down with it: nobody dies to a leftover bug after beating the boss
      for (const o of enemies) burst(o.group.position.x, 0.6, o.group.position.z, o.T.color, 6);
      clearEnemies();
      if (run) run.queue = [];
      bossBar.hidden = true;
    }
  }

  // ---------- the player ----------
  function hurtPlayer(dmg, src) {
    if (dead || iframes > 0) return;
    hp -= dmg; lastHurt = clock;
    trauma = Math.min(1, trauma + 0.35);
    fx.hurt?.();
    const { pos } = getPlayer();
    pop(pos.x, 2.4, pos.z, `-${dmg}`, 'hurt');
    veil.hidden = false; veil.classList.remove('in'); void veil.offsetWidth; veil.classList.add('in');
    if (src && !src.T?.boss) { tmp.set(pos.x - src.group.position.x, 0, pos.z - src.group.position.z).normalize(); hooks.push?.(tmp.x * 1.2, tmp.z * 1.2); }
    if (hp <= 0) die();
    syncHud();
  }

  function die() {
    hp = 0; dead = true; respawnT = 3;
    world.getCombatProfile();
    if (run?.mode === 'rift') { say('YOU GOT RUGGED', 'The Rift spits you out', 3); endRun(false); return; }
    const lost = world.recordDeath();
    say('YOU GOT RUGGED', lost ? `Dropped ${lost} silicon · back on your feet in 3s` : 'Back on your feet in 3s', 3);
  }

  function heal(n) {
    if (hp >= maxHp) return false;
    hp = Math.min(maxHp, hp + n);
    syncHud();
    return true;
  }

  // nearest enemy in front of you (or anywhere close), for auto-aim
  function target(range, cone = 1.4) {
    const { pos, avatar } = getPlayer();
    const face = avatar?.group.rotation.y ?? 0;
    let best = null, bestScore = Infinity;
    for (const e of enemies) {
      if (e.hp <= 0 || e.spawnT > 0.2) continue;
      const dx = e.group.position.x - pos.x, dz = e.group.position.z - pos.z;
      const d = Math.hypot(dx, dz);
      if (d > range) continue;
      const ang = Math.abs(Math.atan2(Math.sin(Math.atan2(dx, dz) - face), Math.cos(Math.atan2(dx, dz) - face)));
      const score = d + (ang > cone ? 6 : ang * 1.5);
      if (score < bestScore) { bestScore = score; best = e; }
    }
    return best;
  }

  function faceTo(e) {
    const { pos, avatar } = getPlayer();
    if (avatar && e) avatar.group.rotation.y = Math.atan2(e.group.position.x - pos.x, e.group.position.z - pos.z);
  }

  function dmgFor(weapon, lv) {
    const prof = world.getCombatProfile();
    let d = WEAPON_DMG[weapon][Math.max(0, lv - 1)] * (prof.overdrive ? 2 : 1);
    const crit = Math.random() < 0.1;
    if (crit) d *= 1.6;
    return { d, crit };
  }

  function attack() {
    if (!active || dead || cd > 0) return;
    if (getPlayer().mode === 'car') hooks.toWalk?.();
    const prof = world.getCombatProfile();
    const wid = prof.weapon, lv = prof.weapons[wid] || 1, W = WEAPONS[wid];
    const { pos, avatar } = getPlayer();
    if (wid === 'pickaxe') {
      cd = W.cd; swingT = 0.22; fx.swing?.();
      const t = target(W.range + 1.2, 1.6); if (t) faceTo(t);
      const face = avatar?.group.rotation.y ?? 0;
      for (const e of [...enemies]) {
        const dx = e.group.position.x - pos.x, dz = e.group.position.z - pos.z;
        const d = Math.hypot(dx, dz) - e.T.size * 0.4;
        const ang = Math.abs(Math.atan2(Math.sin(Math.atan2(dx, dz) - face), Math.cos(Math.atan2(dx, dz) - face)));
        if (d <= W.range && ang <= W.arc) { const { d: dmg, crit } = dmgFor('pickaxe', lv); hurtEnemy(e, dmg, { crit, knock: 1.1, from: pos }); }
      }
      return;
    }
    const t = target(W.range, 1.8);
    if (wid === 'blaster') {
      if (!world.spendSilicon(W.ammo)) { toast?.('OUT OF SILICON', 'The Blaster burns 1 silicon a shot', 'Mine more, or switch weapons (R)'); cd = 0.5; return; }
      cd = W.cd; fx.shot?.(); swingT = 0.1;
      if (t) faceTo(t);
      const face = avatar?.group.rotation.y ?? 0;
      const dir = t ? new THREE.Vector3(t.group.position.x - pos.x, 0, t.group.position.z - pos.z).normalize() : new THREE.Vector3(Math.sin(face), 0, Math.cos(face));
      const m = box(0.16, 0.16, 0.6, 0x38bdf8, 0x38bdf8);
      m.position.set(pos.x + dir.x * 0.6, 1.2, pos.z + dir.z * 0.6); m.lookAt(m.position.clone().add(dir));
      rootFor().add(m);
      const { d, crit } = dmgFor('blaster', lv);
      shots.push({ m, v: dir.multiplyScalar(30), t: 0.6, mine: true, dmg: d, crit });
      return;
    }
    if (wid === 'arc') {
      if (!t) { cd = 0.2; return; }
      if (!world.spendEnergy(W.energy)) { toast?.('OUT OF ENERGY', 'The Arc Staff runs on Energy', 'Drink a gm Espresso (4)'); cd = 0.5; return; }
      cd = W.cd; fx.zap?.(); swingT = 0.25; faceTo(t);
      const pts = [new THREE.Vector3(pos.x, 1.4, pos.z)];
      let cur = t, dmg = dmgFor('arc', lv);
      const hit = new Set();
      for (let i = 0; i <= W.chain && cur; i++) {
        hit.add(cur);
        pts.push(cur.group.position.clone().setY(1 + (cur.T.fly || 0)));
        hurtEnemy(cur, dmg.d * Math.pow(0.8, i), { crit: dmg.crit && i === 0 });
        let next = null, nd = 5;
        for (const e of enemies) { if (hit.has(e) || e.hp <= 0) continue; const dd = e.group.position.distanceTo(pts[pts.length - 1]); if (dd < nd) { nd = dd; next = e; } }
        cur = next;
      }
      attachFx();
      zapLine.geometry.setFromPoints(pts); zapLine.visible = true; zapT = 0.14;
    }
  }

  function dash() {
    if (!active || dead || dashCd > 0) return;
    if (!world.spendEnergy(DASH.energy)) { toast?.('OUT OF ENERGY', `A dash costs ${DASH.energy} Energy`, ''); return; }
    const { avatar } = getPlayer();
    const face = avatar?.group.rotation.y ?? 0;
    dashDir.set(Math.sin(face), Math.cos(face));
    dashT = DASH.time; dashCd = DASH.cd; iframes = DASH.iframes;
    fx.dash?.();
    syncHud();
  }

  function swapWeapon() {
    const p = world.getCombatProfile();
    const order = ['pickaxe', 'blaster', 'arc'].filter((w) => p.weapons[w] > 0);
    const next = order[(order.indexOf(p.weapon) + 1) % order.length];
    if (next === p.weapon) { toast?.('ONE WEAPON', 'Make a Blaster or an Arc Staff at the Chip Fab', ''); return; }
    world.setWeapon(next);
    syncHud();
  }

  // ---------- the quarry: Glitches gather where silicon is dug ----------
  function quarryDirector(dt) {
    const { pos, mode } = getPlayer();
    const near = Math.hypot(pos.x - QUARRY.x, pos.z - QUARRY.z) < QUARRY.r;
    const prog = world.getProgressionSummary();
    if (!near || !prog.firstShift.mined) {
      if (enemies.length && Math.hypot(pos.x - QUARRY.x, pos.z - QUARRY.z) > QUARRY.leash) clearEnemies(); // walked away: they give up
      return;
    }
    if (mode === 'car') return;
    quarryCd -= dt;
    const kills = world.stats.kills || 0;
    const cap = kills < 3 ? 3 : kills < 30 ? 4 : 5;
    if (quarryCd <= 0 && enemies.length < cap) {
      quarryCd = kills < 3 ? 1.2 : rnd(4, 7);
      const a = rnd(0, Math.PI * 2), r = rnd(6, 10);
      const roll = Math.random();
      const type = kills >= 15 && roll < 0.12 ? 'golem' : kills >= 5 && roll < 0.35 ? 'wisp' : 'bug';
      spawn(type, QUARRY.x + Math.cos(a) * r, QUARRY.z + Math.sin(a) * r * 0.7, { aggro: true }); // they come for whoever is digging
    }
  }

  // ---------- runs: the Night Shift and the Rift ----------
  async function beginRun(mode) {
    if (run) return false;
    clearEnemies();
    run = { mode, wave: 0, kills: 0, boss: false, startedAt: performance.now(), runId: null, waveT: 2.5, queue: [], between: true, broken: new Set(), sHp: new Map(), turretCd: new Map() };
    attachFx();
    hp = maxHp; dead = false; syncHud();
    runBox.hidden = false;
    season?.start(mode).then((r) => { if (run && run.mode === mode) run.runId = r?.runId || null; }).catch(() => {});
    return true;
  }

  function startNight() {
    if (run) return;
    if (!world.plotClaimed) { toast?.('NO PLOT YET', 'Claim your plot and build on it first', 'Walk to MY PLOT'); return; }
    const st = world.getPlotStructures().filter((s) => !s.broken);
    if (!st.length) { toast?.('NOTHING TO DEFEND', 'Build or repair a structure first', 'Turrets and walls help'); return; }
    beginRun('night');
    for (const s of st) run.sHp.set(s.slot, (s.id === 'wall' ? 150 : 70) * s.lv);
    say('NIGHT SHIFT', 'Glitches are coming for your plot. Hold 5 waves.', 3);
    fx.warn?.();
    hooks.onNight?.(true);
  }

  function enterRift() {
    if (run) return;
    beginRun('rift');
    arena.visible = true;
    hooks.onEnterRift?.(arena, new THREE.Vector3(0, 0, 6));
    attachFx();
    say('THE RIFT', '6 waves, then The Rugger. Dying ends the run.', 3);
    fx.warn?.();
  }

  function queueWave() {
    run.wave++;
    const [bugs, wisps, golems] = waveMix(run.mode, run.wave);
    const list = [...Array(bugs).fill('bug'), ...Array(wisps).fill('wisp'), ...Array(golems).fill('golem')];
    if (run.mode === 'rift' && run.wave === MODES.rift.bossWave) list.unshift('boss');
    run.queue = list.sort(() => Math.random() - 0.5);
    if (run.mode === 'rift' && run.wave === MODES.rift.bossWave) run.queue.unshift(run.queue.splice(run.queue.indexOf('boss'), 1)[0]);
    run.spawnT = 0; run.between = false;
    const boss = run.queue[0] === 'boss';
    say(boss ? 'THE RUGGER' : `WAVE ${run.wave}`, boss ? 'It wants your bags. Watch for the red ring.' : `${list.length} Glitches`, 2);
    fx.wave?.();
  }

  function spawnPoint() {
    if (run.mode === 'rift') { const a = rnd(0, Math.PI * 2); return [Math.cos(a) * (ARENA_R - 2), Math.sin(a) * (ARENA_R - 2)]; }
    const [x, z] = NIGHT_SPAWNS[irnd(0, NIGHT_SPAWNS.length - 1)];
    return [x + rnd(-2, 2), z + rnd(-2, 2)];
  }

  function runDirector(dt) {
    const m = MODES[run.mode];
    const box2 = `<b>${m.label.toUpperCase()}</b><span>Wave ${Math.max(1, run.wave)} / ${m.waves}</span><span>${run.kills} cleared</span>${run.mode === 'rift' ? '<button type="button" data-leave>Leave</button>' : '<button type="button" data-leave>Give up</button>'}`;
    if (run.boxHtml !== box2) { run.boxHtml = box2; runBox.innerHTML = box2; } // redrawing every frame would eat the click on the button
    if (run.between) {
      run.waveT -= dt;
      if (run.waveT <= 0) {
        if (run.wave >= m.waves) { endRun(true); return; }
        queueWave();
      }
      return;
    }
    run.spawnT -= dt;
    if (run.queue.length && run.spawnT <= 0) {
      const type = run.queue.shift();
      const [x, z] = type === 'boss' ? [0, -ARENA_R + 5] : spawnPoint();
      const e = spawn(type, x, z, { aggro: true });
      if (type === 'boss') { e.summoned = 0; bossBar.hidden = false; }
      run.spawnT = type === 'boss' ? 2.5 : run.mode === 'night' ? 0.9 : run.wave <= 2 ? 1.3 : 0.6; // early waves trickle in
    }
    if (!run.queue.length && !enemies.length) {
      run.between = true; run.waveT = 4;
      const left = m.waves - run.wave;
      // a breather between waves: health doesn't come back on its own during a run
      const healed = left > 0 && !dead ? Math.round(Math.min(maxHp - hp, maxHp * 0.3)) : 0;
      if (healed > 0) heal(healed);
      if (left > 0) say(`WAVE ${run.wave} CLEAR`, `${left} to go${healed > 0 ? ` · +${healed} HP` : ''}`, 2);
    }
    if (run.mode === 'night') nightDefense(dt);
  }

  // turrets shoot, walls soak, Glitches break what they reach
  function nightDefense(dt) {
    for (const s of world.getPlotStructures()) {
      if (s.broken || run.broken.has(s.slot) || s.id !== 'turret') continue;
      const cdT = (run.turretCd.get(s.slot) || 0) - dt;
      run.turretCd.set(s.slot, cdT);
      let best = null, bd = 7 + s.lv;
      for (const e of enemies) { const d = Math.hypot(e.group.position.x - s.x, e.group.position.z - s.z); if (d < bd) { bd = d; best = e; } }
      if (s.head && best) s.head.rotation.y = Math.atan2(best.group.position.x - s.x, best.group.position.z - s.z);
      if (best && cdT <= 0) {
        run.turretCd.set(s.slot, 1.0 - s.lv * 0.18);
        const dir = new THREE.Vector3(best.group.position.x - s.x, 0, best.group.position.z - s.z).normalize();
        const m = box(0.14, 0.14, 0.5, 0xfca5a5, 0xef4444);
        m.position.set(s.x, 1.6, s.z); m.lookAt(m.position.clone().add(dir));
        city.root.add(m);
        shots.push({ m, v: dir.multiplyScalar(24), t: 0.5, mine: true, dmg: 7 + s.lv * 4, crit: false, turret: true });
        fx.shot?.();
      }
    }
    const alive = world.getPlotStructures().filter((s) => !s.broken && !run.broken.has(s.slot) && s.id !== 'wall');
    if (!alive.length) endRun(false);
  }

  function breakStructure(slot) {
    if (run.broken.has(slot)) return;
    run.broken.add(slot);
    const s = world.getPlotStructures().find((x) => x.slot === slot);
    if (s) { burst(s.x, 1, s.z, 0x78716c, 14, city.root); s.group.visible = false; }
    trauma = Math.min(1, trauma + 0.4);
    fx.kill?.(true);
    toast?.('STRUCTURE DOWN', s ? s.id.replace('-', ' ').toUpperCase() : 'A structure broke', 'Repair it after the shift');
  }

  async function endRun(won, { left = false } = {}) {
    if (!run) return;
    const r = run;
    run = null;
    const waves = r.between ? r.wave : Math.max(0, r.wave - 1); // a cleared wave counts, also when you leave right after it
    won = won || waves >= MODES[r.mode].waves;
    const durationMs = performance.now() - r.startedAt;
    const local = scoreRun({ mode: r.mode, kills: r.kills, waves, boss: r.boss, durationMs });
    const points = local.ok ? local.points : 0;
    clearEnemies();
    bossBar.hidden = true; runBox.hidden = true;
    if (r.mode === 'night') {
      if (r.broken.size) world.breakStructures([...r.broken]);
      if (won) world.grantLoot({ silicon: 30, chips: 25, cores: 2, xp: 160 });
      hooks.onNight?.(false);
    }
    if (r.mode === 'rift' && won) world.grantLoot({ silicon: 40, chips: 30, cores: 1, xp: 220 });
    world.recordRun({ mode: r.mode, waves, won, points });
    // back in the city at once; the server's answer can take its time
    if (r.mode === 'rift') {
      arena.visible = false;
      hooks.onExitRift?.();
    }
    attachFx();
    dead = false; hp = maxHp; syncHud();
    let counted = null;
    if (r.runId) counted = await Promise.race([season?.finish(r.runId, { kills: r.kills, waves, boss: r.boss }).catch(() => null), new Promise((ok) => { setTimeout(() => ok(null), 5000); })]);
    if (active) hooks.onRunEnd?.({ mode: r.mode, won, left: left && !won, waves, kills: r.kills, boss: r.boss, points, broken: r.broken.size, counted });
  }

  runBox.addEventListener('click', (e) => { if (e.target.closest('[data-leave]') && run) endRun(false, { left: true }); });

  // ---------- the frame ----------
  function update(dt, t, { locked = false } = {}) {
    if (!active) return;
    animateLandmarks(t);
    if (locked) return; // a window is open: the fight waits
    clock += dt;
    const { pos } = getPlayer();
    if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) banner.hidden = true; }
    cd = Math.max(0, cd - dt); dashCd = Math.max(0, dashCd - dt); iframes = Math.max(0, iframes - dt); swingT = Math.max(0, swingT - dt);
    if (dashT > 0) dashT -= dt;
    trauma = Math.max(0, trauma - dt * 1.6);
    if (zapT > 0) { zapT -= dt; if (zapT <= 0) zapLine.visible = false; }
    if (holdAttack && !locked) attack();

    if (dead) {
      respawnT -= dt;
      if (respawnT <= 0) { dead = false; hp = maxHp; hooks.respawn?.(run?.mode === 'night' ? [PLOT_C.x, PLOT_C.z + 4] : [0, 4]); syncHud(); }
    } else if (clock - lastHurt > REGEN_DELAY && hp < maxHp && !run) { hp = Math.min(maxHp, hp + REGEN_RATE * dt); }

    if (run) runDirector(dt); else quarryDirector(dt);

    // send quarry kills to the city goal in small batches
    killSendT -= dt;
    if (killBatch > 0 && killSendT <= 0) { const n = Math.min(20, killBatch); killBatch -= n; killSendT = 16; season?.kills(n).catch(() => {}); }

    const frozen = hitstop > 0;
    hitstop = Math.max(0, hitstop - dt);
    const edt = frozen ? 0 : dt;
    const camQ = cam.quaternion;
    for (const e of [...enemies]) {
      if (!enemies.includes(e)) continue; // the run ended, or the boss fell, while this loop was going
      const g = e.group, p = g.position;
      if (e.spawnT > 0) { e.spawnT -= dt; g.scale.setScalar(Math.min(1, 1 - e.spawnT / 0.5 + 0.01)); continue; }
      g.scale.setScalar(1);
      e.barG.quaternion.copy(g.quaternion).invert().multiply(camQ); // faces you, whichever way the Glitch is turned
      e.bar.scale.x = Math.max(0.001, e.hp / e.max); e.bar.position.x = -(1 - e.bar.scale.x) / 2;
      e.body.material.emissive.setHex(e.hitT > 0 ? 0xffffff : e.atkT > 0 ? 0x661111 : 0x220008);
      e.hitT -= dt;
      e.shard.position.y = e.T.size * 0.45 + Math.sin(t * 9 + p.x) * 0.08; // the glitch flicker
      if (Math.random() < 0.02) e.shard.position.x = -e.shard.position.x;
      if (e.T.fly) e.body.position.y = e.T.size * 0.45 + e.T.fly + Math.sin(t * 3 + p.z) * 0.2;
      if (!edt) continue;

      // what it goes for: in a Night Shift, structures (walls first) unless you're right there
      let tx = pos.x, tz = pos.z, goal = 'player';
      const dP = Math.hypot(pos.x - p.x, pos.z - p.z);
      if (run?.mode === 'night' && dP > 4) {
        let best = null, bd = Infinity;
        const st = world.getPlotStructures().filter((s) => !s.broken && !run.broken.has(s.slot));
        const walls = st.filter((s) => s.id === 'wall');
        for (const s of (walls.length ? walls : st)) { const d = Math.hypot(s.x - p.x, s.z - p.z); if (d < bd) { bd = d; best = s; } }
        if (best) { tx = best.x; tz = best.z; goal = best; }
      }
      if (!run && !e.aggro && dP < 9) e.aggro = true;
      if (!run && !e.aggro) { p.x += Math.sin(t * 0.7 + p.z) * edt * 0.6; p.z += Math.cos(t * 0.6 + p.x) * edt * 0.6; continue; }
      const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz) || 1;
      g.rotation.y = Math.atan2(dx, dz);
      const reach = e.T.reach + (goal === 'player' ? 0 : 0.9);
      e.cdT -= edt;
      if (e.atkT > 0) {
        e.atkT -= edt;
        e.body.scale.setScalar(1 + (1 - Math.min(1, e.atkT / e.T.windup)) * 0.25);
        if (e.T.boss && e.slam) { slamRing.position.set(p.x, 0.05, p.z); slamRing.scale.setScalar(4.1 * (1 - Math.max(0, e.atkT)) + 0.3); }
        if (e.atkT <= 0) {
          e.body.scale.setScalar(1); e.cdT = e.T.cd;
          if (e.T.boss && e.slam) { slamRing.visible = false; trauma = Math.min(1, trauma + 0.6); burst(p.x, 0.3, p.z, 0xff1744, 16); if (dP < 4.4) hurtPlayer(26, e); e.slam = false; }
          else if (e.T.ranged) {
            const dir = new THREE.Vector3(dx, 0, dz).normalize();
            const m = box(0.35, 0.35, 0.35, 0xe879f9, 0xa21caf);
            m.position.set(p.x, 1.2 + (e.T.fly || 0) * 0.5, p.z); rootFor().add(m);
            shots.push({ m, v: dir.multiplyScalar(goal === 'player' ? 7.5 : 9), t: 2.4, dmg: e.dmg, goal });
          } else if (goal === 'player') { if (dP < e.T.reach * 1.25) hurtPlayer(e.dmg, e); }
          else if (Math.hypot(goal.x - p.x, goal.z - p.z) < reach + 0.6) {
            const left = (run.sHp.get(goal.slot) || 0) - e.dmg;
            run.sHp.set(goal.slot, left);
            burst(goal.x, 1, goal.z, 0x94a3b8, 3, city.root);
            if (left <= 0) breakStructure(goal.slot);
          }
        }
        continue;
      }
      if (d > reach) {
        const sp = e.T.speed * (run?.mode === 'rift' ? 1 + run.wave * 0.06 : 1);
        p.x += (dx / d) * sp * edt; p.z += (dz / d) * sp * edt;
        if (run?.mode === 'rift') { const r = Math.hypot(p.x, p.z); if (r > ARENA_R - 0.5) { p.x *= (ARENA_R - 0.5) / r; p.z *= (ARENA_R - 0.5) / r; } }
      } else if (e.cdT <= 0) {
        e.atkT = e.T.windup;
        if (e.T.boss) {
          e.slam = Math.random() < 0.45;
          if (e.slam) { e.atkT = 1.0; attachFx(); slamRing.visible = true; fx.warn?.(); }
          const frac = e.hp / e.max;
          if ((frac < 0.66 && e.summoned === 0) || (frac < 0.33 && e.summoned === 1)) { e.summoned++; for (let i = 0; i < 3; i++) { const [sx, sz] = spawnPoint(); spawn('bug', sx, sz, { aggro: true }); } say('THE RUGGER CALLS FOR HELP', '', 1.6); }
        }
      }
      // ranged ones keep their distance
      if (e.T.ranged && goal === 'player' && dP < 5) { p.x -= (dx / d) * e.T.speed * 0.6 * edt; p.z -= (dz / d) * e.T.speed * 0.6 * edt; }
    }
    if (bossBar && !bossBar.hidden) { const b = enemies.find((x) => x.T.boss); if (b) bossBar.querySelector('i').style.width = `${(b.hp / b.max) * 100}%`; }

    for (const s of [...shots]) {
      if (!shots.includes(s)) continue;
      s.t -= dt;
      s.m.position.addScaledVector(s.v, dt);
      let gone = s.t <= 0;
      if (s.mine) {
        for (const e of enemies) {
          const ep = e.group.position;
          if (Math.hypot(ep.x - s.m.position.x, ep.z - s.m.position.z) < e.T.size * 0.6 + 0.3) { hurtEnemy(e, s.dmg, { crit: s.crit, knock: s.turret ? 0 : 0.4, from: pos }); gone = true; break; }
        }
      } else if (s.goal === 'player') {
        if (Math.hypot(pos.x - s.m.position.x, pos.z - s.m.position.z) < 0.7) { hurtPlayer(s.dmg, null); gone = true; }
      } else if (s.goal && Math.hypot(s.goal.x - s.m.position.x, s.goal.z - s.m.position.z) < 0.9 && run) {
        const left = (run.sHp.get(s.goal.slot) || 0) - s.dmg; run.sHp.set(s.goal.slot, left); if (left <= 0) breakStructure(s.goal.slot); gone = true;
      }
      if (gone) { s.m.parent?.remove(s.m); s.m.geometry.dispose(); s.m.material.dispose(); shots.splice(shots.indexOf(s), 1); }
    }

    for (const b of [...bursts]) {
      b.t -= dt; b.v.y -= 14 * dt; b.m.position.addScaledVector(b.v, dt); b.m.scale.setScalar(Math.max(0.01, b.t / 0.6));
      if (b.t <= 0) { b.m.parent?.remove(b.m); bursts.splice(bursts.indexOf(b), 1); }
    }

    const w = innerWidth, h = innerHeight;
    for (const n of nums) {
      if (n.t <= 0) continue;
      n.t -= dt; n.pos.y += n.vy * dt;
      tmp.copy(n.pos).project(cam);
      if (n.t <= 0 || tmp.z > 1) { n.el.style.opacity = '0'; continue; }
      n.el.style.opacity = String(Math.min(1, n.t * 2));
      n.el.style.transform = `translate(${(tmp.x * 0.5 + 0.5) * w}px, ${(-tmp.y * 0.5 + 0.5) * h}px) translate(-50%, -50%)`;
    }
    if ((clock * 4 | 0) !== ((clock - dt) * 4 | 0)) syncHud();
  }

  return {
    update, attack, dash, swapWeapon, heal, startNight, enterRift, endRun,
    setActive(on) {
      active = on;
      bar.hidden = pad.hidden = !on;
      portal.visible = beacon.visible = on;
      if (!on) { if (run) endRun(false); clearEnemies(); banner.hidden = true; }
      else { maxHp = world.getCombatProfile().maxHp; hp = maxHp; syncHud(); }
    },
    refresh: syncHud,
    // mining is blocked while Glitches are on you
    block() {
      if (run) return 'Finish the fight first';
      const { pos } = getPlayer();
      const n = enemies.filter((e) => e.aggro && e.hp > 0 && Math.hypot(e.group.position.x - pos.x, e.group.position.z - pos.z) < 8).length;
      return n ? `${n} Glitch${n > 1 ? 'es' : ''} on you` : null;
    },
    get dashing() { return dashT > 0; },
    get dashVel() { return dashT > 0 ? { x: dashDir.x * DASH.speed, z: dashDir.y * DASH.speed } : null; },
    get swing() { return swingT; },
    get shake() { return trauma * trauma; },
    get inRift() { return run?.mode === 'rift'; },
    get running() { return run?.mode || null; },
    get dead() { return dead; },
    get arenaRadius() { return ARENA_R - 0.8; },
    get presenceAct() { return run?.mode === 'rift' ? 3 : (enemies.some((e) => e.aggro) ? 2 : 0); },
    get quarryKills() { return quarryKills; },
    ...(import.meta.env?.DEV && { _spawn: spawn, _pop: pop, _fx: burst, _hurt: hurtEnemy }), // local filming
    get _debug() { return import.meta.env?.DEV ? { enemies, run, slamRing, hurtAll: (n) => { for (const e of [...enemies]) if (e.spawnT <= 0) hurtEnemy(e, n); } } : null; },
  };
}
