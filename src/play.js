import { createPlayerPresence } from './player-presence.js';
import { rigAvatar } from './avatar-rig.js';
import { DEFAULT_BUILDER_APPEARANCE } from './default-builder.js';
import { createStreetAudio } from './street-audio.js';
import { createCombat } from './combat.js';
import { feelSettings, setFeel, shakeNoise } from './juice.js';
import { createGlow } from './play-glow.js';
import { createItemGuide } from './item-guide.js';
import { createSeasonClient } from './season-client.js';
import { gamePass, gameHandle, gameWallet } from './game-access.js';
import { restoreWallet } from './wallet.js';
import { LANGS, currentLang, setLang } from './i18n.js';
// BaseCity Game Mode (GTA / Minecraft-inspired third-person voxel explorer):
// - Over-the-shoulder smooth camera with dynamic sprint/drive FOV
// - Walk & tuned Drive modes (Boat removed due to small river network)
// - Strict Ownership-Gated Character Locker (C): requires owning a Blocky on Base (checks colony, /api/claim & onchain BCB/BLOCKY)
// - Citizen Tasks & Live USDC Jobs Board (T): 1:1 Base society missions + live paid Base USDC agent jobs
// - Glowing 3D interaction pads in front of onchain DeFi/Launchpad/Stocks/Agents buildings
// - Emotes (1: GM wave, 2: Celebration jump, 3: Snapshot photo)
// - GTA Minimap Radar + Fullscreen Interactive City Map (M) with click-to-travel / GPS route
import * as THREE from 'three';
import { buildBlocky } from './citizens.js';
import { CONFIG } from './config.js';
import { setAdSlotWelcome } from './city.js';
import { makeBlocky, PITCH, GPU_FRONTAGE, STREET_LOT_HALF, STREET_LOT_SCALE, isWater, BASELIVE_LOTS, STOCKS_LOTS, TRAIT_LABEL } from './sim.js';
import { esc, who } from './names.js';
import { now } from './time.js';
import { PROJECTS } from './projects.js';
import { createGameWorld, GAME_NODES } from './game-world.js';
import { createSkatePlaza, createSkateRoom, makeSkateboardMesh, getPlazaSurface, isInsideSkatePlaza, SKATE_PLAZA } from './skate-plaza.js';
import { createTaskBoard } from './task-board.js';
import { goalStage, raidShares, RAID_SHARE, CUP } from './season-rules.js';
import { itemSprite, itemIcon, poiSpriteId, rarityGemId } from './items.js';

const v3 = () => new THREE.Vector3();
const OPEN_LOTS = new Set([
  'park', 'lakepark', 'flowergarden', 'playground', 'court',
  'soccer', 'garden', 'farm', 'square', 'reserve', 'solarfarm',
]);

const POIS = [];
const ALL_POIS = GAME_NODES;
const MAP_CATS = [['all', 'All'], ['build', 'Mine & Build'], ['city', 'City']];

function makeCarMesh() {
  const g = new THREE.Group();
  const box = (w, h, d, c, x, y, z) => {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshLambertMaterial({ color: c }),
    );
    m.position.set(x, y, z);
    m.castShadow = true;
    g.add(m);
    return m;
  };
  box(1.22, 0.36, 2.25, 0x0052ff, 0, 0.34, 0);
  box(0.98, 0.38, 1.1, 0xdceeff, 0, 0.68, -0.1);
  box(1.24, 0.1, 0.12, 0xffd23f, 0, 0.36, 1.13);
  box(1.24, 0.1, 0.1, 0xff3b5c, 0, 0.38, -1.13);
  for (const [x, z] of [[-0.6, 0.7], [0.6, 0.7], [-0.6, -0.7], [0.6, -0.7]]) {
    box(0.2, 0.34, 0.34, 0x1b1f27, x, 0.17, z);
  }
  return g;
}

function makeInteractionPads() {
  const group = new THREE.Group();
  const pads = [];
  for (const poi of POIS) {
    if (!poi.pad) continue;
    const col = parseInt(poi.color.replace('#', ''), 16);
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.95, 1.35, 24),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.72, side: THREE.DoubleSide }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(poi.enter[0], 0.14, poi.enter[1]);
    group.add(ring);

    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.55, 2.8, 12, 1, true),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false }),
    );
    beam.position.set(poi.enter[0], 1.5, poi.enter[1]);
    group.add(beam);
    pads.push({ ring, beam });
  }
  return { group, pads };
}

function makeGmBubble() {
  const cv = document.createElement('canvas');
  cv.width = 160; cv.height = 64;
  const g = cv.getContext('2d');
  g.fillStyle = '#0d0e11';
  g.beginPath(); g.roundRect(4, 4, 152, 56, 10); g.fill();
  g.strokeStyle = '#ffc83d'; g.lineWidth = 4; g.stroke();
  g.fillStyle = '#ffc83d'; g.font = '800 32px Inter, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('GM', 80, 34);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false }));
  sp.scale.set(1.6, 0.64, 1);
  sp.visible = false;
  return sp;
}

function modalOpen() {
  return Boolean(document.querySelector('.td-wrap:not([hidden]), .cinema-room:not([hidden]), .skate-room:not([hidden]), .gm-modal-wrap:not([hidden])'));
}

