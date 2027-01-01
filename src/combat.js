// Combat for Game Mode: Glitches at the River Quarry, the Night Shift on your plot, and the Rift.
//
// Core loop: mine and craft to arm yourself and fortify your plot; Glitches come for the quarry, your plot and
// the city; beating them drops Cores (only fights drop them), which make the best weapons and armor and score
// season points. Losing a Night Shift breaks structures, and you repair them with silicon and chips.
//
// Everything a player does goes through play.js (input, movement, camera); this file owns enemies, weapons,
// health, waves and the combat HUD. Numbers are tuned constants at the top.
import * as THREE from 'three';
import { WEAPON_DMG, FAB_RECIPES, SHOP_CATALOG } from './game-world.js';
import { itemSprite } from './items.js';
import { FEEL, feelSettings, buzz } from './juice.js';
import { MODES, waveMix, scoreRun, weekMutation, outbreakAt, cleanTier, MAX_TIER, tierPoints, tierLoot } from './season-rules.js';
import { makeGlitch } from './glitch-models.js';
import { createCombatFx } from './combat-fx.js';
import { createRiftArena } from './rift-arena.js';

const QUARRY = { x: 17, z: 0, r: 12, leash: 18 }; // your plot and the Chip Fab stay outside it: building is calm
const PLOT_C = { x: 24, z: 8 };
const NIGHT_SPAWNS = [[24, -5], [37, 8], [24, 21], [11, 8]];
const ARENA_R = 17;
const REGEN_DELAY = 5; // seconds out of a fight before HP comes back
const REGEN_RATE = 6; // HP per second
const ROOKIE_KILLS = 12; // until then, quarry Glitches hit at half strength: a new player learns the fight first

const TYPES = {
  bug: { name: 'Rug Bug', hp: 30, speed: 3.3, dmg: 8, reach: 1.5, atk: 'bite', windup: 0.45, cd: 1.3, color: 0x9f1239, accent: 0xfbbf24, size: 0.75, loot: [2, 5, 0, 1, 0.03], xp: 4 },
  wisp: { name: 'FUD Wisp', hp: 22, speed: 2.5, dmg: 7, reach: 9, ranged: true, atk: 'orb', windup: 0.7, cd: 2.4, color: 0xa855f7, accent: 0xf0abfc, size: 0.62, fly: 1.4, loot: [1, 3, 1, 2, 0.05], xp: 5 },
  golem: { name: 'Gas Golem', hp: 130, speed: 1.7, dmg: 18, reach: 2.2, atk: 'pound', windup: 0.85, cd: 2.1, color: 0xf59e0b, accent: 0x4ade80, size: 1.35, loot: [6, 10, 2, 4, 0.3], xp: 14 },
  mite: { name: 'Exploit Mite', hp: 26, speed: 5.2, dmg: 16, reach: 1.7, atk: 'fuse', windup: 0.75, cd: 9, color: 0x22d3ee, accent: 0xf8fafc, size: 0.45, loot: [1, 3, 0, 1, 0.04], xp: 5 },
  boss: { name: 'The Rugger', hp: 1100, speed: 2.1, dmg: 20, reach: 2.6, atk: 'slam', windup: 0.75, cd: 1.5, color: 0xff1744, accent: 0xffc83d, size: 2.5, boss: true, loot: [40, 60, 20, 30, 1], xp: 150 },
};
export const GLITCH_TYPES = TYPES; // read by the Item Guide
const POUND_R = 3.0; // the golem's ground pound
const MITE_R = 2.5; // the mite's blast
const SLAM_R = 4.4; // The Rugger's slam
const WEAPONS = {
  pickaxe: { label: 'Pickaxe', cd: 0.42, range: 2.5, arc: 1.15, skill: { name: 'Quake', cd: 8 } }, // Quake runs on its cooldown alone: mining must not leave you without your one big move
  blaster: { label: 'Blaster', cd: 0.3, range: 16, mag: 12, reload: 1.5, skill: { name: 'Overcharge', cd: 8 } }, // its own magazine that reloads itself: shooting never eats the silicon you build with
  arc: { label: 'Arc Staff', cd: 0.85, range: 12, energy: 5, chain: 3, skill: { name: 'Storm', energy: 30, cd: 10 } },
};
const KILL_ENERGY = 4; // fighting keeps the Arc Staff and the dash going
const DASH = { energy: 12, time: 0.17, speed: 26, iframes: 0.32, cd: 0.6 };
const LUNGE = { see: 7.5, max: 5.4, stop: 1.7, cd: 0.9, speed: 11.5 }; // a run you can follow with your eyes, not a blink // the pickaxe's free step toward a Glitch that stands off
const touchy = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
// A swarm: the small Glitches of a wave come as a pack. A pack is worth what one Glitch was (health, damage, loot,
// the kill it counts for are shared out), so the screen fills up and the fight, the score and the loot stay the same.
const PACK = touchy ? { bug: 2, wisp: 1 } : { bug: 3, wisp: 2 };
const PACK_TOUGH = 1.2; // a pack has a little more health in all: one swing often catches two of them

const PUNCH = 0.16; // seconds a Glitch squashes after a hit
const KNOCK_RATE = 11; // how fast a knockback is spent

const rnd = (a, b) => a + Math.random() * (b - a);
const irnd = (a, b) => Math.floor(rnd(a, b + 1));

function box(w, h, d, color, emissive = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color, emissive }));
  m.castShadow = true;
  return m;
}

