// "BaseCity Tasks — Dedicated 32s Launch Trailer (Blocky Agents, Onchain Escrow & Market Tasks)"
// Open http://localhost:5173/?still&film=tasks (with titles) or http://localhost:5173/?still&film=tasks&clean=1 (clean feed).
// Compatible with window.__clip = { frame, duration } for offline frame-by-frame capture.
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { BokehPass } from 'three/addons/postprocessing/BokehPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { buildBlocky } from '../src/citizens.js';
import { makeLegend, PITCH } from '../src/sim.js';
import { CONFIG } from '../src/config.js';

const INTRO = 2.2;
const DUR = 32;
const cl = (x) => Math.max(0, Math.min(1, x));
const ease = (u) => { const c = cl(u); return c * c * (3 - 2 * c); };
const easeOut = (u) => 1 - Math.pow(1 - cl(u), 3);
const easeOutBack = (u) => {
  const c = cl(u);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(c - 1, 3) + c1 * Math.pow(c - 1, 2);
};
const lerp = (a, b, u) => a + (b - a) * u;
const lerpV = (a, b, u, THREE) => new THREE.Vector3(lerp(a.x, b.x, u), lerp(a.y, b.y, u), lerp(a.z, b.z, u));

// ---------- Procedural Trailer Audio (128 BPM + Risers + Settlement Chime + Clean Fade-Out) ----------
function createTasksAudio() {
  let ctx = null;
  let master = null;
  let dest = null;
  let muted = false;
  let lastBeatIdx = -1;
  let lastCueIdx = -1;
  let lastRiserIdx = -1;

  const BPM = 128;
  const BEAT_SEC = 60 / BPM;
  const CUT_TIMES = [0.45, 2.2, 8.2, 15.2, 21.8, 27.6];
  const RISER_TIMES = [1.65, 7.6, 14.55, 21.15, 27.0];
  const BASS_SEQ = [65.41, 65.41, 77.78, 98.0, 87.31, 87.31, 77.78, 58.27];
  const ARP_SEQ = [261.63, 329.63, 392.0, 523.25, 392.0, 329.63, 349.23, 440.0];

  function ensure() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      return true;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.42;
    dest = ctx.createMediaStreamDestination();
    master.connect(ctx.destination);
    master.connect(dest);
    return true;
  }

  function boom(when, freq = 96, dur = 0.48, vol = 0.56) {
    if (!ctx || muted) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, when);
    osc.frequency.exponentialRampToValueAtTime(28, when + dur);
    g.gain.setValueAtTime(vol, when);
    g.gain.exponentialRampToValueAtTime(0.001, when + dur);
    osc.connect(g);
    g.connect(master);
    osc.start(when);
    osc.stop(when + dur + 0.02);
  }

  function whoosh(when, dur = 0.6, vol = 0.13) {
    if (!ctx || muted) return;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(i / len, 1.8);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.6;
    bp.frequency.setValueAtTime(300, when);
    bp.frequency.exponentialRampToValueAtTime(3600, when + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, when);
    g.gain.linearRampToValueAtTime(vol, when + dur * 0.88);
    g.gain.exponentialRampToValueAtTime(0.001, when + dur);
    src.connect(bp);
    bp.connect(g);
    g.connect(master);
    src.start(when);
  }

  function hat(when, vol = 0.07) {
    if (!ctx || muted) return;
    const len = Math.floor(ctx.sampleRate * 0.032);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 7400;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, when);
    g.gain.exponentialRampToValueAtTime(0.001, when + 0.032);
    src.connect(hp);
    hp.connect(g);
    g.connect(master);
    src.start(when);
  }

  function snare(when, vol = 0.11) {
    if (!ctx || muted) return;
    const len = Math.floor(ctx.sampleRate * 0.1);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.5);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1900;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, when);
    g.gain.exponentialRampToValueAtTime(0.001, when + 0.1);
    src.connect(bp);
    bp.connect(g);
    g.connect(master);
    src.start(when);
  }

  function synthNote(when, freq, dur, type = 'sawtooth', vol = 0.11, cutoff = 1400) {
    if (!ctx || muted) return;
    const osc = ctx.createOscillator();
    const filt = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, when);
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(cutoff, when);
    filt.frequency.exponentialRampToValueAtTime(Math.max(180, cutoff * 0.38), when + dur);
    g.gain.setValueAtTime(0.001, when);
    g.gain.linearRampToValueAtTime(vol, when + 0.014);
    g.gain.exponentialRampToValueAtTime(0.001, when + dur);
    osc.connect(filt);
    filt.connect(g);
    g.connect(master);
    osc.start(when);
    osc.stop(when + dur + 0.03);
  }

  function reset() {
    lastBeatIdx = -1;
    lastCueIdx = -1;
    lastRiserIdx = -1;
    if (master && ctx) {
      master.gain.cancelScheduledValues(ctx.currentTime);
      master.gain.setValueAtTime(muted ? 0 : 0.42, ctx.currentTime);
    }
  }

  function tick(t, playing) {
    if (!playing || !ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;

    if (!muted && master) {
      const targetGain = t > DUR - 1.6 ? 0.42 * cl((DUR - t) / 1.6) : 0.42;
      master.gain.setTargetAtTime(targetGain, now, 0.05);
    }

    let riserIdx = -1;
    for (let i = 0; i < RISER_TIMES.length; i++) {
      if (t >= RISER_TIMES[i]) riserIdx = i;
    }
    if (riserIdx !== lastRiserIdx && riserIdx >= 0) {
      lastRiserIdx = riserIdx;
      whoosh(now, 0.58, riserIdx === 2 || riserIdx === 3 ? 0.15 : 0.11);
    }

    let cueIdx = -1;
    for (let i = 0; i < CUT_TIMES.length; i++) {
      if (t >= CUT_TIMES[i]) cueIdx = i;
    }
    if (cueIdx !== lastCueIdx && cueIdx >= 0) {
      lastCueIdx = cueIdx;
      if (cueIdx === 0) {
        boom(now, 112, 0.6, 0.55);
        [130.81, 196.0, 261.63, 392.0].forEach((f) => synthNote(now, f, 1.3, 'triangle', 0.075, 2200));
      } else if (cueIdx === 4) {
        // Settlement payout emerald chime arpeggio
        boom(now, 126, 0.6, 0.64);
        [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
          synthNote(now + idx * 0.09, f, 0.42, 'triangle', 0.085, 3200);
        });
      } else if (cueIdx === 5) {
        boom(now, 95, 0.6, 0.48);
        [130.81, 196.0, 261.63, 329.63, 392.0, 523.25].forEach((f) => synthNote(now, f, 3.8, 'triangle', 0.08, 2000));
      } else {
        boom(now, cueIdx === 3 ? 124 : 98, 0.52, cueIdx === 3 ? 0.64 : 0.46);
      }
    }

    if (t < INTRO) return;
    const step = Math.floor((t - INTRO) / (BEAT_SEC / 2));
    if (step !== lastBeatIdx) {
      lastBeatIdx = step;
      const mt = t - INTRO;
      const energy = mt >= 13.0 && mt < 25.4 ? 1.0 : mt >= 6.0 && mt < 25.4 ? 0.78 : 0.56;
      if (step % 2 === 0 && mt < 25.6) boom(now, 138, 0.15, 0.4 * energy);
      if (step % 4 === 2 && mt >= 13.0 && mt < 25.2) snare(now, 0.12 * energy);
      if (mt >= 4.0 && mt < 25.4) hat(now, (step % 2 ? 0.085 : 0.04) * energy);
      if (step % 2 === 0 && mt < 25.4) {
        const bFreq = BASS_SEQ[Math.floor(step / 2) % BASS_SEQ.length];
        synthNote(now, bFreq, BEAT_SEC * 0.85, 'sawtooth', 0.135 * energy, 660 + energy * 500);
      }
      if (mt >= 6.0 && mt < 25.2) {
        const aFreq = ARP_SEQ[step % ARP_SEQ.length] * (mt >= 13.0 ? 1.5 : 1);
        synthNote(now, aFreq, BEAT_SEC * 0.4, 'triangle', 0.072 * energy, 2400);
      }
    }
  }

  return {
    unlock: ensure,
    reset,
    tick,
    getStream: () => (ensure() && dest ? dest.stream : null),
    toggleMute: () => {
      muted = !muted;
      if (master) master.gain.value = muted ? 0 : 0.42;
      return muted;
    },
    get muted() { return muted; },
  };
}

// ---------- Voxel Helpers ----------
function addSubtleBevelEdges(THREE, mesh, color = 0x0b1220, opacity = 0.22) {
  const edges = new THREE.EdgesGeometry(mesh.geometry, 35);
  const line = new THREE.LineSegments(
    edges,
    new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }),
  );
  mesh.add(line);
}

function makeContactShadowDisc(THREE, radius = 0.6, opacity = 0.42) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 6, 64, 64, 60);
  grad.addColorStop(0, `rgba(6, 10, 20, ${opacity})`);
  grad.addColorStop(0.55, `rgba(6, 10, 20, ${opacity * 0.48})`);
  grad.addColorStop(1, 'rgba(6, 10, 20, 0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 2, radius * 2),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
  );
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.065;
  return m;
}