export function createPlayMode({ scene, renderer, city, controls, street, sim, crew, views, toast, onInteract, onOpenRanks, onOpenAction, onConnectWallet, onExit }) {
  const cam = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.1, 450);
  const glow = createGlow({ renderer, scene, camera: cam });
  const hud = document.getElementById('play-hud');
  const promptEl = document.getElementById('play-prompt');
  const exitBtn = document.getElementById('play-exit');
  const padEl = document.getElementById('play-pad');
  const charBtn = document.getElementById('play-char-btn');
  const mapBtn = document.getElementById('play-map-btn');
  const questBtn = document.getElementById('play-quest');
  { const m = document.getElementById('play-mint'); if (m) m.hidden = true; } // the NFT mint page: shown once the First Shift is done (syncNewcomer)
  const rankBtn = document.getElementById('play-rank-btn');
  const speedEl = document.getElementById('play-speed');
  const emoteBar = document.getElementById('play-emotes');
  // Desktop: one fixed bar at the bottom for the fight, the menu on the right with My Plot first, the emotes
  // behind one button (B), Sound up by Settings. Phones keep their own layout.
  const deskHud = !(typeof matchMedia === 'function' && matchMedia('(max-width: 900px), (pointer: coarse)').matches);
  let emoteBtn = null;
  const setEmotes = (on) => { emoteBar?.classList.toggle('open', on); emoteBtn?.setAttribute('aria-expanded', String(on)); };
  if (deskHud && hud) {
    document.body.classList.add('hud2');
    const dock = document.getElementById('play-dock'), cta = document.getElementById('play-cta');
    if (dock && cta) dock.prepend(cta);
    const snd = document.getElementById('play-sound'), set = document.getElementById('play-text-btn');
    if (snd && set) { snd.className = 'btn small-pill'; set.after(snd); }
    if (emoteBar) {
      emoteBtn = document.createElement('button');
      emoteBtn.type = 'button'; emoteBtn.id = 'play-emote-btn'; emoteBtn.className = 'gm-emote-btn';
      emoteBtn.setAttribute('aria-expanded', 'false');
      emoteBtn.innerHTML = '<kbd>B</kbd><span>Emotes</span>';
      emoteBtn.onclick = () => setEmotes(!emoteBar.classList.contains('open'));
      hud.appendChild(emoteBtn);
    }
  }
  const userBtn = document.getElementById('play-user-btn');
  const userPill = document.getElementById('play-user-pill');
  const newsBtn = document.getElementById('play-news-btn');
  const shopBtn = document.getElementById('play-shop-btn');
  const ctaBtn = document.getElementById('play-cta');
  const skateParkBtn = document.getElementById('play-skatepark-btn');
  const guideBtn = document.getElementById('play-guide-btn');
  // Text size (Aa): the panels in three sizes, remembered on this device
  {
    const SIZES = [['', 'Normal'], ['l', 'Large'], ['xl', 'Largest']];
    let size = 0;
    try {
      const saved = localStorage.getItem('basecity:text');
      // nobody chose yet: on a wide desktop window the panels start a size up, they read as tiny there
      if (saved === null) size = window.innerWidth >= 1700 && !(typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches) ? 1 : 0;
      else size = Math.max(0, SIZES.findIndex(([k]) => k === saved));
    } catch { /* none */ }
    const textBtn = document.getElementById('play-text-btn');
    const apply = () => {
      if (SIZES[size][0]) document.documentElement.dataset.ui = SIZES[size][0]; else delete document.documentElement.dataset.ui;
    };
    apply();
    // Settings: a small panel under the button. Text size, and how hard a hit shakes, flashes and buzzes
    const panel = document.createElement('div');
    panel.className = 'play-settings'; panel.hidden = true;
    const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    const seg = (name, cur, opts) => `<div class="ps-seg" role="group">${opts.map(([v, l]) => `<button type="button" data-ps="${name}" data-v="${v}" class="${String(cur) === String(v) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
    const draw = () => {
      panel.innerHTML = `
        <b>SETTINGS</b>
        <label>Language</label><div data-noi18n>${seg('lang', currentLang(), LANGS)}</div>
        <label>Text size</label>${seg('text', size, SIZES.map(([, l], i) => [i, l]))}
        <label>Screen shake</label>${seg('shake', feelSettings.shake, [[0, 'Off'], [0.5, 'Low'], [1, 'Full']])}
        <label>Hit flashes</label>${seg('flash', feelSettings.flash, [[false, 'Off'], [true, 'On']])}
        ${touch ? `<label>Vibration</label>${seg('buzz', feelSettings.buzz, [[false, 'Off'], [true, 'On']])}` : ''}
        <small>Saved on this device. Keys and how to play are under Help.</small>`;
    };
    (textBtn?.closest('.play-hud') || document.body).append(panel); // above the tracker, not under it
    textBtn?.addEventListener('click', (e) => { e.stopPropagation(); panel.hidden = !panel.hidden; if (!panel.hidden) draw(); });
    panel.addEventListener('click', (e) => {
      e.stopPropagation();
      const b = e.target.closest('[data-ps]');
      if (!b) return;
      const v = b.dataset.v;
      if (b.dataset.ps === 'lang') { if (v !== currentLang()) setLang(v); return; }
      if (b.dataset.ps === 'text') { size = Number(v); try { localStorage.setItem('basecity:text', SIZES[size][0]); } catch { /* none */ } apply(); }
      else if (b.dataset.ps === 'shake') setFeel('shake', Number(v));
      else setFeel(b.dataset.ps, v === 'true');
      draw();
    });
    addEventListener('click', () => { panel.hidden = true; });
    addEventListener('keydown', (e) => { if (e.code === 'Escape') panel.hidden = true; });
  }
  const soundBtn = document.getElementById('play-sound');
  const streetAudio = createStreetAudio();
  let stride = 0;
  function syncSoundButton() {
    if (!soundBtn) return;
    soundBtn.textContent = streetAudio.enabled ? 'Sound on' : 'Sound off';
    soundBtn.setAttribute('aria-pressed', String(streetAudio.enabled));
  }
  if (soundBtn) soundBtn.onclick = () => { streetAudio.toggle(); syncSoundButton(); };
  syncSoundButton();
  const unlockStreetAudio = () => { if (active) streetAudio.unlock(); };
  document.addEventListener('pointerdown', unlockStreetAudio, { passive: true });
  document.addEventListener('keydown', unlockStreetAudio);
  document.addEventListener('visibilitychange', () => { if (document.hidden) streetAudio.drive(0, false); });


  // 3D Golden GPS Beacon Pillar (lights up destination when setting route on Map)
  const gpsBeacon = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.72, 16, 16, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xffc83d, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }),
  );
  gpsBeacon.visible = false;
  city.root.add(gpsBeacon);

  let trackerEl = null, obSig = '';
  let trackerCollapsed = true;
  let trackerHow = ''; // the city contract whose how-to line is open in the tracker

  const DEFAULT_AVATAR_KEY = 'basecity:default_avatar:v1';
  const BASE_CUSTOM = DEFAULT_BUILDER_APPEARANCE;
  function loadDefaultAvatar() {
    try {
      const saved = JSON.parse(localStorage.getItem(DEFAULT_AVATAR_KEY) || 'null');
      if (saved && typeof saved === 'object') return { ...BASE_CUSTOM, ...saved };
    } catch { /* ignore */ }
    return { ...BASE_CUSTOM };
  }
  let customAvatar = loadDefaultAvatar();

  const firstShiftStops = [
    { id: 'quarry', flag: 'mined', title: 'Mine silicon', hint: 'At River Silicon Quarry, <i class="key-hint">press E or </i>tap Mine Silicon.', why: 'Silicon is what everything is built from.' },
    { id: 'quarry', flag: 'fought', title: 'Clear 3 Glitches', hint: 'Glitches come for the quarry once you dig. <i class="key-hint">Press F or </i>tap Attack.' },
    { id: 'fab', flag: 'crafted', title: 'Craft AI chips', hint: '<i class="key-hint">Press U or </i>tap Craft, then Refine on AI Chips.', why: 'Chips buy tools, weapons and the buildings for your plot.' },
    { id: 'myplot', flag: 'built', title: 'Build your first structure', hint: 'Claim your plot, select a tile and place a structure.', why: 'Your plot is your base. What stands on it makes Chips and bonuses for you.' },
  ];

  // after the First Shift: what to go for next, one step at a time, up to the Rift's higher tiers
  const journeyStops = [
    { id: 'beacon', done: (w) => w.stats.nightShifts >= 1, title: 'Hold a Night Shift', hint: 'Build a turret or two on your plot, then start the shift at the Defense Beacon. Hold 5 waves.' },
    { id: 'rift', done: (w) => w.stats.riftBest > 0, title: 'Enter the Rift', hint: 'The purple tear in the west. Clear as many waves as you can: it pays far more than digging.' },
    { id: 'rift', done: (w) => w.stats.bossKills >= 1, title: 'Beat The Rugger', hint: 'It waits on wave 6. Sharpen your pickaxe and make armor at the Chip Fab first. Red on the ground means move.' },
    { id: 'outbreak', done: (w) => (w.stats.outbreaks || 0) >= 1, title: 'Clear an outbreak', hint: 'Every hour Glitches break out somewhere in the outer districts. A red beam marks the spot.' },
    { id: 'rift', done: (w) => w.riftTier >= 3, title: 'Reach Rift Tier 3', hint: 'Beating The Rugger opens the next tier: tougher Glitches, more loot, more season points.' },
  ];
  function nextGoal() {
    const p = world.getProgressionSummary();
    const first = firstShiftStops.find(({ flag }) => !p.firstShift[flag]);
    if (first) {
      const kills = Math.min(3, world.stats.kills || 0);
      return { ...first, title: first.flag === 'fought' ? `${first.title} · ${kills}/3` : first.title, label: `FIRST SHIFT · ${firstShiftStops.indexOf(first) + 1}/${firstShiftStops.length}` };
    }
    let j = journeyStops.find((g) => !g.done(world));
    const jAt = journeyStops.indexOf(j) + 1;
    // a Night Shift with no turret is lost at the first wave: the step before it is building one
    if (j?.id === 'beacon' && j.title === 'Hold a Night Shift') {
      const built = world.turretsUp() > 0;
      j = { ...j, steps: [['Build a Chip Turret', built], ['Hold 5 waves', false]],
        ...(built ? { cta: 'Go to the Night Shift', hint: 'Glitches roam there. Fill your health before you go.' }
          : { id: 'plot-studio', cta: 'Build a turret', hint: 'A turret shoots the Glitches that come for your plot. Without one the shift falls at once.' }) };
    }
    return j ? { ...j, label: `NEXT GOAL · ${jAt}/${journeyStops.length}` } : null;
  }

  const world = createGameWorld({
    city,
    toast,
    getWallet: () => ({ account: walletAccount, provider: walletProvider }),
    getBlocky: () => playerCharacter,
    getCitizenTier: () => getCitizenTier(),
    getMemeItem: () => 'none',
    getCustomAvatar: () => customAvatar,
    getCombatBlock: () => combat?.block() || null,
    getRunning: () => combat?.running || null,
    onHeal: (n) => (n ? combat?.heal(n) : combat?.refresh()),
    onOpenAction: (act, arg) => {
      if (act === 'night-shift') { world.closeAll(); combat?.startNight(); return; }
      if (act === 'rift') { world.closeAll(); combat?.openGate(); return; }
      if (act === 'skate-run') {
        enterSkatePark();
        return;
      }
      if (String(act).startsWith('node:')) {
        const nid = act.slice(5);
        const node = GAME_NODES.find((n) => n.id === nid);
        if (node) world.handleNodeInteract(node);
        return;
      }
      onOpenAction?.(act, arg);
    },
    onTravelTo: (x, z, label) => navigateTo(x, z, label),
    onTeleportTo: (x, z) => travelTo(x, z),
    onOpenLocker: (onBack) => openLocker(onBack),
    onStateChange: () => { syncUserPill(); renderQuestTracker(); },
  });

  const skateRoom = createSkateRoom({
    audio: streetAudio,
    toast,
    getBlocky: () => playerCharacter,
    onRunFinished: (res) => world.recordSkateRun(res),
  });

  const skatePlaza = createSkatePlaza({
    city,
    scene,
    renderer,
    audio: streetAudio,
    toast,
    getPlayerName: () => playerCharacter?.name || customAvatar.name || 'Builder',
    onRunFinished: (res) => world.recordSkateRun(res),
    onToggleSkateMode: (on) => (on ? enterSkatePark() : exitSkatePark()),
    onExitPark: () => exitSkatePark(),
    onTeleportToPlaza: (x, z) => {
      pos.set(x, SKATE_PLAZA.deckY, z);
      vy = 0;
      grounded = true;
      speedCur = 0;
      yaw = 0;
      navGoal = null;
      navPath = [];
      if (avatar) {
        avatar.group.position.set(pos.x, pos.y + 0.17, pos.z);
        avatar.group.rotation.y = Math.PI;
      }
      drawRadar(mapCtx, mapCanvas);
    },
  });

  function initDockSprites() {
    if (userBtn) userBtn.innerHTML = `${itemIcon('chips', 18)}<span>Craft<i class="key-hint"> (U)</i></span>`;
    if (mapBtn) mapBtn.innerHTML = `${itemIcon('compass-gold', 18)}<span>Map<i class="key-hint"> (M)</i></span>`;
    const itemsBtn = document.getElementById('play-items-btn');
    if (itemsBtn) itemsBtn.innerHTML = `${itemIcon('reward-chest', 18)}<span>Items<i class="key-hint"> (I)</i></span>`;
    if (questBtn) questBtn.innerHTML = `${itemIcon('poi-tasks', 18)}<span>Tasks<i class="key-hint"> (T)</i></span>`;
    const walBtn = document.getElementById('play-wallet-btn');
    if (walBtn) walBtn.innerHTML = `${itemIcon('coin-usdc', 18)}<span>${CONFIG.showMint ? 'Wallet · NFT' : 'Wallet'}</span>`;
    if (newsBtn) newsBtn.innerHTML = `${itemIcon('newspaper', 18)}<span>News<i class="key-hint"> (N)</i></span>`;
    if (shopBtn) shopBtn.innerHTML = `${itemIcon('poi-shop', 18)}<span>Shop<i class="key-hint"> (B)</i></span>`;
    if (rankBtn) rankBtn.innerHTML = `${itemIcon('poi-ranks', 18)}<span>Ranks<i class="key-hint"> (L)</i></span>`;
  }
  initDockSprites();

  if (hud && !document.getElementById('play-qtracker')) {
    trackerEl = document.createElement('div');
    trackerEl.id = 'play-qtracker';
    trackerEl.className = 'gm-qtracker';
    hud.appendChild(trackerEl);
    trackerEl.addEventListener('click', (e) => {
      const destination = e.target.closest('[data-shift-go]')?.dataset.shiftGo;
      if (destination) { routeFirstShift(destination); return; }
      if (e.target.closest('[data-cup-board]')) { openTasks('season'); return; }
      if (e.target.closest('[data-qt-harvest]')) {
        const got = world.harvestRigs();
        if (got) toast('HARVESTED', `+${got} AI Chips`, 'From your Chip Rigs');
        syncUserPill(); renderQuestTracker(); return;
      }
      const claimId = e.target.closest('[data-qt-claim]')?.dataset.qtClaim;
      if (claimId) { world.claimDailyMission(claimId); return; }
      const how = e.target.closest('[data-qt-how]')?.dataset.qtHow;
      if (how) { trackerHow = trackerHow === how ? '' : how; renderQuestTracker(); return; }
      if (e.target.closest('[data-qt-open]')) { openTasks('shift'); return; }
      if (e.target.closest('[data-qt-toggle]')) { trackerCollapsed = !trackerCollapsed; renderQuestTracker(); }
      else if (e.target.closest('.first-shift')) trackerEl.classList.toggle('show-hint'); // phones: tap the card for the how-to line
    });
  }

  // Item Guide (I): not over a Rift or a Night Shift
  const itemGuide = createItemGuide({ world, onGo: (id) => routeFirstShift(id) });
  function openItemGuide() { if (!active || combat?.running || modalOpen()) return; keys.clear(); itemGuide.open(); }
  document.getElementById('play-items-btn')?.addEventListener('click', openItemGuide);

  // Craft (U): the crafting window, from anywhere in the city (not over a Rift or a Night Shift)
  function openCraft() { if (!active || combat?.running || modalOpen()) return; keys.clear(); world.openUser('inventory'); }

  const CONTRACT_AT = { mine: 'quarry', glitch: 'outbreak', craft: 'fab', night: 'beacon', rift: 'rift', outbreak: 'outbreak' };
  const contractGo = (id) => (CONTRACT_AT[id] === 'outbreak' && (!combat?.outbreak || combat.outbreak.done) ? (id === 'glitch' ? 'quarry' : '') : CONTRACT_AT[id] || '');
  const contractPay = (m) => `+${m.rewardSi} Si · +${m.rewardChips} Chips${m.rewardCores ? ` · +${m.rewardCores} Core${m.rewardCores > 1 ? 's' : ''}` : ''}`;

  function routeFirstShift(id) {
    if (id === 'plot-studio') { if (!modalOpen()) world.openPlotStudio(); return; }
    if (id === 'outbreak') { const o = combat.outbreak; if (o && !modalOpen()) navigateTo(o.x, o.z, `Outbreak · ${o.name}`); return; }
    const node = GAME_NODES.find((entry) => entry.id === id);
    if (!node || modalOpen()) return;
    navigateTo(...node.enter, node.full);
  }

  // Until the First Shift is done the game shows only the game: no mint link, no paid-task tab, no ad boards.
  // The Rift Cup in the corner of the screen: when it starts, how long is left and where you stand. The clock is
  // the season board's (its `now`), so a wrong clock on this device shows the same countdown as everyone's.
  let cupView = null, cupSeenAt = 0, newcomerDone = false;
  function cupChip() {
    const v = cupView, c = v?.cup;
    if (!c || !newcomerDone) return '';
    const now = v.season.now + (Date.now() - cupSeenAt);
    const span = (ms) => { const d = Math.floor(ms / 86400000), h = Math.floor((ms % 86400000) / 3600000), m = Math.floor((ms % 3600000) / 60000); return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${Math.max(1, m)}m`; };
    let line;
    if (now < c.startsAt) line = `Starts in ${span(c.startsAt - now)} · top ${c.top} win a fight colour`;
    else if (now <= c.endsAt) line = `${c.me?.rank ? `You are #${c.me.rank}` : c.me?.points ? `${c.me.points.toLocaleString()} pts` : 'Run the Rift to score'} · ends in ${span(c.endsAt - now)}`;
    else if (now - c.endsAt < 3 * 86400e3) line = c.me?.rank ? `Final: you placed #${c.me.rank}` : 'It is over. See who won';
    else return '';
    return `<div class="qt-ob qt-cup"><div><b>${esc(c.name.toUpperCase())}</b><small>${line}</small></div><button type="button" class="qt-claim qt-go" data-cup-board="1">Open ›</button></div>`;
  }

  function syncNewcomer(p = world.getProgressionSummary()) {
    const done = firstShiftStops.every(({ flag }) => p.firstShift[flag]);
    newcomerDone = done;
    const mint = document.getElementById('play-mint');
    if (mint) mint.hidden = true; // it lives in the Wallet window now
    const earn = document.querySelector('#gm-tasks-tabs [data-ttab="board"]');
    if (earn) earn.hidden = !done;
    const wal = document.getElementById('play-wallet-btn');
    if (wal) wal.hidden = !done;
    setAdSlotWelcome(!done);
  }

  function renderQuestTracker() {
    if (!trackerEl) return;
    const p = world.getProgressionSummary();
    const readyCount = p.dailies.filter((d) => d.ready).length;
    const nextStop = combat?.running ? null : nextGoal(); // the goal card waits until the fight is over
    syncNewcomer(p);
    const ob = combat?.outbreak;
    const obLeft = ob && !ob.done ? Math.max(1, Math.ceil((ob.endsAt - Date.now()) / 60000)) : 0;
    if (questBtn) questBtn.classList.toggle('has-claim', readyCount > 0);
    if (questBtn) questBtn.dataset.claims = readyCount ? String(readyCount) : '';
    trackerEl.classList.toggle('first-shift-active', Boolean(nextStop));
    const rigGift = world.pendingRigChips();
    if (ctaBtn) ctaBtn.dataset.gift = rigGift >= 20 ? `+${rigGift}` : '';
    trackerEl.innerHTML = `
      ${nextStop ? `<div class="first-shift">
        <span>${nextStop.label}</span>
        <strong>${nextStop.title}</strong>
        ${nextStop.steps ? `<ol class="fs-steps">${nextStop.steps.map(([t, ok]) => `<li class="${ok ? 'ok' : ''}">${t}</li>`).join('')}</ol>` : ''}
        <p>${nextStop.hint}${nextStop.why ? ` <em class="fs-why">${nextStop.why}</em>` : ''}</p>
        <button type="button" class="btn primary" data-shift-go="${nextStop.id}">${nextStop.cta || 'Set GPS'}</button>
      </div>` : ''}
      ${obLeft && nextStop?.id !== 'outbreak' ? `<div class="qt-ob${ob.fighting ? ' fight' : ''}"><div><b>OUTBREAK${ob.fighting ? ` · ${Math.max(0, ob.total - ob.left)} / ${ob.total} CLEARED` : ''}</b>${ob.fighting
        ? `<div class="qt-bar"><i style="width:${ob.total ? Math.round((1 - ob.left / ob.total) * 100) : 0}%"></i></div><small>Clear them all for the chest: +90 Si · +45 Chips · +2 Cores</small>`
        : `<small>${esc(ob.name)} · ends in ${obLeft}m · clear it for a chest</small>`}</div>${ob.fighting ? '' : '<button type="button" class="qt-claim qt-go" data-shift-go="outbreak">Go ›</button>'}</div>` : ''}
      ${rigGift >= 20 ? `<div class="qt-gift"><div><small>Your Chip Rigs made</small><b>+${rigGift} Chips</b></div><button type="button" class="qt-claim" data-qt-harvest="1">Collect</button></div>` : ''}
      ${cupChip()}
      <div class="qt-head" data-qt-toggle="1">
        ${itemIcon('quest-medal', 16)}
        <b>LV.${p.level} · ${esc(p.rankTitle)}${world.trophies ? ` ★${world.trophies}` : ''}</b>
        ${readyCount ? `<span class="qt-dot">${readyCount}</span>` : ''}
        <span class="qt-tog">${trackerCollapsed ? 'Show ▾' : 'Hide ▴'}</span>
      </div>
      <div class="qt-xp"><i style="width:${p.pct}%"></i></div>
      ${trackerCollapsed ? (() => {
        const open = p.dailies.filter((m) => !m.claimed);
        const m = open.find((d) => d.ready) || open.sort((x, y) => y.cur / y.target - x.cur / x.target)[0];
        if (!m) return '<div class="qt-one done"><span>All contracts done today</span></div>';
        const more = open.length - 1;
        return `<div class="qt-one${m.ready ? ' ready' : ''}"><span>${esc(m.title)}</span>${m.ready ? `<button type="button" class="qt-claim" data-qt-claim="${esc(m.id)}">Claim reward</button>` : `<small>${m.cur}/${m.target}</small>`}</div>
          ${more > 0 ? `<button type="button" class="qt-all qt-more" data-qt-toggle="1">${more} more task${more > 1 ? 's' : ''} ▾</button>` : ''}`;
      })() : `<div class="qt-list"><em class="qt-cap">TODAY'S CONTRACTS · tap one to see how</em>${p.dailies.map((m) => {
        if (m.claimed) return `<div class="qt-row done"><span>${esc(m.title)}</span><small>DONE</small></div>`;
        if (m.ready) return `<div class="qt-row ready"><span>${esc(m.title)}</span><button type="button" class="qt-claim" data-qt-claim="${esc(m.id)}">Claim reward</button></div>`;
        const open = trackerHow === m.id, go = contractGo(m.id);
        return `<button type="button" class="qt-row qt-how${open ? ' on' : ''}" data-qt-how="${esc(m.id)}"><span>${esc(m.title)}</span><small>${m.cur}/${m.target} ${open ? '▴' : '▾'}</small></button>
          ${open ? `<div class="qt-howbox"><p>${esc(m.desc)}.</p><small>Reward: ${contractPay(m)}</small>${go ? `<button type="button" class="qt-claim qt-go" data-shift-go="${go}">Take me there ›</button>` : '<small>No outbreak right now: a new one starts every hour.</small>'}</div>` : ''}`;
      }).join('')}</div>
        <button type="button" class="qt-all" data-qt-open="1">All city contracts</button>`}`;
  }

  let inspectEl = null;
  let inspectedView = null;
  let inspectAt = null; // where the player stood when a card opened: walking away closes it
  if (hud && !document.getElementById('gm-inspect')) {
    inspectEl = document.createElement('aside');
    inspectEl.id = 'gm-inspect';
    inspectEl.className = 'gm-inspect';
    inspectEl.hidden = true;
    hud.appendChild(inspectEl);
  }

  function closeInspect() {
    if (inspectedView) { inspectedView.setSelected?.(false); inspectedView = null; }
    if (inspectEl) inspectEl.hidden = true;
    inspectAt = null;
  }

  function showInspect({ eyebrow, title, sub = '', pfp = '', rows = [], desc = '', gps = null, primaryLbl = '', onPrimary = null, link = null }) {
    if (combat?.running) return; // no city cards over a Rift or a Night Shift
    if (!inspectEl) return;
    const rowsHtml = rows.length ? `<dl class="gmi-dl">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : '';
    const descHtml = desc ? `<p class="gmi-desc">${esc(desc)}</p>` : '';
    inspectEl.innerHTML = `
      <div class="gmi-head">
        ${pfp ? `<img class="gmi-pfp" src="${pfp}" alt="${esc(title)}" />` : ''}
        <div class="gmi-title">
          <small>${esc(eyebrow)}</small>
          <b>${esc(title)}</b>
          ${sub ? `<span>${esc(sub)}</span>` : ''}
        </div>
        <button type="button" class="gmi-x" id="gmi-close" aria-label="Close">Close</button>
      </div>
      ${descHtml}
      ${rowsHtml}
      <div class="gmi-acts">
        ${primaryLbl && onPrimary ? `<button type="button" class="gm-poi-open" id="gmi-pri">${esc(primaryLbl)}</button>` : ''}
        ${gps ? `<button type="button" class="gm-poi-go" id="gmi-gps">Go Here (GPS)</button>` : ''}
        ${link ? `<a class="gm-poi-go" href="${esc(link.href)}"${link.ext ? ' target="_blank" rel="noopener"' : ''}>${esc(link.label)}</a>` : ''}
      </div>`;
    inspectEl.hidden = false;
    inspectAt = { x: pos.x, z: pos.z };
    inspectEl.querySelector('#gmi-close').onclick = closeInspect;
    inspectEl.querySelector('#gmi-pri')?.addEventListener('click', () => { const fn = onPrimary; closeInspect(); fn?.(); });
    inspectEl.querySelector('#gmi-gps')?.addEventListener('click', () => { navigateTo(gps[0], gps[1], title); });
  }

  function inspectCharacter(v) {
    if (!v?.b) return;
    if (inspectedView && inspectedView !== v) inspectedView.setSelected?.(false);
    inspectedView = v;
    v.setSelected?.(true);
    const b = v.b;
    const s = sim?.();
    const placed = s ? s.blocksBy(b, now()) : 0;
    const rare = b.trait && TRAIT_LABEL?.[b.trait] ? ` · ${b.rarity?.label || ''} ${TRAIT_LABEL[b.trait]}` : (b.rarity?.label && b.rarity.id !== 'common' ? ` · ${b.rarity.label}` : '');
    const eyebrow = b.kind === 'founder' ? 'FOUNDER' : b.kind === 'legend' ? (b.office ? `${b.office.label.toUpperCase()} · CITY COUNCIL` : 'BASE BUILDER') : `BUILDER${rare.toUpperCase()}`;
    const ownerLbl = b.kind === 'founder' ? 'Founder' : b.kind === 'legend' ? 'Base Builder' : b.from ? who(b.from, 22) : 'City Crew';
    showInspect({
      eyebrow,
      title: b.name,
      sub: `${b.role?.label || 'Builder'} · ${Number(b.skill || 1).toFixed(1)}x skill`,
      pfp: renderPfp(b, { size: 128, mark: false }),
      rows: [
        ['Status', v.status || 'Building'],
        ['Blocks placed', Number(placed || 0).toLocaleString('en-US')],
        ['Brought by', ownerLbl],
      ],
      gps: [v.group.position.x, v.group.position.z],
      link: null,
    });
  }

  function inspectLotAt(wx, wz) {
    const li = Math.round(wx / PITCH);
    const lj = Math.round(wz / PITCH);
    const key = `${li},${lj}`;
    const node = GAME_NODES.find((n) => n.lot[0] === li && n.lot[1] === lj);
    if (node) {
      const cd = world.getCooldownRemaining(node.kind);
      showInspect({
        eyebrow: 'GAME NODE · INTERACTIVE',
        title: node.full,
        desc: node.desc,
        rows: cd > 0 ? [['Cooldown', world.fmtCooldown(cd)]] : [['Status', 'Ready']],
        gps: [node.enter[0], node.enter[1]],
        primaryLbl: node.actionLbl,
        onPrimary: () => world.handleNodeInteract(node),
      });
      return;
    }
    if (STOCKS_LOTS.has(key)) {
      showInspect({
        eyebrow: 'DISTRICT · STOCK STREET',
        title: 'Stock Street · Tokenized Stocks',
        desc: 'One tower for each tokenized stock on Base, as tall as its onchain activity.',
        gps: [-36, 0],
      });
      return;
    }
    if (CONFIG.showBaseLive && BASELIVE_LOTS.has(key)) {
      showInspect({
        eyebrow: 'DISTRICT · BASE LIVE',
        title: 'Base Live District',
        desc: 'Real-time Base Mainnet blocks & live transaction streams.',
        gps: [-36, 28],
      });
      return;
    }
    const s = sim?.();
    const p = s?.standing?.get(key);
    if (p) {
      const gx = p.lot ? p.lot[0] * PITCH : li * PITCH;
      const gz = p.lot ? p.lot[1] * PITCH : lj * PITCH;
      const poi = ALL_POIS.find((x) => x.lot[0] === li && x.lot[1] === lj);
      if (p.brand) {
        const proj = PROJECTS.find((x) => x.id === p.brand.id);
        showInspect({
          eyebrow: 'BASE AVENUE HQ',
          title: p.brand.label || `${p.brand.name} HQ`,
          desc: proj?.tagline || p.brand.tagline || 'Base Ecosystem Project Headquarters.',
          rows: [['Grid', `(${li}, ${lj})`]],
          gps: [gx, gz + 4],
          link: p.brand.url ? { href: p.brand.url, label: 'Website', ext: true } : null,
        });
        return;
      }
      if (p.whale) {
        showInspect({
          eyebrow: p.whale.tier ? p.whale.tier.toUpperCase() : 'WHALE LANDMARK',
          title: p.name || 'Whale Building',
          desc: p.whale.lostAt <= now() ? 'Went dark after whale sold — FOR SALE to the next whale.' : `Built for ${p.whale.name || who(p.whale.from, 22) || 'a Base whale'}.`,
          rows: [['Owner', p.whale.name || (p.whale.from ? who(p.whale.from, 22) : '—')], ['Grid', `(${li}, ${lj})`]],
          gps: [gx, gz + 4],
        });
        return;
      }
      showInspect({
        eyebrow: (p.kind === 'landmark' ? 'CITY LANDMARK' : 'CITY BUILDING'),
        title: p.name || poi?.full || p.type,
        desc: poi?.desc || 'Part of BaseCity.',
        rows: [['Grid', `(${li}, ${lj})`], ...(p.h ? [['Height', `${Math.round(p.h)} blocks`]] : [])],
        gps: p.type === GPU_FRONTAGE.type ? [gx + GPU_FRONTAGE.entranceX, gz + GPU_FRONTAGE.roadZ] : poi?.enter || [gx, gz + 4],
      });
      return;
    }
    const site = s?.sites?.find((st) => st.p?.lot && st.p.lot[0] === li && st.p.lot[1] === lj);
    if (site) {
      showInspect({
        eyebrow: 'UNDER CONSTRUCTION',
        title: site.p.name || 'Construction Site',
        desc: 'Builders are actively placing blocks on this lot.',
        rows: [['Grid', `(${li}, ${lj})`]],
        gps: [li * PITCH, lj * PITCH + 4],
      });
      return;
    }
    if (isWater(li, lj)) {
      showInspect({
        eyebrow: 'WATERWAY',
        title: 'Base River',
        desc: 'Flows past the River Silicon Quarry.',
        rows: [['Grid', `(${li}, ${lj})`]],
        gps: [14, 0],
      });
      return;
    }
    closeInspect();
  }

  function syncUserPill() {
    if (!userPill) return;
    const s = world.getHudSummary();
    userPill.innerHTML = `<span class="mc-pill-it">${itemIcon('silicon', 15)}${s.silicon}<i class="pill-word"> Silicon</i></span><span class="mc-pill-it">${itemIcon('chips', 15)}${s.chips}<i class="pill-word"> Chips</i></span>`;
  }

  // GTA Minimap Radar (bottom-left)
  let mapWrap = null, mapCanvas = null, mapCtx = null, mapLocEl = null;
  if (hud && !document.getElementById('play-minimap')) {
    mapWrap = document.createElement('div');
    mapWrap.id = 'play-minimap';
    mapWrap.className = 'play-minimap';
    mapWrap.innerHTML = `
      <div class="pm-head"><span id="pm-loc">CIVIC CORE</span><button type="button" id="pm-expand" class="pm-exp">MAP<i class="key-hint"> (M)</i></button></div>
      <canvas id="pm-canvas" width="184" height="184"></canvas>`;
    hud.appendChild(mapWrap);
    { const vb = document.getElementById('play-vmode-btn'); if (vb && deskHud) { vb.className = 'pm-vmode'; mapWrap.prepend(vb); } }
    mapCanvas = mapWrap.querySelector('#pm-canvas');
    mapCtx = mapCanvas.getContext('2d');
    mapLocEl = mapWrap.querySelector('#pm-loc');
  }

  // Fullscreen Onchain City Atlas Modal (M) — game-native command menu + teleport map
  // Pins are icons with a label beside them; a click only selects. "Go here" starts the GPS, and Cancel stops it.
  const MAP_ZOOMS = [1, 1.7, 2.6];
  const MAP_ICON = { founder: 'user-avatar', board: 'poi-tasks', quarry: 'poi-quarry', fab: 'poi-fab', myplot: 'poi-plot', beacon: 'turret', rift: 'glitch' };
  let mapSel = 'myplot', mapPin = null, mapZoom = 1, mapGoing = false;
  const fullMapWrap = document.createElement('div');
  fullMapWrap.className = 'gm-modal-wrap';
  fullMapWrap.hidden = true;
  fullMapWrap.innerHTML = `
    <div class="td gm-map2" role="dialog" aria-modal="true" aria-label="Map">
      <div class="gm2-head"><h2>Map</h2><button type="button" class="td-x" id="gm-map-close">Close<i class="key-hint"> (M)</i></button></div>
      <div class="gm2-body">
        <div class="gm2-left">
          <canvas id="gm-full-canvas" width="560" height="560"></canvas>
          <div class="gm2-pins" id="gm-pins"></div>
          <div class="gm2-zoom"><button type="button" data-mzoom="1" aria-label="Zoom in">+</button><button type="button" data-mzoom="-1" aria-label="Zoom out">−</button></div>
        </div>
        <div class="gm2-right">
          <div class="gm2-card" id="gm-map-card"></div>
          <div class="gm2-list" id="gm-poi-list"></div>
        </div>
      </div>
    </div>`;
  document.body.appendChild(fullMapWrap);
  const fullMapCanvas = fullMapWrap.querySelector('#gm-full-canvas');
  const fullMapCtx = fullMapCanvas.getContext('2d');
  const fullPoiList = fullMapWrap.querySelector('#gm-poi-list');
  const mapPinsEl = fullMapWrap.querySelector('#gm-pins');
  const mapCardEl = fullMapWrap.querySelector('#gm-map-card');
  const selPoi = () => ALL_POIS.find((p) => p.id === mapSel) || null;
  const selLabel = () => selPoi()?.full || 'GPS Pin';
  function mapGoalId() { // the place the goal card points at, if it is one on the map
    let g = null; try { g = nextGoal(); } catch { /* no goal yet */ }
    if (!g) return '';
    return g.id === 'plot-studio' ? 'myplot' : (ALL_POIS.some((p) => p.id === g.id) ? g.id : '');
  }
  function renderMapCard() {
    const poi = selPoi();
    mapGoing = Boolean(navGoal && navGoal.label === selLabel());
    mapCardEl.innerHTML = `
      <div class="gm2-what"><b>${esc(poi ? poi.full : 'Pinned spot')}</b><span>${esc(poi ? poi.desc : 'A spot you picked on the map')}</span></div>
      ${mapGoing
    ? '<div class="gm2-acts"><span class="gm2-going">Following GPS</span><button type="button" class="gm2-cancel" data-map-cancel="1">Cancel</button></div>'
    : `<div class="gm2-acts"><button type="button" class="gm2-go" data-map-go="1">Go here</button>${poi ? `<button type="button" class="gm2-open" data-map-open="1">${esc(poi.actionLbl)}</button>` : ''}</div>`}`;
  }
  function renderFullMap() {
    const W = fullMapCanvas.width, goal = mapGoalId();
    const at = ALL_POIS.map((p) => worldToMap(p.enter[0], p.enter[1], W));
    mapPinsEl.classList.toggle('far', mapZoom === 0);
    mapPinsEl.innerHTML = ALL_POIS.map((p, i) => {
      let [x, y] = at[i];
      if (x < -30 || y < -30 || x > W + 30 || y > W + 30) return '';
      x = Math.max(24, Math.min(W - 24, x)); y = Math.max(24, Math.min(W - 24, y));
      // the label goes to the side with no other pin in its way
      const blocked = (dir) => at.some(([ox, oy], k) => k !== i && Math.abs(oy - y) < 26 && (ox - x) * dir > 0 && (ox - x) * dir < 190);
      const on = p.id === mapSel, side = x > W * 0.68 || (blocked(1) && !blocked(-1) && x > 130) ? 'l' : 'r';
      return `<button type="button" class="gm2-pin${on ? ' on' : ''}" data-mpin="${p.id}" aria-label="${esc(p.full)}" style="left:${(x / W) * 100}%;top:${(y / W) * 100}%">${itemSprite(MAP_ICON[p.id] || poiSpriteId(p.id), 26)}</button>${mapZoom > 0 || on ? `<span class="gm2-lbl ${side}${on ? ' on' : ''}" style="left:${(x / W) * 100}%;top:${(y / W) * 100}%">${esc(p.full)}</span>` : ''}`;
    }).join('');
    fullPoiList.innerHTML = ALL_POIS.map((p) => `<button type="button" class="gm2-row${p.id === mapSel ? ' on' : ''}" data-mpin="${p.id}"><span>${esc(p.full)}</span>${p.id === goal ? '<small class="goal">Your goal</small>' : ''}</button>`).join('');
    renderMapCard();
    drawRadar(fullMapCtx, fullMapCanvas, true);
  }

  function openFullMap() {
    mapSel = mapGoalId() || 'myplot'; mapPin = null; mapZoom = 1;
    fullMapWrap.hidden = false;
    renderFullMap();
  }

  // Welcome / Onboarding Modal (opens immediately at 0ms on Game Mode entry, with Connect Wallet + Character Picker)
  const welcomeWrap = document.createElement('div');
  welcomeWrap.className = 'gm-modal-wrap';
  welcomeWrap.hidden = true;
  welcomeWrap.innerHTML = `
    <div class="td gm-welcome-modal" role="dialog" aria-modal="true" aria-label="Welcome to BaseCity Game Mode">
      <div class="td-head">
        ${itemSprite('user-avatar', 40)}
        <div class="td-title">
          <b>WELCOME TO BASECITY · GAME MODE</b>
          <span>Mine, craft, build. Three steps to your first plot.</span>
          <span class="gmw-goal"><b>Your goal:</b> build your plot into the strongest base in BaseCity, then take it into the Rift and climb the season board.</span>
        </div>
        <button type="button" class="td-x" id="gm-wel-close">Close</button>
      </div>
      <div id="gm-wel-status" class="gmw-status"></div>
      <div class="gmw-steps">
        <div class="gmw-step">${itemSprite('silicon', 36)}<div><b>1. Mine</b><span>Follow the GPS to the quarry and dig Silicon.</span></div></div>
        <div class="gmw-step">${itemSprite('chips', 36)}<div><b>2. Craft</b><span>Turn Silicon into Chips, weapons and armor.</span></div></div>
        <div class="gmw-step">${itemSprite('poi-plot', 36)}<div><b>3. Build</b><span>Claim your free plot and place your first structure.</span></div></div>
      </div>
      <div class="gmw-keys gmw-keys-main">
        <span><b>WASD</b> Move</span>
        <span><b>E</b> Interact</span>
        <span><b>F</b> Attack</span>
      </div>
      <details class="gmw-more">
        <summary>All controls and what comes later</summary>
        <div class="gmw-keys">
          <span><b>Shift</b> Sprint</span>
          <span><b>V</b> Drive</span>
          <span><b>G</b> Skill</span>
          <span><b>Q</b> Dash</span>
          <span><b>R</b> Swap weapon</span>
          <span><b>1 2 3</b> Pick a weapon</span>
          <span><b>B</b> Emotes</span>
          <span><b>H</b> Patch Kit</span>
          <span><b>U</b> Craft</span>
          <span><b>P</b> Plot</span>
          <span><b>M</b> Map</span>
          <span><b>T</b> Tasks</span>
        </div>
        <p>After your first build: hold a <b>Night Shift</b> at the Defense Beacon, then enter the purple <b>Rift</b> in the west. Six waves of Glitches, ending with The Rugger. Red on the ground means move.</p>
        <p>Every hour an <b>outbreak</b> hits an outer district: follow the red beam for a chest. Crews and the weekly city raid are on the Season tab.</p>
      </details>
      <div class="gmw-acts" id="gm-wel-acts"></div>
    </div>`;
  document.body.appendChild(welcomeWrap);

  // Character Locker Modal (C) — strictly requires owning a Blocky (or buying $BLOCKY)
  const lockerWrap = document.createElement('div');
  lockerWrap.className = 'gm-modal-wrap';
  lockerWrap.hidden = true;
  lockerWrap.innerHTML = `
    <div class="td gm-locker" role="dialog" aria-modal="true" aria-label="Character Locker">
      <div class="td-head">
        ${itemSprite('user-avatar', 38)}
        <div class="td-title"><b>CHARACTER LOCKER</b><span>Choose a name and outfit color</span></div>
        <div class="td-head-acts">
          <button type="button" class="td-back" id="gm-lock-back" hidden>Back</button>
          <button type="button" class="td-x" id="gm-lock-close">Close</button>
        </div>
      </div>
      <div id="gm-lock-body" class="gm-lock-body"></div>
    </div>`;
  document.body.appendChild(lockerWrap);

  // On Base: launch a token, swap, send. One door to the three windows the city already has
  // (src/launchpad-ui.js, src/tradedock.js, src/defi-ui.js). The player's own wallet signs everything.
  const walletWrap = document.createElement('div');
  walletWrap.className = 'gm-modal-wrap';
  walletWrap.hidden = true;
  walletWrap.innerHTML = `
    <div class="td gm-welcome-modal" role="dialog" aria-modal="true" aria-label="On Base: launch, swap, send">
      <div class="td-head">
        ${itemSprite('coin-usdc', 38)}
        <div class="td-title"><b>ON BASE</b><span>Your own wallet signs everything. BaseCity never holds keys or funds.</span></div>
        <button type="button" class="td-x" id="gm-wallet-close">Close</button>
      </div>
      <div class="gm-wallet-me" id="gm-wallet-me"></div>
      <div class="gmw-steps">
        <button type="button" class="gmw-step gm-wallet-opt" data-wallet-go="launch">${itemSprite('poi-launch', 36)}<div><b>Launch a token</b><span>Create a coin on Base with locked liquidity. It gets a tower in the city.</span></div></button>
        <button type="button" class="gmw-step gm-wallet-opt" data-wallet-go="trade">${itemSprite('news-stocks', 36)}<div><b>Swap</b><span>Trade ETH, USDC, Base tokens and stocks without leaving the city.</span></div></button>
        <button type="button" class="gmw-step gm-wallet-opt" data-wallet-go="usdc">${itemSprite('coin-usdc', 36)}<div><b>Send</b><span>Send USDC or ETH to any 0x address or Basename.</span></div></button>
        ${CONFIG.showMint ? `<button type="button" class="gmw-step gm-wallet-opt" data-wallet-mint="1">${itemSprite('user-avatar', 36)}<div><b>Mint a Blocky NFT</b><span>Hold $BASECITY, mint a BaseCity Blockies NFT. Your own wallet signs.</span></div></button>` : ''}
      </div>
    </div>`;
  document.body.appendChild(walletWrap);
  // The player's wallet: the one made when they signed in with X (their progress is saved under it), or one they
  // connected themself. Its address, what it holds on Base, and a way to copy it so they can fund it.
  const USDC_BASE = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
  const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
  async function baseRpc(method, params) {
    for (const url of ['https://mainnet.base.org', 'https://base-rpc.publicnode.com']) {
      try {
        const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(6000) });
        const j = await res.json();
        if (typeof j.result === 'string') return BigInt(j.result === '0x' ? '0x0' : j.result);
      } catch { /* the next one */ }
    }
    return null;
  }
  const amount = (wei, decimals, show) => (wei === null ? '–' : (Number(wei / 10n ** BigInt(decimals - show)) / 10 ** show).toLocaleString('en-US', { maximumFractionDigits: show }));
  let walletShown = '';
  async function drawWallet() {
    const box = walletWrap.querySelector('#gm-wallet-me');
    let addr = gameWallet(), mine = Boolean(addr);
    box.innerHTML = addr ? '' : '<p class="gwm-note">Looking for your wallet…</p>';
    if (!addr) { const w = await restoreWallet().catch(() => null); addr = w?.address || gameWallet(); mine = Boolean(gameWallet()); }
    if (walletWrap.hidden) return;
    if (!addr) {
      walletShown = '';
      box.innerHTML = `<p class="gwm-note"><b>No wallet yet.</b> ${gamePass() ? 'Sign in with X once more and a Base wallet is made for you. Your progress moves to it.' : 'Sign in with X and a Base wallet is made for you.'}</p>`;
      return;
    }
    walletShown = addr;
    box.innerHTML = `
      <div class="gwm-row">
        <div><small>${mine ? `YOUR WALLET${gameHandle() ? ` · @${esc(gameHandle())}` : ''}` : 'CONNECTED WALLET'}</small><b title="${addr}">${short(addr)}</b></div>
        <button type="button" class="gm-poi-go" data-wallet-copy>Copy address</button>
        <a class="gm-poi-go" href="https://basescan.org/address/${addr}" target="_blank" rel="noopener">Basescan</a>
      </div>
      <div class="gwm-bal"><span>ETH <b id="gwm-eth">…</b></span><span>USDC <b id="gwm-usdc">…</b></span><em>on Base</em></div>
      <p class="gwm-note">${mine ? 'Made for you when you signed in with X. Your game progress is saved under it. ' : ''}Send ETH or USDC on Base to this address to launch, swap and send from the game.</p>`;
    const [eth, usdc] = await Promise.all([
      baseRpc('eth_getBalance', [addr, 'latest']),
      baseRpc('eth_call', [{ to: USDC_BASE, data: `0x70a08231000000000000000000000000${addr.slice(2).toLowerCase()}` }, 'latest']),
    ]);
    if (walletShown !== addr || walletWrap.hidden) return;
    box.querySelector('#gwm-eth').textContent = amount(eth, 18, 5);
    box.querySelector('#gwm-usdc').textContent = amount(usdc, 6, 2);
  }
  function openWallet() { if (!active || combat?.running || modalOpen()) return; keys.clear(); walletWrap.hidden = false; drawWallet(); }
  walletWrap.addEventListener('click', (e) => {
    const copy = e.target.closest('[data-wallet-copy]');
    if (copy && walletShown) { navigator.clipboard?.writeText(walletShown).then(() => { copy.textContent = 'Copied'; setTimeout(() => { copy.textContent = 'Copy address'; }, 1500); }).catch(() => {}); return; }
    if (e.target === walletWrap || e.target.closest('#gm-wallet-close')) { walletWrap.hidden = true; return; }
    if (e.target.closest('[data-wallet-mint]')) { walletWrap.hidden = true; openMint(); return; }
    const go = e.target.closest('[data-wallet-go]')?.dataset.walletGo;
    if (go) { walletWrap.hidden = true; onOpenAction?.(go); }
  });
  document.getElementById('play-wallet-btn')?.addEventListener('click', openWallet);

  // Mint NFT: the mint page, inside the game instead of in a new tab (it loads the first time it is opened)
  const mintWrap = document.createElement('div');
  mintWrap.className = 'gm-modal-wrap';
  mintWrap.hidden = true;
  mintWrap.innerHTML = `
    <div class="td gm-mint-modal" role="dialog" aria-modal="true" aria-label="Mint your BaseCity Blockies NFT">
      <div class="td-head">
        ${itemSprite('user-avatar', 38)}
        <div class="td-title"><b>MINT YOUR BLOCKY</b><span>Your own wallet signs the mint. Nothing leaves the game.</span></div>
        <div class="td-head-acts"><a class="td-x" href="/mint" target="_blank" rel="noopener">New tab</a><button type="button" class="td-x" id="gm-mint-close">Close</button></div>
      </div>
      <iframe class="gm-mint-frame" title="Mint your BaseCity Blockies NFT" loading="lazy"></iframe>
    </div>`;
  document.body.appendChild(mintWrap);
  function openMint() {
    if (!active || combat?.running || modalOpen()) return;
    keys.clear();
    const frame = mintWrap.querySelector('iframe');
    if (!frame.getAttribute('src')) frame.setAttribute('src', '/mint?embed=1');
    mintWrap.hidden = false;
  }
  mintWrap.addEventListener('click', (e) => { if (e.target === mintWrap || e.target.closest('#gm-mint-close')) mintWrap.hidden = true; });
  document.getElementById('play-mint')?.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; // a deliberate new tab still works
    e.preventDefault(); openMint();
  });

  // Tasks (T): the paid task board, and the First Shift missions
  let tasksTab = 'season';
  const taskBoard = createTaskBoard({ onConnect: onConnectWallet, getName: () => customAvatar.name, toast });
  const tasksWrap = document.createElement('div');
  tasksWrap.className = 'gm-modal-wrap';
  tasksWrap.hidden = true;
  tasksWrap.innerHTML = `
    <div class="td gm-tasks-modal" role="dialog" aria-modal="true" aria-label="BaseCity Tasks">
      <div class="td-head">
        ${itemSprite('poi-tasks', 38)}
        <div class="td-title"><b>TASK BOARD</b><span>Do a task, get paid in USDC on Base</span></div>
        <button type="button" class="td-x" id="gm-tasks-close">Close</button>
      </div>
      <nav class="lp-seg" id="gm-tasks-tabs" aria-label="Tasks">
        <button type="button" class="lp-seg-btn" data-ttab="season">Season</button>
        <button type="button" class="lp-seg-btn" data-ttab="crew">Crew</button>
        <button type="button" class="lp-seg-btn" data-ttab="shift">City missions</button>
        <button type="button" class="lp-seg-btn" data-ttab="board">Earn USDC</button>
      </nav>
      <div id="gm-tasks-body"></div>
    </div>`;
  document.body.appendChild(tasksWrap);

  let active = false;
  let avatar = null;
  let playerCharacter = null;
  let carMesh = null;
  let boardMesh = null;
  let gmBubble = null;
  let padsObj = null;
  let mode = 'walk';
  let inSkatePark = false;
  let skateBoost = 1;
  let preSkateState = null;
  let yaw = 0;
  let pitch = 0.57;
  let vy = 0;
  let knockX = 0, knockZ = 0, hurtBlink = 0; // what is left of a hit's throw, and how long the avatar still blinks
  let speedCur = 0;
  let grounded = true;
  let nearLot = null;
  let nearAcc = 0;
  let mapAcc = 0;
  let rayAcc = 0;
  let armScale = 1;
  let armScaleWant = 1;
  let cameraHeight = 1.45;
  const fadedMeshes = [];
  let fadedBuilding = null;

  function fadeBuilding(building) {
    if (building === fadedBuilding) return;
    for (const { mesh, original, faded, shadow } of fadedMeshes) {
      mesh.material = original;
      mesh.castShadow = shadow;
      for (const material of faded) material.dispose();
    }
    fadedMeshes.length = 0;
    fadedBuilding = building;
    building?.traverse((mesh) => {
      if (!mesh.isMesh || !mesh.material) return;
      const original = mesh.material;
      const faded = (Array.isArray(original) ? original : [original]).map((material) => {
        const copy = material.clone();
        copy.transparent = true;
        copy.opacity *= 0.22;
        copy.depthWrite = false;
        return copy;
      });
      fadedMeshes.push({ mesh, original, faded, shadow: mesh.castShadow });
      mesh.material = Array.isArray(original) ? faded : faded[0];
      mesh.castShadow = false;
    });
  }
  let prevDpr = null;
  let navGoal = null;
  let navPath = [];
  let navStuckT = 0;
  let emoteWaveT = 0;
  const walletAccount = null;
  const walletProvider = null;
  let lockerBack = null;

  const SHIRT_SWATCHES = [0x2563eb, 0x16a34a, 0xdc2626, 0xf59e0b];

  function saveDefaultAvatar(cfg) {
    customAvatar = { ...BASE_CUSTOM, ...cfg, name: String(cfg.name || 'Builder').trim().slice(0, 20) || 'Builder' };
    try { localStorage.setItem(DEFAULT_AVATAR_KEY, JSON.stringify(customAvatar)); } catch { /* ignore */ }
  }

  function makeDefaultBuilder(override = null) {
    const c = override ? { ...BASE_CUSTOM, ...override } : customAvatar;
    return {
      id: 'default-builder',
      n: 0,
      kind: 'default',
      name: c.name === 'Default Builder' ? 'Builder' : c.name || 'Builder',
      from: walletAccount || '',
      role: { id: 'default', label: 'BaseCity Builder', hat: c.hatColor },
      skin: c.skin,
      shirt: c.shirt,
      custom: {
        skin: c.skin,
        shirt: c.shirt,
        pants: c.pants,
        hairColor: c.hairColor,
        hatStyle: c.hatStyle,
        hatColor: c.hatColor,
        memeItem: c.memeItem || 'none',
      },
    };
  }

  function getCitizenTier() {
    return { id: 'visitor', label: 'BUILDER', short: 'Progress saved on this device', eligible: false };
  }

  const founder = GAME_NODES.find((node) => node.id === 'founder');
  const founderAvatar = buildBlocky({ ...makeDefaultBuilder(), name: 'Founder', custom: {
    ...makeDefaultBuilder().custom, hatStyle: 'hardhat', hatColor: 0xfacc15, shirt: 0x1559be,
  } });
  founderAvatar.group.position.set(founder.enter[0], 0, founder.enter[1] - 1);
  founderAvatar.group.visible = false;
  city.root.add(founderAvatar.group);

  const season = createSeasonClient({
    getToken: (ask) => world.getSessionToken(ask),
    getAccount: () => world.account,
    getName: () => playerCharacter?.name || customAvatar.name || '',
    getPass: gamePass,
  });
  let riftReturn = null;
  let gmAt = 0;
  const combat = createCombat({
    city, scene, cam, hud, world, toast, audio: streetAudio, season,
    getPlayer: () => ({ pos, avatar, mode }),
    hooks: {
      toWalk: () => setMode('walk'),
      push: (x, z, up = 0) => { // a hit throws you over a few frames, and a heavy one lifts you off the floor
        knockX += x; knockZ += z;
        if (up > 0 && mode === 'walk') { vy = Math.max(vy, up); grounded = false; }
      },
      blink: (sec) => { if (feelSettings.flash) hurtBlink = Math.max(hurtBlink, sec); },
      respawn: ([x, z]) => { pos.set(x, 0, z); vy = 0; grounded = true; },
      onEnterRift: (arena, spawnAt) => {
        closeInspect();
        riftReturn = { x: pos.x, z: pos.z };
        document.body.classList.add('in-rift');
        setMode('walk');
        navGoal = null; navPath = [];
        city.root.visible = false;
        fadeBuilding(null);
        if (avatar?.group) scene.add(avatar.group);
        pos.set(spawnAt.x, 0, spawnAt.z);
        yaw = 0;
        savedFog = scene.fog;
        scene.fog = new THREE.Fog(0x12052a, 34, 130);
        riftPhase = city.env.phaseOverride; city.env.phaseOverride = 0.75; // the Rift has its own light: the city's sun stays down
      },
      onExitRift: () => {
        document.body.classList.remove('in-rift');
        scene.fog = savedFog;
        city.env.phaseOverride = riftPhase ?? null;
        city.root.visible = true;
        if (avatar?.group) city.root.add(avatar.group);
        const back = riftReturn || { x: -24, z: -12 };
        pos.set(back.x, 0, back.z + 1.5);
        riftReturn = null;
      },
      onDeath: (d) => showDownCard(d),
      askLeave: (info, leave) => askLeave(info, leave),
      onNight: () => renderQuestTracker(),
      onRunEnd: (sum) => { showRunCard(sum); syncUserPill(); renderQuestTracker(); season.view(true).then(applySeason).catch(() => {}); },
      onOutbreak: () => { syncUserPill(); renderQuestTracker(); },
    },
  });
  let savedFog = null;
  let riftPhase = null;
  if (import.meta.env?.DEV) window.__bc = { combat, world, scene, renderer, city, THREE, get keys() { return keys; }, glow, itemGuide, get held() { return held; }, setYaw: (y, p) => { yaw = y; if (p != null) pitch = p; }, get avatar() { return avatar; }, get pos() { return pos; }, teleport: (x, z) => { pos.set(x, 0, z); navGoal = null; navPath = []; } }; // local testing only

  const presence = createPlayerPresence({
    getPass: gamePass,
    root: city.root,
    label: document.getElementById('play-presence'),
    makeAvatar: (shirt) => buildBlocky(makeDefaultBuilder({ ...customAvatar, name: 'Builder', shirt })),
  });

  const pos = v3();
  const keys = new Set();
  const touch = { f: false, b: false, l: false, r: false };
  const ray = new THREE.Raycaster();
  const clickRay = new THREE.Raycaster();
  const moveRay = new THREE.Raycaster();
  const rayOrg = v3();
  const rayDir = v3();
  const armDir = v3();
  const camTarget = v3();
  const camWant = v3();
  const lookAt = v3();

  let dragging = false;
  let downPtr = [0, 0];
  let lastPtr = [0, 0];

  function updateCharButton() {
    if (!charBtn) return;
    charBtn.innerHTML = 'Avatar<i class="key-hint"> (C)</i>'; // what the button does, not the character's name
  }

  function updateQuestHud() {
    if (!questBtn) return;
    questBtn.innerHTML = `${itemIcon('poi-tasks', 18)}<span>Tasks<i class="key-hint"> (T)</i></span>`;
  }


  function renderTasksModal() {
    tasksWrap.querySelectorAll('[data-ttab]').forEach((b) => b.classList.toggle('on', b.dataset.ttab === tasksTab));
    tasksWrap.querySelector('.td-title').innerHTML = tasksTab === 'board' ? '<b>TASK BOARD</b><span>Do a task, get paid in USDC on Base</span>'
      : tasksTab === 'season' ? '<b>SEASON 1 · GLITCH WINTER</b><span>Your best 3 runs each day count. Crews add up.</span>'
      : tasksTab === 'crew' ? '<b>CREWS</b><span>Your points also count for your crew</span>'
      : '<b>CITY MISSIONS</b><span>First Shift and daily city contracts</span>';
    if (tasksTab === 'season' || tasksTab === 'crew') { renderSeason(); return; }
    if (tasksTab === 'board') {
      tasksWrap.querySelector('#gm-tasks-body').replaceChildren(taskBoard.el);
      taskBoard.show();
      return;
    }
    const { firstShift, dailies } = world.getProgressionSummary();
    tasksWrap.querySelector('#gm-tasks-body').innerHTML = `
      <section class="first-shift">
        <span>FIRST SHIFT</span>
        <p>I built the first street. You can build what comes next. <b>— The Founder</b></p>
        ${firstShiftStops.map(({ flag, title }) => `<div class="qt-row"><b>${title}</b><small>${firstShift[flag] ? 'Done' : 'To do'}</small></div>`).join('')}
      </section>
      <section class="first-shift">
        <span>CITY CONTRACTS</span>
        ${dailies.map((mission) => `<div class="qt-row">
          <div><b>${esc(mission.title)}</b><p>${esc(mission.desc)} · <em class="qt-pay">${contractPay(mission)}</em></p></div>
          ${mission.ready ? `<button class="btn primary" type="button" data-contract="${esc(mission.id)}">Claim reward</button>`
            : mission.claimed ? '<small>Claimed</small>'
            : `<span class="qt-side"><small>${mission.cur}/${mission.target}</small>${contractGo(mission.id) ? `<button class="btn" type="button" data-contract-go="${contractGo(mission.id)}">Go</button>` : ''}</span>`}
        </div>`).join('')}
      </section>`;
  }

  // ---------- Season: the leaderboard, crews, today's city goal and the feed ----------
  let myCrew = '';
  try { myCrew = localStorage.getItem('basecity:crew') || ''; } catch { /* none */ }
  function setCrew(tag) { myCrew = tag || ''; try { localStorage.setItem('basecity:crew', myCrew); } catch { /* none */ } }
  const fmtLeft = (ms) => { const d = Math.floor(ms / 86400000), h = Math.floor((ms % 86400000) / 3600000); return d > 0 ? `${d}d ${h}h` : `${h}h`; };
  // the +25% for reaching the city goal, without opening the Season tab
  let goalTimer = null;
  let raidAsking = false;
  function checkCityGoal() {
    clearTimeout(goalTimer);
    if (!active) return;
    season.view(true).then(applySeason).catch(() => {});
    renderQuestTracker(); // the outbreak's clock
    goalTimer = setTimeout(checkCityGoal, 5 * 60e3);
  }
  // what the season board knows about you that the game should act on: your open tier, a raid reward waiting
  let cupToldAt = '';
  function applySeason(v) {
    if (!v) return;
    if (v.cup) {
      const fresh = !cupView || cupView.cup.phase !== v.cup.phase || cupView.cup.me?.rank !== v.cup.me?.rank;
      cupView = v; cupSeenAt = Date.now();
      // the cup is over and you placed: the fight colour is yours, once
      if (v.cup.phase === 'ended' && v.cup.me?.rank && v.cup.me.rank <= v.cup.top && world.grantSkin(v.cup.skin)) toast?.('RIFT CUP', `You placed #${v.cup.me.rank}`, 'The Cup Champion fight colour is yours. Pick it at the Chip Fab.');
      if (fresh) renderQuestTracker();
    }
    world.setCityDefended(goalStage(v.goal.cleared).bonus);
    if (v.me) { setCrew(v.me.crew); world.syncRiftTier(v.me.tier); }
    if (v.me) {
      // signed in: the server counts the shares and hands each one out once, on any device
      const due = Math.min(20, raidShares(v.raid.cleared || 0, v.me.raidDealt));
      if (due > (v.me.raidClaimed || 0) && !raidAsking) {
        raidAsking = true;
        season.raidClaim().then((r) => { if (r?.shares > 0 && world.grantRaid(r.week, r.reward || v.raid.reward, r.shares)) syncUserPill(); }).catch(() => {}).finally(() => { raidAsking = false; });
      }
      return;
    }
    const dealt = Number(localStorage.getItem(`basecity:raid:${v.raid.week}`) || 0);
    const shares = raidShares(v.raid.cleared || 0, dealt);
    if (shares > 0 && world.claimRaid(v.raid.week, v.raid.reward, shares)) syncUserPill();
  }
  async function renderSeason(force = false) {
    const body = tasksWrap.querySelector('#gm-tasks-body');
    if (!season.cached) body.innerHTML = '<p class="gmu-muted">Loading the season board…</p>';
    let v;
    try { v = await season.view(force); } catch (e) {
      if (tasksTab === 'season' || tasksTab === 'crew') body.innerHTML = `<p class="gmu-muted">${esc(e.message)}</p>`;
      return;
    }
    if ((tasksTab !== 'season' && tasksTab !== 'crew') || tasksWrap.hidden) return;
    if (v.me && v.me.crew !== undefined && v.me.crew !== myCrew) setCrew(v.me.crew);
    const gs = goalStage(v.goal.cleared);
    const pct = Math.min(100, Math.round((v.goal.cleared / gs.target) * 100));
    applySeason(v);
    const left = v.season.endsAt - v.season.now;
    const raidPct = Math.round(((v.raid.max - v.raid.hp) / v.raid.max) * 100);
    const myDmg = v.me ? v.me.raidDealt : Number(localStorage.getItem(`basecity:raid:${v.raid.week}`) || 0);
    const invite = `https://www.basecity.space/?crew=${encodeURIComponent(myCrew)}`;
    const inviteShare = `https://x.com/intent/post?text=${encodeURIComponent(`Join my crew [${myCrew}] in BaseCity. We're taking down ${v.raid.name} this week 🟦`)}&url=${encodeURIComponent(invite)}`;
    const signed = season.signedIn; // a wallet, or the X sign-in that opened the game
    const session = world.account ? await world.getSessionToken() : null;
    const cup = v.cup, cupNow = v.season.now;
    const cupDay = (t) => new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
    const cupClock = !cup ? '' : cup.phase === 'soon' ? `Starts in ${fmtLeft(cup.startsAt - cupNow)}` : cup.phase === 'live' ? `Ends in ${fmtLeft(Math.max(0, cup.endsAt - cupNow))}` : 'Final result';
    // each event is one line; opening it shows the rules
    const ev = (cls, title, line, pctNow, inner, open = false) => `
      <details class="ss-ev ${cls}"${open ? ' open' : ''}>
        <summary><b>${title}</b><span>${line}</span>${pctNow == null ? '' : `<i class="ss-meter"><i style="width:${pctNow}%"></i></i>`}<u>Details</u></summary>
        <div class="ss-ev-body">${inner}</div>
      </details>`;
    const cupHtml = !cup ? '' : ev(`ss-cup${cup.phase === 'live' ? ' live' : ''}`, esc(cup.name.toUpperCase()),
      `${cupClock}${cup.me ? ` · you: ${cup.me.rank ? `#${cup.me.rank} · ` : ''}${cup.me.points.toLocaleString()} pts` : ''}`, null, `
        <small>${cupDay(cup.startsAt)} – ${cupDay(cup.endsAt)} (UTC). One week, Rift only. The season points your Rift runs add while the cup is on are your cup score: your best 3 runs each day count, on any tier. The top ${cup.top} win the Cup Champion fight colour, and the top ${cup.podium} carry a cup mark on the season board. Prizes are looks only.</small>
        ${cup.players.length ? `<div class="ss-cup-list">${cup.players.slice(0, cup.top).map((p) => `<div class="ss-row${p.you ? ' you' : ''}"><i>${p.rank}</i><b>${esc(p.name)}${p.crew ? ` <em>[${esc(p.crew)}]</em>` : ''}</b><span>${p.points.toLocaleString()}</span></div>`).join('')}</div>` : `<small class="ss-mut">${cup.phase === 'soon' ? 'The board opens when the cup starts. Warm up in the Rift: opening a higher tier now means more points then.' : cup.phase === 'live' ? 'Nobody has scored yet. Be first: enter the Rift.' : 'Nobody scored in this cup.'}</small>`}`);
    // how far the next place up is
    const above = v.me?.rank > 1 ? v.players.find((p) => p.rank === v.me.rank - 1) : null;
    const last = v.players[Math.min(19, v.players.length - 1)];
    const gap = !v.me ? '' : v.me.rank === 1 ? 'You lead the city'
      : above ? `${(above.points - v.me.points + 1).toLocaleString()} pts to pass #${above.rank}`
      : last && last.points >= v.me.points ? `${(last.points - v.me.points + 1).toLocaleString()} pts to reach the top ${last.rank}` : 'Play a run to get on the board';
    const crewRow = (c) => `<div class="ss-row${c.tag === myCrew ? ' you' : ''}"><i>${c.rank}</i><b>[${esc(c.tag)}] ${esc(c.name)}</b><span>${c.points.toLocaleString()}</span></div>`;
    if (tasksTab === 'crew') {
      const mine = myCrew ? [...v.crewsWeek, ...v.crews].find((c) => c.tag === myCrew) : null;
      body.innerHTML = `
        <section class="ss-top">
          <div class="ss-rank"><small>YOUR CREW</small><b>${myCrew ? `[${esc(myCrew)}]` : '—'}</b></div>
          <div class="ss-pts"><b>${myCrew ? esc(mine?.name || 'Your crew') : 'You are not in a crew'}</b><span>${myCrew ? 'Your points count for your crew from the moment you join.' : 'Join one with its tag, or start your own below.'}</span></div>
          ${myCrew ? `<a class="btn primary" href="${inviteShare}" target="_blank" rel="noopener">Invite on X</a>` : ''}
        </section>
        <form class="ss-crew" id="ss-crew">
          <input name="tag" maxlength="5" placeholder="TAG" value="${esc(myCrew)}" autocomplete="off" />
          <input name="name" maxlength="18" placeholder="Crew name (new crews)" autocomplete="off" />
          <button class="btn primary" type="submit">${myCrew ? 'Switch' : 'Join or start'}</button>
          ${myCrew ? '<button class="btn" type="button" id="ss-leave">Leave</button>' : ''}
          ${myCrew ? '<button class="btn" type="button" id="ss-copy">Copy invite link</button>' : ''}
        </form>
        <div class="ss-cols">
          <section><h4>CREWS THIS WEEK</h4>${v.crewsWeek.length ? v.crewsWeek.slice(0, 10).map(crewRow).join('') : '<p class="gmu-muted">No crew has scored this week yet.</p>'}</section>
          <section><h4>CREWS · SEASON</h4>${v.crews.length ? v.crews.slice(0, 10).map(crewRow).join('') : '<p class="gmu-muted">No crews yet. Start one above.</p>'}</section>
        </div>`;
    } else {
      body.innerHTML = `
        <section class="ss-top">
          <div class="ss-rank"><small>YOUR RANK</small><b>${v.me?.rank ? `#${v.me.rank}` : '—'}</b></div>
          ${v.me ? `<div class="ss-pts"><b>${v.me.points.toLocaleString()} pts</b><span>${gap}</span><small>${esc(v.me.name)}${v.me.crew ? ` [${esc(v.me.crew)}]` : ''} · today ${v.me.todayCounted.toLocaleString()} (best 3 of ${v.me.runsToday ?? v.me.today.length}) · ends in ${fmtLeft(Math.max(0, left))}</small></div>`
            : `<div class="ss-pts"><b>Not on the board yet</b><span>${signed ? 'Play a Rift or a Night Shift: your best 3 runs each day count.' : 'Sign in with X to put your runs on the board. You can still play and help the city goal.'}</span><small>Ends in ${fmtLeft(Math.max(0, left))}</small></div>`}
          <div class="ss-top-acts">
            ${world.account && !session && !gamePass() ? '<button class="btn" type="button" id="ss-sign">Sign in to count my runs</button>' : ''}
            <button class="btn primary" type="button" data-go="rift">Enter the Rift</button>
          </div>
        </section>
        ${cupHtml}
        ${ev('', 'CITY GOAL TODAY', `${v.goal.cleared.toLocaleString()} / ${gs.target.toLocaleString()} Glitches`, pct,
          `<small>Cleared by everyone, together. ${gs.stage ? `Stage ${gs.stage} reached: +${Math.round((gs.bonus - 1) * 100)}% silicon and loot for everyone today.${gs.next ? ` Next stage at ${gs.next.at.toLocaleString()}: +${Math.round((gs.next.bonus - 1) * 100)}%.` : ''}` : 'Reach it together and everyone gets +25% silicon and loot for the rest of the day. Then the city can push on to +35% and +50%.'}</small>`)}
        ${ev('ss-raid', `CITY RAID · ${esc(v.raid.name.toUpperCase())} LV.${v.raid.level || 1}`, `${v.raid.hp.toLocaleString()} / ${v.raid.max.toLocaleString()} HP`, 100 - raidPct,
          `<small>One health bar for the whole city. Every point anyone scores in a Rift or a Night Shift is damage. ${v.raid.cleared ? `It has fallen ${v.raid.cleared} time${v.raid.cleared > 1 ? 's' : ''} this week and came back stronger. ` : ''}You dealt ${myDmg.toLocaleString()}. Each time it falls you get a share for every ${RAID_SHARE.toLocaleString()} damage you dealt: ${v.raid.reward.silicon} Si · ${v.raid.reward.chips} Chips · ${v.raid.reward.cores} Cores.</small>
          <small class="ss-mut"><b>Rift mutation this week · ${esc(v.mutation.name)}:</b> ${esc(v.mutation.desc)}, from Tier 2 up. Your Rift tier: ${world.riftTier}.</small>`)}
        <div class="ss-cols">
          <section><h4>PLAYERS</h4>${v.players.length ? v.players.slice(0, 20).map((p) => `<div class="ss-row${p.you ? ' you' : ''}"><i>${p.rank}</i><b>${esc(p.name)}${p.crew ? ` <em>[${esc(p.crew)}]</em>` : ''}${p.cup ? ` <u class="ss-cupmark" title="Rift Cup, place ${p.cup}">CUP #${p.cup}</u>` : ''}</b><span>${p.points.toLocaleString()}</span></div>`).join('') : '<p class="gmu-muted">Nobody yet. Be first: enter the Rift.</p>'}</section>
          <section><h4>LATELY IN THE CITY</h4>${v.feed.length ? v.feed.slice(0, 8).map((f) => `<div class="ss-feed">${esc(f.name)}${f.crew ? ` [${esc(f.crew)}]` : ''} ${f.boss ? `took down The Rugger${f.tier > 1 ? ` on Tier ${f.tier}` : ''}` : `cleared a ${f.mode === 'rift' ? 'Rift run' : 'Night Shift'}`} · ${f.points.toLocaleString()} pts</div>`).join('') : '<p class="gmu-muted">Big runs show up here.</p>'}</section>
        </div>
        <div class="ss-acts">
          <button class="btn" type="button" data-go="beacon">Go to my Night Shift beacon</button>
          <button class="btn" type="button" data-ttab="crew">Crews</button>
          <button class="btn" type="button" id="ss-refresh">Refresh</button>
        </div>`;
    }
    body.querySelector('#ss-sign')?.addEventListener('click', async () => { await world.getSessionToken(true); renderSeason(true); });
    body.querySelector('#ss-refresh')?.addEventListener('click', () => renderSeason(true));
    body.querySelector('#ss-copy')?.addEventListener('click', () => { navigator.clipboard?.writeText(invite).then(() => toast?.('CREW', 'Invite link copied', invite)).catch(() => toast?.('CREW', invite, '')); });
    // came in through a crew invite: the tag is waiting in the form
    const invited = (() => { try { return localStorage.getItem('basecity:crewInvite') || ''; } catch { return ''; } })();
    if (invited && !myCrew) { const inp = body.querySelector('#ss-crew [name="tag"]'); if (inp) { inp.value = invited; toast?.('CREW INVITE', `You were invited to [${invited}]`, 'Press Join on the Crew tab'); } }
    body.querySelectorAll('[data-go]').forEach((b) => { b.onclick = () => { const n = GAME_NODES.find((x) => x.id === b.dataset.go); tasksWrap.hidden = true; if (n) navigateTo(n.enter[0], n.enter[1], n.full); }; });
    const msg = (t) => toast?.('CREW', t, '');
    const crewForm = body.querySelector('#ss-crew');
    if (crewForm) crewForm.onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      if (!season.signedIn) { onConnectWallet?.(); return; }
      try { const r = await season.crew(String(f.get('tag') || '').toUpperCase(), String(f.get('name') || '')); setCrew(r.crew); msg(r.crew ? `You're in [${r.crew}]` : 'You left your crew'); renderSeason(true); }
      catch (err) { msg(err.message); }
    };
    body.querySelector('#ss-leave')?.addEventListener('click', async () => {
      try { await season.crew(''); setCrew(''); msg('You left your crew'); renderSeason(true); } catch (err) { msg(err.message); }
    });
  }

  // after a Rift or Night Shift: the result, and a card to share
  const runCard = document.createElement('div');
  runCard.className = 'gm-modal-wrap';
  runCard.hidden = true;
  document.body.appendChild(runCard);
  // Going down in the city: why, one thing to do about it, and a way on
  function showDownCard(d) {
    if (!active) return;
    const why = d.around > 1 ? `${d.around} Glitches were on you at once.` : d.around === 1 ? 'A Glitch caught you with your guard down.' : 'The Glitches got through.';
    const loss = d.lost ? `You dropped <b class="rc-bad">${d.lost} Silicon</b>, ${d.left.toLocaleString()} left.` : d.firstToday ? 'First time today: <b class="rc-good">no Silicon lost</b>.' : 'No Silicon lost.';
    const tip = d.kits > 0
      ? `You still have ${d.kits} Patch Kit${d.kits > 1 ? 's' : ''}. Press <b>H</b> in a fight to heal 50 HP.`
      : 'You are out of Patch Kits. Make one in Craft (U): it heals 50 HP in a fight.';
    runCard.innerHTML = `
      <div class="td rc-card rc-down" role="dialog" aria-modal="true" aria-label="You went down">
        <div class="rc-top lose"><b>YOU WENT DOWN</b></div>
        <p class="rc-lead"><span>${why}</span> ${loss}</p>
        <div class="rc-tip"><b>Next time, keep your distance</b><span>Dash (Q) out when red shows on the ground, and fight from the edge of the pack.</span></div>
        <p class="rc-note rc-left">${tip}</p>
        <div class="rc-acts rc-col">
          <button class="btn primary" type="button" data-rc="close">Get up, keep playing</button>
          ${d.kits > 0 ? '' : '<button class="btn" type="button" data-rc="craft">Open Craft (U)</button>'}
        </div>
      </div>`;
    runCard.hidden = false;
    runCard.querySelector('[data-rc="close"]').onclick = () => { runCard.hidden = true; };
    const craft = runCard.querySelector('[data-rc="craft"]');
    if (craft) craft.onclick = () => { runCard.hidden = true; openCraft(); };
  }

  // one line for the wave that beat you
  const waveTip = (mode, wave) => (mode === 'rift'
    ? (wave >= 6 ? 'The Rugger shows every hit before it lands. Sharpen your pickaxe and make armor at the Chip Fab first.'
      : wave >= 3 ? `Wave ${wave} packs the arena. Red on the ground means move: dash (Q) through the gaps.`
        : 'Fight from the edge of the pack, never the middle. Dash (Q) out when they close in.')
    : (wave >= 5 ? 'Wave 5 comes from every side. Keep moving and save a Patch Kit (H) for it.'
      : wave === 4 ? 'Wave 4 brings the big ones. Dash with Q, heal with H.'
        : wave === 3 ? 'Wave 3 is where walls pay off: Glitches stop to break them while your turrets shoot.'
          : 'Stay close to your turrets: they do half the work.'));

  // Leaving a fight asks once. The window pauses the fight, and the button under your thumb keeps you in it.
  function askLeave({ mode }, leave) {
    const rift = mode === 'rift';
    runCard.innerHTML = `
      <div class="td rc-card rc-night" role="dialog" aria-modal="true" aria-label="Leave the fight?">
        <div class="rc-top calm"><b>${rift ? 'Leave the Rift?' : 'Give up this shift?'}</b><span>The fight is paused.</span></div>
        <div class="rc-keep"><span><b>You keep</b> the loot and the season points from the waves you cleared.</span><span><b>You lose</b> ${rift ? 'the waves still ahead, and the boss.' : 'the reward for holding all 5 waves.'}</span></div>
        <div class="rc-acts rc-col">
          <button class="btn primary" type="button" data-rc="stay">Keep fighting</button>
          <button class="btn" type="button" data-rc="leave">${rift ? 'Leave the Rift' : 'Give up'}</button>
        </div>
      </div>`;
    runCard.hidden = false;
    runCard.querySelector('[data-rc="stay"]').onclick = () => { runCard.hidden = true; };
    runCard.querySelector('[data-rc="leave"]').onclick = () => { runCard.hidden = true; leave(); };
    runCard.querySelector('[data-rc="stay"]').focus();
  }

  // A Rift that ended early, or a Night Shift called off: what you got, one tip, and a way straight back in
  function showEarlyEnd(r, share, counted) {
    const rift = r.mode === 'rift', TOTAL = rift ? 6 : 5, at = Math.min(TOTAL, r.waves + 1);
    const title = r.left ? (rift ? `You left on wave ${at}` : `Shift called off on wave ${at}`) : `You fell on wave ${at}`;
    // with points on the board, a contract that is nearly done is the reason to go again
    const near = r.points > 0 ? world.getProgressionSummary().dailies.filter((m) => !m.claimed && !m.ready && m.cur > 0).sort((a, b) => b.cur / b.target - a.cur / a.target)[0] : null;
    runCard.innerHTML = `
      <div class="td rc-card rc-night" role="dialog" aria-modal="true" aria-label="Run result">
        <div class="rc-top ${r.left ? 'calm' : 'lose'}">
          <small>${rift ? `THE RIFT${r.tier > 1 ? ` · TIER ${r.tier}` : ''}` : 'NIGHT SHIFT'} · SEASON 1</small>
          <b>${title}</b>
          <div class="rc-waves" style="grid-template-columns: repeat(${TOTAL}, 1fr)" role="img" aria-label="${r.waves} of ${TOTAL} waves cleared">${Array.from({ length: TOTAL }, (_, i) => `<i class="${i < r.waves ? 'on' : i === r.waves ? 'lost' : ''}"></i>`).join('')}</div>
          <span>${r.points > 0 ? `${r.bodies || r.kills} Glitches cleared · <em>+${r.points.toLocaleString()} season points</em>` : 'No Silicon lost. Nothing is taken from you here.'}</span>
        </div>
        ${r.points > 0 && counted ? `<p class="rc-note">${esc(counted)}</p>` : ''}
        ${near ? `<div class="rc-keep"><span><b>Nearly done:</b> ${esc(near.title)} · ${near.cur}/${near.target}</span></div>`
          : `<div class="rc-tip"><b>Next time</b><span>${waveTip(r.mode, at)}</span></div>`}
        ${r.mode === 'night' && r.broken ? `<p class="rc-note rc-left">${r.broken} structure${r.broken > 1 ? 's' : ''} broke. Repair in your plot (P) before the next shift.</p>` : ''}
        <div class="rc-acts rc-col">
          <button class="btn primary" type="button" data-rc="again">${rift ? 'Enter the Rift again' : 'Play the Night Shift again'}</button>
        </div>
        <div class="rc-acts rc-minor">
          <button class="btn" type="button" data-rc="close">Later</button>
          <button class="btn" type="button" data-rc="board">Season board</button>
          ${r.points > 0 ? `<a class="btn" href="${share}" target="_blank" rel="noopener">Share</a>` : ''}
        </div>
      </div>`;
    runCard.hidden = false;
    runCard.querySelector('[data-rc="close"]').onclick = () => { runCard.hidden = true; };
    runCard.querySelector('[data-rc="board"]').onclick = () => { runCard.hidden = true; openTasks('season'); };
    runCard.querySelector('[data-rc="again"]').onclick = () => {
      runCard.hidden = true;
      if (rift) { combat?.enterRift(r.tier || 1); return; }
      if (r.broken) { world.openPlotStudio(); return; } // repair first: a broken plot cannot be defended
      world.closeAll(); combat?.startNight();
    };
  }

  // A Night Shift that fell: how far it got, what it cost, and one button that repairs and goes again
  function showNightLoss(r, share, counted) {
    const TOTAL = 5;
    const draw = () => {
      const q = world.repairQuote();
      const turrets = world.turretsUp(true); // the ones standing on the plot, broken or not
      const need = [q.needSi ? `${q.needSi} Silicon` : '', q.needChips ? `${q.needChips} Chips` : ''].filter(Boolean).join(' and ');
      runCard.innerHTML = `
        <div class="td rc-card rc-night" role="dialog" aria-modal="true" aria-label="Night Shift result">
          <div class="rc-top lose">
            <small>NIGHT SHIFT · SEASON 1</small>
            <b>You held ${r.waves}/${TOTAL} waves</b>
            <div class="rc-waves" role="img" aria-label="${r.waves} of ${TOTAL} waves held">${Array.from({ length: TOTAL }, (_, i) => `<i class="${i < r.waves ? 'on' : ''}"></i>`).join('')}</div>
            <span>${r.bodies || r.kills} Glitches cleared · <em>+${r.points.toLocaleString()} season points</em></span>
          </div>
          ${q.broken ? `<div class="rc-loss"><span>Structures broken, their bonuses paused</span><b>${q.broken}</b></div>` : ''}
          <p class="rc-note">No Silicon is lost in a Night Shift.${counted ? ` ${esc(counted)}` : ''}</p>
          ${!q.broken ? '' : q.ok ? `
            <div class="rc-acts rc-col">
              <button class="btn primary" type="button" data-rc="retry">Repair and try again · ${q.si} Si · ${q.chips} Chips</button>
              <small>You have ${q.haveSi.toLocaleString()} Si · ${q.haveChips.toLocaleString()} Chips${turrets < 3 ? ` · ${turrets}/3 turrets: one more holds longer` : ''}</small>
            </div>` : `
            <div class="rc-need"><b>To repair ${q.broken} structure${q.broken > 1 ? 's' : ''}</b>
              <div><span>Silicon</span><em class="${q.needSi ? 'bad' : 'ok'}">${Math.min(q.haveSi, q.si)}/${q.si}${q.needSi ? ` · ${q.needSi} short` : ' · enough'}</em></div>
              <div><span>Chips</span><em class="${q.needChips ? 'bad' : 'ok'}">${Math.min(q.haveChips, q.chips)}/${q.chips}${q.needChips ? ` · ${q.needChips} short` : ' · enough'}</em></div>
            </div>
            <div class="rc-acts rc-col">
              <button class="btn primary" type="button" data-rc="${q.needSi ? 'mine' : 'fab'}">${q.needSi ? `Mine ${q.needSi} more Silicon` : `Make ${q.needChips} more Chips`}</button>
              <small>${q.needSi ? 'At the River Silicon Quarry. Come back and repair in your plot (P).' : 'At the Chip Fab. Come back and repair in your plot (P).'}</small>
            </div>`}
          <div class="rc-acts rc-minor">
            <button class="btn" type="button" data-rc="close">Later</button>
            <button class="btn" type="button" data-rc="board">Season board</button>
            <a class="btn" href="${share}" target="_blank" rel="noopener">Share</a>
          </div>
        </div>`;
      runCard.hidden = false;
      runCard.querySelector('[data-rc="close"]').onclick = () => { runCard.hidden = true; };
      runCard.querySelector('[data-rc="board"]').onclick = () => { runCard.hidden = true; openTasks('season'); };
      const go = (id) => { runCard.hidden = true; routeFirstShift(id); };
      runCard.querySelector('[data-rc="mine"]')?.addEventListener('click', () => go('quarry'));
      runCard.querySelector('[data-rc="fab"]')?.addEventListener('click', () => go('fab'));
      runCard.querySelector('[data-rc="retry"]')?.addEventListener('click', () => {
        if (!world.repairAll()) { draw(); return; }
        syncUserPill(); renderQuestTracker();
        const up = world.turretsUp();
        runCard.innerHTML = `
          <div class="td rc-card rc-night" role="dialog" aria-modal="true" aria-label="Plot repaired">
            <div class="rc-top win"><b>Plot repaired!</b><span>${q.broken} structure${q.broken > 1 ? 's' : ''} back online · ${up} turret${up === 1 ? '' : 's'} guarding your plot</span></div>
            <p class="rc-note rc-warn">${waveTip('night', Math.min(5, r.waves + 1))}</p>
            <div class="rc-acts rc-col">
              <button class="btn primary" type="button" data-rc="start">Start the Night Shift</button>
              <button class="btn" type="button" data-rc="close">Later</button>
            </div>
          </div>`;
        runCard.querySelector('[data-rc="close"]').onclick = () => { runCard.hidden = true; };
        runCard.querySelector('[data-rc="start"]').onclick = () => { runCard.hidden = true; world.closeAll(); combat?.startNight(); };
      });
    };
    draw();
  }

  function showRunCard(r) {
    const title = r.mode === 'rift' ? (r.boss ? 'THE RUGGER IS DOWN' : r.won ? 'RIFT CLEARED' : r.left ? 'LEFT THE RIFT' : 'RUGGED IN THE RIFT') : (r.won ? 'PLOT HELD' : r.left ? 'SHIFT CALLED OFF' : 'THE PLOT FELL');
    // the board shows an X player by handle, so the card does too
    const name = gameHandle() ? `@${gameHandle()}` : playerCharacter?.name || customAvatar.name || 'A builder';
    const stars = world.trophies ? ` ★${world.trophies}` : '';
    const counted = !season.signedIn ? 'Sign in with X to put your runs on the season board'
      : !r.counted ? 'This run did not reach the season board. Your loot is safe.'
      : r.counted.counted ? `+${r.counted.added.toLocaleString()} on the season board${r.counted.cupAdded ? ' and in the Rift Cup' : ''}`
      : r.counted.added === undefined ? 'Sign in on the Season tab so your next run counts' : 'Not in your best 3 today';
    const tierTxt = r.tier > 1 ? ` Tier ${r.tier}` : '';
    if (!season.signedIn && r.points > 0) { try { const k = `basecity:raid:${season.cached?.raid?.week ?? 0}`; localStorage.setItem(k, String(Number(localStorage.getItem(k) || 0) + r.points)); } catch { /* none */ } }
    const line = r.mode === 'rift'
      ? `${r.boss ? `I took down The Rugger${tierTxt ? ` on${tierTxt}` : ''}` : `I cleared ${r.waves} waves`} in the BaseCity Rift${r.boss ? '' : tierTxt}: ${r.bodies || r.kills} Glitches, ${r.points.toLocaleString()} pts.`
      : `${r.won ? 'I held my plot through a Night Shift' : r.left ? 'I fought a Night Shift on my plot' : 'Glitches broke into my plot'} in BaseCity: ${r.bodies || r.kills} cleared, ${r.points.toLocaleString()} pts.`;
    const share = `https://x.com/intent/post?text=${encodeURIComponent(`${line}${myCrew ? ` [${myCrew}]` : ''} Come defend the city on Base 🟦`)}&url=${encodeURIComponent(r.counted?.shareId ? `https://www.basecity.space/run/${r.counted.shareId}` : 'https://www.basecity.space')}`; // a counted run has its own card (api/run.js)
    if (r.mode === 'night' && !r.won && !r.left) { showNightLoss(r, share, counted); return; }
    if (!r.won && !r.boss) { showEarlyEnd(r, share, counted); return; } // a Rift lost or left, a Night Shift called off
    runCard.innerHTML = `
      <div class="td rc-card" role="dialog" aria-modal="true" aria-label="Run result">
        <div class="rc-top ${r.won || r.boss ? 'win' : 'lose'}">
          <small>${r.mode === 'rift' ? `THE RIFT${r.tier > 1 ? ` · TIER ${r.tier}` : ''}` : 'NIGHT SHIFT'} · SEASON 1</small>
          <b>${title}</b>
          <span>${esc(name)}${stars}${myCrew ? ` [${esc(myCrew)}]` : ''}</span>
        </div>
        <div class="rc-stats">
          <div><b>${r.points.toLocaleString()}</b><span>points</span></div>
          <div><b>${r.waves}</b><span>waves</span></div>
          <div><b>${r.bodies || r.kills}</b><span>Glitches</span></div>
        </div>
        ${r.unlocked ? `<p class="rc-note rc-unlock">TIER ${r.unlocked} IS OPEN: tougher Glitches, ×${1 + (r.unlocked - 1) * 0.5} points, more loot.</p>` : ''}
        ${r.points > 0 ? `<p class="rc-note">${r.points.toLocaleString()} damage to this week's city raid.</p>` : ''}
        ${r.mode === 'night' && r.broken ? `<p class="rc-note">${r.broken} structure${r.broken > 1 ? 's' : ''} broke. Repair in Plot Studio (P) to get the buffs back.</p>` : ''}
        ${counted ? `<p class="rc-note">${esc(counted)}</p>` : ''}
        <div class="rc-acts">
          <a class="btn primary" href="${share}" target="_blank" rel="noopener">Share on X</a>
          <button class="btn" type="button" data-rc="board">Season board</button>
          <button class="btn" type="button" data-rc="close">Close</button>
        </div>
      </div>`;
    runCard.hidden = false;
    runCard.querySelector('[data-rc="board"]').onclick = () => { runCard.hidden = true; openTasks('season'); };
    runCard.querySelector('[data-rc="close"]').onclick = () => { runCard.hidden = true; };
  }
  runCard.addEventListener('click', (e) => { if (e.target === runCard) runCard.hidden = true; });

  function openTasks(tab = 'season') {
    tasksTab = ['shift', 'board', 'season', 'crew'].includes(tab) ? tab : 'season';
    renderTasksModal();
    tasksWrap.hidden = false;
    tasksWrap.querySelectorAll('.td, .gm-tasks-body').forEach((el) => { el.scrollTop = 0; });
  }

  tasksWrap.addEventListener('click', (event) => {
    const tab = event.target.closest('[data-ttab]')?.dataset.ttab;
    if (tab) { tasksTab = tab; renderTasksModal(); return; }
    const goTo = event.target.closest('[data-contract-go]')?.dataset.contractGo;
    if (goTo) { tasksWrap.hidden = true; routeFirstShift(goTo); return; }
    const id = event.target.closest('[data-contract]')?.dataset.contract;
    if (!id) return;
    world.claimDailyMission(id);
    renderTasksModal();
  });

  function openLocker(onBack = null) {
    lockerBack = typeof onBack === 'function' ? onBack : null;
    lockerWrap.querySelector('#gm-lock-back').hidden = !lockerBack;
    const body = lockerWrap.querySelector('#gm-lock-body');
    body.innerHTML = `<form class="first-shift">
      <label>Builder name <input name="builderName" maxlength="20" value="${esc(customAvatar.name)}" required></label>
      <label>Outfit <select name="shirt">${SHIRT_SWATCHES.map((color, index) =>
        `<option value="${color}" ${customAvatar.shirt === color ? 'selected' : ''}>${['Blue', 'Green', 'Red', 'Amber'][index]}</option>`).join('')}</select></label>
      <button type="submit" class="btn primary">Save character</button>
    </form>`;
    body.querySelector('form').onsubmit = (event) => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      saveDefaultAvatar({ ...customAvatar, name: form.get('builderName'), shirt: Number(form.get('shirt')), memeItem: 'none' });
      spawnAvatar(makeDefaultBuilder());
      closeLocker();
    };
    lockerWrap.hidden = false;
  }

  function closeLocker() {
    lockerBack = null;
    lockerWrap.hidden = true;
  }

  function closeWelcome() {
    welcomeWrap.hidden = true;
  }

  function openWelcome() {
    welcomeWrap.hidden = false;
    welcomeWrap.querySelector('#gm-wel-status').textContent = matchMedia('(max-width: 900px), (pointer: coarse)').matches ? 'Drag the stick to move. The First Shift card shows your next step.' : 'The First Shift card in the corner shows your next step.';
    const nextStop = firstShiftStops.find(({ flag }) => !world.getProgressionSummary().firstShift[flag]);
    const actions = welcomeWrap.querySelector('#gm-wel-acts');
    actions.innerHTML = `<button type="button" class="btn primary">${nextStop ? `Start: ${nextStop.title}` : 'Back to the city'}</button>`;
    actions.firstElementChild.onclick = () => {
      closeWelcome();
      if (nextStop) routeFirstShift(nextStop.id);
    };
  }

  function syncModeButtons() {
    if (!hud) return;
    // one switch: it names what a press does next
    const vb = hud.querySelector('[data-vmode-toggle]');
    if (vb) {
      vb.innerHTML = `${mode === 'car' ? 'Walk' : 'Drive'}<i class="key-hint"> (V)</i>`;
      vb.classList.toggle('on', mode === 'car');
    }
    if (skateParkBtn) {
      skateParkBtn.textContent = inSkatePark ? 'Back to City' : 'Skate Park';
      skateParkBtn.classList.toggle('on', inSkatePark);
    }
    const badge = hud.querySelector('.play-badge');
    if (badge) badge.textContent = inSkatePark ? 'SKATE PARK' : mode === 'car' ? 'DRIVE MODE' : mode === 'skate' ? 'SKATE MODE' : 'GAME MODE';
    if (speedEl) speedEl.hidden = mode === 'walk';
    document.body.classList.toggle('skate-park', inSkatePark);
    skatePlaza.setHudVisible(inSkatePark);
  }

  function attachPlayerMeshes(toPark) {
    const parent = toPark ? scene : city.root;
    if (avatar?.group && avatar.group.parent !== parent) parent.add(avatar.group);
    if (boardMesh && boardMesh.parent !== parent) parent.add(boardMesh);
  }

  function enterSkatePark() {
    if (!active || combat.running) return;
    closeInspect();
    streetAudio.drive(0, false);
    keys.clear();
    skatePlaza.setVisible(false);
    skateRoom.show();
  }

  function exitSkatePark() {
    skateRoom.close();
  }

  function setMode(next) {
    if (next !== 'walk' && next !== 'car' && next !== 'skate') return;
    if (combat.inRift && next !== 'walk') return; // no cars in the arena
    if (inSkatePark && next !== 'skate') {
      exitSkatePark(next);
      return;
    }
    if (next === mode) return;
    mode = next;
    speedCur = 0;
    if (mode === 'car') pushOutIfStuck(true);
    if (mode !== 'skate') {
      streetAudio.skateGrind?.(false);
      if (avatar) avatar.group.scale.set(1, 1, 1);
    }
    if (carMesh) carMesh.visible = mode === 'car';
    if (boardMesh) boardMesh.visible = mode === 'skate';
    syncModeButtons();
    drawRadar(mapCtx, mapCanvas);
  }

  // what you fight with is in your hand
  const heldMat = (color, emissive = 0) => new THREE.MeshLambertMaterial({ color, emissive });
  const held = {};
  for (const [id, parts] of Object.entries({
    pickaxe: [[0.07, 0.95, 0.07, 0x8a5a2b, 0, 0, 0], [0.1, 0.12, 0.8, 0xb8c4d6, 0, 0.42, 0], [0.09, 0.1, 0.16, 0x7dd3fc, 0, 0.36, 0.44, 0x0c4a6e], [0.09, 0.1, 0.16, 0x7dd3fc, 0, 0.36, -0.44, 0x0c4a6e]],
    blaster: [[0.16, 0.5, 0.2, 0x334155, 0, -0.1, 0], [0.09, 0.4, 0.09, 0x94a3b8, 0, -0.5, 0.02], [0.18, 0.1, 0.08, 0x2ee87a, 0, 0, 0.12, 0x0f7a3c]],
    arc: [[0.07, 1.3, 0.07, 0x6b4423, 0, 0, 0], [0.24, 0.24, 0.24, 0xc4b5fd, 0, 0.76, 0, 0x7c3aed], [0.34, 0.06, 0.34, 0xfacc15, 0, 0.6, 0, 0x6b4f00]],
  })) {
    const g = new THREE.Group();
    for (const [w, h, d, color, x, y, z, glow] of parts) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), heldMat(color, glow || 0));
      m.position.set(x, y, z); m.castShadow = true; g.add(m);
    }
    held[id] = g;
  }
  let heldNow = null;
  let rig = null;
  function holdWeapon() {
    const want = mode === 'walk' && avatar && combat?.armed ? world.getCombatProfile().weapon : null; // put away when there is no fight
    const g = want ? held[want] : null;
    if (g === heldNow && (!g || g.parent === rig.hand)) return;
    heldNow?.parent?.remove(heldNow);
    heldNow = g;
    if (!g) return;
    rig.hand.add(g); // in the fist, below the elbow, so it follows the forearm
    g.position.set(0, -0.42 - rig.elbowY, 0.1);
    g.rotation.set(want === 'blaster' ? 0 : 1.2, 0, 0); // the blaster points down the arm, the others stand up out of the fist
  }

  function spawnAvatar(b) {
    if (avatar?.group?.parent) avatar.group.parent.remove(avatar.group);
    if (carMesh?.parent) carMesh.parent.remove(carMesh);
    if (boardMesh?.parent) boardMesh.parent.remove(boardMesh);
    playerCharacter = b;
    avatar = buildBlocky(playerCharacter, { merge: false });
    rig = rigAvatar(avatar); // knees, elbows, a waist and a neck (src/avatar-rig.js)
    heldNow = null;
    avatar.group.position.copy(pos);
    avatar.group.rotation.y = yaw + Math.PI;
    gmBubble = makeGmBubble();
    gmBubble.position.set(0, 2.35, 0);
    avatar.group.add(gmBubble);
    (inSkatePark ? scene : city.root).add(avatar.group);

    carMesh = makeCarMesh();
    carMesh.visible = mode === 'car' && !inSkatePark;
    city.root.add(carMesh);

    boardMesh = makeSkateboardMesh();
    boardMesh.visible = mode === 'skate';
    (inSkatePark ? scene : city.root).add(boardMesh);
    updateCharButton();
  }

  function triggerEmote(kind) {
    if (!active || !avatar) return;
    if (kind === 'gm') {
      emoteWaveT = 2.2;
      gmAt = Date.now() % 1e9;
      if (gmBubble) gmBubble.visible = true;
    } else if (kind === 'jump') {
      if (grounded && mode === 'walk') { vy = 6.6; grounded = false; }
      emoteWaveT = 1.2;
    } else if (kind === 'photo') {
      glow.render(0, city.env.daylight, 0);
      const a = document.createElement('a');
      a.href = renderer.domElement.toDataURL('image/png');
      a.download = `basecity-${(playerCharacter?.name || 'builder').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast?.('SNAPSHOT SAVED', playerCharacter?.name || 'BaseCity', 'Captured from Game Mode');
    }
  }

  async function enter() {
    if (active) return;
    active = true;
    mode = 'walk';
    stride = 0;
    streetAudio.unlock();
    speedCur = 0;
    navGoal = null;
    navPath = [];
    controls.enabled = false;
    document.body.classList.add('play');
    if (hud) hud.hidden = false;

    prevDpr = renderer.getPixelRatio();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.35));

    pos.set(0, 0, 4);
    vy = 0;
    grounded = true;
    yaw = 0;
    pitch = 0.57;
    nearAcc = 1;
    mapAcc = 1;
    rayAcc = 1;
    armScale = 1;
    armScaleWant = 1;
    cameraHeight = 1.45;

    if (!padsObj) {
      padsObj = makeInteractionPads();
      city.root.add(padsObj.group);
    }
    padsObj.group.visible = true;
    world.setVisible(true);
    combat.setActive(true);
    checkCityGoal();

    founderAvatar.group.visible = true;
    skatePlaza.setVisible(false);
    city.root.visible = true;

    // Spawn Builder & open Welcome Popup IMMEDIATELY (0ms) before async RPC checks
    spawnAvatar(makeDefaultBuilder());
    updateQuestHud();
    try { // a crew invite link: keep the tag for the Season tab
      const inv = new URLSearchParams(location.search).get('crew');
      if (inv && /^[A-Za-z0-9]{2,5}$/.test(inv)) localStorage.setItem('basecity:crewInvite', inv.toUpperCase());
      // a new player sees the guide once, on their own
      if (!localStorage.getItem('basecity:welcomed') && !(world.stats.kills > 0)) { localStorage.setItem('basecity:welcomed', '1'); setTimeout(() => { if (active && !modalOpen()) openWelcome(); }, 600); }
    } catch { /* none */ }
    syncModeButtons();
    syncUserPill();
    renderQuestTracker();
    resize();
    drawRadar(mapCtx, mapCanvas);

  }

  function exit() {
    if (!active) return;
    combat.setActive(false);
    active = false;
    streetAudio.drive(0, false);
    streetAudio.skateGrind?.(false);
    fadeBuilding(null);
    navGoal = null;
    navPath = [];
    gpsBeacon.visible = false;
    closeInspect();
    renderer.domElement.style.cursor = '';
    welcomeWrap.hidden = true;
    lockerWrap.hidden = true;
    fullMapWrap.hidden = true;
    tasksWrap.hidden = true;
    world.closeAll();
    world.setVisible(false);
    founderAvatar.group.visible = false;
    skatePlaza.setVisible(false);
    skateRoom.close();
    city.root.visible = true;
    keys.clear();
    touch.f = touch.b = touch.l = touch.r = false;
    if (avatar?.group?.parent) { avatar.group.parent.remove(avatar.group); avatar = null; }
    if (carMesh?.parent) { carMesh.parent.remove(carMesh); carMesh = null; }
    if (boardMesh?.parent) { boardMesh.parent.remove(boardMesh); boardMesh = null; }
    if (padsObj) padsObj.group.visible = false;
    if (prevDpr !== null) {
      renderer.setPixelRatio(prevDpr);
      prevDpr = null;
    }
    inSkatePark = false;
    skateBoost = 1;
    preSkateState = null;
    document.body.classList.remove('play', 'skate-park');
    if (hud) hud.hidden = true;
    if (promptEl) promptEl.hidden = true;
    controls.enabled = true;
    onExit?.();
  }

  function resize() {
    if (!active) return;
    cam.aspect = innerWidth / innerHeight;
    cam.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight, false);
  }

  const snapRoad = (v) => Math.round((v - PITCH / 2) / PITCH) * PITCH + PITCH / 2;

  // Rounded-corner box check: bevels sharp 90-deg lot corners so turning left/right glides smoothly onto cross-streets
  function inRoundedBox(dx, dz, hw, hd, r = 0.62) {
    if (dx >= hw || dz >= hd) return false;
    const cx = Math.max(0, dx - (hw - r));
    const cz = Math.max(0, dz - (hd - r));
    return (cx * cx + cz * cz) < (r * r);
  }

  function hitsSolidBox(x, z, checkMode = mode) {
    if (inSkatePark) return false;
    const s = sim?.();
    const ci = Math.round(x / PITCH);
    const cj = Math.round(z / PITCH);
    const isCar = checkMode === 'car';
    const pad = 0.36;
    const bevel = isCar ? 0.68 : 0.45;
    for (let di = -1; di <= 1; di++) {
      for (let dj = -1; dj <= 1; dj++) {
        const i = ci + di, j = cj + dj;
        const dx = Math.abs(x - i * PITCH), dz = Math.abs(z - j * PITCH);
        if (dx > 3.55 || dz > 3.55) continue;
        if (isWater(i, j) && inRoundedBox(dx, dz, STREET_LOT_HALF + 0.02, STREET_LOT_HALF + 0.02, bevel)) return true;
        const key = `${i},${j}`;
        if ((s?.blOpen && BASELIVE_LOTS.has(key)) || (s?.stOpen && STOCKS_LOTS.has(key))) {
          if (isCar && inRoundedBox(dx, dz, STREET_LOT_HALF + 0.04, STREET_LOT_HALF + 0.04, bevel)) return true;
          continue;
        }
        const p = s?.standing?.get(key);
        if (p) {
          if (isCar) {
            // Cars stay on asphalt. Rounded corners leave room to turn at junctions.
            const edge = STREET_LOT_HALF + 0.06;
            if (p.type !== 'square' && inRoundedBox(dx, dz, edge, edge, bevel)) return true;
          } else if (!OPEN_LOTS.has(p.type) && p.type !== GPU_FRONTAGE.type) {
            const hw = Math.min(STREET_LOT_HALF + 0.22, ((p.w || 5.4) / 2) * STREET_LOT_SCALE + pad);
            const hd = Math.min(STREET_LOT_HALF + 0.22, ((p.d || 5.4) / 2) * STREET_LOT_SCALE + pad);
            if (inRoundedBox(dx, dz, hw, hd, bevel)) return true;
          }
        }
        if (s?.sites?.some((st) => st.p?.lot && st.p.lot[0] === i && st.p.lot[1] === j)) {
          if (inRoundedBox(dx, dz, STREET_LOT_HALF + 0.16, STREET_LOT_HALF + 0.16, bevel)) return true;
        }
      }
    }
    return false;
  }

  function pushOutIfStuck(snapNow = false) {
    if (!hitsSolidBox(pos.x, pos.z)) return;
    const rx = snapRoad(pos.x);
    const rz = snapRoad(pos.z);
    const tx = Math.abs(rx - pos.x) <= Math.abs(rz - pos.z) ? rx : pos.x;
    const tz = Math.abs(rx - pos.x) <= Math.abs(rz - pos.z) ? pos.z : rz;
    if (snapNow) {
      pos.x = tx; pos.z = tz;
      if (hitsSolidBox(pos.x, pos.z)) { pos.x = rx; pos.z = rz; }
    } else {
      pos.x += (tx - pos.x) * 0.28;
      pos.z += (tz - pos.z) * 0.28;
    }
  }

  function hitsGeometry(x, z, dx, dz) {
    // In Drive mode or inside Skate Park, skip building geometry raycasts so skating & driving stay silky smooth
    if (mode === 'car' || inSkatePark) return false;
    const step = Math.hypot(dx, dz);
    if (step < 1e-5) return false;
    const dirX = dx / step, dirZ = dz / step;
    const nearby = [];
    for (const g of city.solids.children) {
      if (Math.abs(g.position.x - x) < 10 && Math.abs(g.position.z - z) < 10) nearby.push(g);
    }
    if (!nearby.length) return false;

    rayDir.set(dirX, 0, dirZ);
    const baseY = Math.max(0.15, pos.y);
    const sideOff = 0.24;
    const probeFar = 0.42;
    for (const y of [baseY + 0.35, baseY + 0.95]) {
      for (const side of [0, -sideOff, sideOff]) {
        rayOrg.set(x - dirZ * side, y, z + dirX * side);
        moveRay.set(rayOrg, rayDir);
        moveRay.far = step + probeFar;
        const hit = moveRay.intersectObjects(nearby, true)[0];
        // Ignore hits < 0.05m so if you touch a thin pole/trunk you can always back out cleanly
        if (hit && hit.distance > 0.05) return true;
      }
    }
    return false;
  }

  function canMoveTo(fromX, fromZ, toX, toZ) {
    // Always allow escaping outward if currently overlapping a solid box
    if (hitsSolidBox(toX, toZ)) return false;
    if (hitsGeometry(fromX, fromZ, toX - fromX, toZ - fromZ)) return false;
    return true;
  }

  function zoneNameAt(x, z) {
    if (inSkatePark) return 'SKATE PARK';
    const li = Math.round(x / PITCH), lj = Math.round(z / PITCH);
    if (li <= -4 && lj >= -2 && lj <= 1) { return 'STOCK STREET'; }
    if (li <= -4 && lj >= 2 && lj <= 5) return CONFIG.showBaseLive ? 'BASE LIVE' : 'WEST WOODS';
    if (li === 0 && lj === -1) { return 'TASK HALL'; }
    if (li === -1 && lj === 1) { return 'AI AGENT HUB'; }
    if (li === -1 && lj === 3) { return 'LAUNCHPAD TOWER'; }
    if (li >= -3 && li <= 2 && lj >= 2 && lj <= 3) { return 'DEFI STRIP'; }
    if (Math.abs(li) <= 1 && Math.abs(lj) <= 1) return 'CIVIC CORE';
    return `GRID (${li}, ${lj})`;
  }

  // the corner radar follows the player; the big map shows the whole land
  const RADAR_LOTS = 4.5;
  function mapView(size) {
    if (mapCanvas && size === mapCanvas.width) return { x: pos.x, z: pos.z, half: RADAR_LOTS * PITCH };
    // the big map: the whole land, or closer in on the place picked
    const base = Math.max(8, city.land + 1) * PITCH, half = base / MAP_ZOOMS[mapZoom];
    if (!mapZoom) return { x: 0, z: 0, half };
    const poi = selPoi(), c = poi ? poi.enter : mapPin ? [mapPin.x, mapPin.z] : [pos.x, pos.z];
    const lim = base - half, cl = (v) => Math.max(-lim, Math.min(lim, v));
    return { x: cl(c[0]), z: cl(c[1]), half };
  }
  function worldToMap(wx, wz, size) {
    const v = mapView(size);
    return [(((wx - v.x) / v.half) * 0.5 + 0.5) * size, (((wz - v.z) / v.half) * 0.5 + 0.5) * size];
  }
  function mapToWorld(mx, my, size) {
    const v = mapView(size);
    return [v.x + ((mx / size) - 0.5) * 2 * v.half, v.z + ((my / size) - 0.5) * 2 * v.half];
  }

  function drawRadar(g, cv, large = false) {
    if (!g || !cv) return;
    const W = cv.width, H = cv.height;
    const L = Math.max(8, city.land + 1);
    const cell = (W * PITCH) / (2 * mapView(W).half);

    g.fillStyle = '#0d0e11';
    g.fillRect(0, 0, W, H);

    g.strokeStyle = 'rgba(255,255,255,0.05)';
    g.lineWidth = 1;
    for (let i = -L; i <= L; i += 2) {
      const [px] = worldToMap(i * PITCH, 0, W);
      const [, py] = worldToMap(0, i * PITCH, H);
      g.beginPath(); g.moveTo(px, 0); g.lineTo(px, H); g.stroke();
      g.beginPath(); g.moveTo(0, py); g.lineTo(W, py); g.stroke();
    }

    const s = sim?.();
    for (let i = -L; i <= L; i++) {
      for (let j = -L; j <= L; j++) {
        const [cx, cy] = worldToMap(i * PITCH, j * PITCH, W);
        if (isWater(i, j)) {
          g.fillStyle = 'rgba(56, 189, 248, 0.38)';
          g.fillRect(cx - cell * 0.5, cy - cell * 0.5, cell, cell);
        } else {
          const key = `${i},${j}`;
          if (STOCKS_LOTS.has(key)) {
            g.fillStyle = 'rgba(46, 232, 122, 0.25)';
            g.fillRect(cx - cell * 0.48, cy - cell * 0.48, cell * 0.96, cell * 0.96);
          } else if (CONFIG.showBaseLive && BASELIVE_LOTS.has(key)) {
            g.fillStyle = 'rgba(56, 189, 248, 0.22)';
            g.fillRect(cx - cell * 0.48, cy - cell * 0.48, cell * 0.96, cell * 0.96);
          } else if (s?.standing?.has(key)) {
            g.fillStyle = 'rgba(148, 163, 184, 0.28)';
            g.fillRect(cx - cell * 0.38, cy - cell * 0.38, cell * 0.76, cell * 0.76);
          }
        }
      }
    }

    { // this hour's outbreak: a red pulse on the map until it is cleared
      const ob = combat.outbreak;
      if (ob && !ob.done && !combat.inRift) {
        const [ox, oy] = worldToMap(ob.x, ob.z, W);
        const pulse = 0.5 + Math.sin(performance.now() / 260) * 0.5;
        g.fillStyle = `rgba(255, 59, 92, ${0.25 + pulse * 0.2})`;
        g.beginPath(); g.arc(ox, oy, (large ? 13 : 7) + pulse * 3, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#ff3b5c';
        g.beginPath(); g.arc(ox, oy, large ? 5 : 3, 0, Math.PI * 2); g.fill();
        if (large) { g.font = '700 11px Inter, sans-serif'; g.fillStyle = '#fecdd3'; g.textAlign = 'center'; g.fillText('OUTBREAK', ox, oy - 18); }
      }
    }
    { // Glitches: red dots, so a fight never waits on one you cannot find
      g.fillStyle = '#ff3b5c';
      for (const [ex, ez] of combat?.dots?.() || []) {
        const [dx, dy] = worldToMap(ex, ez, W);
        if (dx < 0 || dy < 0 || dx > W || dy > H) continue;
        g.beginPath(); g.arc(dx, dy, large ? 4 : 2.6, 0, Math.PI * 2); g.fill();
      }
    }
    const [px, py] = worldToMap(pos.x, pos.z, W);
    if (navGoal) {
      const [gx, gy] = worldToMap(navGoal.x, navGoal.z, W);
      g.strokeStyle = '#ffc83d';
      g.lineWidth = large ? 3 : 2;
      g.setLineDash([5, 3]);
      g.beginPath(); g.moveTo(px, py); g.lineTo(gx, gy); g.stroke();
      g.setLineDash([]);
      g.fillStyle = '#ffc83d';
      g.beginPath(); g.arc(gx, gy, large ? 5 : 3.5, 0, Math.PI * 2); g.fill();
    }

    g.font = `700 ${large ? 11 : 8.5}px Inter, system-ui, sans-serif`;
    g.textAlign = 'center';
    const taken = []; // label boxes already drawn: neighbours (My Plot and the beacon share a lot) mustn't print on top of each other
    const fs = large ? 11 : 8.5;
    if (large && mapSel === 'pin' && mapPin) {
      const [qx, qy] = worldToMap(mapPin.x, mapPin.z, W);
      g.strokeStyle = '#ffd23f'; g.lineWidth = 3;
      g.beginPath(); g.arc(qx, qy, 9, 0, Math.PI * 2); g.stroke();
    }
    for (const poi of large ? [] : ALL_POIS) {
      const [mx, my] = worldToMap(poi.lot[0] * PITCH, poi.lot[1] * PITCH, W);
      const isHover = false;
      const r = large ? (isHover ? 7 : 5) : 3;
      if (isHover) {
        g.strokeStyle = '#ffffff';
        g.lineWidth = 2;
        g.beginPath(); g.arc(mx, my, 13, 0, Math.PI * 2); g.stroke();
      }
      g.fillStyle = poi.color;
      g.fillRect(mx - r, my - r, r * 2, r * 2);
      g.fillStyle = isHover ? '#ffc83d' : '#f5f7fb';
      const dy0 = large ? (poi.dy > 0 ? 16 : -9) : (poi.dy ?? -6);
      const tw = g.measureText(poi.label).width;
      const step = fs + 2, other = dy0 > 0 ? (large ? -9 : -6) : (large ? 16 : 9); // above or below the pin, then further out
      const out = (d, n) => d + Math.sign(d) * n * step; // n rows further from the pin
      const tries = [dy0, other, out(dy0, 1), out(other, 1), out(dy0, 2), out(other, 2)];
      const box = (d) => ({ x0: mx - tw / 2 - 1, x1: mx + tw / 2 + 1, y0: my + d - fs, y1: my + d + 1 });
      const hit = (b) => taken.some((t) => b.x0 < t.x1 && b.x1 > t.x0 && b.y0 < t.y1 && b.y1 > t.y0);
      const dy = tries.find((d) => !hit(box(d))) ?? dy0;
      taken.push(box(dy));
      g.fillText(poi.label, mx, my + dy);
    }

    const ang = avatar ? avatar.group.rotation.y : 0;
    const sc = large ? 1.45 : 1;
    g.save();
    g.translate(px, py);
    g.rotate(Math.PI - ang);
    g.fillStyle = '#ffc83d';
    g.strokeStyle = '#0d0e11';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(0, -6.5 * sc);
    g.lineTo(4.5 * sc, 5 * sc);
    g.lineTo(0, 2.5 * sc);
    g.lineTo(-4.5 * sc, 5 * sc);
    g.closePath();
    g.fill();
    g.stroke();
    g.restore();

    if (!large && mapLocEl) mapLocEl.textContent = zoneNameAt(pos.x, pos.z);
    if (large && mapGoing !== Boolean(navGoal && navGoal.label === selLabel())) renderMapCard();
  }

  function travelTo(tx, tz) {
    if (combat.running) { toast?.('FINISH THE FIGHT', 'You can travel when the run is over', ''); return; }
    const lim = Math.max(4, city.land) * PITCH + 4;
    const cx = THREE.MathUtils.clamp(tx, -lim, lim);
    const cz = THREE.MathUtils.clamp(tz, -lim, lim);
    if (!hitsSolidBox(cx, cz)) {
      pos.set(cx, 0, cz);
    } else {
      let placed = false;
      for (const [ox, oz] of [[0, 4], [4, 0], [-4, 0], [0, -4], [4, 4], [-4, 4]]) {
        if (!hitsSolidBox(cx + ox, cz + oz)) { pos.set(cx + ox, 0, cz + oz); placed = true; break; }
      }
      if (!placed) pos.set(0, 0, 4);
    }
    vy = 0;
    speedCur = 0;
    grounded = true;
    navGoal = null;
    navPath = [];
    checkNearby();
    drawRadar(mapCtx, mapCanvas);
  }

  function navigateTo(tx, tz, label = '') {
    if (combat.inRift) { toast?.('YOU ARE IN THE RIFT', 'Leave it first', ''); return; }
    const lim = Math.max(4, city.land) * PITCH + 4;
    const cx = THREE.MathUtils.clamp(tx, -lim, lim);
    const cz = THREE.MathUtils.clamp(tz, -lim, lim);
    const dist = Math.hypot(cx - pos.x, cz - pos.z);
    if (dist < 1.6) {
      navGoal = null;
      navPath = [];
      navStuckT = 0;
      return;
    }
    // Route strictly along asphalt road centerlines (k*8 + 4) so GPS never cuts through parks or buildings
    const rx1 = snapRoad(pos.x), rz1 = snapRoad(pos.z);
    const rx2 = snapRoad(cx), rz2 = snapRoad(cz);
    const pts = [];
    const pushPt = (x, z) => {
      const prev = pts.length ? pts[pts.length - 1] : { x: pos.x, z: pos.z };
      if (Math.hypot(x - prev.x, z - prev.z) > 0.8) pts.push({ x, z });
    };
    if (Math.abs(rx1 - pos.x) <= Math.abs(rz1 - pos.z)) {
      pushPt(rx1, pos.z);
      pushPt(rx1, rz2);
      pushPt(rx2, rz2);
    } else {
      pushPt(pos.x, rz1);
      pushPt(rx2, rz1);
      pushPt(rx2, rz2);
    }
    pushPt(cx, cz);
    navPath = pts;
    navStuckT = 0;
    navGoal = { x: cx, z: cz, label: label || 'Waypoint' };
    if (dist > 24 && mode === 'walk') setMode('car');
    drawRadar(mapCtx, mapCanvas);
    toast?.(dist > 24 ? 'AUTO-DRIVING' : 'AUTO-WALKING', navGoal.label, 'Following GPS roads · Press WASD anytime to steer');
  }

  function handleMapClick(e, cv) { // the corner radar: a click is a GPS order
    if (!active) return;
    e.stopPropagation();
    const rect = cv.getBoundingClientRect();
    const mx = ((e.clientX - rect.left) / rect.width) * cv.width;
    const my = ((e.clientY - rect.top) / rect.height) * cv.height;
    for (const poi of ALL_POIS) {
      const [px, py] = worldToMap(poi.lot[0] * PITCH, poi.lot[1] * PITCH, cv.width);
      if (Math.hypot(mx - px, my - py) <= 14) { navigateTo(poi.enter[0], poi.enter[1], poi.full); return; }
    }
    const [wx, wz] = mapToWorld(mx, my, cv.width);
    navigateTo(wx, wz, 'GPS Pin');
  }

  if (mapCanvas) mapCanvas.addEventListener('click', (e) => handleMapClick(e, mapCanvas));
  // the big map: a click on open ground only drops a pin there; nothing moves until "Go here"
  fullMapCanvas.addEventListener('click', (e) => {
    const rect = fullMapCanvas.getBoundingClientRect();
    const [wx, wz] = mapToWorld(((e.clientX - rect.left) / rect.width) * fullMapCanvas.width, ((e.clientY - rect.top) / rect.height) * fullMapCanvas.height, fullMapCanvas.width);
    mapSel = 'pin'; mapPin = { x: wx, z: wz };
    renderFullMap();
  });
  fullMapWrap.addEventListener('click', (e) => {
    const pin = e.target.closest('[data-mpin]')?.dataset.mpin;
    if (pin) { mapSel = pin; mapPin = null; renderFullMap(); return; }
    const z = e.target.closest('[data-mzoom]')?.dataset.mzoom;
    if (z) { mapZoom = Math.max(0, Math.min(MAP_ZOOMS.length - 1, mapZoom + Number(z))); renderFullMap(); return; }
    if (e.target.closest('[data-map-cancel]')) { navGoal = null; navPath = []; renderMapCard(); return; }
    if (e.target.closest('[data-map-go]')) {
      const poi = selPoi();
      if (poi) navigateTo(poi.enter[0], poi.enter[1], poi.full);
      else if (mapPin) navigateTo(mapPin.x, mapPin.z, 'GPS Pin');
      renderMapCard();
      return;
    }
    if (e.target.closest('[data-map-open]')) {
      const poi = selPoi();
      if (poi) {
        fullMapWrap.hidden = true;
        if (String(poi.action || '').startsWith('node:')) {
          world.handleNodeInteract(poi);
        } else {
          world.showInsideEffect(poi.full, poi.color || '#0052ff');
          onOpenAction?.(poi.action);
        }
      }
    }
  });

  // Desktop: the E bubble follows its object on screen. Phones keep it above the pad.
  let promptAnchor = null;
  const promptV = v3();
  function placePrompt() {
    if (!promptEl || !deskHud) return;
    if (promptEl.hidden || !promptAnchor) { if (promptEl.classList.contains('anchored')) { promptEl.classList.remove('anchored'); promptEl.style.left = ''; promptEl.style.top = ''; } return; }
    promptV.set(promptAnchor.x, 2.5, promptAnchor.z).project(cam);
    const w = innerWidth, h = innerHeight;
    if (promptV.z > 1) { promptEl.classList.remove('anchored'); promptEl.style.left = ''; promptEl.style.top = ''; return; } // behind the camera: back to its place above the bar
    const x = Math.max(150, Math.min(w - 150, (promptV.x * 0.5 + 0.5) * w));
    const y = Math.max(120, Math.min(h - 240, (-promptV.y * 0.5 + 0.5) * h));
    promptEl.classList.add('anchored');
    promptEl.style.left = `${Math.round(x)}px`;
    promptEl.style.top = `${Math.round(y)}px`;
  }

  function checkNearby() {
    const s = sim?.();
    if (!s?.standing) { nearLot = null; return; }
    let best = null;
    let bestNode = null, bestNodeD = 4.6;
    for (const n of (combat.running ? [] : GAME_NODES)) { // mid-fight there is nothing to start or enter
      const d = Math.hypot(pos.x - n.enter[0], pos.z - n.enter[1]);
      if (d < bestNodeD) { bestNodeD = d; bestNode = n; }
    }
    if (bestNode) best = { type: 'game-node', node: bestNode, name: bestNode.full };
    nearLot = best;
    // the bubble has four states: ready (E), waiting (a countdown), blocked (F clears the way), and far (name and distance, no key)
    let actionLabel = '', promptKey = 'E', promptState = 'ready', anchorNode = null;
    if (nearLot) {
      const nodeCd = world.getCooldownRemaining(nearLot.node.kind);
      actionLabel = nodeCd > 0 ? `${nearLot.node.actionLbl} (Ready in ${world.fmtCooldown(nodeCd)})` : `${nearLot.node.actionLbl} · ${nearLot.node.full}`;
      if (nodeCd > 0) promptState = 'wait';
      // Glitches on you stop the drill: say so here, with the key that fixes it, instead of a button that does nothing
      const blocked = nearLot.node.kind === 'mine-silicon' && !combat.inRift ? combat.block() : null;
      if (blocked) { actionLabel = `${blocked}: clear them, then mine`; promptKey = 'F'; promptState = 'blocked'; }
      anchorNode = nearLot.node;
    } else if (deskHud && !combat.running && mode === 'walk') {
      let far = null, farD = 13;
      for (const n of GAME_NODES) { const d = Math.hypot(pos.x - n.enter[0], pos.z - n.enter[1]); if (d < farD) { farD = d; far = n; } }
      if (far) { actionLabel = `${far.full} · ${Math.round(farD)} m`; promptKey = ''; promptState = 'far'; anchorNode = far; }
    }
    // the bubble sits on the thing it is about: a little past where you stand, toward the building
    if (anchorNode) {
      const cx = anchorNode.lot[0] * PITCH, cz = anchorNode.lot[1] * PITCH;
      const dx = cx - anchorNode.enter[0], dz = cz - anchorNode.enter[1], dl = Math.hypot(dx, dz) || 1, k = Math.min(2.6, dl) / dl;
      promptAnchor = { x: anchorNode.enter[0] + dx * k, z: anchorNode.enter[1] + dz * k };
    } else promptAnchor = null;
    if (promptEl) {
      if (anchorNode && !modalOpen()) {
        if (promptEl.dataset.label !== actionLabel) {
          promptEl.dataset.label = actionLabel;
          promptEl.innerHTML = `${promptKey ? `<i class="key-hint"><kbd>${promptKey}</kbd></i>` : ''}<span>${esc(actionLabel)}</span>`;
          promptEl.classList.toggle('blocked', promptState === 'blocked');
          promptEl.classList.toggle('wait', promptState === 'wait');
          promptEl.classList.toggle('far', promptState === 'far');
        }
        promptEl.hidden = false;
      } else {
        promptEl.hidden = true;
      }
    }
    if (ctaBtn) {
      if (!ctaBtn.querySelector('.key-hint')) ctaBtn.innerHTML = 'MY PLOT<i class="key-hint"> · BUILD</i>';
    }
  }

  function interact() {
    if (!active || !nearLot || modalOpen()) return;
    if (nearLot.node.id === 'founder') { openTasks('shift'); return; }
    world.handleNodeInteract(nearLot.node);
    syncUserPill();
  }

  function update(t, dt) {
    if (!active) return;
    if (!avatar) {
      camTarget.set(pos.x, 1.45, pos.z);
      cam.position.set(pos.x, 4.2, pos.z + 7.2);
      cam.lookAt(camTarget);
      renderer.render(scene, cam);
      return;
    }

    const paused = modalOpen();
    const locked = paused || combat.dead;
    let f = locked ? 0 : ((keys.has('KeyW') || keys.has('ArrowUp') || touch.f ? 1 : 0)
      - (keys.has('KeyS') || keys.has('ArrowDown') || touch.b ? 1 : 0));
    let r = locked ? 0 : ((keys.has('KeyD') || keys.has('ArrowRight') || touch.r ? 1 : 0)
      - (keys.has('KeyA') || keys.has('ArrowLeft') || touch.l ? 1 : 0));

    if (f !== 0 || r !== 0) { navGoal = null; navPath = []; }
    if (inspectAt && Math.hypot(pos.x - inspectAt.x, pos.z - inspectAt.z) > 3 * PITCH) closeInspect(); // left it behind

    const sprint = !locked && (keys.has('ShiftLeft') || keys.has('ShiftRight'));
    const speedBuff = (inSkatePark && skatePlaza.runActive) ? skateBoost : ((world.getHudSummary().speedMult || 1) * (inSkatePark ? skateBoost : 1));
    const maxSpeed = (mode === 'car' ? (sprint ? 9.4 : 6.6) : mode === 'skate' ? (sprint ? 11.2 : 8.4) : (sprint ? 6.8 : 4.5)) * speedBuff;

    let mx = 0, mz = 0, moving = false;
    if (f !== 0 || r !== 0) {
      const fwdX = -Math.sin(yaw), fwdZ = -Math.cos(yaw);
      const rightX = Math.cos(yaw), rightZ = -Math.sin(yaw);
      mx = fwdX * f + rightX * r;
      mz = fwdZ * f + rightZ * r;
      moving = true;
    } else if (navGoal && !locked) {
      const wp = navPath[0] || navGoal;
      const dx = wp.x - pos.x, dz = wp.z - pos.z;
      const distWp = Math.hypot(dx, dz);
      if (distWp < 1.35) {
        if (navPath.length > 1) {
          navPath.shift();
        } else {
          const arrivedLbl = navGoal.label;
          navGoal = null;
          navPath = [];
          checkNearby();
          if (arrivedLbl && arrivedLbl !== 'GPS Pin') toast?.('ARRIVED', arrivedLbl, matchMedia('(max-width: 900px), (pointer: coarse)').matches ? 'Tap the gold button to interact' : 'Press E to interact');
        }
      } else {
        mx = dx / distWp;
        mz = dz / distWp;
        moving = true;
      }
    }

    const targetSpeed = moving ? maxSpeed : 0;
    const accel = mode === 'walk' ? 14 : mode === 'skate' ? (moving ? 5.8 : 2.6) : (moving ? 4.5 : 10);
    speedCur += (targetSpeed - speedCur) * Math.min(1, dt * accel);
    if (speedEl && (mode === 'car' || mode === 'skate')) {
      speedEl.querySelector('b').textContent = String(Math.round(speedCur * (mode === 'skate' ? 4.5 : 6.2)));
    }

    const startX = pos.x, startZ = pos.z;
    let skateLean = 0;
    if (moving && speedCur > 0.05) {
      const len = Math.hypot(mx, mz) || 1;
      mx /= len; mz /= len;

      let nx, nz;
      if (combat.inRift) {
        nx = pos.x + mx * speedCur * dt;
        nz = pos.z + mz * speedCur * dt;
        const rr = Math.hypot(nx, nz), lim = combat.arenaRadius;
        if (rr > lim) { nx *= lim / rr; nz *= lim / rr; }
        pos.x = nx;
        pos.z = nz;
      } else if (inSkatePark) {
        const padLim = SKATE_PLAZA.half - 0.85;
        nx = THREE.MathUtils.clamp(pos.x + mx * speedCur * dt, SKATE_PLAZA.cx - padLim, SKATE_PLAZA.cx + padLim);
        nz = THREE.MathUtils.clamp(pos.z + mz * speedCur * dt, SKATE_PLAZA.cz - padLim, SKATE_PLAZA.cz + padLim);
        pos.x = nx;
        pos.z = nz;
      } else {
        const lim = Math.max(4, city.land) * PITCH + 4;
        nx = THREE.MathUtils.clamp(pos.x + mx * speedCur * dt, -lim, lim);
        nz = THREE.MathUtils.clamp(pos.z + mz * speedCur * dt, -lim, lim);
      }

      const free = inSkatePark || combat.inRift;
      let movedX = free ? true : canMoveTo(pos.x, pos.z, nx, pos.z);
      if (!free && movedX) pos.x = nx;
      let movedZ = free ? true : canMoveTo(pos.x, pos.z, pos.x, nz);
      if (!free && movedZ) pos.z = nz;
      // Smooth corner-slide assist: when turning left/right slightly early near a building corner, glide smoothly onto the cross-street
      const slideStep = speedCur * dt * 0.9;
      if (!movedX && Math.abs(mx) > 0.25) {
        const rz = snapRoad(pos.z);
        const dzRoad = rz - pos.z;
        if (Math.abs(dzRoad) > 0.04 && Math.abs(dzRoad) < 1.85) {
          const sz = pos.z + Math.sign(dzRoad) * Math.min(Math.abs(dzRoad), slideStep);
          if (canMoveTo(pos.x, pos.z, pos.x, sz)) { pos.z = sz; movedZ = true; }
        }
      }
      if (!movedZ && Math.abs(mz) > 0.25) {
        const rx = snapRoad(pos.x);
        const dxRoad = rx - pos.x;
        if (Math.abs(dxRoad) > 0.04 && Math.abs(dxRoad) < 1.85) {
          const sx = pos.x + Math.sign(dxRoad) * Math.min(Math.abs(dxRoad), slideStep);
          if (canMoveTo(pos.x, pos.z, sx, pos.z)) { pos.x = sx; movedX = true; }
        }
      }
      if (!movedX && !movedZ) {
        pushOutIfStuck(false);
        if (navGoal) {
          navStuckT += dt;
          if (navStuckT > 0.35) {
            navStuckT = 0;
            if (navPath.length > 1) navPath.shift();
            else { navGoal = null; navPath = []; }
          }
        }
      } else {
        navStuckT = 0;
      }

      const targetRot = Math.atan2(mx, mz);
      let diff = targetRot - avatar.group.rotation.y;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      avatar.group.rotation.y += diff * Math.min(1, dt * (mode === 'walk' ? 12 : mode === 'skate' ? 9.5 : 6.2));
      skateLean = THREE.MathUtils.clamp(-diff * 0.16, -0.18, 0.18);
      if (carMesh && mode === 'car') carMesh.rotation.z = THREE.MathUtils.clamp(-diff * 0.1, -0.08, 0.08);
    } else if (carMesh && mode === 'car') {
      carMesh.rotation.z *= Math.max(0, 1 - dt * 8);
    }

    const plazaSurf = getPlazaSurface(pos.x, pos.z, inSkatePark);
    let skateFx = null;
    const wasGrounded = grounded;
    if (mode === 'skate') {
      skateFx = skatePlaza.stepSkate({ t, dt, pos, vy, grounded, speedCur, yaw, avatar, boardMesh, sprint, inPark: inSkatePark });
      vy = skateFx.vy;
      grounded = skateFx.grounded;
      skateBoost = skateFx.speedBoost || 1;
    } else {
      if (!locked && keys.has('Space') && grounded && mode === 'walk') {
        vy = 5.6;
        grounded = false;
      }
      if (!grounded) {
        vy -= 16 * dt;
        pos.y += vy * dt;
        if (pos.y <= 0) { pos.y = 0; vy = 0; grounded = true; }
      }
    }

    const dv = combat.dashVel;
    if (dv) {
      const dx = dv.x * dt, dz = dv.z * dt;
      if (combat.inRift) {
        pos.x += dx; pos.z += dz;
        const rr = Math.hypot(pos.x, pos.z), lim = combat.arenaRadius;
        if (rr > lim) { pos.x *= lim / rr; pos.z *= lim / rr; }
      } else {
        if (canMoveTo(pos.x, pos.z, pos.x + dx, pos.z)) pos.x += dx;
        if (canMoveTo(pos.x, pos.z, pos.x, pos.z + dz)) pos.z += dz;
      }
    }
    if (knockX || knockZ) { // spend the throw: fast at first, never off the arena floor or through a wall
      const k = Math.min(1, dt * 9), dx = knockX * k, dz = knockZ * k;
      knockX -= dx; knockZ -= dz;
      if (Math.abs(knockX) + Math.abs(knockZ) < 0.02) knockX = knockZ = 0;
      if (combat.inRift) {
        pos.x += dx; pos.z += dz;
        const rr = Math.hypot(pos.x, pos.z), lim = combat.arenaRadius;
        if (rr > lim) { pos.x *= lim / rr; pos.z *= lim / rr; knockX = knockZ = 0; }
      } else if (canMoveTo(pos.x, pos.z, pos.x + dx, pos.z + dz)) { pos.x += dx; pos.z += dz; } else knockX = knockZ = 0;
    }
    if (hurtBlink > 0 && avatar) { hurtBlink -= dt; avatar.group.visible = hurtBlink <= 0 || Math.floor(t * 16) % 2 === 0; }
    combat.update(dt, t, { locked: paused });
    { // the tracker's outbreak row follows the outbreak itself, from the first frame it is known
      const o = combat.outbreak, sig = o ? `${o.name}|${o.done}|${o.fighting}|${o.left}|${o.total}` : '';
      if (sig !== obSig) { obSig = sig; renderQuestTracker(); }
    }

    const inLot = !combat.inRift && Math.abs(pos.x - Math.round(pos.x / PITCH) * PITCH) < STREET_LOT_HALF
      && Math.abs(pos.z - Math.round(pos.z / PITCH) * PITCH) < STREET_LOT_HALF;
    const groundY = plazaSurf.inPlaza ? plazaSurf.y : (inLot ? 0.15 : 0);
    const travel = Math.hypot(pos.x - startX, pos.z - startZ);
    const walking = mode === 'walk' && grounded && travel > 0.001;
    const surface = inLot ? 'pavement' : 'road';
    if (walking) {
      const lastStep = Math.floor(stride / Math.PI);
      stride = (stride + travel * (sprint ? 3.3 : 4.6));
      if (Math.floor(stride / Math.PI) !== lastStep) streetAudio.step(surface);
      stride %= Math.PI * 2;
    } else stride = 0;
    if (mode === 'walk' && grounded && !wasGrounded) streetAudio.step(surface, true);
    streetAudio.drive(travel / Math.max(dt, 0.001), mode === 'car' && !locked && !document.hidden);

    if (mode === 'skate') {
      const sq = skateFx?.squashY || 1;
      const invSq = 1 / Math.sqrt(Math.max(0.5, sq));
      avatar.group.scale.set(invSq, sq, invSq);
      avatar.group.position.set(pos.x, pos.y + 0.17, pos.z);
      if (boardMesh) {
        boardMesh.visible = true;
        boardMesh.position.set(pos.x, pos.y, pos.z);
        const boardYaw = avatar.group.rotation.y + (skateFx?.trickYaw || 0);
        boardMesh.rotation.set(
          plazaSurf.onRamp ? -plazaSurf.slopeZ * Math.cos(boardYaw) - plazaSurf.slopeX * Math.sin(boardYaw) : 0,
          boardYaw,
          skateLean + (skateFx?.trickRoll || 0),
        );
      }
    } else {
      avatar.group.scale.set(1, 1, 1);
      const seatY = mode === 'walk' ? Math.max(groundY, pos.y + groundY) : groundY + 0.32;
      avatar.group.position.set(pos.x, seatY + (walking ? Math.abs(Math.sin(stride)) * 0.065 : 0), pos.z);
      if (boardMesh) boardMesh.visible = false;
    }

    if (carMesh && mode === 'car') {
      carMesh.position.set(pos.x, groundY, pos.z);
      carMesh.rotation.y = avatar.group.rotation.y;
    }

    const waving = emoteWaveT > 0;
    if (waving) { emoteWaveT = Math.max(0, emoteWaveT - dt); if (emoteWaveT === 0 && gmBubble) gmBubble.visible = false; }
    rig.update(dt, t, {
      mode, walking, stride, speed: travel / Math.max(dt, 0.001), grounded, vy,
      swing: mode === 'walk' ? combat.swing : 0, swingLen: 0.22, aiming: heldNow === held.blaster,
      lunging: combat.lunging, dashing: combat.dashing, wave: waving,
    });

    if (padsObj?.pads) {
      const pulse = 0.88 + Math.sin(t * 3.5) * 0.12;
      for (const p of padsObj.pads) {
        p.ring.scale.setScalar(pulse);
        p.beam.material.opacity = 0.14 + Math.sin(t * 3.5) * 0.08;
      }
    }

    holdWeapon();
    world.updatePads(t);
    skatePlaza.updateVisuals(t, dt);
    if (navGoal) {
      gpsBeacon.visible = true;
      gpsBeacon.position.set(navGoal.x, 8, navGoal.z);
      gpsBeacon.material.opacity = 0.22 + Math.sin(t * 5) * 0.1;
    } else if (gpsBeacon.visible) {
      gpsBeacon.visible = false;
    }
    const heat = mode === 'walk' ? combat.heat : 0; // in a fight the camera comes down and in
    const wantFov = mode === 'car' ? 62 : mode === 'skate' ? (61 + (skateFx?.fovBoost || 0)) : 60 + heat * 4;
    if (Math.abs(cam.fov - wantFov) > 0.05) {
      cam.fov += (wantFov - cam.fov) * (1 - Math.exp(-dt * 5));
      cam.updateProjectionMatrix();
    }
    const dist = mode === 'walk' ? 7.2 * (1 - heat * 0.1) : mode === 'skate' ? 8.2 : 9.2;
    const camPitch = Math.max(0.2, pitch - heat * 0.07);
    // Follow ground height gently without inheriting the model's stride or jump animation.
    const desiredHeight = (mode === 'skate' ? Math.max(groundY, pos.y) : groundY) + (mode === 'car' ? 1.77 : 1.5);
    cameraHeight += (desiredHeight - cameraHeight) * (1 - Math.exp(-dt * 4.5));
    const sh = (skateFx?.shakeAmt || 0) + combat.shake * 0.75;
    const sx = sh > 0.005 ? shakeNoise(t, 1.3) * 0.5 * sh : 0;
    const sy = sh > 0.005 ? shakeNoise(t, 7.9) * 0.5 * sh : 0;
    const kick = combat.kick;
    camTarget.set(pos.x + sx + kick.x, cameraHeight + sy, pos.z + kick.z);
    camWant.set(
      camTarget.x + Math.sin(yaw) * Math.cos(camPitch) * dist,
      camTarget.y + Math.sin(camPitch) * dist + 0.6,
      camTarget.z + Math.cos(yaw) * Math.cos(camPitch) * dist,
    );

    rayAcc += dt;
    if (rayAcc >= 0.08) {
      rayAcc = 0;
      if (inSkatePark || combat.inRift) {
        fadeBuilding(null);
        armScaleWant = 1;
      } else {
        armDir.subVectors(camWant, camTarget);
        const armLen = armDir.length() || 1;
        ray.set(camTarget, armDir.divideScalar(armLen));
        ray.far = armLen;
        // only what stands near the camera's arm: testing the whole city costs whole frames
        const around = city.solids.children.filter((g) => Math.abs(g.position.x - pos.x) < 16 && Math.abs(g.position.z - pos.z) < 16);
        const buildingOf = (object) => {
          while (object && object.parent !== city.solids) object = object.parent;
          return object?.userData.streetBuilding ? object : null;
        };
        const hit = ray.intersectObjects(around, true).find((h) => h.distance > 0.6);
        let occluder = buildingOf(hit?.object);
        const canFade = Boolean(occluder);
        if (!hit) { // a low roof clears the line to the head and still hides the feet, or the whole car
          rayOrg.set(pos.x, groundY + 0.2, pos.z);
          armDir.subVectors(camWant, rayOrg);
          const lowLen = armDir.length() || 1;
          ray.set(rayOrg, armDir.divideScalar(lowLen));
          ray.far = lowLen;
          occluder = buildingOf(ray.intersectObjects(around, true).find((h) => h.distance > 0.6)?.object);
        }
        fadeBuilding(occluder);
        armScaleWant = !canFade && hit && hit.distance < armLen ? Math.max(0.45, (hit.distance - 0.45) / armLen) : 1;
      }
    }
    // Smoothly damp camera arm zoom so passing trees or poles never causes screen shake
    const armRate = armScaleWant < armScale ? 8 : 2.5;
    armScale += (armScaleWant - armScale) * Math.min(1, dt * armRate);
    if (armScale < 0.995) camWant.lerpVectors(camTarget, camWant, armScale);

    cam.position.lerp(camWant, 1 - Math.exp(-dt * 10));
    lookAt.set(pos.x, cameraHeight - 0.2, pos.z);
    cam.lookAt(lookAt);

    nearAcc += dt;
    if (nearAcc >= 0.15) {
      nearAcc = 0;
      checkNearby();
    }
    placePrompt();
    mapAcc += dt;
    if (mapAcc >= 0.1) {
      mapAcc = 0;
      drawRadar(mapCtx, mapCanvas, false);
      if (!fullMapWrap.hidden) drawRadar(fullMapCtx, fullMapCanvas, true);
      const fighting = Boolean(combat.running);
      if (fighting !== document.body.classList.contains('in-fight')) { document.body.classList.toggle('in-fight', fighting); if (fighting) setEmotes(false); }

    }
    presence.update(t, dt, {
      x: pos.x, z: pos.z, shirt: customAvatar.shirt,
      name: playerCharacter?.name || customAvatar.name || '', crew: myCrew,
      act: combat.presenceAct || (emoteWaveT > 0 && gmAt ? 1 : 0), actAt: gmAt,
      yaw: Math.atan2(Math.sin(avatar.group.rotation.y), Math.cos(avatar.group.rotation.y)),
    });
    if (import.meta.env?.DEV) window.__shot?.(cam, t, dt); // local filming
    glow.render(dt, city.env.daylight, mode === 'walk' ? combat.heat : 0);
  }

  // Input listeners
  addEventListener('keydown', (e) => {
    if (!active) return;
    if (e.code === 'Escape') {
      if (e.defaultPrevented) return;
      if (!welcomeWrap.hidden) { closeWelcome(true); return; }
      if (!walletWrap.hidden) { walletWrap.hidden = true; return; }
      if (!mintWrap.hidden) { mintWrap.hidden = true; return; }
      if (!lockerWrap.hidden) { closeLocker(); return; }
      if (itemGuide.isOpen) { itemGuide.close(); return; }
      if (!fullMapWrap.hidden) { fullMapWrap.hidden = true; return; }
      if (!tasksWrap.hidden) { tasksWrap.hidden = true; return; }
      if (skatePlaza.summaryOpen) { skatePlaza.closeSummary(); return; }
      if (document.querySelector('.gm-modal-wrap:not([hidden])')) { world.closeAll(); syncUserPill(); return; }
      if (inspectEl && !inspectEl.hidden) { closeInspect(); return; }
      if (modalOpen()) return;
      if (inSkatePark) { exitSkatePark(); return; }
      return;
    }
    if (e.target.closest?.('input, textarea, select') || modalOpen()) return;
    keys.add(e.code);
    if (e.repeat) return; // a key held a moment too long must not fire twice (two weapon switches, a map that opens and shuts)
    if (e.code === 'KeyE') interact();
    if (e.code === 'KeyC') openLocker();
    if (e.code === 'KeyU') openCraft();
    if (e.code === 'KeyP') world.openPlotStudio();
    if (e.code === 'KeyI') { e.preventDefault(); openItemGuide(); }
    if (e.code === 'KeyB' && emoteBtn) setEmotes(!emoteBar.classList.contains('open'));
    if (e.code === 'KeyT') openTasks();
    if (e.code === 'KeyM') { if (fullMapWrap.hidden) openFullMap(); else fullMapWrap.hidden = true; }
    if (e.code === 'KeyV') setMode(mode === 'walk' ? 'car' : 'walk');
    if (mode === 'skate') {
      if (e.code === 'Space') skatePlaza.requestOllie();
      if (e.code === 'KeyJ') skatePlaza.requestAirTrick('kickflip');
      if (e.code === 'KeyK') skatePlaza.requestAirTrick('spin360');
    }
    if (e.code === 'KeyF') { combat.attack(); combat.holdAttack(true); } // hold F to keep swinging
    if (e.code === 'KeyG') combat.skill();
    if (e.code === 'KeyQ') combat.dash();
    if (e.code === 'KeyR') combat.swapWeapon();
    if (e.code === 'KeyH') world.useConsumable('patch-kit');
    if (e.code === 'Digit4') world.useConsumable('gm-espresso');
    if (e.code === 'Digit5') world.useConsumable('overclock-core');
    if (e.code === 'Digit6' && !combat.running) world.useConsumable('warp-beacon');
    if (e.code === 'Digit1') combat.pickWeapon('pickaxe');
    if (e.code === 'Digit2') combat.pickWeapon('blaster');
    if (e.code === 'Digit3') combat.pickWeapon('arc');
  });
  addEventListener('keyup', (e) => { keys.delete(e.code); if (e.code === 'KeyF') combat.holdAttack(false); });
  addEventListener('blur', () => combat.holdAttack(false)); // the key-up never arrives once the window loses focus

  const canvas = renderer.domElement;
  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  const groundHit = v3();
  let hoverAt = 0;
  canvas.addEventListener('pointerdown', (e) => {
    if (!active || modalOpen()) return;
    dragging = true;
    downPtr = [e.clientX, e.clientY];
    lastPtr = [e.clientX, e.clientY];
  });
  addEventListener('pointermove', (e) => {
    if (!active) return;
    if (dragging) {
      const dx = e.clientX - lastPtr[0], dy = e.clientY - lastPtr[1];
      lastPtr = [e.clientX, e.clientY];
      yaw -= dx * 0.006;
      pitch = THREE.MathUtils.clamp(pitch + dy * 0.005, 0.12, 1.15);
      return;
    }
    if (modalOpen() || e.target !== canvas) { canvas.style.cursor = ''; return; }
    const nowMs = performance.now();
    if (nowMs - hoverAt < 110) return;
    hoverAt = nowMs;
    const ndc = new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    clickRay.setFromCamera(ndc, cam);
    const vMap = views?.();
    const hitChar = vMap?.size && clickRay.intersectObjects([...vMap.values()].map((v) => v.hit), false)[0];
    const hitObj = hitChar || street?.pickTicker?.(clickRay) || clickRay.intersectObjects(city.launchpadHits || [], false)[0] || clickRay.intersectObjects(city.billboards || [], false)[0] || clickRay.intersectObjects(city.solids.children || [], true)[0];
    canvas.style.cursor = hitObj ? 'pointer' : '';
  });
  addEventListener('pointerup', (e) => {
    if (!active) return;
    const wasTap = dragging && Math.hypot(e.clientX - downPtr[0], e.clientY - downPtr[1]) <= 6;
    dragging = false;
    if (!wasTap || modalOpen() || e.target !== canvas) return;
    const ndc = new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
    clickRay.setFromCamera(ndc, cam);

    // 1. Clickable Characters (Founder, Base Builders, Blockies)
    const vMap = views?.();
    if (vMap?.size) {
      const charHit = clickRay.intersectObjects([...vMap.values()].map((v) => v.hit), false)[0];
      if (charHit?.object?.userData?.builder) {
        inspectCharacter(charHit.object.userData.builder);
        return;
      }
    }

    // 2. Stock Towers on Blocky Street
    const hitStock = street?.pickTicker?.(clickRay);
    if (hitStock) {
      const tw = street?.getTowers?.().find((t) => t.ticker === hitStock);
      showInspect({
        eyebrow: 'STOCK STREET · STOCK TOWER',
        title: `${hitStock} Stock Tower`,
        desc: 'Coinbase tokenized stock on Base.',
        rows: tw?.price ? [['Reference price', `$${Number(tw.price).toFixed(2)}`]] : [],
        gps: tw ? [tw.x, tw.z] : [-36, 0],
      });
      return;
    }

    // 4. Billboards & Sponsors
    const board = clickRay.intersectObjects(city.billboards || [], false)[0]?.object.userData.sponsor;
    if (board?.cinema) {
      showInspect({
        eyebrow: 'ENTERTAINMENT',
        title: 'BaseCity Cinema',
        desc: 'The big screen of the city.',
        gps: [0, 12],
      });
      return;
    }
    if (board?.id === 'usdc' || board?.id === 'morpho') {

      showInspect({
        eyebrow: 'BASE DEFI',
        title: board.name || board.id.toUpperCase(),
        desc: board.tagline || 'Base Mainnet DeFi terminal.',
        gps: board.id === 'usdc' ? [-16, 28] : [8, 28],
      });
      return;
    }
    if (board?.name) {
      const proj = PROJECTS.find((x) => x.id === board.id);
      showInspect({
        eyebrow: 'BILLBOARD · BASE PROJECT',
        title: board.name,
        desc: proj?.tagline || board.tagline || 'Featured project on BaseCity.',
        gps: board.id === 'gpu' && city.powerPlant
          ? [city.powerPlant.x + GPU_FRONTAGE.entranceX, city.powerPlant.z + GPU_FRONTAGE.roadZ] : null,
        link: board.url ? { href: board.url, label: 'Website', ext: true } : null,
      });
      return;
    }

    // 5. Any City Building, Game Node, Plot, Construction Site, or River
    const solidHit = clickRay.intersectObjects(city.solids.children || [], true)[0];
    if (solidHit) {
      inspectLotAt(solidHit.point.x, solidHit.point.z);
      return;
    }
    if (clickRay.ray.intersectPlane(groundPlane, groundHit)) {
      inspectLotAt(groundHit.x, groundHit.z);
      return;
    }
    closeInspect();
  });

  if (exitBtn) exitBtn.hidden = true;
  if (promptEl) promptEl.onclick = interact;
  if (charBtn) charBtn.onclick = () => openLocker();
  if (skateParkBtn) skateParkBtn.onclick = () => (skateRoom.open ? exitSkatePark() : enterSkatePark());
  if (guideBtn) guideBtn.onclick = openWelcome;
  if (userBtn) userBtn.onclick = openCraft;
  if (userPill) userPill.onclick = openCraft;
  if (newsBtn) newsBtn.onclick = () => world.openNews();
  if (shopBtn) shopBtn.onclick = () => world.openShop();
  if (ctaBtn) ctaBtn.onclick = () => { if (!modalOpen()) world.openPlotStudio(); };
  if (questBtn) questBtn.onclick = () => openTasks(questBtn.dataset.claims ? 'shift' : 'season');
  if (rankBtn) rankBtn.onclick = () => onOpenRanks?.();
  if (mapBtn) mapBtn.onclick = openFullMap;
  mapWrap?.querySelector('#pm-expand')?.addEventListener('click', (e) => {
    e.stopPropagation();
    openFullMap();
  });
  welcomeWrap.querySelector('#gm-wel-close').onclick = () => closeWelcome();
  welcomeWrap.addEventListener('click', (e) => { if (e.target === welcomeWrap) closeWelcome(); });
  fullMapWrap.querySelector('#gm-map-close').onclick = () => { fullMapWrap.hidden = true; };
  fullMapWrap.addEventListener('click', (e) => { if (e.target === fullMapWrap) fullMapWrap.hidden = true; });
  lockerWrap.querySelector('#gm-lock-back').onclick = () => { const cb = lockerBack; lockerBack = null; lockerWrap.hidden = true; cb?.(); };
  lockerWrap.querySelector('#gm-lock-close').onclick = closeLocker;

  lockerWrap.addEventListener('click', (e) => { if (e.target === lockerWrap) closeLocker(); });
  tasksWrap.querySelector('#gm-tasks-close').onclick = () => { tasksWrap.hidden = true; };
  tasksWrap.addEventListener('click', (e) => { if (e.target === tasksWrap) tasksWrap.hidden = true; });

  if (emoteBar) {
    emoteBar.addEventListener('click', (e) => {
      const em = e.target.closest('[data-emote]')?.dataset.emote;
      if (em) { triggerEmote(em); setEmotes(false); }
    });
  }
  if (hud) {
    hud.addEventListener('click', (e) => {
      if (e.target.closest('[data-vmode-toggle]') && active) setMode(mode === 'walk' ? 'car' : 'walk');
    });
  }
  // the move stick (touch screens): drag from the middle, eight directions
  const stick = padEl?.querySelector('.play-stick');
  if (stick) {
    const knob = stick.querySelector('i');
    let pid = null;
    const aim = (e) => {
      const box = stick.getBoundingClientRect(), R = box.width / 2;
      let dx = e.clientX - (box.left + R), dy = e.clientY - (box.top + R);
      const d = Math.hypot(dx, dy);
      if (d > R) { dx *= R / d; dy *= R / d; }
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
      const dead = R * 0.3;
      touch.f = dy < -dead; touch.b = dy > dead; touch.l = dx < -dead; touch.r = dx > dead;
    };
    const rest = (e) => {
      if (e.pointerId !== pid) return;
      pid = null;
      knob.style.transform = '';
      touch.f = touch.b = touch.l = touch.r = false;
    };
    stick.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      pid = e.pointerId;
      try { stick.setPointerCapture(pid); } catch { /* a pointer that is already gone */ }
      aim(e);
    });
    stick.addEventListener('pointermove', (e) => { if (e.pointerId === pid) aim(e); });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) stick.addEventListener(type, rest);
  }

  // Menu (phones): the bottom bar, the minimap and the builder buttons stay folded away until asked for
  const menuBtn = document.getElementById('play-menu-btn');
  if (menuBtn && hud) {
    const setMenu = (on) => {
      hud.classList.toggle('menu-open', on);
      menuBtn.setAttribute('aria-expanded', String(on));
      menuBtn.textContent = on ? 'Close' : 'Menu';
    };
    menuBtn.onclick = () => setMenu(!hud.classList.contains('menu-open'));
    // picking anything from the menu folds it again
    hud.addEventListener('click', (e) => {
      if (!hud.classList.contains('menu-open') || e.target.closest('#play-menu-btn, [data-vmode-toggle]')) return;
      if (e.target.closest('button, a')) setMenu(false);
    });
  }

  return {
    enter, exit, update, resize, setMode, travelTo, openTasks,
    get active() { return active; },
    get mode() { return mode; },
    get fightZones() { return combat.fightZones; }, // where traffic keeps out
  };
}