export function createCombat({ city, scene, cam, hud, world, toast, audio, getPlayer, season, hooks = {} }) {
  const fx = audio?.fx || {};
  const enemies = [];
  const shots = []; // enemy orbs and player bolts
  const nums = [];
  let active = false;
  let hp = 100, maxHp = 100, lastHurt = -99, iframes = 0, dead = false, respawnT = 0;
  let cd = 0, lungeCd = 0, dashT = 0, dashCd = 0, swingT = 0, trauma = 0, hitstop = 0, clock = 0;
  const dashDir = new THREE.Vector2();
  let lunge = null; // { e, lv, spin }: running at a Glitch to hit it
  let quarryCd = 2, quarryKills = 0, killBatch = 0, killSendT = 0, killAcc = 0, enAcc = 0, heat = 0, lowShown = -1;
  let run = null; // { mode, wave, kills, startedAt, runId, waveT, spawnQueue, boss, between, structures }
  const tmp = new THREE.Vector3();

  // ---------- the Rift arena: a slab of the city hanging in a violet void (src/rift-arena.js), drawn only while you're in it ----------
  const rift = createRiftArena({ R: ARENA_R, lite: touchy });
  const arena = rift.group;
  arena.visible = false;
  const pillars = rift.pillars;
  scene.add(arena);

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
    if (arena.visible) rift.update(t);
    portal.visible = !run || run.mode !== 'rift';
    portal.rotation.y = Math.sin(t * 0.4) * 0.25;
    portal.userData.glow.scale.setScalar(0.85 + Math.sin(t * 3) * 0.15);
    for (const c of portal.children) if (c.userData.a != null) { const a = c.userData.a + t * 1.2; c.position.set(Math.cos(a) * 2.1, Math.sin(a) * 2.1, 0); c.rotation.set(t, a, 0); }
    beacon.userData.lamp.material.emissive.setHex(run?.mode === 'night' ? ((t * 4) % 1 < 0.5 ? 0xff0000 : 0x330000) : 0x7f1d1d);
  }

  // ---------- effects, and where they are drawn ----------
  const rootFor = () => (run?.mode === 'rift' ? arena : city.root);
  const vfx = createCombatFx({ cam, rootFor });
  const burst = (x, y, z, color, n = 8, root = rootFor()) => vfx.burst(x, y, z, color, n, root);
  const hazards = []; // gas clouds: { x, z, r, t, tick }
  const timers = []; // delayed hits: { t, fn, tele }
  let comboN = 0, comboT = 0, skillCd = 0, ghostT = 0, hintShown = false, fellBack = '';
  let mag = WEAPONS.blaster.mag, reloadT = 0; // the Blaster's shots left, and the reload running
  let arcBack = false, arcBackT = 0; // the game took the Arc Staff away for lack of Energy: it hands it back
  const mutation = () => (run?.mode === 'rift' ? run.mut : null);

  // ---------- HUD ----------
  const bar = document.createElement('div');
  bar.className = 'cb-bar';
  bar.innerHTML = `
    <div class="cb-meters">
      <div class="cb-meter"><div class="cb-lbl"><span>Health</span><b class="cb-hpn">100 / 100</b></div><div class="cb-hp"><i></i><b>100 / 100</b></div></div>
      <div class="cb-meter"><div class="cb-lbl"><span>Energy</span><b class="cb-enn">100</b><em class="cb-dashn"></em></div><div class="cb-en"><i></i></div></div>
    </div>
    <div class="cb-row"><button type="button" class="cb-weapon" aria-label="Switch weapon"></button><span class="cb-skill"></span><span class="cb-kits"></span><span class="cb-cores"></span></div>
    <div class="cb-hotrow">
      <div class="cb-hot" role="toolbar" aria-label="Weapons and items"></div>
      <div class="cb-acts">
        <button type="button" class="cb-act cb-act-skill" data-act="skill" aria-label="Weapon skill"><kbd>G</kbd><span>Skill</span></button>
        <button type="button" class="cb-act cb-act-dash" data-act="dash" aria-label="Dash"><kbd>Q</kbd><span>Dash</span><small>−${DASH.energy}</small></button>
      </div>
    </div>
    <div class="cb-info"></div>
    <div class="cb-tip" hidden></div>`;
  // The hotbar: every weapon and every consumable in one row. Click one to hold it or use it; hover for what it does.
  const HOT = [
    ...['pickaxe', 'blaster', 'arc'].map((id) => ({ kind: 'weapon', id, r: FAB_RECIPES.find((x) => x.id === id) })),
    ...['patch-kit', 'gm-espresso', 'overclock-core', 'warp-beacon'].map((id) => ({ kind: 'use', id, r: SHOP_CATALOG.find((x) => x.id === id) })),
  ].filter((h) => h.r);
  const HOT_KEYS = { pickaxe: '1', blaster: '2', arc: '3', 'patch-kit': 'H', 'gm-espresso': '4', 'overclock-core': '5', 'warp-beacon': '6' };
  const hot = bar.querySelector('.cb-hot'), tip = bar.querySelector('.cb-tip');
  hot.innerHTML = HOT.map((h, i) => `${h.kind === 'use' && HOT[i - 1]?.kind === 'weapon' ? '<i class="cb-hot-gap"></i>' : ''}<button type="button" class="cb-slot" data-hot="${i}" aria-label="${h.r.name}"><kbd>${HOT_KEYS[h.id] || ''}</kbd>${itemSprite(h.kind === 'weapon' ? h.r.sprite : h.id, 30)}<em></em></button>`).join('');
  const WEAPON_NOTE = {
    pickaxe: ['Close range, costs nothing', 'Three swings in a row end in a spin'],
    blaster: [`Long range · ${WEAPONS.blaster.mag} shots, then it reloads itself`],
    arc: [`Jumps to ${WEAPONS.arc.chain} Glitches · ${WEAPONS.arc.energy} Energy a hit`],
  };
  function tipFor(h) {
    const p = world.getCombatProfile();
    if (h.kind === 'weapon') {
      const lv = p.weapons[h.id] || 0;
      const lines = lv
        ? [`${WEAPON_DMG[h.id][lv - 1]} damage a hit`, ...WEAPON_NOTE[h.id], `Skill: ${WEAPONS[h.id].skill.name}${touchy ? '' : ' (G)'}`, p.weapon === h.id ? 'In your hands' : 'Click to hold it']
        : [...WEAPON_NOTE[h.id], 'Not made yet: Chip Fab (U)'];
      return { name: `${h.r.name}${lv ? ` · Lv.${lv}` : ''}`, lines };
    }
    const n = world.getCollection?.().have.includes(h.id) ? null : 0;
    return { name: h.r.name, lines: [h.r.desc.replace(/\s*\(Key [^)]+\)/, ''), n === 0 ? 'None left: made in the Blueprint Shop or the Chip Fab' : 'Click to use one'] };
  }
  function showTip(i) {
    const h = HOT[i]; if (!h) return;
    const t = tipFor(h);
    tip.innerHTML = `<b></b>${t.lines.map(() => '<span></span>').join('')}`;
    tip.firstChild.textContent = t.name;
    tip.querySelectorAll('span').forEach((el, k) => { el.textContent = t.lines[k]; });
    tip.hidden = false;
  }
  let tipTimer = 0;
  hot.addEventListener('pointerover', (e) => { const b = e.target.closest('[data-hot]'); if (b && e.pointerType === 'mouse') showTip(+b.dataset.hot); });
  hot.addEventListener('pointerout', (e) => { if (e.pointerType === 'mouse') tip.hidden = true; });
  hot.addEventListener('focusin', (e) => { const b = e.target.closest('[data-hot]'); if (b) showTip(+b.dataset.hot); });
  hot.addEventListener('focusout', () => { tip.hidden = true; });
  hot.addEventListener('click', (e) => {
    const b = e.target.closest('[data-hot]'); if (!b) return;
    const h = HOT[+b.dataset.hot];
    if (h.kind === 'weapon') {
      if (world.setWeapon(h.id) !== false) { fellBack = ''; arcBack = false; }
    } else world.useConsumable(h.id);
    syncHud();
    showTip(+b.dataset.hot); // on a touch screen a tap is also how you read what it is
    clearTimeout(tipTimer); tipTimer = setTimeout(() => { if (!hot.matches(':hover')) tip.hidden = true; }, 2200);
    b.blur();
  });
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
    <button type="button" class="cb-btn cb-skillbtn" data-cb="skill" aria-label="Weapon skill">SKILL<i class="key-hint"> G</i></button>
    <button type="button" class="cb-btn" data-cb="dash" aria-label="Dash">DASH<i class="key-hint"> Q</i></button>
    <button type="button" class="cb-btn" data-cb="swap" aria-label="Switch weapon">SWAP<i class="key-hint"> R</i></button>
    <button type="button" class="cb-btn" data-cb="heal" aria-label="Use a Patch Kit">HEAL<i class="key-hint"> H</i></button>`;
  const numLayer = document.createElement('div');
  numLayer.className = 'cb-nums';
  const veil = document.createElement('div');
  veil.className = 'cb-veil'; veil.hidden = true;
  const low = document.createElement('div'); // the edge of the screen goes red as your health runs out
  low.className = 'cb-low';
  const glory = document.createElement('div'); // a gold wash over the screen when you level up
  glory.className = 'cb-glory'; glory.hidden = true;
  // the Rift gate: pick a tier, see this week's mutation
  const gate = document.createElement('div');
  gate.className = 'gm-modal-wrap'; gate.hidden = true;
  document.body.appendChild(gate);
  const aim = document.createElement('div'); // arrows at the edge of the screen toward Glitches you cannot see
  aim.className = 'cb-aim'; aim.setAttribute('aria-hidden', 'true');
  const aimEls = Array.from({ length: 5 }, () => { const i = document.createElement('i'); i.hidden = true; aim.appendChild(i); return i; });
  hud?.append(bar, banner, bossBar, runBox, pad, numLayer, veil, low, glory, aim);
  bar.querySelector('.cb-weapon').addEventListener('click', () => swapWeapon());
  bar.querySelector('.cb-acts').addEventListener('click', (e) => {
    const a = e.target.closest('[data-act]'); if (!a) return;
    if (a.dataset.act === 'skill') skill(); else dash();
    a.blur();
  }); // the weapon chip is the switch, on any screen
  let holdAttack = false; // the Attack button is held down (touch)
  let holdKey = false; // F is held down (keyboard): the same thing, so nobody has to hammer a key
  let attackTapAt = 0;
  pad.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('[data-cb]')?.dataset.cb;
    if (!b) return;
    e.preventDefault();
    if (b === 'attack') { holdAttack = true; attackTapAt = performance.now(); attack(); }
    // Switch sits right under Attack: a thumb that slips mid-fight must not change the weapon
    if (b === 'swap' && (holdAttack || performance.now() - attackTapAt < 400)) return;
    if (b === 'skill') skill();
    if (b === 'dash') dash();
    if (b === 'swap') swapWeapon();
    if (b === 'heal') world.useConsumable('patch-kit');
  });
  const release = () => { holdAttack = false; };
  pad.addEventListener('pointerup', release); pad.addEventListener('pointercancel', release); pad.addEventListener('pointerleave', release);

  let bannerT = 0;
  function say(title, sub = '', secs = 2.4, kind = '') {
    banner.className = `cb-banner ${kind}`;
    banner.innerHTML = `<b>${title}</b>${sub ? `<span>${sub}</span>` : ''}`;
    banner.hidden = false; banner.classList.remove('in'); void banner.offsetWidth; banner.classList.add('in');
    bannerT = secs;
  }

  function syncHud() {
    const p = world.getCombatProfile();
    // nothing to switch to with one weapon: the button only got in the way
    pad.querySelector('[data-cb="swap"]').hidden = ['pickaxe', 'blaster', 'arc'].filter((w) => p.weapons[w] > 0).length < 2;
    if (p.maxHp !== maxHp) { hp = Math.min(p.maxHp, hp + Math.max(0, p.maxHp - maxHp)); maxHp = p.maxHp; }
    bar.querySelector('.cb-hp i').style.width = `${(hp / maxHp) * 100}%`;
    bar.querySelector('.cb-hp b').textContent = `${Math.ceil(hp)} / ${maxHp}`;
    bar.querySelector('.cb-hp').classList.toggle('low', hp / maxHp < 0.3);
    bar.querySelector('.cb-en i').style.width = `${(p.energy / Math.max(1, p.maxEnergy)) * 100}%`;
    bar.querySelector('.cb-hpn').textContent = `${Math.ceil(hp)} / ${maxHp}`;
    bar.querySelector('.cb-enn').textContent = `${Math.floor(p.energy)} / ${p.maxEnergy}`;
    const dashes = Math.floor(p.energy / DASH.energy), dn = bar.querySelector('.cb-dashn');
    dn.textContent = dashes > 0 ? `Dash ×${dashes}` : 'Too low to dash';
    bar.querySelector('.cb-en').classList.toggle('low', dashes < 1);
    dn.classList.toggle('low', dashes < 1);
    bar.querySelector('.cb-act-dash').classList.toggle('low', dashes < 1);
    const w = WEAPONS[p.weapon];
    const many = ['pickaxe', 'blaster', 'arc'].filter((id) => p.weapons[id] > 0).length > 1;
    const wb = bar.querySelector('.cb-weapon');
    wb.textContent = `${many ? '⇄ ' : ''}${w.label} Lv.${p.weapons[p.weapon]}${p.weapon === 'blaster' ? (reloadT > 0 ? ' · Reloading' : ` · ${mag}/${w.mag}`) : ''}${p.overdrive ? ' · 2× DMG' : ''}${many && !touchy ? ' (R)' : ''}`;
    wb.classList.toggle('can-swap', many);
    bar.querySelector('.cb-info').textContent = `${w.label} · Lv.${p.weapons[p.weapon]}${p.weapon === 'blaster' ? (reloadT > 0 ? ' · Reloading' : ` · ${mag}/${w.mag}`) : ''}${p.overdrive ? ' · 2× DMG' : ''}`;
    const as = bar.querySelector('.cb-act-skill');
    as.classList.toggle('cooling', skillCd > 0);
    as.querySelector('span').textContent = skillCd > 0 ? `${Math.ceil(skillCd)}s` : 'Skill';
    as.title = w.skill.name;
    const col = world.getCollection?.(), have = col?.have || [];
    hot.querySelectorAll('[data-hot]').forEach((b) => {
      const h = HOT[+b.dataset.hot];
      const owned = h.kind === 'weapon' ? p.weapons[h.id] > 0 : have.includes(h.id);
      b.classList.toggle('empty', !owned);
      b.classList.toggle('on', h.kind === 'weapon' && p.weapon === h.id);
      b.lastChild.textContent = h.kind === 'weapon' ? (owned ? `${p.weapons[h.id]}` : '') : `${Number(col?.counts?.[h.id] || 0)}`;
    });
    const sk = bar.querySelector('.cb-skill');
    sk.textContent = skillCd > 0 ? `${w.skill.name} ${Math.ceil(skillCd)}s` : `${w.skill.name}${touchy ? '' : ' (G)'}`;
    sk.classList.toggle('ready', skillCd <= 0);
    const sb = pad.querySelector('.cb-skillbtn');
    sb.classList.toggle('cooling', skillCd > 0);
    sb.firstChild.textContent = skillCd > 0 ? String(Math.ceil(skillCd)) : 'SKILL';
    bar.querySelector('.cb-kits').textContent = `${p.kits} Kit${p.kits === 1 ? '' : 's'}`;
    bar.querySelector('.cb-cores').textContent = `${p.cores} Core${p.cores === 1 ? '' : 's'}`;
  }

  // ---------- damage numbers ----------
  function pop(x, y, z, text, kind = '') {
    let n = nums.find((q) => q.t <= 0);
    if (!n) { const el = document.createElement('span'); numLayer.appendChild(el); n = { el, t: 0 }; nums.push(n); }
    n.el.className = `cb-num ${kind}`; n.el.textContent = text;
    n.pos = new THREE.Vector3(x + rnd(-0.25, 0.25), y, z + rnd(-0.25, 0.25)); n.t = 0.9; n.vy = 1.6;
  }

  // ---------- enemies ----------
  // one Glitch of a wave: a pack of small ones for the kinds that swarm, one Glitch for the rest
  function spawnPack(type, x, z, extra = {}) {
    const n = extra.elite ? 1 : PACK[type] || 1;
    if (n === 1) return spawn(type, x, z, extra);
    let first = null;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 6.283 + rnd(0, 1);
      const e = spawn(type, x + Math.cos(a) * 1.1, z + Math.sin(a) * 1.1, { ...extra, share: 1 / n });
      first = first || e;
    }
    return first;
  }
  const SMALL = {};
  function small(type, share) {
    const key = `${type}:${share}`, B = TYPES[type];
    if (!SMALL[key]) SMALL[key] = { ...B, hp: B.hp * share * PACK_TOUGH, dmg: B.dmg * share * PACK_TOUGH, size: B.size * 0.8 };
    return SMALL[key];
  }

  function spawn(type, x, z, extra = {}) {
    const T = extra.share ? small(type, extra.share) : TYPES[type];
    const v = makeGlitch(type, T, { elite: Boolean(extra.elite), lite: Boolean(extra.share) });
    v.group.position.set(x, 0, z);
    rootFor().add(v.group);
    const tier = run?.mode === 'rift' ? run.tier : 1;
    // later waves bring tougher Glitches; The Rugger's health is set on its own (TYPES.boss), not scaled by the wave
    const wave = run && !T.boss ? 1 + (run.wave - 1) * (run.mode === 'rift' ? 0.12 : 0.15) : 1;
    const hpTier = T.boss ? 1 + (tier - 1) * 0.6 : 1 + (tier - 1) * 0.45;
    const thick = mutation()?.id === 'thick' ? 1.25 : 1;
    // the first Rift waves of tier 1 hit softer, so a new player with a level 1 pickaxe learns the fight before it turns hard
    const soft = run?.mode === 'rift' && tier === 1 ? [0.55, 0.7, 0.85][run.wave - 1] ?? 1 : 1;
    const rookie = !run && extra.zone === 'quarry' && (world.stats.kills || 0) < ROOKIE_KILLS ? 0.5 : 1;
    const max = Math.round(T.hp * wave * hpTier * thick * (extra.elite ? 3 : 1));
    const e = {
      type, T, ...v,
      dmg: Math.max(1, Math.round(T.dmg * soft * rookie * (extra.ease || 1) * (1 + (tier - 1) * 0.3) * (extra.elite ? 1.25 : 1))),
      hp: max, max, atk: null, atkT: 0, atkDur: 1, strikeT: 0, cdT: rnd(0.3, 1), hitT: 0, flashed: false, spawnT: 0.5, punchT: 0, kx: 0, kz: 0,
      specT: rnd(4, 6), tele: null, moving: false, aggro: Boolean(run), zone: run ? 'run' : 'quarry', ...extra,
    };
    v.group.scale.setScalar(0.01);
    vfx.ring(x, z, 0xc026d3, 1.6, 0.2, 0.45); // a tear in the ground closes as it climbs out
    vfx.pillar(x, z, 0xf0abfc, { h: 4, w: 0.35 * T.size + 0.2, dur: 0.4 });
    burst(x, 0.6, z, 0xf0abfc, 5);
    enemies.push(e);
    return e;
  }
  function removeEnemy(e) {
    e.tele?.end(); e.tele = null;
    e.group.parent?.remove(e.group);
    e.group.traverse((m) => { if (m.isMesh) { m.geometry.dispose(); m.material.dispose(); } });
    const i = enemies.indexOf(e);
    if (i >= 0) enemies.splice(i, 1);
  }
  function clearShots() { for (const s of shots) { s.m.parent?.remove(s.m); s.m.geometry.dispose(); s.m.material.dispose(); } shots.length = 0; }
  function clearEnemies() {
    while (enemies.length) removeEnemy(enemies[0]);
    clearShots();
    for (const tm of timers) tm.tele?.end();
    timers.length = 0; hazards.length = 0;
  }
  function clearZone(zone) { for (const e of [...enemies]) if (e.zone === zone) removeEnemy(e); }

  function hurtEnemy(e, dmg, { crit = false, knock = 0, from = null, heavy = false } = {}) {
    if (e.hp <= 0) return;
    e.hp -= dmg; e.hitT = 0.12; e.aggro = true;
    const p = e.group.position;
    const y = (e.T.fly || 0) + e.T.size * 0.5 + 0.3;
    pop(p.x, p.y + e.height + 0.9, p.z, String(Math.round(dmg)), crit ? 'crit' : '');
    vfx.flash(p.x, y, p.z, crit ? 0xffe08a : 0xffffff, (crit ? 1.5 : 1) * Math.max(0.7, e.T.size));
    e.punchT = PUNCH;
    if (from) { // sparks fly the way the hit went
      tmp.set(p.x - from.x, 0, p.z - from.z).normalize();
      vfx.spray(p.x, y, p.z, tmp.x, tmp.z, crit || heavy ? 0xffe08a : e.T.accent, crit ? 9 : heavy ? 7 : 4);
    } else burst(p.x, y, p.z, e.T.accent, crit ? 6 : 3);
    if (crit) vfx.ring(p.x, p.z, 0xffc83d, 0.3, 1.6 + e.T.size, 0.25);
    if (heavy) vfx.ring(p.x, p.z, 0xffffff, 0.2, 1.1 + e.T.size, 0.18);
    // thrown back over a few frames, not moved in one: you see the hit carry
    if (knock && from && !e.T.boss && e.atk !== 'fuse') { tmp.set(p.x - from.x, 0, p.z - from.z).normalize().multiplyScalar(knock * (e.elite ? 0.4 : 1) * KNOCK_RATE); e.kx += tmp.x; e.kz += tmp.z; }
    feel(heavy ? 'hitHeavy' : crit ? 'hitCrit' : 'hitLight', from ? tmp.set(p.x - from.x, 0, p.z - from.z).normalize() : null);
    jitterOf = e; e.jdx = from ? tmp.x : 1; e.jdz = from ? tmp.z : 0; // it shakes on the spot while the world is stopped
    fx.hit?.(crit, comboN, heavy);
    if (e.hp <= 0) kill(e);
  }

  function later(t, fn, tele = null) { timers.push({ t, dur: t, fn, tele }); }

  function kill(e, { quiet = false } = {}) {
    const p = e.group.position;
    const y = 0.6 + (e.T.fly || 0);
    const big = e.T.boss || e.elite;
    const share = e.share || 1;
    burst(p.x, y, p.z, e.T.color, big ? 30 : 12, undefined, { speed: 5.5, up: 7.5 });
    burst(p.x, y, p.z, e.T.accent, big ? 16 : 5);
    vfx.chunks(p.x, y, p.z, e.T.color, big ? 9 : 4, e.T.size); // the body comes apart in blocks
    vfx.flash(p.x, y, p.z, 0xffffff, 1.6 + e.T.size * 1.2, 0.1);
    vfx.flash(p.x, y, p.z, e.T.accent, 2.4 + e.T.size * 1.6, 0.24);
    vfx.ring(p.x, p.z, e.T.color, 0.4, 2 + e.T.size * 1.6, 0.4);
    vfx.ring(p.x, p.z, 0xffffff, 0.2, 1.2 + e.T.size, 0.22);
    vfx.scorch(p.x, p.z, e.T.color, 0.35 + e.T.size * 0.5);
    if (!quiet) fx.kill?.(big);
    feel(e.T.boss ? 'killBoss' : e.elite ? 'killElite' : 'kill');
    const prof = world.getCombatProfile();
    const [s0, s1, c0, c1, coreP] = e.T.loot;
    const tier = run?.mode === 'rift' ? run.tier : 1;
    const mult = prof.lootMult * (run?.mode === 'rift' ? 1.3 * tierLoot(tier) : 1) * (e.elite ? 4 : 1) * share;
    // one of a pack: its part of the loot, rounded by chance so three of them add up to what one Glitch gave
    const part = (v) => (share < 1 ? Math.floor(v) + (Math.random() < v - Math.floor(v) ? 1 : 0) : v);
    const loot = { silicon: part(irnd(s0, s1) * mult), chips: part(irnd(c0, c1) * mult), cores: e.T.boss ? 3 + (tier - 1) * 2 : e.elite ? 1 : Math.random() < coreP * share ? 1 : 0, xp: part(e.T.xp * (e.elite ? 4 : 1) * share) };
    world.grantLoot(loot);
    world.grantEnergy(KILL_ENERGY * share);
    enAcc += KILL_ENERGY * share; // show the Energy a kill gives back, in whole numbers
    if (enAcc >= 1 && prof.energy < prof.maxEnergy) { pop(p.x, 2.05, p.z, `+${Math.floor(enAcc)} Energy`, 'en'); enAcc -= Math.floor(enAcc); } else if (enAcc >= 1) enAcc = 0;
    // a pack counts as one kill: for your stats, the city goal and the run's score
    killAcc += share;
    let counted = 0;
    while (killAcc >= 0.999) { killAcc -= 1; counted++; }
    if (killAcc < 0.001) killAcc = 0;
    if (counted || e.T.boss) world.recordKills(counted, { boss: Boolean(e.T.boss) });
    if (loot.silicon || loot.chips) pop(p.x, 1.6, p.z, `${loot.silicon ? `+${Math.round(loot.silicon)} Si` : ''}${loot.chips ? ` +${Math.round(loot.chips)} Chips` : ''}`.trim(), 'loot');
    if (loot.cores) { pop(p.x, 2.4, p.z, `+${loot.cores} CORE${loot.cores > 1 ? 'S' : ''}`, 'core'); vfx.pillar(p.x, p.z, 0xf0abfc, { h: 6, w: 0.5, dur: 0.6 }); fx.loot?.(); }
    if (run) { run.kills += counted; run.bodies = (run.bodies || 0) + 1; if (e.T.boss) run.boss = true; } // kills (packs) score the run, bodies are what the player counts
    else { quarryKills += counted; killBatch += counted; }
    // what it leaves behind
    if (e.type === 'golem') { // the tank splits: a gas cloud hangs where it fell
      hazards.push({ x: p.x, z: p.z, r: 2.3, t: 3.5, tick: 0.4 });
      vfx.cloud(p.x, p.z, 2.3, 3.5);
    } else if (mutation()?.id === 'volatile' && !e.T.boss && e.type !== 'mite') {
      const x = p.x, z = p.z, tele = vfx.warnCircle(x, z, 2, 0xfb923c);
      later(0.7, () => { blast(x, z, 2, 8, 0xfb923c); }, tele);
    }
    removeEnemy(e);
    if (e.T.boss) { // the rest go down with it: nobody dies to a leftover bug after beating the boss
      for (let i = 0; i < 4; i++) later(i * 0.18, () => { vfx.ring(p.x, p.z, i % 2 ? 0xffc83d : 0xff1744, 0.5, 9 + i * 2, 0.6); vfx.pillar(p.x + rnd(-2, 2), p.z + rnd(-2, 2), 0xffc83d, { h: 12, w: 1.2, dur: 0.7 }); burst(p.x, 1.5, p.z, 0xffc83d, 10); });
      for (const o of [...enemies]) { burst(o.group.position.x, 0.6, o.group.position.z, o.T.color, 6); removeEnemy(o); }
      clearShots();
      if (run) run.queue = [];
      bossBar.hidden = true;
    }
  }

  // a blast on the ground: hurts you if you're in it, and the structure a Glitch was going for
  function blast(x, z, r, dmg, color, src = null) {
    vfx.ring(x, z, color, 0.3, r * 1.15, 0.35);
    vfx.ring(x, z, 0xffffff, 0.2, r * 0.8, 0.22);
    vfx.flash(x, 0.8, z, color, r * 1.6, 0.18);
    burst(x, 0.3, z, color, 12);
    feel('blast');
    fx.boom?.() ?? fx.kill?.(true);
    const { pos } = getPlayer();
    if (Math.hypot(pos.x - x, pos.z - z) <= r) hurtPlayer(dmg, src);
  }

  function hitStructure(goal, dmg) {
    if (!run || !goal || goal === 'player') return;
    const left = (run.sHp.get(goal.slot) || 0) - dmg;
    run.sHp.set(goal.slot, left);
    burst(goal.x, 1, goal.z, 0x94a3b8, 3, city.root);
    if (left <= 0) breakStructure(goal.slot);
  }

  // ---------- the player ----------
  function hurtPlayer(dmg, src) {
    if (dead || iframes > 0) return;
    hp -= dmg; lastHurt = clock;
    const heavy = Boolean(src?.T?.boss) || dmg >= 20; // a boss or a big hit: thrown into the air, the screen jumps
    fx.hurt?.();
    const { pos } = getPlayer();
    feel(heavy ? 'hurtHeavy' : 'hurtLight', src?.group ? tmp.set(pos.x - src.group.position.x, 0, pos.z - src.group.position.z).normalize() : null);
    pop(pos.x, 2.4, pos.z, `-${dmg}`, 'hurt');
    vfx.flash(pos.x, 1.2, pos.z, 0xf87171, 1.6, 0.16);
    burst(pos.x, 1.2, pos.z, 0xf87171, 4);
    if (feelSettings.flash && clock - lastVeil > 0.34) { lastVeil = clock; veil.hidden = false; veil.classList.remove('in'); void veil.offsetWidth; veil.classList.add('in'); }
    if (src?.group) {
      tmp.set(pos.x - src.group.position.x, 0, pos.z - src.group.position.z);
      if (tmp.lengthSq() < 0.01) tmp.set(0, 0, 1);
      tmp.normalize();
      const far = heavy ? 4.2 : 1.4;
      hooks.push?.(tmp.x * far, tmp.z * far, heavy ? 6.2 : 0);
      if (heavy) { vfx.ring(pos.x, pos.z, 0xffffff, 0.3, 2.4, 0.3); burst(pos.x, 0.4, pos.z, 0xfca5a5, 10); }
    }
    if (hp <= 0) die();
    syncHud();
  }

  function die() {
    hp = 0; dead = true; respawnT = 3; lunge = null; dashT = 0;
    world.getCombatProfile();
    if (run?.mode === 'rift') { say('YOU GOT RUGGED', 'The Rift spits you out', 3); endRun(false); return; }
    const night = run?.mode === 'night';
    const { pos } = getPlayer();
    const around = enemies.filter((e) => Math.hypot(e.group.position.x - pos.x, e.group.position.z - pos.z) < 9).length;
    const d = world.recordDeath({ free: night });
    if (night) { say('YOU WENT DOWN', 'No Silicon lost in a Night Shift · back on your feet in 3s', 3); return; }
    say('YOU WENT DOWN', d.lost ? `Dropped ${d.lost} silicon · back on your feet in 3s` : 'Back on your feet in 3s', 3);
    hooks.onDeath?.({ ...d, around, kits: world.getCombatProfile().kits ?? 0 });
  }

  function heal(n) {
    if (hp >= maxHp) return false;
    hp = Math.min(maxHp, hp + n);
    const { pos } = getPlayer();
    vfx.pillar(pos.x, pos.z, 0x4ade80, { h: 3, w: 1.1, dur: 0.5 });
    vfx.ring(pos.x, pos.z, 0x4ade80, 0.3, 1.8, 0.4);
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
    const table = WEAPON_DMG[weapon];
    let d = table[Math.min(table.length, Math.max(1, lv)) - 1] * (prof.overdrive ? 2 : 1);
    const crit = Math.random() < 0.1;
    if (crit) d *= 1.6;
    return { d, crit };
  }

  // out of what a weapon burns: go back to the pickaxe rather than stand there clicking
  function fallBack(why) {
    const p = world.getCombatProfile();
    if (p.weapon === 'pickaxe') return;
    world.setWeapon('pickaxe');
    arcBack = true;
    if (fellBack !== why) { fellBack = why; toast?.('OUT OF ENERGY', 'Pickaxe for now', 'The Arc Staff comes back by itself once Energy returns. Kills give some back.'); }
    syncHud();
  }

  function swingPickaxe(lv, { spin = false } = {}) {
    const W = WEAPONS.pickaxe;
    const { pos, avatar } = getPlayer();
    const t = target(W.range + 1.2, 1.6); if (t && !spin) faceTo(t);
    const face = avatar?.group.rotation.y ?? 0;
    const range = W.range + (spin ? 0.7 : 0), arc = spin ? Math.PI : W.arc;
    const color = world.getCombatProfile().fxColor;
    vfx.slash(pos.x, pos.z, face, { range: range + 0.3, arc: spin ? 3.14 : 1.25, color, dur: spin ? 0.3 : 0.2 });
    let hit = 0;
    for (const e of [...enemies]) {
      if (e.spawnT > 0.2) continue;
      const dx = e.group.position.x - pos.x, dz = e.group.position.z - pos.z;
      const d = Math.hypot(dx, dz) - e.T.size * 0.4;
      const ang = Math.abs(Math.atan2(Math.sin(Math.atan2(dx, dz) - face), Math.cos(Math.atan2(dx, dz) - face)));
      if (d <= range && ang <= arc) { const { d: dmg, crit } = dmgFor('pickaxe', lv); hurtEnemy(e, dmg * (spin ? 1.6 : 1), { crit, knock: spin ? 2.2 : 1.1, from: pos, heavy: spin }); hit++; }
    }
    return hit;
  }

  // every combat event goes through here for its feel (src/juice.js holds the numbers)
  let slowT = 0, slowDur = 1, slowTo = 1, kickX = 0, kickZ = 0, lastVeil = -9, jitterOf = null;
  function feel(name, dir = null) {
    const f = FEEL[name];
    if (!f) return;
    if (f.stop) hitstop = Math.max(hitstop, f.stop); // the longest stop wins, they never add up
    if (f.trauma) trauma = Math.min(1, trauma + f.trauma);
    if (f.kick && dir) { kickX += dir.x * f.kick; kickZ += dir.z * f.kick; }
    if (f.blink && feelSettings.flash) hooks.blink?.(f.blink);
    if (f.slow) { slowT = slowDur = f.slow.time; slowTo = f.slow.scale; }
    buzz(f.buzz);
  }
  let armedAt = -99; // clock of the last swing: the weapon goes away a few seconds later
  function attack() {
    if (!active || dead || cd > 0) return;
    armedAt = clock;
    if (getPlayer().mode === 'car') hooks.toWalk?.();
    let prof = world.getCombatProfile();
    // a weapon that has nothing left to burn hands over to the pickaxe
    if (prof.weapon === 'blaster' && reloadT > 0) return; // reloading
    if (prof.weapon === 'arc' && prof.energy < WEAPONS.arc.energy) { fallBack('en'); prof = world.getCombatProfile(); }
    const wid = prof.weapon, lv = prof.weapons[wid] || 1, W = WEAPONS[wid];
    const { pos, avatar } = getPlayer();
    if (wid === 'pickaxe') {
      // three swings in a row: the third is a spin that hits all around you
      comboN = comboT > 0 ? comboN + 1 : 1; comboT = 0.95;
      const spin = comboN >= 3;
      if (spin) comboN = 0;
      cd = spin ? 0.55 : W.cd;
      // a Glitch just out of reach: step in and hit it, so a pickaxe is never left swinging at air
      const far = lungeCd <= 0 && dashT <= 0 ? target(LUNGE.see, 3.2) : null;
      const gap = far ? Math.hypot(far.group.position.x - pos.x, far.group.position.z - pos.z) - far.T.size * 0.4 : 0;
      if (far && gap > W.range) {
        faceTo(far);
        const face = avatar?.group.rotation.y ?? 0;
        const time = Math.min(LUNGE.max, gap - LUNGE.stop) / LUNGE.speed;
        dashDir.set(Math.sin(face), Math.cos(face)); dashT = time; ghostT = 0; lungeCd = LUNGE.cd;
        lunge = { e: far, lv, spin };
        cd += time; swingT = 0; // the swing comes when you get there
        return;
      }
      swingT = spin ? 0.3 : 0.22; fx.swing?.();
      swingPickaxe(lv, { spin });
      return;
    }
    const t = target(W.range, 1.8);
    if (wid === 'blaster') {
      mag -= 1;
      if (mag <= 0) reloadT = W.reload;
      syncHud();
      cd = W.cd; fx.shot?.(); swingT = 0.1;
      if (t) faceTo(t);
      const face = avatar?.group.rotation.y ?? 0;
      const dir = t ? new THREE.Vector3(t.group.position.x - pos.x, 0, t.group.position.z - pos.z).normalize() : new THREE.Vector3(Math.sin(face), 0, Math.cos(face));
      const m = box(0.16, 0.16, 0.7, 0xe0f2fe, prof.fxColor);
      m.position.set(pos.x + dir.x * 0.7, 1.2, pos.z + dir.z * 0.7); m.lookAt(m.position.clone().add(dir));
      rootFor().add(m);
      vfx.flash(m.position.x, 1.2, m.position.z, prof.fxColor, 1.1, 0.09);
      const { d, crit } = dmgFor('blaster', lv);
      shots.push({ m, v: dir.multiplyScalar(30), t: 0.6, mine: true, dmg: d, crit, color: prof.fxColor, trail: 0 });
      return;
    }
    if (wid === 'arc') {
      if (!t) { cd = 0.2; return; }
      world.spendEnergy(W.energy);
      cd = W.cd; fx.zap?.(); swingT = 0.25; faceTo(t);
      const pts = [new THREE.Vector3(pos.x, 1.4, pos.z)];
      let cur = t; const dmg = dmgFor('arc', lv);
      const hit = new Set();
      for (let i = 0; i <= W.chain && cur; i++) {
        hit.add(cur);
        pts.push(cur.group.position.clone().setY(0.6 + (cur.T.fly || 0) + cur.T.size * 0.4));
        hurtEnemy(cur, dmg.d * Math.pow(0.8, i), { crit: dmg.crit && i === 0 });
        let next = null, nd = 5;
        for (const e of enemies) { if (hit.has(e) || e.hp <= 0) continue; const dd = e.group.position.distanceTo(pts[pts.length - 1]); if (dd < nd) { nd = dd; next = e; } }
        cur = next;
      }
      vfx.bolt(pts, { color: 0xc4b5fd });
      for (const q of pts.slice(1)) vfx.flash(q.x, q.y, q.z, 0xc4b5fd, 1.4, 0.16);
    }
  }

  // each weapon has one big move on a cooldown (G)
  function skill() {
    if (!active || dead) return;
    if (skillCd > 0) return; // the skill chip under the health bar already counts it down
    if (getPlayer().mode === 'car') hooks.toWalk?.();
    const prof = world.getCombatProfile();
    const wid = prof.weapon, lv = prof.weapons[wid] || 1, S = WEAPONS[wid].skill;
    const { pos, avatar } = getPlayer();
    const face = avatar?.group.rotation.y ?? 0;
    if (wid === 'pickaxe') { // Quake: slam the ground, everything near you is thrown back
      const R = 4.6;
      swingT = 0.3; trauma = Math.min(1, trauma + 0.55); hitstop = Math.max(hitstop, 0.08);
      vfx.ring(pos.x, pos.z, prof.fxColor, 0.4, R, 0.4); vfx.ring(pos.x, pos.z, 0xffffff, 0.3, R * 0.6, 0.28); later(0.08, () => vfx.ring(pos.x, pos.z, prof.fxColor, 0.4, R * 0.85, 0.35));
      burst(pos.x, 0.3, pos.z, 0xa8a29e, 18);
      for (let i = 0; i < 6; i++) { const a = (i / 6) * 6.283; vfx.pillar(pos.x + Math.cos(a) * R * 0.6, pos.z + Math.sin(a) * R * 0.6, prof.fxColor, { h: 2.5, w: 0.5, dur: 0.35 }); }
      fx.boom?.() ?? fx.kill?.(true);
      for (const e of [...enemies]) {
        if (e.spawnT > 0.2) continue;
        const d = Math.hypot(e.group.position.x - pos.x, e.group.position.z - pos.z) - e.T.size * 0.4;
        if (d <= R) { const { d: dmg, crit } = dmgFor('pickaxe', lv); hurtEnemy(e, dmg * 2.2, { crit, knock: 2.6, from: pos, heavy: true }); }
      }
    } else if (wid === 'blaster') { // Overcharge: one beam through everything in a line
      const t = target(18, 1.8); if (t) faceTo(t);
      const f2 = avatar?.group.rotation.y ?? face;
      const dir = new THREE.Vector3(Math.sin(f2), 0, Math.cos(f2));
      const from = new THREE.Vector3(pos.x + dir.x * 0.7, 1.2, pos.z + dir.z * 0.7), to = from.clone().addScaledVector(dir, 18);
      vfx.beam(from, to, { color: prof.fxColor, width: 0.7 });
      vfx.flash(from.x, 1.2, from.z, prof.fxColor, 2.4, 0.16);
      swingT = 0.2; trauma = Math.min(1, trauma + 0.4); fx.zap?.(); fx.shot?.();
      for (const e of [...enemies]) {
        if (e.spawnT > 0.2) continue;
        const ex = e.group.position.x - from.x, ez = e.group.position.z - from.z;
        const along = ex * dir.x + ez * dir.z, side = Math.abs(ex * dir.z - ez * dir.x);
        if (along > -0.5 && along < 18 && side < 1.1 + e.T.size * 0.4) { const { d, crit } = dmgFor('blaster', lv); hurtEnemy(e, d * 3.5, { crit, knock: 1.2, from: pos, heavy: true }); }
      }
    } else { // Storm: lightning on every Glitch around you
      const near = enemies.filter((e) => e.spawnT <= 0.2 && Math.hypot(e.group.position.x - pos.x, e.group.position.z - pos.z) < 10);
      if (!near.length) { toast?.('NO TARGET', 'Storm needs Glitches within reach', ''); return; }
      if (!world.spendEnergy(S.energy)) { toast?.('OUT OF ENERGY', `Storm costs ${S.energy} Energy`, ''); return; }
      swingT = 0.3; trauma = Math.min(1, trauma + 0.5); fx.zap?.();
      vfx.ring(pos.x, pos.z, 0xc4b5fd, 0.4, 10, 0.5);
      for (const e of near) {
        const p = e.group.position, y = 0.6 + (e.T.fly || 0);
        vfx.bolt([new THREE.Vector3(p.x + rnd(-1, 1), 13, p.z + rnd(-1, 1)), new THREE.Vector3(p.x, y, p.z)], { color: 0xc4b5fd, width: 0.14, dur: 0.3, jitter: 0.8 });
        vfx.ring(p.x, p.z, 0xc4b5fd, 0.2, 1.8, 0.3);
        const { d, crit } = dmgFor('arc', lv);
        hurtEnemy(e, d * 1.3, { crit, heavy: true });
      }
    }
    skillCd = S.cd;
    syncHud();
  }

  function dash() {
    if (!active || dead || dashCd > 0) return;
    if (!world.spendEnergy(DASH.energy)) { toast?.('OUT OF ENERGY', Number(world.getCollection?.().counts?.['gm-espresso'] || 0) > 0 ? 'Press 4 to drink a gm Espresso: +50 Energy' : 'Take down Glitches to get Energy back', ''); bar.classList.add('need-en'); setTimeout(() => bar.classList.remove('need-en'), 4000); return; }
    const { avatar, pos } = getPlayer();
    const face = avatar?.group.rotation.y ?? 0;
    dashDir.set(Math.sin(face), Math.cos(face));
    lunge = null; dashT = DASH.time; dashCd = DASH.cd; iframes = DASH.iframes; ghostT = 0;
    vfx.ring(pos.x, pos.z, 0x60a5fa, 0.3, 1.6, 0.25);
    fx.dash?.();
    syncHud();
  }

  function pickWeapon(id) { // keys 1, 2, 3: hold that weapon
    if (!active || dead) return;
    const p = world.getCombatProfile();
    if (!(p.weapons[id] > 0)) { toast?.('NOT MADE YET', 'Make it at the Chip Fab (U)', ''); return; }
    if (p.weapon !== id && world.setWeapon(id) !== false) { fellBack = ''; arcBack = false; }
    syncHud();
  }

  function swapWeapon() {
    const p = world.getCombatProfile();
    const order = ['pickaxe', 'blaster', 'arc'].filter((w) => p.weapons[w] > 0);
    const next = order[(order.indexOf(p.weapon) + 1) % order.length];
    if (next === p.weapon) { toast?.('ONE WEAPON', 'Make a Blaster or an Arc Staff at the Chip Fab', ''); return; }
    world.setWeapon(next);
    fellBack = ''; arcBack = false; // the player's own choice stands
    syncHud();
  }

  // ---------- the quarry: Glitches gather where silicon is dug ----------
  function quarryDirector(dt) {
    const { pos, mode } = getPlayer();
    const dQ = Math.hypot(pos.x - QUARRY.x, pos.z - QUARRY.z);
    const prog = world.getProgressionSummary();
    if (dQ >= QUARRY.r || !prog.firstShift.mined) {
      if (dQ > QUARRY.leash && enemies.some((e) => e.zone === 'quarry')) clearZone('quarry'); // walked away: they give up
      return;
    }
    if (mode === 'car') return;
    quarryCd -= dt;
    const kills = world.stats.kills || 0;
    const here = enemies.filter((e) => e.zone === 'quarry').length;
    const newcomer = (prog.level || 1) < 5; // below level 5 the quarry stays gentle: small Glitches, two at a time
    const cap = kills < 3 || newcomer ? 2 : kills < 30 ? 4 : 5; // the first ones come two at a time
    if (quarryCd <= 0 && here < cap) {
      quarryCd = kills < 3 ? 2.2 : newcomer ? rnd(7, 11) : rnd(4, 7);
      const a = rnd(0, Math.PI * 2), r = rnd(6, 10);
      const roll = Math.random();
      const type = newcomer ? 'bug' : kills >= 15 && roll < 0.12 ? 'golem' : kills >= 5 && roll < 0.35 ? 'wisp' : 'bug';
      spawn(type, QUARRY.x + Math.cos(a) * r, QUARRY.z + Math.sin(a) * r * 0.7, { aggro: true, zone: 'quarry' }); // they come for whoever is digging
      if (!hintShown && kills < 3) { hintShown = true; say('GLITCHES!', touchy ? 'Tap ATTACK to fight · DASH to get away' : 'Press F to attack · Q to dash away', 3.5); fx.warn?.(); }
    }
  }

  // ---------- outbreaks: every hour, somewhere in the outer districts ----------
  const obMark = new THREE.Group();
  {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.7, 26, 0.7), new THREE.MeshBasicMaterial({ color: 0xff3b5c, transparent: true, opacity: 0.4, depthWrite: false }));
    beam.position.y = 13;
    const ringM = new THREE.Mesh(new THREE.RingGeometry(3.2, 3.6, 40), new THREE.MeshBasicMaterial({ color: 0xff3b5c, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false }));
    ringM.rotation.x = -Math.PI / 2; ringM.position.y = 0.06;
    const shard = box(0.9, 0.9, 0.9, 0xff3b5c, 0x7f1d1d); shard.position.y = 2.4; shard.rotation.set(0.6, 0, 0.6);
    obMark.add(beam, ringM, shard);
    obMark.userData = { beam, ringM, shard };
    obMark.visible = false;
    city.root.add(obMark);
  }
  let ob = null; // { slot, name, x, z, endsAt, phase: 'idle' | 'fight' | 'done', queue, spawnT }
  const obDone = () => { try { return Number(localStorage.getItem('basecity:outbreak') || 0); } catch { return 0; } };
  function outbreakDirector(dt, t) {
    const now = outbreakAt();
    if (!ob || ob.slot !== now.slot) { if (ob) clearZone('outbreak'); ob = { ...now, phase: obDone() === now.slot ? 'done' : 'idle', queue: [], spawnT: 0 }; obMark.position.set(ob.x, 0, ob.z); }
    obMark.visible = active && ob.phase !== 'done' && !run;
    if (!obMark.visible) return;
    const u = obMark.userData;
    u.shard.rotation.y = t * 1.5; u.shard.position.y = 2.4 + Math.sin(t * 2) * 0.3;
    u.ringM.scale.setScalar(1 + Math.sin(t * 3) * 0.06); u.beam.material.opacity = 0.3 + Math.sin(t * 4) * 0.12;
    const { pos, mode } = getPlayer();
    const d = Math.hypot(pos.x - ob.x, pos.z - ob.z);
    if (ob.phase === 'idle') {
      if (d < 11 && mode === 'car') hooks.toWalk?.(); // you drove here: out of the car, the fight is on foot
      if (d < 11) {
        ob.phase = 'fight';
        const gear = world.getCombatProfile(); // the pack is sized to what you carry, not to how long you've played
        const strong = gear.weapons.pickaxe + gear.weapons.blaster + gear.weapons.arc >= 4;
        ob.queue = [...Array(strong ? 6 : 4).fill('bug'), ...Array(strong ? 3 : 1).fill('wisp'), ...(strong ? ['mite', 'mite'] : []), 'elite'];
        ob.total = ob.queue.reduce((n, k) => n + (k === 'elite' ? 1 : PACK[k] || 1), 0);
        ob.ease = strong ? 1 : 0.6; // light gear: softer hits
        ob.spawnT = 1.2;
        say('OUTBREAK', `Clear all ${ob.total} Glitches here for the chest. Stay inside the red ring.`, 3.4);
        fx.warn?.();
      }
      return;
    }
    if (d > 34) { clearZone('outbreak'); ob.phase = 'idle'; say('OUTBREAK LEFT', 'You walked away. It starts over when you come back.', 2.6); return; } // walked off: it starts over
    ob.spawnT -= dt;
    if (ob.queue.length && ob.spawnT <= 0) {
      const type = ob.queue.shift();
      const a = rnd(0, 6.283), r = rnd(5, 8);
      spawnPack(type === 'elite' ? 'golem' : type, ob.x + Math.cos(a) * r, ob.z + Math.sin(a) * r, { aggro: true, zone: 'outbreak', elite: type === 'elite', ease: ob.ease });
      if (type === 'elite') say('ELITE GAS GOLEM', 'Gold crest: three times the health, four times the loot', 2.4);
      ob.spawnT = ob.ease < 1 ? 2 : 0.9; // light gear: they come one at a time
    }
    if (!ob.queue.length && !enemies.some((e) => e.zone === 'outbreak')) {
      ob.phase = 'done';
      try { localStorage.setItem('basecity:outbreak', String(ob.slot)); } catch { /* none */ }
      const loot = { silicon: 90, chips: 45, cores: 2, xp: 140 };
      world.grantLoot(loot);
      world.recordOutbreak?.();
      vfx.pillar(ob.x, ob.z, 0xffc83d, { h: 16, w: 1.6, dur: 1.2 }); vfx.ring(ob.x, ob.z, 0xffc83d, 0.5, 8, 0.7);
      burst(ob.x, 1, ob.z, 0xffc83d, 30);
      fx.loot?.(); fx.wave?.();
      say('OUTBREAK CLEARED', `Chest: +${loot.silicon} Si · +${loot.chips} Chips · +${loot.cores} Cores`, 3.5);
      hooks.onOutbreak?.({ name: ob.name, loot });
    }
  }

  // ---------- runs: the Night Shift and the Rift ----------
  async function beginRun(mode, tier = 1) {
    if (run) return false;
    clearEnemies();
    run = { mode, tier, mut: mode === 'rift' && tier >= 2 ? weekMutation() : null, wave: 0, kills: 0, boss: false, startedAt: performance.now(), runId: null, waveT: 2.5, queue: [], between: true, broken: new Set(), sHp: new Map(), turretCd: new Map() };
    hp = maxHp; dead = false; killAcc = 0; syncHud();
    runBox.hidden = false;
    season?.start(mode, tier).then((r) => { if (run && run.mode === mode) run.runId = r?.runId || null; }).catch(() => {});
    return true;
  }

  function startNight() {
    if (run) return;
    if (!world.plotClaimed) { toast?.('NO PLOT YET', 'Claim your plot and build on it first', 'Walk to MY PLOT'); return; }
    const st = world.getPlotStructures().filter((s) => !s.broken);
    if (!st.length) { toast?.('NOTHING TO DEFEND', 'Build or repair a structure first', 'Turrets and walls help'); return; }
    // walls only buy time: with nothing behind them the shift would be lost the moment it began
    if (!st.some((s) => s.id !== 'wall')) { toast?.('WALLS ALONE CAN\'T HOLD', 'Build a Chip Turret or another structure behind them', 'Open your plot (P)'); return; }
    beginRun('night');
    for (const s of st) run.sHp.set(s.slot, (s.id === 'wall' ? 150 : 70) * s.lv);
    say('NIGHT SHIFT', 'Glitches are coming for your plot. Hold 5 waves.', 3);
    fx.warn?.();
    hooks.onNight?.(true);
  }

  function enterRift(tier = 1) {
    if (run) return;
    tier = Math.min(cleanTier(tier), world.riftTier || 1);
    gate.hidden = true;
    beginRun('rift', tier);
    rift.reset(); rift.setViewHeight(innerHeight);
    arena.visible = true;
    hooks.onEnterRift?.(arena, new THREE.Vector3(0, 0, 6));
    say(tier > 1 ? `THE RIFT · TIER ${tier}` : 'THE RIFT', run.mut ? `6 waves, then The Rugger. This week: ${run.mut.name}.` : '6 waves, then The Rugger.', 3.2);
    fx.warn?.();
  }

  // the gate at the tear: which tier, and what this week does to the Rift
  function openGate() {
    if (run) return;
    const open = world.riftTier || 1, mut = weekMutation();
    const rows = [];
    for (let t = 1; t <= MAX_TIER; t++) {
      const locked = t > open;
      rows.push(`<button type="button" class="rg-tier${locked ? ' locked' : ''}${t === open ? ' top' : ''}" data-tier="${t}" ${locked ? 'disabled' : ''}>
        <b>TIER ${t}</b>
        <span>${locked ? `Beat The Rugger on Tier ${t - 1}` : t === 1 ? 'The Rift as you know it' : `Glitches +${Math.round((t - 1) * 45)}% health · Exploit Mites`}</span>
        <em>×${tierPoints(t)} points${t > 1 ? ` · +${Math.round((tierLoot(t) - 1) * 100)}% loot` : ''}</em>
        <i class="rg-go">${locked ? 'Locked' : 'Enter ›'}</i>
      </button>`);
    }
    gate.innerHTML = `
      <div class="td rg-card" role="dialog" aria-modal="true" aria-label="The Rift">
        <div class="rg-top"><small>THE RIFT · SEASON 1</small><b>CHOOSE A TIER</b><span>Press a tier to go in. 6 waves, then The Rugger. Dying ends the run.</span></div>
        <p class="rg-mut"><b>THIS WEEK · ${mut.name.toUpperCase()}</b>${mut.desc} · Tier 2 and up</p>
        <div class="rg-tiers">${rows.join('')}</div>
        <div class="rc-acts"><button class="rg-skip" type="button" data-gate-close>Not now, stay in the city</button></div>
      </div>`;
    gate.hidden = false;
  }
  gate.addEventListener('click', (e) => {
    if (e.target === gate || e.target.closest('[data-gate-close]')) { gate.hidden = true; return; }
    const t = e.target.closest('[data-tier]:not([disabled])')?.dataset.tier;
    if (t) enterRift(Number(t));
  });
  addEventListener('keydown', (e) => { if (e.code === 'Escape' && !gate.hidden) { gate.hidden = true; e.preventDefault(); } }, true);

  function queueWave() {
    run.wave++;
    const [bugs, wisps, golems, mites] = waveMix(run.mode, run.wave, run.tier);
    const list = [...Array(bugs).fill('bug'), ...Array(wisps).fill('wisp'), ...Array(golems).fill('golem'), ...Array(mites).fill('mite')];
    run.queue = list.sort(() => Math.random() - 0.5);
    const boss = run.mode === 'rift' && run.wave === MODES.rift.bossWave;
    if (boss) run.queue.unshift('boss');
    run.spawnT = 0; run.between = false;
    run.waveTotal = run.queue.reduce((n, k) => n + (PACK[k] || 1), 0);
    if (run.mode === 'rift') { rift.pulse(boss ? 1.6 : 1); if (boss) rift.setMood({ boss: true }); }
    say(boss ? 'THE RUGGER' : `WAVE ${run.wave}`, boss ? 'It wants your bags. Red on the ground means move.' : `${list.reduce((s, k) => s + (PACK[k] || 1), 0)} Glitches`, 2);
    fx.wave?.();
  }

  function spawnPoint() {
    if (run.mode === 'rift') { const a = rnd(0, Math.PI * 2); return [Math.cos(a) * (ARENA_R - 2), Math.sin(a) * (ARENA_R - 2)]; }
    const [x, z] = NIGHT_SPAWNS[irnd(0, NIGHT_SPAWNS.length - 1)];
    return [x + rnd(-2, 2), z + rnd(-2, 2)];
  }

  function runDirector(dt) {
    const m = MODES[run.mode];
    const wave = Math.max(1, run.wave), bossNow = m.bossWave && wave === m.bossWave;
    const left = run.queue.reduce((n, k) => n + (PACK[k] || 1), 0) + enemies.filter((e) => e.zone === 'run').length;
    const total = Math.max(run.waveTotal || 1, left);
    const opening = run.wave === 0; // before the first wave: nothing is cleared yet
    const pips = Array.from({ length: m.waves }, (_, i) => `<i class="${opening ? '' : i + 1 < wave || (i + 1 === wave && run.between) ? 'done' : i + 1 === wave ? 'now' : ''}${m.bossWave === i + 1 ? ' boss' : ''}"></i>`).join('');
    const lastOne = run.between && run.wave >= m.waves;
    const line = run.between
      ? (lastOne ? 'All waves cleared' : opening ? `Wave 1 starts in ${Math.max(1, Math.ceil(run.waveT))}s` : `Next wave in ${Math.max(1, Math.ceil(run.waveT))}s`)
      : `${left} Glitch${left === 1 ? '' : 'es'} left`;
    const box2 = `<b>${m.label.toUpperCase()}${run.tier > 1 ? ` · T${run.tier}` : ''}</b>
      <span class="cb-wave">${opening ? 'Get ready' : run.between ? `Wave ${wave} cleared` : bossNow ? 'Boss wave' : `Wave ${wave} of ${m.waves}`}</span>
      <div class="cb-pips" aria-hidden="true">${pips}</div>
      <div class="cb-prog"><i style="width:${opening ? 0 : run.between ? 100 : Math.round((1 - left / total) * 100)}%"></i></div>
      <span class="cb-left">${line}</span>
      <span class="cb-kills">${run.bodies || 0} cleared this run</span>${run.mut ? `<span class="cb-mut">${run.mut.name}</span>` : ''}${run.mode === 'rift' ? '<button type="button" data-leave>Leave</button>' : '<button type="button" data-leave>Give up</button>'}`;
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
      const e = spawnPack(type, x, z, { aggro: true, zone: 'run' });
      if (type === 'boss') { e.summoned = 0; bossBar.hidden = false; bossBar.querySelector('span').textContent = run.tier > 1 ? `THE RUGGER · TIER ${run.tier}` : 'THE RUGGER'; }
      run.spawnT = type === 'boss' ? 2.5 : run.mode === 'night' ? 0.9 : run.wave <= 2 ? 1.3 : 0.7; // early waves trickle in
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
        vfx.flash(s.x + dir.x * 0.5, 1.6, s.z + dir.z * 0.5, 0xfca5a5, 0.9, 0.08, city.root);
        shots.push({ m, v: dir.multiplyScalar(24), t: 0.5, mine: true, dmg: 7 + s.lv * 4, crit: false, turret: true, color: 0xef4444, trail: 0 });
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
    if (s) { burst(s.x, 1, s.z, 0x78716c, 14, city.root); vfx.ring(s.x, s.z, 0xf87171, 0.4, 3, 0.4, city.root); s.group.visible = false; }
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
    const local = scoreRun({ mode: r.mode, kills: r.kills, waves, boss: r.boss, durationMs, tier: r.tier });
    const points = local.ok ? local.points : 0;
    clearEnemies(); vfx.clear();
    bossBar.hidden = true; runBox.hidden = true;
    if (r.mode === 'night') {
      if (r.broken.size) world.breakStructures([...r.broken]);
      if (won) world.grantLoot({ silicon: 30, chips: 25, cores: 2, xp: 160 });
      hooks.onNight?.(false);
    }
    if (r.mode === 'rift' && won) world.grantLoot({ silicon: 40 * r.tier, chips: 30 * r.tier, cores: r.tier, xp: 220 * r.tier });
    const unlocked = world.recordRun({ mode: r.mode, waves, won, points, tier: r.tier, boss: r.boss });
    // back in the city at once; the server's answer can take its time
    if (r.mode === 'rift') {
      arena.visible = false;
      hooks.onExitRift?.();
    }
    dead = false; hp = maxHp; syncHud();
    let counted = null;
    if (r.runId) counted = await Promise.race([season?.finish(r.runId, { kills: r.kills, waves, boss: r.boss }).catch(() => null), new Promise((ok) => { setTimeout(() => ok(null), 5000); })]);
    if (active) hooks.onRunEnd?.({ mode: r.mode, won, left: left && !won, waves, kills: r.kills, bodies: r.bodies || r.kills, boss: r.boss, points, broken: r.broken.size, counted, tier: r.tier, unlocked: unlocked || 0, mutation: r.mut?.name || '' });
  }

  // a level gained: the whole screen says so (game-world.js sends it; without us it falls back to a toast)
  function levelUp(ev) {
    if (!active) return;
    ev.preventDefault();
    const { level, title } = ev.detail || {};
    const { pos } = getPlayer();
    say(`LEVEL ${level}`, title ? `LEVEL UP · ${title}` : 'LEVEL UP', 2.6, 'gold');
    glory.hidden = false; glory.classList.remove('in'); void glory.offsetWidth; glory.classList.add('in');
    hitstop = Math.max(hitstop, 0.22); trauma = Math.min(1, trauma + 0.45);
    vfx.pillar(pos.x, pos.z, 0xffc83d, { h: 16, w: 1.8, dur: 0.9 });
    vfx.pillar(pos.x, pos.z, 0xffffff, { h: 16, w: 0.7, dur: 0.6 });
    for (let i = 0; i < 3; i++) later(i * 0.12, () => { const q = getPlayer().pos; vfx.ring(q.x, q.z, i % 2 ? 0xffffff : 0xffc83d, 0.4, 4 + i * 2.2, 0.55); });
    burst(pos.x, 1.2, pos.z, 0xffc83d, 26, undefined, { speed: 6, up: 9, life: 0.9 });
    burst(pos.x, 1.2, pos.z, 0xffffff, 10, undefined, { speed: 4, up: 10, life: 0.9 });
    pop(pos.x, 2.9, pos.z, `LV.${level}`, 'crit');
    fx.wave?.(); fx.loot?.();
  }
  if (typeof addEventListener === 'function') addEventListener('basecity:levelup', levelUp);

  runBox.addEventListener('click', (e) => {
    if (!e.target.closest('[data-leave]') || !run) return;
    const leave = () => { if (run) endRun(false, { left: true }); };
    if (hooks.askLeave) hooks.askLeave({ mode: run.mode, wave: Math.max(1, run.wave), points: 0 }, leave); else leave(); // the window pauses the fight
  });

  // ---------- what each Glitch does ----------
  function fireOrb(e, dir, goal, speed = 7.5, dmg = e.dmg, life = 2.4) {
    const p = e.group.position;
    const m = box(0.36, 0.36, 0.36, 0xf5d0fe, 0xe879f9);
    m.position.set(p.x + dir.x * 0.6, 1.2 + (e.T.fly || 0) * 0.4, p.z + dir.z * 0.6); rootFor().add(m);
    shots.push({ m, v: dir.clone().multiplyScalar(speed), t: life, dmg, goal, color: 0xe879f9, trail: 0, orb: true });
  }

  // an attack begins: the windup, and the warning on the ground if it has one
  function startAttack(e, kind, dur, goal) {
    e.atk = kind; e.atkDur = dur; e.atkT = dur; e.goal = goal; e.hitDone = false; e.vol = 0;
    const p = e.group.position;
    e.tele?.end(); e.tele = null;
    if (kind === 'pound') e.tele = vfx.warnCircle(p.x, p.z, POUND_R, 0xf59e0b);
    if (kind === 'fuse') { e.tele = vfx.warnCircle(p.x, p.z, MITE_R, 0x22d3ee); fx.warn?.(); }
    if (kind === 'slam') { e.tele = vfx.warnCircle(p.x, p.z, SLAM_R, 0xff1744); fx.warn?.(); }
    if (kind === 'swipe') e.tele = vfx.warnCircle(p.x, p.z, e.T.reach * 1.3, 0xfb923c);
    if (kind === 'pull') {
      const { pos } = getPlayer();
      const d = Math.hypot(pos.x - p.x, pos.z - p.z) || 1;
      e.lane = { x: (pos.x - p.x) / d, z: (pos.z - p.z) / d, len: Math.min(16, d + 5) };
      e.tele = vfx.warnLane(p.x, p.z, e.lane.x, e.lane.z, e.lane.len, 3.4, 0xff1744);
      say('RUG PULL', 'Get out of the lane', 1.2); fx.warn?.();
    }
    if (kind === 'barrage') { say('FUD BARRAGE', 'Dash through the gaps', 1.4); fx.warn?.(); }
  }

  // the windup is over: the hit lands
  function strike(e, dP) {
    const p = e.group.position, goal = e.goal, onPlayer = goal === 'player';
    const kind = e.atk;
    e.tele?.end(); e.tele = null;
    e.atk = null; e.strikeT = 0.2;
    const enraged = e.T.boss && e.hp / e.max < 0.33;
    e.cdT = e.T.cd * (enraged ? 0.7 : 1);
    if (kind === 'bite') {
      if (onPlayer) { if (dP < e.T.reach * 1.25) { hurtPlayer(e.dmg, e); vfx.slash(p.x, p.z, e.group.rotation.y, { range: 1.5, arc: 0.7, color: 0xfda4af, dur: 0.15, y: 0.5 }); } }
      else if (Math.hypot(goal.x - p.x, goal.z - p.z) < e.T.reach + 1.5) hitStructure(goal, e.dmg);
    } else if (kind === 'orb') {
      const { pos } = getPlayer();
      const tx = onPlayer ? pos.x : goal.x, tz = onPlayer ? pos.z : goal.z;
      const base = Math.atan2(tx - p.x, tz - p.z);
      const spread = onPlayer && (mutation()?.id === 'storm' || (run?.mode === 'rift' && run.tier >= 3)) ? [-0.3, 0, 0.3] : [0];
      for (const off of spread) fireOrb(e, new THREE.Vector3(Math.sin(base + off), 0, Math.cos(base + off)), goal, onPlayer ? 7.5 : 9);
      vfx.flash(p.x, 1.2 + (e.T.fly || 0) * 0.4, p.z, 0xe879f9, 1.3, 0.12);
      fx.shot?.();
    } else if (kind === 'pound') {
      blast(p.x, p.z, POUND_R, e.dmg, 0xf59e0b, e);
      if (!onPlayer && Math.hypot(goal.x - p.x, goal.z - p.z) < POUND_R + 0.8) hitStructure(goal, e.dmg);
    } else if (kind === 'fuse') {
      blast(p.x, p.z, MITE_R, e.dmg, 0x22d3ee, null);
      if (!onPlayer && Math.hypot(goal.x - p.x, goal.z - p.z) < MITE_R + 0.8) hitStructure(goal, e.dmg);
      e.hp = 0; kill(e, { quiet: true });
    } else if (kind === 'slam') {
      blast(p.x, p.z, SLAM_R, 26 + (run ? (run.tier - 1) * 6 : 0), 0xff1744, e);
      for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.283; vfx.pillar(p.x + Math.cos(a) * SLAM_R * 0.75, p.z + Math.sin(a) * SLAM_R * 0.75, 0xff1744, { h: 3, w: 0.6, dur: 0.35 }); }
      vfx.ring(p.x, p.z, 0xff1744, 0.5, SLAM_R * 1.9, 0.5); // the shock runs out past the hit
      feel('slam');
    } else if (kind === 'swipe') {
      vfx.slash(p.x, p.z, e.group.rotation.y, { range: e.T.reach * 1.35, arc: 1.3, color: 0xfb923c, dur: 0.22, y: 1.4 });
      if (dP < e.T.reach * 1.3) hurtPlayer(e.dmg, e);
    } else if (kind === 'pull') { // the windup ends, the charge begins
      e.atk = 'charge'; e.atkDur = e.lane.len / 30; e.atkT = e.atkDur; e.hitDone = false; e.strikeT = 0;
      fx.dash?.(); fx.boom?.();
    } else if (kind === 'charge') {
      vfx.ring(p.x, p.z, 0xff1744, 0.4, 3.5, 0.35); burst(p.x, 0.4, p.z, 0xb91c1c, 12);
      trauma = Math.min(1, trauma + 0.3);
      e.cdT = 0.9;
    }
  }

  function bossThink(e, dP, edt) {
    const frac = e.hp / e.max, enraged = frac < 0.33;
    if (enraged && !e.enraged) { e.enraged = true; say('THE RUGGER IS ENRAGED', 'Faster, and it stops pulling its punches', 2); vfx.ring(e.group.position.x, e.group.position.z, 0xff1744, 0.5, 10, 0.6); trauma = Math.min(1, trauma + 0.5); fx.warn?.(); }
    if ((frac < 0.66 && e.summoned === 0) || (frac < 0.33 && e.summoned === 1)) {
      e.summoned++;
      for (let i = 0; i < 3; i++) { const [sx, sz] = spawnPoint(); spawnPack('bug', sx, sz, { aggro: true, zone: 'run' }); }
      say('THE RUGGER CALLS FOR HELP', '', 1.6);
    }
    e.specT -= edt;
    if (e.specT <= 0 && e.cdT <= 0.4) { // its big moves, from any distance
      e.specT = enraged ? 4.2 : 6.5;
      const canBarrage = frac < 0.66;
      if (canBarrage && (e.lastSpec === 'pull' || dP < 4)) { e.lastSpec = 'barrage'; startAttack(e, 'barrage', enraged ? 2.1 : 1.6, 'player'); }
      else { e.lastSpec = 'pull'; startAttack(e, 'pull', enraged ? 0.75 : 0.95, 'player'); }
      return true;
    }
    if (dP <= e.T.reach + 0.5 && e.cdT <= 0) {
      if (Math.random() < 0.5) startAttack(e, 'slam', enraged ? 0.8 : 1, 'player');
      else startAttack(e, 'swipe', 0.6, 'player');
      return true;
    }
    return false;
  }

  // ---------- the frame ----------
  function update(dt, t, { locked = false } = {}) {
    if (!active) return;
    animateLandmarks(t);
    if (bannerT > 0) { bannerT -= dt; if (bannerT <= 0) banner.hidden = true; } // a banner fades also while a window is open
    if (locked) return; // a window is open: the fight waits
    if (slowT > 0) { // real time runs the slow motion out; the world gets the scaled step
      slowT = Math.max(0, slowT - dt);
      const back = 1 - slowT / slowDur;
      dt *= slowTo + (1 - slowTo) * back * back;
    }
    { const k = Math.min(1, dt * 12); kickX -= kickX * k; kickZ -= kickZ * k; }
    clock += dt;
    const { pos, avatar } = getPlayer();
    cd = Math.max(0, cd - dt); lungeCd = Math.max(0, lungeCd - dt); dashCd = Math.max(0, dashCd - dt); iframes = Math.max(0, iframes - dt); swingT = Math.max(0, swingT - dt);
    comboT = Math.max(0, comboT - dt); skillCd = Math.max(0, skillCd - dt);
    if (reloadT > 0) { reloadT -= dt; if (reloadT <= 0) { reloadT = 0; mag = WEAPONS.blaster.mag; syncHud(); } }
    arcBackT -= dt;
    if (arcBack && arcBackT <= 0) { // Energy is back: the staff the game took away returns on its own
      arcBackT = 0.4;
      const p = world.getCombatProfile();
      if (p.weapon !== 'pickaxe') arcBack = false;
      else if (p.energy >= WEAPONS.arc.energy * 4) { arcBack = false; world.setWeapon('arc'); fellBack = ''; syncHud(); }
    }
    if (dashT > 0) {
      dashT -= dt; ghostT -= dt;
      if (lunge) { // run at it: keep turning toward it, kick up dust, and swing on arrival
        const e = lunge.e, alive = enemies.includes(e) && e.hp > 0;
        const ex = alive ? e.group.position.x - pos.x : 0, ez = alive ? e.group.position.z - pos.z : 0;
        const gap = alive ? Math.hypot(ex, ez) - e.T.size * 0.4 : 0;
        if (alive && gap > 0.01) { dashDir.set(ex, ez).normalize(); if (avatar) avatar.group.rotation.y = Math.atan2(ex, ez); }
        if (ghostT <= 0) { ghostT = 0.07; vfx.puff(pos.x, 0.15, pos.z, 0xe2e8f0, 0.3, 0.3); }
        if (dashT <= 0 || !alive || gap <= LUNGE.stop || dead) {
          const { lv, spin } = lunge;
          lunge = null; dashT = 0;
          if (!dead) { swingT = spin ? 0.3 : 0.22; fx.swing?.(); swingPickaxe(lv, { spin }); }
        }
      } else if (ghostT <= 0) { ghostT = 0.035; vfx.ghost(pos.x, pos.z, avatar?.group.rotation.y ?? 0, world.getCombatProfile().fxColor); }
    }
    trauma = Math.max(0, trauma - dt * 1.6);
    if ((holdAttack || holdKey) && !locked) attack();

    if (dead) {
      respawnT -= dt;
      if (respawnT <= 0) { dead = false; hp = maxHp; hooks.respawn?.(run?.mode === 'night' ? [PLOT_C.x, PLOT_C.z + 4] : [0, 4]); syncHud(); }
    } else if (clock - lastHurt > REGEN_DELAY && hp < maxHp && !run) { hp = Math.min(maxHp, hp + REGEN_RATE * dt); }

    if (run) runDirector(dt); else quarryDirector(dt);
    outbreakDirector(dt, t);

    // send quarry kills to the city goal in small batches
    killSendT -= dt;
    if (killBatch > 0 && killSendT <= 0) { const n = Math.min(20, killBatch); killBatch -= n; killSendT = 16; season?.kills(n).catch(() => {}); }

    const frozen = hitstop > 0;
    hitstop = Math.max(0, hitstop - dt);
    const edt = frozen ? 0 : dt;
    if (jitterOf) {
      const e = jitterOf, p = e.group.position;
      p.x -= e.jx || 0; p.z -= e.jz || 0; e.jx = e.jz = 0;
      if (frozen && enemies.includes(e) && !e.T.boss) {
        const a = Math.min(0.14, hitstop * 1.6) * Math.max(0.7, e.T.size) * (Math.floor(t * 60) % 2 ? 1 : -1);
        e.jx = e.jdx * a; e.jz = e.jdz * a; p.x += e.jx; p.z += e.jz;
      } else jitterOf = null;
    }
    const camQ = cam.quaternion;
    const frenzy = mutation()?.id === 'frenzy' ? 1.2 : 1;

    for (const tm of [...timers]) {
      tm.t -= edt;
      tm.tele?.set(1 - Math.max(0, tm.t) / tm.dur);
      if (tm.t <= 0) { tm.tele?.end(); timers.splice(timers.indexOf(tm), 1); tm.fn(); }
    }
    for (const hz of [...hazards]) {
      hz.t -= edt; hz.tick -= edt;
      if (hz.tick <= 0) { hz.tick = 0.5; if (!dead && Math.hypot(pos.x - hz.x, pos.z - hz.z) < hz.r) hurtPlayer(5, null); }
      if (hz.t <= 0) hazards.splice(hazards.indexOf(hz), 1);
    }

    for (const e of [...enemies]) {
      if (!enemies.includes(e)) continue; // the run ended, or the boss fell, while this loop was going
      const g = e.group, p = g.position;
      if (e.spawnT > 0) { e.spawnT -= dt; g.scale.setScalar(Math.min(1, 1 - e.spawnT / 0.5 + 0.01)); continue; }
      if (e.punchT > 0) { // squash on a hit, then spring back
        e.punchT -= dt;
        const a = Math.sin(Math.max(0, e.punchT) / PUNCH * Math.PI) * 0.24;
        g.scale.set(1 + a, 1 - a * 0.7, 1 + a);
      } else g.scale.setScalar(1);
      if (edt && (e.kx || e.kz)) {
        const k = Math.min(1, edt * KNOCK_RATE);
        p.x += e.kx * k / KNOCK_RATE; p.z += e.kz * k / KNOCK_RATE;
        e.kx *= 1 - k; e.kz *= 1 - k;
        if (Math.abs(e.kx) + Math.abs(e.kz) < 0.05) e.kx = e.kz = 0;
        if (run?.mode === 'rift') { const r = Math.hypot(p.x, p.z); if (r > ARENA_R - 0.5) { p.x *= (ARENA_R - 0.5) / r; p.z *= (ARENA_R - 0.5) / r; } }
      }
      e.barG.quaternion.copy(g.quaternion).invert().multiply(camQ); // faces you, whichever way the Glitch is turned
      e.bar.scale.x = Math.max(0.001, e.hp / e.max); e.bar.position.x = -(1 - e.bar.scale.x) / 2;
      const flash = e.hitT > 0;
      if (flash !== e.flashed) { e.flashed = flash; for (const q of e.mats) q.m.emissive.setHex(flash ? (e.T.size > 1.2 ? 0x4a4a4a : 0xb0b0b0) : q.base); } // a big body lit full white drowns the screen in glow
      e.hitT -= dt;
      e.strikeT = Math.max(0, e.strikeT - dt);
      if (e.crest) { e.crest.rotation.y = t * 2; e.crest.position.y = e.height + 0.25 + Math.sin(t * 3) * 0.1; }
      e.moving = false;
      if (edt) think(e, edt, t, pos, frenzy);
      if (!enemies.includes(e)) continue;
      if (!flash || e.type === 'mite') e.anim({ t, dt: edt, moving: e.moving, wind: e.atk && e.atk !== 'charge' ? 1 - Math.max(0, e.atkT) / e.atkDur : 0, kind: e.atk === 'charge' ? 'pull' : e.atk, strike: e.atk === 'charge' ? 1 : e.strikeT / 0.2, enraged: Boolean(e.enraged) });
    }
    if (bossBar && !bossBar.hidden) { const b = enemies.find((x) => x.T.boss); if (b) bossBar.querySelector('i').style.width = `${(b.hp / b.max) * 100}%`; }

    for (const s of [...shots]) {
      if (!shots.includes(s)) continue;
      s.t -= dt;
      s.m.position.addScaledVector(s.v, dt);
      s.trail -= dt;
      if (s.trail <= 0) { s.trail = s.orb ? 0.05 : 0.025; vfx.puff(s.m.position.x, s.m.position.y, s.m.position.z, s.color, s.orb ? 0.26 : 0.16, s.orb ? 0.35 : 0.2); }
      if (s.orb) { s.m.rotation.x += dt * 6; s.m.rotation.y += dt * 8; s.m.scale.setScalar(1 + Math.sin(s.t * 18) * 0.18); }
      let gone = s.t <= 0, hitAt = null;
      if (s.mine) {
        for (const e of enemies) {
          const ep = e.group.position;
          if (e.spawnT <= 0.2 && Math.hypot(ep.x - s.m.position.x, ep.z - s.m.position.z) < e.T.size * 0.6 + 0.3) { hurtEnemy(e, s.dmg, { crit: s.crit, knock: s.turret ? 0 : 0.4, from: pos }); gone = true; break; }
        }
      } else if (s.goal === 'player') {
        if (Math.hypot(pos.x - s.m.position.x, pos.z - s.m.position.z) < 0.7) { hurtPlayer(s.dmg, null); gone = true; hitAt = s.m.position; }
      } else if (s.goal && Math.hypot(s.goal.x - s.m.position.x, s.goal.z - s.m.position.z) < 0.9 && run) {
        hitStructure(s.goal, s.dmg); gone = true; hitAt = s.m.position;
      }
      if (hitAt) { vfx.flash(hitAt.x, hitAt.y, hitAt.z, s.color, 1.4, 0.15); burst(hitAt.x, hitAt.y, hitAt.z, s.color, 4); }
      if (gone) { s.m.parent?.remove(s.m); s.m.geometry.dispose(); s.m.material.dispose(); shots.splice(shots.indexOf(s), 1); }
    }

    vfx.update(dt);

    // how deep in a fight you are, for the camera: it comes in close while Glitches are on you
    let hot = 0;
    if (!dead) for (const e of enemies) { if (e.aggro && e.hp > 0 && Math.hypot(e.group.position.x - pos.x, e.group.position.z - pos.z) < 14) { hot = 1; break; } }
    heat += (hot - heat) * (1 - Math.exp(-dt * (hot ? 2.2 : 1.1)));
    const danger = dead ? 0 : Math.max(0, Math.min(1, (0.4 - hp / maxHp) / 0.3));
    const edge = danger ? Math.round(danger * (0.7 + Math.sin(clock * (4 + danger * 5)) * 0.3) * 40) / 40 : 0;
    if (edge !== lowShown) { lowShown = edge; low.style.opacity = String(edge); }

    const w = innerWidth, h = innerHeight;
    { // point at the nearest Glitches that are off screen: the ones a fight is waiting on
      const far = [];
      if (!dead && (run || enemies.some((e) => e.aggro))) {
        for (const e of enemies) {
          if (e.hp <= 0 || !(e.aggro || e.zone === 'run')) continue;
          tmp.copy(e.group.position); tmp.y += 0.8;
          const cs = tmp.clone().applyMatrix4(cam.matrixWorldInverse); // x right, y up, -z ahead
          tmp.project(cam);
          if (cs.z < 0 && Math.abs(tmp.x) < 0.94 && Math.abs(tmp.y) < 0.9) continue; // on screen
          far.push({ d: Math.hypot(e.group.position.x - pos.x, e.group.position.z - pos.z), x: cs.x, y: cs.z });
        }
        far.sort((a, b) => a.d - b.d);
      }
      aimEls.forEach((el, i) => {
        const f = far[i];
        if (!f) { if (!el.hidden) el.hidden = true; return; }
        const len = Math.hypot(f.x, f.y) || 1, dx = f.x / len, dy = f.y / len; // ahead is up the screen, behind is down
        el.hidden = false;
        el.style.transform = `translate(${w / 2 + dx * w * 0.44}px, ${h / 2 + dy * h * 0.4}px) translate(-50%, -50%) rotate(${Math.atan2(dy, dx)}rad)`;
      });
    }
    for (const n of nums) {
      if (n.t <= 0) continue;
      n.t -= dt; n.pos.y += n.vy * dt;
      tmp.copy(n.pos).project(cam);
      if (n.t <= 0 || tmp.z > 1) { n.el.style.opacity = '0'; continue; }
      n.el.style.opacity = String(Math.min(1, n.t * 2));
      const punch = n.t > 0.78 ? 1 + (n.t - 0.78) * 4 : 1; // numbers land big, then settle
      n.el.style.transform = `translate(${(tmp.x * 0.5 + 0.5) * w}px, ${(-tmp.y * 0.5 + 0.5) * h}px) translate(-50%, -50%) scale(${punch.toFixed(2)})`;
    }
    if ((clock * 4 | 0) !== ((clock - dt) * 4 | 0)) syncHud();
  }

  // one Glitch, one frame: where it goes, when it winds up, when the hit lands
  function think(e, edt, t, pos, frenzy) {
    const g = e.group, p = g.position, T = e.T;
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
    if (!run && !e.aggro) { p.x += Math.sin(t * 0.7 + p.z) * edt * 0.6; p.z += Math.cos(t * 0.6 + p.x) * edt * 0.6; e.moving = true; return; }
    const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz) || 1;
    const clampArena = () => { if (run?.mode === 'rift') { const r = Math.hypot(p.x, p.z); if (r > ARENA_R - 0.5) { p.x *= (ARENA_R - 0.5) / r; p.z *= (ARENA_R - 0.5) / r; } } };
    const reach = T.reach + (goal === 'player' ? 0 : 0.9);
    e.cdT -= edt;

    if (e.atk) {
      e.atkT -= edt;
      const k = 1 - Math.max(0, e.atkT) / e.atkDur;
      e.tele?.set(k);
      if (e.atk === 'fuse') { // still crawling at you while it blinks
        g.rotation.y = Math.atan2(dx, dz);
        if (d > 0.8) { p.x += (dx / d) * T.speed * 0.35 * edt; p.z += (dz / d) * T.speed * 0.35 * edt; clampArena(); }
        e.tele?.move(p.x, p.z);
      } else if (e.atk === 'charge') { // The Rugger runs down its lane
        p.x += e.lane.x * 30 * edt; p.z += e.lane.z * 30 * edt; clampArena();
        e.moving = true;
        if (Math.random() < 0.6) vfx.ghost(p.x, p.z, g.rotation.y, 0xff1744);
        if (!e.hitDone && dP < 2.1) { e.hitDone = true; hurtPlayer(24 + (run ? (run.tier - 1) * 6 : 0), e); }
      } else if (e.atk === 'barrage') { // rings of orbs, each turned a little from the last
        const volleys = e.enraged ? 3 : 2;
        if (e.vol < volleys && k >= (e.vol + 0.6) / (volleys + 0.4)) {
          const n = 10, off = e.vol * 0.31 + t;
          for (let i = 0; i < n; i++) { const a = off + (i / n) * 6.283; fireOrb(e, new THREE.Vector3(Math.sin(a), 0, Math.cos(a)), 'player', 6.5, 10 + (run ? (run.tier - 1) * 3 : 0), 2.8); }
          vfx.ring(p.x, p.z, 0xe879f9, 0.5, 4, 0.3); fx.shot?.();
          e.vol++;
        }
      } else if (e.atk !== 'pull') g.rotation.y = Math.atan2(dx, dz);
      if (e.atkT <= 0) strike(e, dP);
      return;
    }

    g.rotation.y = Math.atan2(dx, dz);
    if (T.boss) { if (bossThink(e, dP, edt)) return; }
    else if (d <= reach && e.cdT <= 0) { startAttack(e, T.atk, T.windup, goal); return; }

    // out in the city a ranged Glitch comes in close, so it is on the street with you and not behind a building
    if (d > reach * (T.ranged ? (run ? 0.72 : 0.55) : 0.8)) {
      const sp = T.speed * frenzy * (run?.mode === 'rift' ? 1 + run.wave * 0.06 : 1) * (e.enraged ? 1.35 : 1);
      p.x += (dx / d) * sp * edt; p.z += (dz / d) * sp * edt;
      e.moving = true;
      clampArena();
    }
    // ranged ones back off when you get close, but slowly: a pickaxe can still catch them
    if (T.ranged && goal === 'player' && dP < 3.5) { p.x -= (dx / d) * T.speed * 0.45 * edt; p.z -= (dz / d) * T.speed * 0.45 * edt; e.moving = true; clampArena(); }
    // Glitches don't stand inside each other
    for (const o of enemies) {
      if (o === e || o.spawnT > 0) continue;
      const ox = p.x - o.group.position.x, oz = p.z - o.group.position.z, od = Math.hypot(ox, oz), min = (T.size + o.T.size) * 0.55;
      if (od > 0.001 && od < min) { const push = (min - od) * 0.5 * (T.boss ? 0 : 1); p.x += (ox / od) * push; p.z += (oz / od) * push; }
    }
  }

  return {
    update, attack, skill, dash, swapWeapon, pickWeapon, heal, startNight, enterRift, openGate, endRun,
    holdAttack(on) { holdKey = Boolean(on); },
    setActive(on) {
      active = on;
      if (!on) holdKey = holdAttack = false;
      bar.hidden = pad.hidden = !on;
      portal.visible = beacon.visible = on;
      if (!on) { if (run) endRun(false); clearEnemies(); vfx.clear(); banner.hidden = true; gate.hidden = true; obMark.visible = false; heat = 0; low.style.opacity = '0'; lowShown = 0; }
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
    get dashVel() { const sp = lunge ? LUNGE.speed : DASH.speed; return dashT > 0 ? { x: dashDir.x * sp, z: dashDir.y * sp } : null; },
    get lunging() { return Boolean(lunge) && dashT > 0; },
    get swing() { return swingT; },
    get shake() { return trauma * trauma * feelSettings.shake; },
    get kick() { return { x: kickX * feelSettings.shake, z: kickZ * feelSettings.shake }; }, // the camera is shoved along a hit, then comes back
    get timeScale() { return slowT > 0 ? slowTo + (1 - slowTo) * (1 - slowT / slowDur) ** 2 : 1; },
    get heat() { return heat; },
    get inRift() { return run?.mode === 'rift'; },
    get running() { return run?.mode || null; },
    // where the Glitches stand, for the minimap (not in the Rift: its arena is not on the city's map)
    dots() { return run?.mode === 'rift' ? [] : enemies.filter((e) => e.hp > 0).slice(0, 40).map((e) => [e.group.position.x, e.group.position.z]); },
    get dead() { return dead; },
    get arenaRadius() { return ARENA_R - 0.8; },
    get presenceAct() { return run?.mode === 'rift' ? 3 : (enemies.some((e) => e.aggro) ? 2 : 0); },
    get quarryKills() { return quarryKills; },
    // weapon out: in a run, with a Glitch after you, or just after a swing
    get armed() { return Boolean(run) || clock - armedAt < 6 || enemies.some((e) => e.aggro); },
    // this hour's outbreak, for the tracker and the map
    get fightZones() { const z = []; if (ob?.phase === 'fight') z.push({ x: ob.x, z: ob.z, r: 15 }); if (run?.mode === 'night') z.push({ x: PLOT_C.x, z: PLOT_C.z, r: 17 }); return z; },
    get outbreak() { return ob ? { name: ob.name, x: ob.x, z: ob.z, endsAt: ob.endsAt, done: ob.phase === 'done', fighting: ob.phase === 'fight', total: ob.total || 0, left: ob.phase === 'fight' ? ob.queue.reduce((n, k) => n + (k === 'elite' ? 1 : PACK[k] || 1), 0) + enemies.filter((e) => e.zone === 'outbreak').length : 0 } : null; },
    ...(import.meta.env?.DEV && { _spawn: spawn, _pop: pop, _fx: burst, _hurt: hurtEnemy, _vfx: vfx, _rift: rift }), // local filming
    get _debug() { return import.meta.env?.DEV ? { enemies, run, shots, hazards, hurtAll: (n) => { for (const e of [...enemies]) if (e.spawnT <= 0) hurtEnemy(e, n); } } : null; },
  };
}