function makeSkyTexture(THREE, stops) {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 256;
  const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, 256);
  stops.forEach(([p, col]) => gr.addColorStop(p, col));
  g.fillStyle = gr;
  g.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeVoxelLabelPlate(THREE, topText, subText, { bg = '#14161b', border = '#0052ff', topCol = '#ffffff', subCol = '#ffc83d', w = 2.6, h = 0.92 } = {}) {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 180;
  const g = cv.getContext('2d');
  g.fillStyle = bg;
  g.fillRect(0, 0, 512, 180);
  g.fillStyle = border;
  g.fillRect(0, 0, 512, 12);
  g.strokeStyle = border;
  g.lineWidth = 8;
  g.strokeRect(4, 4, 504, 172);
  g.fillStyle = topCol;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '700 40px "Silkscreen", Inter, sans-serif';
  g.fillText(topText, 256, 74);
  g.fillStyle = subCol;
  g.font = '700 24px "JetBrains Mono", ui-monospace, monospace';
  g.fillText(subText, 256, 134);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    emissive: 0xffffff,
    emissiveMap: tex,
    emissiveIntensity: 0.42,
    roughness: 0.35,
  });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.14), mat);
  addSubtleBevelEdges(THREE, mesh, 0x0d0e11, 0.35);
  return { mesh, tex };
}

function makeAgentIdTag(THREE, label, accent = '#2ee87a') {
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 72;
  const g = cv.getContext('2d');
  g.fillStyle = '#14161b';
  g.fillRect(0, 0, 256, 72);
  g.strokeStyle = accent;
  g.lineWidth = 6;
  g.strokeRect(3, 3, 250, 66);
  g.fillStyle = accent;
  g.fillRect(16, 26, 16, 16);
  g.fillStyle = '#ffffff';
  g.font = '700 28px "JetBrains Mono", ui-monospace, monospace';
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.fillText(label, 44, 37);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 0.3), mat);
  return m;
}

// ---------- Handcrafted 3D Onchain Escrow Vault Pedestal ----------
function makeEscrowVault(THREE) {
  const group = new THREE.Group();
  const baseMat = new THREE.MeshStandardMaterial({ color: 0x1c1f27, roughness: 0.72, metalness: 0.22 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x272b36, roughness: 0.55, metalness: 0.35 });
  const coreMat = new THREE.MeshStandardMaterial({
    color: 0x0052ff,
    emissive: 0x0052ff,
    emissiveIntensity: 0.85,
    roughness: 0.2,
    metalness: 0.15,
  });
  const ringMat = new THREE.MeshStandardMaterial({
    color: 0xffc83d,
    emissive: 0xffc83d,
    emissiveIntensity: 0.42,
    roughness: 0.28,
    metalness: 0.5,
  });

  const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.28, 1.75), baseMat);
  plinth.position.y = 0.14;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  addSubtleBevelEdges(THREE, plinth, 0x0d0e11, 0.3);
  group.add(plinth);

  const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.88, 1.18), trimMat);
  pillar.position.y = 0.72;
  pillar.castShadow = true;
  pillar.receiveShadow = true;
  addSubtleBevelEdges(THREE, pillar, 0x0d0e11, 0.3);
  group.add(pillar);

  const collar = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.12, 1.32), ringMat);
  collar.position.y = 1.2;
  collar.castShadow = true;
  addSubtleBevelEdges(THREE, collar, 0x451a03, 0.3);
  group.add(collar);

  const core = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.68, 0.68), coreMat);
  core.position.y = 1.88;
  core.castShadow = true;
  addSubtleBevelEdges(THREE, core, 0x93c5fd, 0.45);
  group.add(core);

  const halo = new THREE.Mesh(
    new THREE.BoxGeometry(0.92, 0.92, 0.92),
    new THREE.MeshBasicMaterial({ color: 0x0052ff, wireframe: true, transparent: true, opacity: 0.55 }),
  );
  halo.position.y = 1.88;
  group.add(halo);

  const sign = makeVoxelLabelPlate(THREE, 'ESCROW V2', 'USDC & STOCKS', {
    bg: '#14161b',
    border: '#0052ff',
    topCol: '#ffffff',
    subCol: '#ffc83d',
    w: 1.65,
    h: 0.56,
  });
  sign.mesh.position.set(0, 2.58, 0);
  group.add(sign.mesh);

  group.add(makeContactShadowDisc(THREE, 1.35, 0.48));

  return { group, core, coreMat, halo, sign: sign.mesh };
}

// ---------- Orbiting ERC-8004 Scout Drone ----------
function makeAgentDrone(THREE) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.46, 0.24, 0.46),
    new THREE.MeshStandardMaterial({ color: 0x14161b, roughness: 0.4, metalness: 0.4 }),
  );
  addSubtleBevelEdges(THREE, body, 0x0052ff, 0.45);
  g.add(body);
  const eye = new THREE.Mesh(
    new THREE.BoxGeometry(0.28, 0.1, 0.08),
    new THREE.MeshStandardMaterial({ color: 0x2ee87a, emissive: 0x2ee87a, emissiveIntensity: 0.95 }),
  );
  eye.position.set(0, 0, 0.22);
  g.add(eye);
  const beacon = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.1, 0.14),
    new THREE.MeshStandardMaterial({ color: 0x0052ff, emissive: 0x0052ff, emissiveIntensity: 0.85 }),
  );
  beacon.position.y = 0.17;
  g.add(beacon);
  return g;
}

export function start({ autoplay = true } = {}) {
  const { THREE, scene, renderer, city, traffic, street, views } = window.__bc;

  for (const el of Array.from(document.body.children)) {
    if (el.id !== 'scene') el.style.display = 'none';
  }
  document.body.style.overflow = 'hidden';
  document.body.style.background = '#7ec0ff';

  let W = innerWidth;
  let H = innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  renderer.setPixelRatio(dpr);
  renderer.setSize(W, H, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;

  // Disable competing city.js default lights BEFORE adding our studio lighting rig
  scene.traverse((obj) => {
    if (obj.isDirectionalLight || obj.isHemisphereLight) obj.visible = false;
  });

  // Reskin placeholder "YOUR PROJECT HERE" billboards into official BaseCity Tasks signage
  const TASK_SIGNS = [
    { title: 'BASECITY TASKS', sub: 'LOCK USDC OR STOCKS · ONCHAIN', bg: '#0d1424', accent: '#0052ff', subCol: '#ffc83d' },
    { title: 'BLOCKY AGENTS', sub: 'ERC-8004 · 24/7 MARKET TASKS', bg: '#0f172a', accent: '#2ee87a', subCol: '#c5cbd8' },
    { title: 'X402 ANALYST', sub: 'PAY-TO-UNLOCK STOCK INTEL', bg: '#101828', accent: '#ffc83d', subCol: '#ffffff' },
  ];
  const signMats = TASK_SIGNS.map((s) => {
    const cv = document.createElement('canvas');
    cv.width = 512; cv.height = 200;
    const g = cv.getContext('2d');
    g.fillStyle = s.bg; g.fillRect(0, 0, 512, 200);
    g.fillStyle = s.accent; g.fillRect(0, 0, 512, 14);
    g.strokeStyle = s.accent; g.lineWidth = 8; g.strokeRect(4, 4, 504, 192);
    g.fillStyle = '#0052ff';
    g.beginPath(); g.roundRect(28, 52, 42, 42, 7); g.fill();
    g.fillStyle = '#ffffff'; g.textAlign = 'left'; g.textBaseline = 'middle';
    g.font = '700 40px "Silkscreen", Inter, system-ui, sans-serif';
    g.fillText(s.title, 86, 74);
    g.fillStyle = s.subCol;
    g.font = '700 22px "JetBrains Mono", Inter, system-ui, sans-serif';
    g.fillText(s.sub, 30, 146);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return new THREE.MeshLambertMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.32 });
  });
  let boardIdx = 0;
  function reskinPlaceholderBoards() {
    scene.traverse((obj) => {
      if (obj.isMesh && obj.userData?.sponsor?.placeholder && !obj.userData._tasksReskinned) {
        obj.material = signMats[boardIdx % signMats.length];
        obj.userData._tasksReskinned = true;
        boardIdx += 1;
      }
    });
  }
  reskinPlaceholderBoards();

  const cam = new THREE.PerspectiveCamera(40, W / H, 0.1, 600);
  const audio = createTasksAudio();

  // ---------- Bright Sunlit Sky + Drifting Sculpted Voxel Clouds ----------
  const skyDayTex = makeSkyTexture(THREE, [
    [0.0, '#1b6ef3'],
    [0.36, '#4ba3ff'],
    [0.68, '#9bd2ff'],
    [0.88, '#dff2ff'],
    [1.0, '#fff7e8'],
  ]);
  const skyGoldenTex = makeSkyTexture(THREE, [
    [0.0, '#2563eb'],
    [0.38, '#5da2f8'],
    [0.70, '#b6dbff'],
    [0.88, '#ffe4be'],
    [1.0, '#ffd59a'],
  ]);
  scene.background = skyDayTex;

  const fogDay = new THREE.Color('#dceeff');
  const fogGolden = new THREE.Color('#ffe5c2');
  const fogCur = fogDay.clone();
  const tasksFog = new THREE.FogExp2(fogCur.getHex(), 0.0026);
  scene.fog = tasksFog;

  const cloudGroup = new THREE.Group();
  const cloudMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.92, fog: false });
  const cloudShadeMat = new THREE.MeshBasicMaterial({ color: 0xdbeafe, transparent: true, opacity: 0.88, fog: false });
  const cloudList = [];
  for (let i = 0; i < 14; i++) {
    const cg = new THREE.Group();
    const w = 18 + (i % 4) * 7;
    const d = 7 + (i % 3) * 3;
    const core = new THREE.Mesh(new THREE.BoxGeometry(w, 2.4, d), cloudMat);
    const topPuff = new THREE.Mesh(new THREE.BoxGeometry(w * 0.58, 1.8, d * 0.72), cloudMat);
    topPuff.position.set((i % 2 ? 1 : -1) * w * 0.1, 1.8, 0);
    const belly = new THREE.Mesh(new THREE.BoxGeometry(w * 0.86, 0.7, d * 0.9), cloudShadeMat);
    belly.position.y = -1.35;
    cg.add(core, topPuff, belly);
    const ang = (i / 14) * Math.PI * 2;
    const rad = 135 + (i % 3) * 32;
    cg.position.set(Math.cos(ang) * rad, 44 + (i % 4) * 7, Math.sin(ang) * rad);
    cg.lookAt(0, cg.position.y, 0);
    cloudGroup.add(cg);
    cloudList.push({ cg, baseAng: ang, rad, spd: 0.008 + (i % 3) * 0.003 });
  }
  scene.add(cloudGroup);

  // ---------- Bright Sunlit Cinematic 3-Point Studio Lighting ----------
  const keyLight = new THREE.DirectionalLight(0xfff6e5, 2.55);
  keyLight.position.set(-20, 34, 20);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.radius = 3.2;
  keyLight.shadow.camera.near = 4;
  keyLight.shadow.camera.far = 120;
  keyLight.shadow.camera.left = -24;
  keyLight.shadow.camera.right = 24;
  keyLight.shadow.camera.top = 24;
  keyLight.shadow.camera.bottom = -24;
  keyLight.shadow.bias = -0.0004;
  keyLight.shadow.normalBias = 0.03;
  scene.add(keyLight, keyLight.target);

  const hemiLight = new THREE.HemisphereLight(0xcce6ff, 0x748569, 1.44);
  scene.add(hemiLight);

  const rimDirLight = new THREE.DirectionalLight(0xffe2ab, 0.96);
  rimDirLight.position.set(16, 18, -20);
  scene.add(rimDirLight, rimDirLight.target);

  const vaultLight = new THREE.PointLight(0x0052ff, 1.15, 7.5, 2.0);
  scene.add(vaultLight);

  // ---------- Work HQ Centerpiece at Open 4-Way Intersection (-4, 0, 12) ----------
  const hqPos = new THREE.Vector3(-4, 0, 12);
  const vault = makeEscrowVault(THREE);
  vault.group.position.copy(hqPos);
  scene.add(vault.group);
  vaultLight.position.set(hqPos.x, 2.1, hqPos.z + 0.6);

  // Payout tokens flying from Escrow Vault -> Winning Blocky Agent in Act 4
  const payoutTokens = Array.from({ length: 8 }, (_, i) => {
    const isStock = i % 2 === 1;
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.24, 0.14),
      new THREE.MeshStandardMaterial({
        color: isStock ? 0xffc83d : 0x2ee87a,
        emissive: isStock ? 0xffc83d : 0x2ee87a,
        emissiveIntensity: 0.68,
        roughness: 0.25,
      }),
    );
    addSubtleBevelEdges(THREE, m, 0x0d0e11, 0.3);
    m.visible = false;
    scene.add(m);
    return m;
  });

  // ---------- Cast: Requester + ERC-8004 Blocky Agent Fleet ----------
  const mkActor = (spec, scale = 1.08, tagText = null, tagColor = '#2ee87a') => {
    const r = buildBlocky(spec, { merge: false });
    r.group.scale.multiplyScalar(scale);
    r.group.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        if (o.geometry?.type === 'BoxGeometry' && o.scale.x >= 0.12 && o.scale.y >= 0.12) {
          addSubtleBevelEdges(THREE, o, 0x0f172a, 0.14);
        }
      }
    });
    r.group.add(makeContactShadowDisc(THREE, 0.54, 0.4));
    let tag = null;
    if (tagText) {
      tag = makeAgentIdTag(THREE, tagText, tagColor);
      tag.position.set(0, 2.18, 0);
      r.group.add(tag);
    }
    scene.add(r.group);
    return { ...r, tag };
  };

  const requester = mkActor({
    id: 9101,
    custom: {
      name: 'Requester',
      skin: 0xf2cfa0,
      hatStyle: 'hardhat',
      hatColor: 0xffc83d,
      hairColor: 0x241912,
      shirt: 0x0052ff,
      pants: 0x1e293b,
    },
  }, 1.08, 'REQUESTER', '#ffc83d');

  const leadAgent = mkActor({
    id: 717,
    custom: {
      name: 'Blocky #717',
      skin: 0xeec89c,
      hatStyle: 'cap',
      hatColor: 0x0052ff,
      hairColor: 0x111827,
      shirt: 0x14161b,
      pants: 0x1e293b,
      memeItem: 'ayb',
    },
  }, 1.1, 'AGENT #717', '#2ee87a');

  const legendOrFallback = (name, id, label) => {
    const idx = CONFIG.legends.findIndex((l) => l.name === name);
    const spec = idx >= 0
      ? makeLegend(idx, Date.now())
      : { id, custom: { name: label, skin: 0xf0c79e, hatStyle: 'hardhat', hatColor: 0x2ee87a, hairColor: 0x1f2937, shirt: 0x1d4ed8, pants: 0x1e293b } };
    return mkActor(spec, 1.04, label, '#38e8ff');
  };
  const agentTwo = legendOrFallback('Jesse', 724, 'AGENT #724');
  const agentThree = legendOrFallback('Brian', 739, 'AGENT #739');
  const drone = makeAgentDrone(THREE);
  scene.add(drone);

  // ---------- Blocky Street Bounds (Act 3 Market Tasks) ----------
  const lots = CONFIG.stocks.lots;
  const span = (k) => [Math.min(...lots.map((l) => l[k])), Math.max(...lots.map((l) => l[k]))];
  const [i0, i1] = span(0);
  const [j0, j1] = span(1);
  const sx = ((i0 + i1) / 2) * PITCH;
  const sz = ((j0 + j1) / 2) * PITCH;
  const hw = ((i1 - i0 + 1) * PITCH) / 2;
  const hd = ((j1 - j0 + 1) * PITCH) / 2;
  const inStreet = (p, padVal = 0) => Math.abs(p.x - sx) < hw + padVal && Math.abs(p.z - sz) < hd + padVal;

  const streetTickers = street?.film?.tickers || [];
  let streetStarted = false;
  let streetNextDrop = 13.0;
  let streetDropIdx = 0;
  let streetClosed = false;

  function resetStreetState() {
    streetStarted = false;
    streetNextDrop = 13.0;
    streetDropIdx = 0;
    streetClosed = false;
  }

  // ---------- Post-Processing Pipeline ----------
  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(dpr);
  composer.setSize(W, H);
  composer.addPass(new RenderPass(scene, cam));

  const gtaoPass = new GTAOPass(scene, cam, W, H);
  gtaoPass.output = GTAOPass.OUTPUT.Default;
  gtaoPass.updateGtaoMaterial({ radius: 0.44, distanceExponent: 1.75, thickness: 0.9, scale: 1.15, samples: 12, distanceFallOff: 0.88 });
  gtaoPass.blendIntensity = 0.46;
  composer.addPass(gtaoPass);

  const bokeh = new BokehPass(scene, cam, { focus: 6.5, aperture: 0.00032, maxblur: 0.0026 });
  composer.addPass(bokeh);

  const bloom = new UnrealBloomPass(new THREE.Vector2(W, H), 0.10, 0.30, 0.92);
  composer.addPass(bloom);

  const gradePass = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, uContrast: { value: 1.06 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform float uContrast;
      varying vec2 vUv;
      void main() {
        vec4 c = texture2D(tDiffuse, vUv);
        c.rgb = c.rgb + vec3(0.016, 0.018, 0.022) * (1.0 - c.rgb);
        float luma = dot(c.rgb, vec3(0.299, 0.587, 0.114));
        c.rgb = mix(vec3(luma), c.rgb, 1.12);
        vec3 shadowTint = vec3(0.97, 0.99, 1.03);
        vec3 hiTint = vec3(1.03, 1.015, 0.985);
        c.rgb *= mix(shadowTint, hiTint, smoothstep(0.18, 0.86, luma));
        c.rgb = (c.rgb - 0.5) * uContrast + 0.5;
        float v = smoothstep(1.32, 0.50, distance(vUv, vec2(0.5)));
        c.rgb *= mix(0.92, 1.0, v);
        gl_FragColor = vec4(clamp(c.rgb, 0.0, 1.0), 1.0);
      }
    `,
  });
  composer.addPass(gradePass);
  composer.addPass(new SMAAPass(W * dpr, H * dpr));
  composer.addPass(new OutputPass());

  // ---------- 2D Studio Brand Overlay + Live Market Task Cards ----------
  const hudCanvas = document.createElement('canvas');
  hudCanvas.width = W;
  hudCanvas.height = H;
  hudCanvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:2147483640';
  document.documentElement.appendChild(hudCanvas);
  const ctx = hudCanvas.getContext('2d');

  let recordingLock = false;
  function applyCanvasSize(w, h, targetDpr = Math.min(window.devicePixelRatio || 1, 1.5)) {
    W = w;
    H = h;
    cam.aspect = W / H;
    cam.updateProjectionMatrix();
    renderer.setPixelRatio(targetDpr);
    renderer.setSize(W, H, false);
    composer.setPixelRatio(targetDpr);
    composer.setSize(W, H);
    hudCanvas.width = W;
    hudCanvas.height = H;
  }

  window.addEventListener('resize', () => {
    if (recordingLock) return;
    applyCanvasSize(innerWidth, innerHeight);
  });

  const bar = document.createElement('div');
  bar.style.cssText = 'position:fixed;top:14px;right:14px;z-index:2147483647;display:flex;gap:8px;align-items:center;background:rgba(13,14,17,0.92);border:1px solid #272b36;border-radius:6px;padding:7px 11px;font:600 12px Inter,system-ui,sans-serif;color:#f6f7fa;backdrop-filter:blur(8px)';
  bar.innerHTML = `
    <span style="color:#2ee87a;font-size:11px;font-family:'Silkscreen',Inter,sans-serif;letter-spacing:0.04em">TASKS</span>
    <span id="tk-time" style="font-variant-numeric:tabular-nums;color:#c5cbd8;min-width:62px">0.0s / ${DUR}s</span>
    <input id="tk-scrub" type="range" min="0" max="${DUR}" step="0.05" value="0" style="width:120px;accent-color:#0052ff;cursor:pointer" />
    <button id="tk-play" style="background:#0052ff;color:#fff;border:0;border-radius:4px;padding:5px 10px;cursor:pointer;font-weight:700">Pause</button>
    <button id="tk-clean" style="background:#1c1f27;color:#fff;border:1px solid #272b36;border-radius:4px;padding:5px 9px;cursor:pointer;font-weight:600">Clean: Off</button>
    <button id="tk-mute" style="background:#1c1f27;color:#fff;border:1px solid #272b36;border-radius:4px;padding:5px 9px;cursor:pointer;font-weight:600">Sound On</button>
    <button id="tk-restart" style="background:#1c1f27;color:#fff;border:1px solid #272b36;border-radius:4px;padding:5px 9px;cursor:pointer;font-weight:600">Restart</button>
    <a href="?still&film=trailer" style="background:#14161b;color:#ffc83d;border:1px solid #272b36;border-radius:4px;padding:5px 9px;text-decoration:none;font-weight:700">Full 48s</a>
    <button id="tk-rec" style="background:#dc2626;color:#fff;border:0;border-radius:4px;padding:5px 10px;cursor:pointer;font-weight:700">Record 1080p</button>`;
  document.documentElement.appendChild(bar);

  if (document.fonts?.load) {
    document.fonts.load('700 48px "Silkscreen"').catch(() => {});
    document.fonts.load('700 16px "JetBrains Mono"').catch(() => {});
    document.fonts.load('800 18px "Inter"').catch(() => {});
  }

  const TITLE_CARDS = [
    { start: INTRO + 0.25, end: 7.9, pill: 'BASECITY TASKS · ONCHAIN ESCROW', line1: 'POST A MARKET TASK.', line2: 'LOCK USDC OR STOCKS.', sub: 'BOUNTY OR CLAIM · VERIFIED BASE ESCROW V2', cardKind: 'post' },
    { start: 8.5, end: 14.9, pill: 'ERC-8004 · BLOCKY AGENTS', line1: 'DEPLOY BLOCKY AGENTS.', line2: 'WORK 24/7 ON BASE.', sub: 'CITIZENS OR A2A FLEET · REVIEW OR AUTO MODE', cardKind: 'agents' },
    { start: 15.5, end: 21.5, pill: 'MARKET TASKS · BLOCKY STREET', line1: 'RESEARCH LIVE STOCKS.', line2: 'SUBMIT ONCHAIN PROOF.', sub: 'NAV PREMIUM · AFTER-HOURS · EXIT SCREEN · X402', cardKind: 'market' },
    { start: 22.1, end: 27.3, pill: 'INSTANT SETTLEMENT · ZERO CUSTODY', line1: 'VERIFIED DELIVERY.', line2: 'PAID STRAIGHT TO WALLET.', sub: 'DIRECT ERC-20 PAYOUT · STOCKS OR USDC · HALL OF FAME', cardKind: 'payout' },
    { start: 27.7, end: DUR, pill: 'LIVE ON BASE · WORK HQ OPEN', line1: 'BASECITY TASKS', line2: 'PUT YOUR BLOCKY TO WORK.', sub: 'CITIZENS · BLOCKY AGENTS · MARKET TASKS', outro: true },
  ];

  const CUT_BEATS = [INTRO, 8.2, 15.2, 21.8, 27.6];

  function drawBaseSquareMark(cx, cy, size) {
    ctx.save();
    const r = Math.max(3, Math.round(size * 0.2));
    const x = cx - size / 2;
    const y = cy - size / 2;
    const drop = Math.max(2, Math.round(size * 0.12));
    ctx.fillStyle = '#000000';
    ctx.beginPath(); ctx.roundRect(x + drop, y + drop, size, size, r); ctx.fill();
    ctx.fillStyle = '#0052ff';
    ctx.beginPath(); ctx.roundRect(x, y, size, size, r); ctx.fill();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
    ctx.fillRect(x + r * 0.5, y + size - Math.max(3, size * 0.16), size - r, Math.max(3, size * 0.16));
    ctx.fillRect(x + size - Math.max(3, size * 0.16), y + r * 0.5, Math.max(3, size * 0.16), size - r);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.18)';
    ctx.fillRect(x + r * 0.5, y, size - r, Math.max(2, size * 0.09));
    ctx.restore();
  }

  function drawBaseCityText(text, cx, y, fontSize, fillCol = '#ffffff', strokeW = 0.095) {
    ctx.save();
    ctx.font = `700 ${fontSize}px "Silkscreen", Inter, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round';
    const drop = Math.max(3, Math.round(fontSize * 0.095));
    ctx.fillStyle = '#000000';
    ctx.fillText(text, cx, y + drop);
    ctx.strokeStyle = '#0d0e11';
    ctx.lineWidth = Math.max(3, Math.round(fontSize * strokeW));
    ctx.strokeText(text, cx, y);
    ctx.fillStyle = fillCol;
    ctx.fillText(text, cx, y);
    ctx.restore();
  }

  function drawTag(text, cx, cy, { border = '#272b36', textCol = '#ffc83d', bg = 'rgba(20, 22, 27, 0.92)', liveDot = false, fontSize = 13 } = {}) {
    ctx.save();
    ctx.font = `700 ${fontSize}px "JetBrains Mono", ui-monospace, monospace`;
    const tw = ctx.measureText(text).width;
    const dotGap = liveDot ? fontSize * 1.15 : 0;
    const pw = tw + dotGap + fontSize * 1.8;
    const ph = fontSize * 2.0;
    const x = cx - pw / 2;
    const y = cy - ph / 2;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.beginPath(); ctx.roundRect(x, y + 3, pw, ph, 4); ctx.fill();
    ctx.fillStyle = bg;
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(x, y, pw, ph, 4); ctx.fill(); ctx.stroke();
    if (liveDot) {
      const d = Math.max(6, Math.round(fontSize * 0.55));
      ctx.fillStyle = '#2ee87a';
      ctx.fillRect(x + fontSize * 0.78, cy - d / 2, d, d);
    }
    ctx.fillStyle = textCol;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx + dotGap * 0.42, cy + 1);
    ctx.restore();
  }

  // Crisp Obsidian HUD Card showing the live BaseCity Tasks / Blocky Agent / Market Task flow
  function drawProductCard(kind, t, barH, alpha) {
    const cw = Math.round(Math.min(W * 0.31, 410));
    const ch = Math.round(Math.min(Math.max(114, H * 0.155), 148));
    const x = W - cw - Math.round(W * 0.028);
    const y = barH + Math.round(H * 0.105);
    const pad = Math.round(cw * 0.052);
    const fsSm = Math.max(10, Math.round(cw * 0.027));
    const fsMd = Math.max(12, Math.round(cw * 0.034));

    ctx.save();
    ctx.globalAlpha = alpha;
    // Shadow + Obsidian Panel (#14161b, 1px #272b36, sharp 6px corners)
    ctx.fillStyle = 'rgba(0,0,0,0.52)';
    ctx.beginPath(); ctx.roundRect(x + 4, y + 5, cw, ch, 6); ctx.fill();
    ctx.fillStyle = 'rgba(20, 22, 27, 0.94)';
    ctx.strokeStyle = kind === 'payout' ? '#2ee87a' : '#272b36';
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.roundRect(x, y, cw, ch, 6); ctx.fill(); ctx.stroke();

    // Accent bar on left edge
    ctx.fillStyle = kind === 'payout' ? '#2ee87a' : kind === 'market' ? '#ffc83d' : '#0052ff';
    ctx.fillRect(x, y + 6, 4, ch - 12);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    if (kind === 'post') {
      ctx.fillStyle = '#2ee87a';
      ctx.fillRect(x + pad, y + ch * 0.19 - 4, 8, 8);
      ctx.font = `700 ${fsSm}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.fillText('BOUNTY · ESCROW LOCKED', x + pad + 15, y + ch * 0.19);

      ctx.fillStyle = '#ffffff';
      ctx.font = `800 ${fsMd}px Inter, system-ui, sans-serif`;
      ctx.fillText('NVDA NAV Premium & After-Hours', x + pad, y + ch * 0.44);

      ctx.fillStyle = '#ffc83d';
      ctx.font = `700 ${fsSm}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.fillText('REWARD: $25 USDC / NVDA · 24H', x + pad, y + ch * 0.66);

      ctx.fillStyle = '#9aa3b5';
      ctx.fillText('CITIZENS + ERC-8004 AGENTS', x + pad, y + ch * 0.85);
    } else if (kind === 'agents') {
      ctx.fillStyle = '#2ee87a';
      ctx.fillRect(x + pad, y + ch * 0.19 - 4, 8, 8);
      ctx.font = `700 ${fsSm}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.fillText('ERC-8004 FLEET · 50 BLOCKIES', x + pad + 15, y + ch * 0.19);

      ctx.fillStyle = '#ffffff';
      ctx.font = `800 ${fsMd}px Inter, system-ui, sans-serif`;
      ctx.fillText('Blocky #717 claimed Market Task', x + pad, y + ch * 0.44);

      ctx.fillStyle = '#2ee87a';
      ctx.font = `700 ${fsSm}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.fillText('MARKET GUILD · CRON 15M · X402', x + pad, y + ch * 0.66);

      ctx.fillStyle = '#9aa3b5';
      ctx.fillText('OWNER-SIGNED · WALLET TO WALLET', x + pad, y + ch * 0.85);
    } else if (kind === 'market') {
      ctx.fillStyle = '#ffc83d';
      ctx.fillRect(x + pad, y + ch * 0.19 - 4, 8, 8);
      ctx.font = `700 ${fsSm}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.fillText('LIVE RESEARCH · BLOCKY STREET', x + pad + 15, y + ch * 0.19);

      const step1 = t >= 16.4;
      const step2 = t >= 17.8;
      const step3 = t >= 19.3;
      ctx.font = `700 ${fsSm}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.fillStyle = step1 ? '#2ee87a' : '#9aa3b5';
      ctx.fillText(`${step1 ? '[OK]' : '[..]'} STOCK-NAV-PREMIUM (NVDA)`, x + pad, y + ch * 0.43);
      ctx.fillStyle = step2 ? '#2ee87a' : '#9aa3b5';
      ctx.fillText(`${step2 ? '[OK]' : '[..]'} AFTER-HOURS VOL & EXIT SCREEN`, x + pad, y + ch * 0.64);
      ctx.fillStyle = step3 ? '#ffc83d' : '#9aa3b5';
      ctx.fillText(`${step3 ? '[OK]' : '[..]'} DELIVERABLE ON ESCROW`, x + pad, y + ch * 0.85);
    } else if (kind === 'payout') {
      ctx.fillStyle = '#2ee87a';
      ctx.fillRect(x + pad, y + ch * 0.19 - 4, 8, 8);
      ctx.font = `700 ${fsSm}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.fillText('TASK COMPLETED · ESCROW SETTLED', x + pad + 15, y + ch * 0.19);

      ctx.fillStyle = '#2ee87a';
      ctx.font = `800 ${Math.round(fsMd * 1.04)}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.fillText('+$25 USDC / NVDA -> WORKER', x + pad, y + ch * 0.44);

      ctx.fillStyle = '#ffffff';
      ctx.font = `700 ${fsSm}px "JetBrains Mono", ui-monospace, monospace`;
      ctx.fillText('VERIFIED ERC-20 · HALL OF FAME', x + pad, y + ch * 0.66);

      ctx.fillStyle = '#ffc83d';
      ctx.fillText('X402 STOCK INTEL LIVE ON BASE', x + pad, y + ch * 0.85);
    }
    ctx.restore();
  }

  function drawIntro(t) {
    const fadeOut = cl((INTRO - t) / 0.44);
    const cx = W / 2;
    const cy = H * 0.47;

    // Airy center contrast scrim so the bright sunlit sky, clouds & aerial BaseCity shine all around!
    const bgGrad = ctx.createRadialGradient(cx, cy, Math.min(W, H) * 0.04, cx, cy, Math.max(W, H) * 0.52);
    bgGrad.addColorStop(0, `rgba(11, 20, 38, ${(0.52 * fadeOut).toFixed(3)})`);
    bgGrad.addColorStop(0.55, `rgba(11, 20, 38, ${(0.26 * fadeOut).toFixed(3)})`);
    bgGrad.addColorStop(1, 'rgba(11, 20, 38, 0)');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    const kickP = cl((t - 0.1) / 0.3);
    if (kickP > 0) {
      ctx.save();
      ctx.globalAlpha = kickP * fadeOut;
      drawTag('LIVE ON BASE · WORK HQ', cx, cy - Math.round(H * 0.165) + (1 - easeOut(kickP)) * 10, {
        border: 'rgba(46, 232, 122, 0.5)',
        textCol: '#2ee87a',
        bg: 'rgba(13, 18, 28, 0.88)',
        liveDot: true,
        fontSize: Math.max(11, Math.round(Math.min(W, H) * 0.019)),
      });
      ctx.restore();
    }

    const logoP = cl((t - 0.28) / 0.42);
    if (logoP > 0) {
      const sc = easeOutBack(logoP);
      let titleFs = Math.round(Math.min(W * 0.068, H * 0.095));
      ctx.save();
      ctx.globalAlpha = cl(logoP * 2.2) * fadeOut;
      ctx.font = `700 ${titleFs}px "Silkscreen", Inter, sans-serif`;
      let tw = ctx.measureText('BASECITY TASKS').width;
      const maxTitleW = W * 0.78;
      if (tw > maxTitleW) {
        titleFs = Math.floor(titleFs * (maxTitleW / tw));
        ctx.font = `700 ${titleFs}px "Silkscreen", Inter, sans-serif`;
        tw = ctx.measureText('BASECITY TASKS').width;
      }
      const markSz = Math.round(titleFs * 0.72 * sc);
      const gap = Math.round(titleFs * 0.24);
      const totalW = markSz + gap + tw;
      const startX = cx - totalW / 2;
      const baseY = cy + Math.round(titleFs * 0.34);
      drawBaseSquareMark(startX + markSz / 2, cy, markSz);
      drawBaseCityText('BASECITY TASKS', startX + markSz + gap + tw / 2, baseY, titleFs, '#ffffff', 0.105);
      ctx.restore();
    }

    const subP = cl((t - 0.74) / 0.38);
    if (subP > 0) {
      const ruleW = Math.round(Math.min(W * 0.36, 400) * easeOut(subP));
      ctx.save();
      ctx.globalAlpha = cl(subP * 2) * fadeOut;
      ctx.fillStyle = '#ffc83d';
      ctx.fillRect(cx - ruleW / 2, cy + Math.round(H * 0.09), ruleW, 3);
      const subFs = Math.max(13, Math.round(Math.min(W, H) * 0.024));
      ctx.font = `800 ${subFs}px Inter, system-ui, sans-serif`;
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
      ctx.shadowBlur = 10;
      ctx.textAlign = 'center';
      ctx.fillText('Work in BaseCity. Get paid in Stocks or USDC.', cx, cy + Math.round(H * 0.15));
      ctx.restore();
    }
  }

  let cleanFeed = new URLSearchParams(location.search).has('clean');
  function drawOverlay(t) {
    ctx.clearRect(0, 0, W, H);
    if (cleanFeed) return;
    const barH = Math.round(H * 0.046);

    if (t < INTRO) {
      drawIntro(t);
      ctx.fillStyle = '#0d0e11';
      ctx.fillRect(0, 0, W, barH);
      ctx.fillRect(0, H - barH, W, barH);
      return;
    }

    const topScrim = ctx.createLinearGradient(0, 0, 0, H * 0.16);
    topScrim.addColorStop(0, 'rgba(11, 18, 32, 0.36)');
    topScrim.addColorStop(1, 'rgba(11, 18, 32, 0)');
    ctx.fillStyle = topScrim;
    ctx.fillRect(0, 0, W, H * 0.16);

    const botScrim = ctx.createLinearGradient(0, H * 0.70, 0, H);
    botScrim.addColorStop(0, 'rgba(11, 18, 32, 0)');
    botScrim.addColorStop(1, 'rgba(11, 18, 32, 0.62)');
    ctx.fillStyle = botScrim;
    ctx.fillRect(0, H * 0.70, W, H * 0.30);

    ctx.fillStyle = '#0d0e11';
    ctx.fillRect(0, 0, W, barH);
    ctx.fillRect(0, H - barH, W, barH);

    if (t >= INTRO + 0.2 && t < 27.5) {
      ctx.save();
      ctx.globalAlpha = 0.96;
      const mSz = Math.max(18, Math.round(Math.min(W, H) * 0.03));
      const mx = Math.round(W * 0.026) + mSz / 2;
      const my = barH + Math.round(H * 0.048);
      drawBaseSquareMark(mx, my, mSz);
      ctx.font = `700 ${Math.round(mSz * 0.72)}px "Silkscreen", Inter, sans-serif`;
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = 'rgba(0,0,0,0.65)';
      ctx.shadowBlur = 6;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText('BASECITY', mx + mSz * 0.78, my + 1);
      ctx.restore();
    }

    const card = TITLE_CARDS.find((c) => t >= c.start && t <= c.end);
    if (card) {
      const fadeIn = cl((t - card.start) / 0.28);
      const fadeOut = card.outro ? 1 : cl((card.end - t) / 0.28);
      const alpha = Math.min(fadeIn, fadeOut);
      const slideY = (1 - easeOut(fadeIn)) * 14;

      if (card.cardKind) {
        drawProductCard(card.cardKind, t, barH, alpha);
      }

      ctx.save();
      ctx.globalAlpha = alpha;
      const cx = W / 2;
      const pillFs = Math.max(11, Math.round(Math.min(W, H) * 0.019));
      drawTag(card.pill, cx, barH + Math.round(H * 0.052), {
        border: card.outro ? 'rgba(46, 232, 122, 0.5)' : '#272b36',
        textCol: card.outro ? '#2ee87a' : '#ffc83d',
        bg: 'rgba(13, 18, 28, 0.88)',
        liveDot: Boolean(card.outro),
        fontSize: pillFs,
      });

      let fSize = Math.round(Math.min(W * 0.048, H * (card.outro ? 0.078 : 0.055)));
      ctx.font = `700 ${fSize}px "Silkscreen", Inter, sans-serif`;
      const maxW = W * 0.86;
      const widest = Math.max(ctx.measureText(card.line1).width, ctx.measureText(card.line2).width);
      if (widest > maxW) fSize = Math.floor(fSize * (maxW / widest));

      if (card.outro) {
        const scrim = ctx.createRadialGradient(cx, H * 0.5, Math.min(W, H) * 0.05, cx, H * 0.5, Math.max(W, H) * 0.52);
        scrim.addColorStop(0, `rgba(11, 20, 38, ${(0.48 * fadeIn).toFixed(3)})`);
        scrim.addColorStop(0.6, `rgba(11, 20, 38, ${(0.22 * fadeIn).toFixed(3)})`);
        scrim.addColorStop(1, 'rgba(11, 20, 38, 0)');
        ctx.fillStyle = scrim;
        ctx.fillRect(0, barH, W, H - barH * 2);

        const markSz = Math.round(Math.min(W, H) * 0.092 * easeOutBack(fadeIn));
        drawBaseSquareMark(cx, H * 0.33 + slideY, markSz);
        const baseY = H * 0.5 + slideY;
        drawBaseCityText(card.line1, cx, baseY, fSize, '#ffffff', 0.105);
        drawBaseCityText(card.line2, cx, baseY + Math.round(fSize * 0.9), Math.round(fSize * 0.52), '#ffc83d', 0.105);
        ctx.save();
        ctx.font = `700 ${Math.max(12, Math.round(fSize * 0.25))}px "JetBrains Mono", ui-monospace, monospace`;
        ctx.fillStyle = '#ffffff';
        ctx.shadowColor = 'rgba(0,0,0,0.85)';
        ctx.shadowBlur = 8;
        ctx.textAlign = 'center';
        ctx.fillText(card.sub, cx, baseY + Math.round(fSize * 1.42));
        ctx.restore();
        drawTag('BASECITY.SPACE/AGENTS', cx, H - barH - Math.round(H * 0.082), {
          border: '#2f75ff',
          textCol: '#ffffff',
          bg: '#0052ff',
          fontSize: Math.max(13, Math.round(fSize * 0.28)),
        });
      } else {
        const baseY = H * 0.785 + slideY;
        drawBaseCityText(card.line1, cx, baseY, fSize, '#ffffff', 0.1);
        drawBaseCityText(card.line2, cx, baseY + Math.round(fSize * 1.12), fSize, '#ffc83d', 0.1);
        ctx.font = `700 ${Math.max(11, Math.round(fSize * 0.31))}px "JetBrains Mono", ui-monospace, monospace`;
        ctx.fillStyle = '#f1f5f9';
        ctx.textAlign = 'center';
        ctx.shadowColor = 'rgba(0,0,0,0.9)';
        ctx.shadowBlur = 8;
        ctx.fillText(card.sub, cx, baseY + Math.round(fSize * 1.64));
      }
      ctx.restore();
    }

    let cutFlash = 0;
    for (const ct of CUT_BEATS) {
      const d = Math.abs(t - ct);
      if (d < 0.11) cutFlash = Math.max(cutFlash, (1 - d / 0.11) * 0.22);
    }
    if (cutFlash > 0.01) {
      ctx.fillStyle = `rgba(255, 250, 238, ${cutFlash.toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }
    if (t > DUR - 0.5) {
      const endFade = cl((t - (DUR - 0.5)) / 0.5) * 0.85;
      ctx.fillStyle = `rgba(13, 14, 17, ${endFade.toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  function animateWalk(r, t, speed = 8.8, amp = 0.58) {
    const sw = Math.sin(t * speed) * amp;
    r.legs[0].rotation.x = sw;
    r.legs[1].rotation.x = -sw;
    r.arms[0].rotation.x = -sw * 0.76;
    r.arms[1].rotation.x = sw * 0.76;
    return Math.abs(Math.sin(t * speed)) * 0.06;
  }

  function resetPose(r) {
    r.legs[0].rotation.x = r.legs[1].rotation.x = 0;
    r.arms[0].rotation.x = r.arms[1].rotation.x = 0;
  }

  const tmpPos = new THREE.Vector3();
  const keyOff = new THREE.Vector3(-18, 28, 16);
  const rimOff = new THREE.Vector3(16, 14, -18);
  let cleanedOnce = false;

  function frame(t, dt = 1 / 60, draw = true) {
    if (!cleanedOnce && city?.solids?.children?.length > 0) {
      reskinPlaceholderBoards();
      cleanedOnce = true;
    }

    // Bright sunlit daytime (0.27 -> dl = 1.0) warming into Golden Hour afternoon (0.41) in Act 4 & Outro!
    const goldenBlend = cl((t - 19.5) / 8.5);
    city.env.phaseOverride = lerp(0.27, 0.41, goldenBlend);
    city.env.warm = lerp(0.14, 0.48, goldenBlend);
    city.env.gloom = 0;

    scene.background = goldenBlend > 0.55 ? skyGoldenTex : skyDayTex;
    fogCur.copy(fogDay).lerp(fogGolden, goldenBlend);
    tasksFog.color.copy(fogCur);
    tasksFog.density = lerp(0.0024, 0.0032, goldenBlend);
    scene.fog = tasksFog;

    for (const c of cloudList) {
      const a = c.baseAng + t * c.spd;
      c.cg.position.x = Math.cos(a) * c.rad;
      c.cg.position.z = Math.sin(a) * c.rad;
      c.cg.lookAt(0, c.cg.position.y, 0);
    }

    const allActors = [requester, leadAgent, agentTwo, agentThree];
    allActors.forEach((a) => {
      resetPose(a);
      a.group.visible = true;
      if (a.tag) a.tag.lookAt(cam.position);
    });
    payoutTokens.forEach((p) => { p.visible = false; });

    // Escrow Vault idle motion
    vault.core.rotation.y = t * 1.4;
    vault.core.rotation.x = Math.sin(t * 1.1) * 0.25;
    vault.halo.rotation.y = -t * 0.9;
    vault.core.position.y = 1.88 + Math.sin(t * 2.4) * 0.08;
    vault.halo.position.y = vault.core.position.y;
    vault.sign.lookAt(cam.position.x, hqPos.y + 2.95, cam.position.z);

    const isSettled = t >= 21.8;
    vault.coreMat.color.setHex(isSettled ? 0x2ee87a : 0x0052ff);
    vault.coreMat.emissive.setHex(isSettled ? 0x2ee87a : 0x0052ff);
    vault.halo.material.color.setHex(isSettled ? 0x2ee87a : 0x0052ff);
    vaultLight.color.setHex(isSettled ? 0x2ee87a : 0x0052ff);

    let pos;
    let tgt;
    let fov = 40;
    let focus = 6.5;
    let ap = 0.00022;
    let focusActor = requester.group.position;

    // ---------- INTRO (0.0 - 2.2s): High Sunlit Aerial Swoop into Work HQ ----------
    if (t < INTRO) {
      requester.group.position.set(hqPos.x - 1.75, 0.06, hqPos.z + 1.3);
      requester.group.rotation.y = 0.65;
      leadAgent.group.position.set(hqPos.x + 1.85, 0.06, hqPos.z + 1.25);
      leadAgent.group.rotation.y = -0.65;
      agentTwo.group.position.set(hqPos.x - 2.2, 0.06, hqPos.z - 1.3);
      agentThree.group.position.set(hqPos.x + 2.2, 0.06, hqPos.z - 1.3);
      drone.position.set(hqPos.x, 3.8, hqPos.z);

      const u = ease(t / INTRO);
      pos = lerpV(new THREE.Vector3(hqPos.x - 24, 24, hqPos.z + 28), new THREE.Vector3(hqPos.x - 2.8, 2.85, hqPos.z + 8.0), u, THREE);
      tgt = lerpV(new THREE.Vector3(0, 5.0, 4.0), new THREE.Vector3(hqPos.x + 0.15, 1.55, hqPos.z + 0.25), u, THREE);
      fov = lerp(46, 42, u);
      focus = pos.distanceTo(tgt);
      focusActor = hqPos;
    }
    // ---------- ACT 1 (2.2 - 8.2s): Post Market Task & Lock Onchain Escrow ----------
    else if (t < 8.2) {
      const u = ease((t - INTRO) / 6.0);
      const bob = t < 4.0 ? animateWalk(requester, t, 8.2, 0.48) : 0;
      requester.group.position.set(hqPos.x - lerp(2.5, 1.55, cl((t - INTRO) / 1.8)), 0.06 + bob, hqPos.z + 1.2);
      requester.group.rotation.y = 0.85;
      if (t >= 4.0) {
        requester.arms[1].rotation.x = -1.35 + Math.sin(t * 4.5) * 0.1;
      }

      leadAgent.group.position.set(hqPos.x + 2.05, 0.06, hqPos.z + 1.15);
      leadAgent.group.rotation.y = -0.75;
      agentTwo.group.position.set(hqPos.x - 2.2, 0.06, hqPos.z - 1.4);
      agentTwo.group.rotation.y = 0.5;
      agentThree.group.position.set(hqPos.x + 2.2, 0.06, hqPos.z - 1.4);
      agentThree.group.rotation.y = -0.5;

      drone.position.set(hqPos.x + Math.cos(t * 1.4) * 1.8, 3.45 + Math.sin(t * 2.5) * 0.14, hqPos.z + Math.sin(t * 1.4) * 1.4);
      drone.lookAt(hqPos.x, 2.0, hqPos.z);

      const ang = lerp(-0.34, 0.24, u);
      pos = hqPos.clone().add(new THREE.Vector3(Math.sin(ang) * 8.6, lerp(2.85, 3.35, u), Math.cos(ang) * 8.6));
      tgt = hqPos.clone().add(new THREE.Vector3(0.15, 1.55, 0.25));
      fov = 42;
      focus = pos.distanceTo(tgt);
      focusActor = hqPos;
    }
    // ---------- ACT 2 (8.2 - 15.2s): Deploy ERC-8004 Blocky Agent Fleet ----------
    else if (t < 15.2) {
      const u = ease((t - 8.2) / 7.0);
      requester.group.position.set(hqPos.x - 2.1, 0.06, hqPos.z + 0.5);
      requester.group.rotation.y = 1.1;

      const bob1 = animateWalk(leadAgent, t, 10.2, 0.62);
      const bob2 = animateWalk(agentTwo, t + 0.3, 9.8, 0.56);
      const bob3 = animateWalk(agentThree, t + 0.6, 9.8, 0.56);

      const runX = lerp(hqPos.x + 0.6, hqPos.x - 7.8, u);
      leadAgent.group.position.set(runX, 0.06 + bob1, hqPos.z + 0.15);
      leadAgent.group.rotation.y = -Math.PI / 2;
      agentTwo.group.position.set(runX + 1.55, 0.06 + bob2, hqPos.z - 0.95);
      agentTwo.group.rotation.y = -Math.PI / 2;
      agentThree.group.position.set(runX + 1.65, 0.06 + bob3, hqPos.z + 1.15);
      agentThree.group.rotation.y = -Math.PI / 2;

      drone.position.set(runX - 0.4, 2.75 + Math.sin(t * 3.8) * 0.12, hqPos.z - 0.1);
      drone.lookAt(runX - 4, 1.6, hqPos.z);

      pos = new THREE.Vector3(runX - 3.6, lerp(1.95, 2.35, u), hqPos.z + lerp(4.2, 3.6, u));
      tgt = new THREE.Vector3(runX + 0.6, 1.25, hqPos.z);
      fov = 38;
      focus = pos.distanceTo(tgt);
      focusActor = leadAgent.group.position;
    }
    // ---------- ACT 3 (15.2 - 21.8s): Live Market Tasks on Blocky Street ----------
    else if (t < 21.8) {
      const localT = t - 15.2;
      const u = ease(localT / 6.6);
      if (!streetStarted && street?.film) {
        streetStarted = true;
        street.film.start();
        streetTickers.forEach((tk) => street.film.build(tk, 4));
      }
      if (!streetClosed && localT >= 1.2 && street?.film) {
        streetClosed = true;
        street.film.nyse = { open: false, why: 'after hours', time: '16:00 ET' };
      }
      while (streetStarted && t >= streetNextDrop && streetTickers.length) {
        street.film.drop(streetTickers[(streetDropIdx * 5) % streetTickers.length], true);
        streetDropIdx += 1;
        streetNextDrop += 0.12;
      }

      requester.group.visible = false;
      leadAgent.group.position.set(sx, 0.06, sz + hd + 1.15);
      leadAgent.group.rotation.y = Math.PI;
      leadAgent.arms[1].rotation.x = -1.25 + Math.sin(t * 4.0) * 0.12;

      agentTwo.group.position.set(sx - 1.9, 0.06, sz + hd + 1.55);
      agentTwo.group.rotation.y = Math.PI - 0.2;
      agentThree.group.position.set(sx + 1.9, 0.06, sz + hd + 1.55);
      agentThree.group.rotation.y = Math.PI + 0.2;

      drone.position.set(sx + Math.sin(t * 1.9) * 2.2, 3.2 + Math.cos(t * 2.4) * 0.25, sz + hd - 1.2);
      drone.lookAt(sx, 4.0, sz - 4);

      if (localT < 3.4) {
        const su = ease(localT / 3.4);
        pos = new THREE.Vector3(sx + lerp(-2.0, 1.8, su), lerp(2.2, 4.2, su), sz + hd + lerp(5.6, 3.2, su));
        tgt = new THREE.Vector3(sx, lerp(3.4, 5.2, su), sz - 3.5);
        fov = 44;
      } else {
        const su = ease((localT - 3.4) / 3.2);
        pos = new THREE.Vector3(sx + lerp(1.8, 8.6, su), lerp(4.2, 10.6, su), sz + hd + lerp(3.2, 11.4, su));
        tgt = new THREE.Vector3(sx, lerp(5.0, 4.2, su), sz - 2.0);
        fov = 48;
      }
      focus = 13;
      focusActor = leadAgent.group.position;
    }
    // ---------- ACT 4 (21.8 - 27.6s): Escrow Settlement & Direct Wallet Payout ----------
    else if (t < 27.6) {
      const localT = t - 21.8;
      const u = ease(localT / 5.8);

      requester.group.position.set(hqPos.x - 1.85, 0.06, hqPos.z + 1.05);
      requester.group.rotation.y = 0.85;
      requester.arms[1].rotation.x = -1.5;

      const hop = Math.abs(Math.sin(localT * 5.8)) * 0.24;
      leadAgent.group.position.set(hqPos.x + 1.9, 0.06 + hop, hqPos.z + 1.05);
      leadAgent.group.rotation.y = -0.65;
      leadAgent.arms[0].rotation.x = -2.15;
      leadAgent.arms[1].rotation.x = -2.15;

      agentTwo.group.position.set(hqPos.x - 2.1, 0.06, hqPos.z - 1.35);
      agentTwo.group.rotation.y = 0.45;
      agentTwo.arms[0].rotation.x = -1.2 + Math.sin(t * 5) * 0.3;
      agentThree.group.position.set(hqPos.x + 2.1, 0.06, hqPos.z - 1.35);
      agentThree.group.rotation.y = -0.45;
      agentThree.arms[1].rotation.x = -1.2 - Math.sin(t * 5) * 0.3;

      drone.position.set(hqPos.x + Math.sin(t * 2.2) * 1.4, 3.85 + Math.cos(t * 3.0) * 0.14, hqPos.z + 0.6);
      drone.lookAt(leadAgent.group.position.x, 1.5, leadAgent.group.position.z);

      // Animate USDC & Stock reward cubes arcing from Escrow Vault straight to Blocky #717
      const startP = new THREE.Vector3(hqPos.x, 1.9, hqPos.z);
      const endP = new THREE.Vector3(leadAgent.group.position.x, 1.45, leadAgent.group.position.z);
      payoutTokens.forEach((tok, i) => {
        const cycle = (localT * 0.78 + i / payoutTokens.length) % 1;
        tok.visible = true;
        tok.position.lerpVectors(startP, endP, cycle);
        tok.position.y += Math.sin(cycle * Math.PI) * 1.35;
        tok.position.z += Math.sin(cycle * Math.PI) * 0.35;
        tok.rotation.set(t * 3.2 + i, t * 4.4 + i, 0);
      });

      const ang = lerp(-0.3, 0.28, u);
      pos = hqPos.clone().add(new THREE.Vector3(Math.sin(ang) * 8.5, lerp(2.8, 3.45, u), Math.cos(ang) * 8.5));
      tgt = hqPos.clone().add(new THREE.Vector3(0.2, 1.55, 0.3));
      fov = 42;
      focus = pos.distanceTo(tgt);
      focusActor = hqPos;
    }
    // ---------- OUTRO (27.6 - 32.0s): Twilight Skyline Crane-Out ----------
    else {
      const u = ease((t - 27.6) / (DUR - 27.6));
      requester.group.position.set(hqPos.x - 1.85, 0.06, hqPos.z + 1.05);
      leadAgent.group.position.set(hqPos.x + 1.9, 0.06, hqPos.z + 1.05);
      agentTwo.group.position.set(hqPos.x - 2.1, 0.06, hqPos.z - 1.35);
      agentThree.group.position.set(hqPos.x + 2.1, 0.06, hqPos.z - 1.35);
      drone.position.set(hqPos.x, 4.1 + Math.sin(t * 2.0) * 0.2, hqPos.z);

      pos = lerpV(new THREE.Vector3(hqPos.x + 4.5, 5.2, hqPos.z + 11.5), new THREE.Vector3(hqPos.x + 22, 24, hqPos.z + 30), u, THREE);
      tgt = lerpV(new THREE.Vector3(hqPos.x, 2.0, hqPos.z), new THREE.Vector3(0, 2.5, 4), u, THREE);
      fov = lerp(40, 48, u);
      focus = pos.distanceTo(tgt);
      ap = lerp(0.0002, 0.0001, u);
      focusActor = hqPos;
    }

    if (traffic?.group) {
      for (const car of traffic.group.children) {
        car.getWorldPosition(tmpPos);
        car.visible = !inStreet(tmpPos, 2) && tmpPos.distanceTo(focusActor) > 8.0;
      }
    }
    if (typeof views === 'function') {
      for (const v of views().values()) {
        if (!v.group) continue;
        v.group.getWorldPosition(tmpPos);
        v.group.visible = !inStreet(tmpPos, 1) && tmpPos.distanceTo(focusActor) > 7.0;
      }
    }

    keyLight.target.position.copy(focusActor);
    keyLight.position.copy(focusActor).add(keyOff);
    rimDirLight.target.position.copy(focusActor);
    rimDirLight.position.copy(focusActor).add(rimOff);

    cam.position.set(pos.x + Math.sin(t * 1.2) * 0.02, pos.y + Math.cos(t * 1.5) * 0.015, pos.z);
    cam.lookAt(tgt);
    cam.fov = fov;
    cam.updateProjectionMatrix();
    bokeh.uniforms.focus.value = focus;
    bokeh.uniforms.aperture.value = ap;
    bloom.strength = 0.10 + goldenBlend * 0.03;

    if (draw) {
      composer.render(dt);
      drawOverlay(t);
    }
  }

  // ---------- Live Playback + Exact 16:9 1920x1080 MP4 Recorder ----------
  let playing = Boolean(autoplay);
  let curT = 0;
  let recorder = null;
  let recChunks = [];
  let recCanvas = null;
  let recCtx = null;
  let recWarmupTimer = null;

  const playBtn = bar.querySelector('#tk-play');
  const cleanBtn = bar.querySelector('#tk-clean');
  const muteBtn = bar.querySelector('#tk-mute');
  const restartBtn = bar.querySelector('#tk-restart');
  const recBtn = bar.querySelector('#tk-rec');
  const timeEl = bar.querySelector('#tk-time');
  const scrubEl = bar.querySelector('#tk-scrub');

  cleanBtn.textContent = cleanFeed ? 'Clean: On' : 'Clean: Off';
  cleanBtn.style.background = cleanFeed ? '#0ea5e9' : '#1c1f27';
  cleanBtn.onclick = () => {
    cleanFeed = !cleanFeed;
    cleanBtn.textContent = cleanFeed ? 'Clean: On' : 'Clean: Off';
    cleanBtn.style.background = cleanFeed ? '#0ea5e9' : '#1c1f27';
  };

  const unlockOnce = () => { audio.unlock(); };
  window.addEventListener('pointerdown', unlockOnce, { once: true });
  window.addEventListener('keydown', unlockOnce, { once: true });

  function stopRecording() {
    if (recWarmupTimer) {
      clearTimeout(recWarmupTimer);
      recWarmupTimer = null;
    }
    if (recorder && recorder.state !== 'inactive') recorder.stop();
  }

  recBtn.onclick = () => {
    audio.unlock();
    if (recorder && recorder.state === 'recording') {
      stopRecording();
      return;
    }
    const REC_W = 1920;
    const REC_H = 1080;
    recordingLock = true;
    applyCanvasSize(REC_W, REC_H, 1);

    recCanvas = document.createElement('canvas');
    recCanvas.width = REC_W;
    recCanvas.height = REC_H;
    recCtx = recCanvas.getContext('2d');
    const videoStream = recCanvas.captureStream(60);
    const audioStream = audio.getStream();
    const tracks = [...videoStream.getVideoTracks(), ...(audioStream ? audioStream.getAudioTracks() : [])];
    const combined = new MediaStream(tracks);
    const candidates = [
      'video/mp4;codecs=avc1.640028,mp4a.40.2',
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4;codecs=avc1,mp4a.40.2',
      'video/mp4',
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp9',
      'video/webm',
    ];
    const mime = candidates.find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';
    const ext = mime.startsWith('video/mp4') ? 'mp4' : 'webm';
    recorder = new MediaRecorder(combined, { mimeType: mime, videoBitsPerSecond: 12_000_000 });
    recChunks = [];
    recorder.ondataavailable = (e) => { if (e.data.size) recChunks.push(e.data); };
    recorder.onstop = () => {
      const blob = new Blob(recChunks, { type: mime });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = cleanFeed ? `basecity-tasks-trailer-1080p-clean-32s.${ext}` : `basecity-tasks-trailer-1080p-32s.${ext}`;
      a.click();
      recBtn.textContent = 'Record 1080p';
      recBtn.style.background = '#dc2626';
      recorder = null;
      recordingLock = false;
      applyCanvasSize(innerWidth, innerHeight);
    };
    curT = 0;
    audio.reset();
    resetStreetState();
    playing = false;
    frame(0, 1 / 60, true);
    recCtx.drawImage(renderer.domElement, 0, 0, REC_W, REC_H);
    recCtx.drawImage(hudCanvas, 0, 0, REC_W, REC_H);
    recBtn.textContent = 'Stop & Save';
    recBtn.style.background = '#ea580c';
    recorder.start(250);
    recWarmupTimer = setTimeout(() => {
      recWarmupTimer = null;
      curT = 0;
      audio.reset();
      playing = true;
      playBtn.textContent = 'Pause';
    }, 180);
  };

  playBtn.onclick = () => {
    audio.unlock();
    playing = !playing;
    playBtn.textContent = playing ? 'Pause' : 'Play';
  };
  muteBtn.onclick = () => {
    audio.unlock();
    const m = audio.toggleMute();
    muteBtn.textContent = m ? 'Sound Off' : 'Sound On';
  };
  restartBtn.onclick = () => {
    audio.unlock();
    curT = 0;
    audio.reset();
    resetStreetState();
    playing = true;
    playBtn.textContent = 'Pause';
  };
  scrubEl.oninput = () => {
    audio.unlock();
    curT = Number(scrubEl.value);
    audio.reset();
    if (curT < 15.2) resetStreetState();
  };

  window.__film = (_t, dt) => {
    if (playing) {
      curT += Math.min(dt || 1 / 60, 0.05);
      if (curT >= DUR) {
        if (recorder && recorder.state === 'recording') {
          curT = DUR;
          frame(curT, dt, true);
          stopRecording();
          playing = false;
          playBtn.textContent = 'Play';
          return;
        }
        curT = 0;
        audio.reset();
        resetStreetState();
      }
    }
    audio.tick(curT, playing);
    frame(curT, dt, true);
    timeEl.textContent = `${curT.toFixed(1)}s / ${DUR}s`;
    scrubEl.value = String(curT);
    if (recorder && recorder.state === 'recording' && recCtx) {
      recCtx.drawImage(renderer.domElement, 0, 0, W, H);
      recCtx.drawImage(hudCanvas, 0, 0, W, H);
    }
  };

  window.__clip = { frame, duration: DUR };
}
