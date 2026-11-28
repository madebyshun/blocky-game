// "BaseCity — Handcrafted Voxel 3D Trailer (Zero Wall-Clip + Tactile Studio Lighting + Subtle Cyan Spill)"
// Open http://localhost:5173/?still&film=trailer&clean=1 (clean feed) or http://localhost:5173/?still&film=trailer (with titles).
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

const INTRO = 2.8;
const DUR = 48;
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

// ---------- Procedural Trailer Score & SFX Engine (Web Audio API) ----------
function createTrailerAudio() {
  let ctx = null;
  let master = null;
  let dest = null;
  let muted = false;
  let lastBeatIdx = -1;
  let lastCueIdx = -1;

  const BPM = 124;
  const BEAT_SEC = 60 / BPM;
  const CUT_TIMES = [0.65, 2.8, 9.3, 16.3, 24.3, 27.3, 33.8, 41.3];
  const RISER_TIMES = [2.15, 23.6, 26.55, 33.1, 40.6];
  const BASS_SEQ = [65.41, 65.41, 77.78, 87.31, 65.41, 98.0, 87.31, 58.27];
  const ARP_SEQ = [261.63, 311.13, 392.0, 523.25, 392.0, 311.13, 349.23, 466.16];
  let lastRiserIdx = -1;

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

  function whoosh(when, dur = 0.65, vol = 0.12) {
    if (!ctx || muted) return;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const u = i / len;
      data[i] = (Math.random() * 2 - 1) * Math.pow(u, 1.8);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.6;
    bp.frequency.setValueAtTime(280, when);
    bp.frequency.exponentialRampToValueAtTime(3400, when + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, when);
    g.gain.linearRampToValueAtTime(vol, when + dur * 0.88);
    g.gain.exponentialRampToValueAtTime(0.001, when + dur);
    src.connect(bp);
    bp.connect(g);
    g.connect(master);
    src.start(when);
  }

  function snare(when, vol = 0.11) {
    if (!ctx || muted) return;
    const len = Math.floor(ctx.sampleRate * 0.11);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.5);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1850;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, when);
    g.gain.exponentialRampToValueAtTime(0.001, when + 0.11);
    src.connect(bp);
    bp.connect(g);
    g.connect(master);
    src.start(when);
  }

  function boom(when, freq = 90, dur = 0.45, vol = 0.6) {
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

  function kick(when, vol = 0.45) {
    boom(when, 135, 0.16, vol);
  }

  function hat(when, vol = 0.07) {
    if (!ctx || muted) return;
    const len = Math.floor(ctx.sampleRate * 0.035);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 7200;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, when);
    g.gain.exponentialRampToValueAtTime(0.001, when + 0.035);
    src.connect(hp);
    hp.connect(g);
    g.connect(master);
    src.start(when);
  }

  function synthNote(when, freq, dur, type = 'sawtooth', vol = 0.11, cutoff = 1200) {
    if (!ctx || muted) return;
    const osc = ctx.createOscillator();
    const filt = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, when);
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(cutoff, when);
    filt.frequency.exponentialRampToValueAtTime(Math.max(160, cutoff * 0.35), when + dur);
    g.gain.setValueAtTime(0.001, when);
    g.gain.linearRampToValueAtTime(vol, when + 0.015);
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

    // Smooth master fade-out over the final 1.8s so audio never cuts abruptly
    if (!muted && master) {
      const targetGain = t > DUR - 1.8 ? 0.42 * cl((DUR - t) / 1.8) : 0.42;
      master.gain.setTargetAtTime(targetGain, now, 0.05);
    }

    let riserIdx = -1;
    for (let i = 0; i < RISER_TIMES.length; i++) {
      if (t >= RISER_TIMES[i]) riserIdx = i;
    }
    if (riserIdx !== lastRiserIdx && riserIdx >= 0) {
      lastRiserIdx = riserIdx;
      whoosh(now, riserIdx === 2 ? 0.75 : 0.6, riserIdx === 2 ? 0.16 : 0.11);
    }

    let cueIdx = -1;
    for (let i = 0; i < CUT_TIMES.length; i++) {
      if (t >= CUT_TIMES[i]) cueIdx = i;
    }
    if (cueIdx !== lastCueIdx && cueIdx >= 0) {
      lastCueIdx = cueIdx;
      if (cueIdx === 0) {
        boom(now, 110, 0.65, 0.58);
        [130.81, 196.0, 261.63, 392.0].forEach((f) => synthNote(now, f, 1.5, 'triangle', 0.075, 2100));
      } else {
        const bigDrop = cueIdx === 5 || cueIdx === 6;
        boom(now, bigDrop ? 128 : 95, bigDrop ? 0.62 : 0.52, bigDrop ? 0.68 : 0.44);
        if (bigDrop) {
          [130.81, 261.63, 392.0].forEach((f) => synthNote(now, f, 0.85, 'sawtooth', 0.06, 2600));
        }
      }
      if (cueIdx === 7) {
        [130.81, 196.0, 261.63, 329.63, 392.0, 523.25].forEach((f) => synthNote(now, f, 4.8, 'triangle', 0.08, 2000));
      }
    }

    if (t < INTRO) return;
    const step = Math.floor((t - INTRO) / (BEAT_SEC / 2));
    if (step !== lastBeatIdx) {
      lastBeatIdx = step;
      const mt = t - INTRO;
      const energy = mt >= 24.5 && mt < 38.5 ? 1.0 : mt >= 6.5 && mt < 38.5 ? 0.72 : 0.5;
      if (step % 2 === 0 && mt < 40.5) kick(now, 0.4 * energy);
      if (step % 4 === 2 && mt >= 24.5 && mt < 38.5) snare(now, 0.12 * energy);
      if (mt >= 6.5 && mt < 39.2) hat(now, (step % 2 ? 0.085 : 0.04) * energy);
      if (step % 2 === 0 && mt < 39.8) {
        const bFreq = BASS_SEQ[Math.floor(step / 2) % BASS_SEQ.length];
        synthNote(now, bFreq, BEAT_SEC * 0.85, 'sawtooth', 0.14 * energy, 620 + energy * 480);
      }
      if (mt >= 13.5 && mt < 39.2) {
        const aFreq = ARP_SEQ[step % ARP_SEQ.length] * (mt >= 24.5 ? 1.5 : 1);
        synthNote(now, aFreq, BEAT_SEC * 0.42, 'triangle', 0.075 * energy, 2300);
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

// ---------- Handcrafted Voxel Helper: Subtle Bevel Edge Definition & Contact Shadow ----------
function addSubtleBevelEdges(THREE, mesh, color = 0x0b1220, opacity = 0.22) {
  const edges = new THREE.EdgesGeometry(mesh.geometry, 35);
  const line = new THREE.LineSegments(
    edges,
    new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }),
  );
  mesh.add(line);
}

function makeContactShadowDisc(THREE, radius = 0.62, opacity = 0.42) {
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

// ---------- Handcrafted Voxel Pickaxe Prop (Restrained Cyan Glow + Beveled Edge Trim) ----------
function makeVoxelPickaxe(THREE) {
  const g = new THREE.Group();
  const addBox = (w, h, d, col, x, y, z, em = 0, emI = 0) => {
    const mat = em
      ? new THREE.MeshStandardMaterial({ color: col, emissive: em, emissiveIntensity: emI, roughness: 0.28, metalness: 0.18 })
      : new THREE.MeshStandardMaterial({ color: col, roughness: 0.72, metalness: 0.05 });
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    addSubtleBevelEdges(THREE, m, em ? 0x083344 : 0x1e1b18, em ? 0.35 : 0.22);
    g.add(m);
  };
  addBox(0.07, 0.07, 0.72, 0x7c4a21, 0, 0, 0.28);
  addBox(0.085, 0.085, 0.09, 0x451a03, 0, 0, -0.05);
  addBox(0.11, 0.11, 0.12, 0x1d4ed8, 0, 0, 0.62, 0x1d4ed8, 0.35);
  addBox(0.095, 0.26, 0.09, 0x06b6d4, 0, 0.16, 0.57, 0x22d3ee, 0.65);
  addBox(0.095, 0.26, 0.09, 0x06b6d4, 0, -0.16, 0.57, 0x22d3ee, 0.65);
  addBox(0.085, 0.12, 0.085, 0x67e8f9, 0, 0.32, 0.49, 0x22d3ee, 0.85);
  addBox(0.085, 0.12, 0.085, 0x67e8f9, 0, -0.32, 0.49, 0x22d3ee, 0.85);
  g.position.set(0.02, -0.54, 0.14);
  g.rotation.x = 0.22;
  return g;
}

// ---------- Handcrafted Voxel Silicon Ore Cluster (Basalt Base + Stepped Beveled Cyan Crystals) ----------
function makeSiliconOreCluster(THREE) {
  const cluster = new THREE.Group();
  const blocks = [];

  const rockMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.86, metalness: 0.08 });
  const rockDark = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9, metalness: 0.06 });
  const crystalMat = new THREE.MeshStandardMaterial({
    color: 0x0ea5c6,
    emissive: 0x22d3ee,
    emissiveIntensity: 0.55,
    roughness: 0.24,
    metalness: 0.16,
  });
  const crystalTipMat = new THREE.MeshStandardMaterial({
    color: 0x67e8f9,
    emissive: 0x38e8ff,
    emissiveIntensity: 0.82,
    roughness: 0.18,
    metalness: 0.12,
  });

  // Grounded basalt rock base with stepped voxel silhouette
  const baseRocks = [
    [1.35, 0.36, 1.25, 0, 0.18, 0, rockDark],
    [0.72, 0.28, 0.72, 0.78, 0.14, -0.35, rockMat],
    [0.68, 0.26, 0.68, -0.72, 0.13, -0.28, rockMat],
    [0.58, 0.22, 0.58, 0.28, 0.11, 0.62, rockDark],
  ];
  for (const [w, h, d, x, y, z, mat] of baseRocks) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    addSubtleBevelEdges(THREE, m, 0x0f172a, 0.32);
    cluster.add(m);
  }

  // Handcrafted multi-step cyan crystal nodes (subtly beveled voxel clusters, not flat neon cubes)
  const crystalSpecs = [
    { x: 0.0, y: 0.36, z: 0.0, w: 0.76, h: 0.92, d: 0.76 },
    { x: 0.74, y: 0.28, z: -0.36, w: 0.58, h: 0.68, d: 0.58 },
    { x: -0.66, y: 0.26, z: -0.28, w: 0.54, h: 0.62, d: 0.54 },
    { x: 0.22, y: 0.36, z: 0.44, w: 0.46, h: 0.52, d: 0.46 },
  ];
  for (const sp of crystalSpecs) {
    const g = new THREE.Group();
    g.position.set(sp.x, sp.y, sp.z);
    const body = new THREE.Mesh(new THREE.BoxGeometry(sp.w, sp.h, sp.d), crystalMat);
    body.position.y = sp.h / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    addSubtleBevelEdges(THREE, body, 0x083344, 0.38);
    g.add(body);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(sp.w * 0.74, 0.14, sp.d * 0.74), crystalTipMat);
    cap.position.y = sp.h + 0.07;
    cap.castShadow = true;
    addSubtleBevelEdges(THREE, cap, 0x164e63, 0.3);
    g.add(cap);
    const shard = new THREE.Mesh(new THREE.BoxGeometry(sp.w * 0.36, sp.h * 0.55, sp.d * 0.36), crystalTipMat);
    shard.position.set(sp.w * 0.38, sp.h * 0.28, sp.d * 0.22);
    shard.castShadow = true;
    addSubtleBevelEdges(THREE, shard, 0x083344, 0.35);
    g.add(shard);
    cluster.add(g);
    blocks.push(g);
  }

  cluster.add(makeContactShadowDisc(THREE, 1.35, 0.46));
  return { cluster, blocks };
}

// ---------- Glowing Cyan Holographic Voxel Badges (Refined, Restrained Glow + Subtle Spill) ----------
function makeHoloBadge(THREE, kind = 'check', size = 0.44) {
  const g = new THREE.Group();
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = '#073047';
  x.fillRect(0, 0, 128, 128);
  x.strokeStyle = '#38e8ff';
  x.lineWidth = 9;
  x.strokeRect(8, 8, 112, 112);
  x.strokeStyle = '#cffafe';
  x.lineCap = 'round';
  x.lineJoin = 'round';
  x.lineWidth = 13;
  if (kind === 'check') {
    x.beginPath();
    x.moveTo(34, 68);
    x.lineTo(56, 90);
    x.lineTo(96, 40);
    x.stroke();
  } else {
    x.strokeRect(26, 36, 76, 56);
    x.fillStyle = '#38e8ff';
    x.fillRect(74, 56, 26, 16);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    emissive: kind === 'check' ? 0x22d3ee : 0x2563eb,
    emissiveMap: tex,
    emissiveIntensity: 0.92,
    roughness: 0.22,
    transparent: true,
    opacity: 0.96,
  });
  const cube = new THREE.Mesh(new THREE.BoxGeometry(size, size, size * 0.42), mat);
  addSubtleBevelEdges(THREE, cube, 0xa5f3fc, 0.45);
  g.add(cube);

  const aura = new THREE.Mesh(
    new THREE.BoxGeometry(size * 1.16, size * 1.16, size * 0.52),
    new THREE.MeshBasicMaterial({
      color: kind === 'check' ? 0x22d3ee : 0x3b82f6,
      transparent: true,
      opacity: 0.14,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  g.add(aura);
  return g;
}

// ---------- Make Clean Studio Sky Background Texture (Never Overwritten by CSS) ----------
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

export function start({ autoplay = true } = {}) {
  const { THREE, scene, renderer, city, traffic, street, views } = window.__bc;

  // Hide all site chrome/footer/overlays so only the 3D canvas renders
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
  renderer.toneMappingExposure = 1.05;

  // Disable city.js's competing default sun & hemisphere lights BEFORE adding our studio rig
  scene.traverse((obj) => {
    if (obj.isDirectionalLight || obj.isHemisphereLight) {
      obj.visible = false;
    }
  });

  // Replace placeholder "YOUR PROJECT HERE" ad billboards with official BaseCity signage.
  const TRAILER_SIGNS = [
    { title: 'BASECITY TASKS', sub: 'EARN STOCKS OR USDC ON BASE', bg: '#0d1424', accent: '#0052ff', subCol: '#ffc83d' },
    { title: 'BLOCKY AGENTS', sub: 'ERC-8004 · X402 AUTONOMOUS WORK', bg: '#0f172a', accent: '#2ee87a', subCol: '#c5cbd8' },
    { title: 'BLOCKY STREET', sub: '24/7 TOKENIZED STOCKS ON BASE', bg: '#101828', accent: '#ffc83d', subCol: '#ffffff' },
  ];
  const trailerSignMats = TRAILER_SIGNS.map((s) => {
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
    return new THREE.MeshLambertMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.3 });
  });
  let placeholderBoardIdx = 0;
  function reskinPlaceholderBillboards() {
    scene.traverse((obj) => {
      if (obj.isMesh && obj.userData?.sponsor?.placeholder && !obj.userData._trailerReskinned) {
        obj.material = trailerSignMats[placeholderBoardIdx % trailerSignMats.length];
        obj.userData._trailerReskinned = true;
        placeholderBoardIdx += 1;
      }
    });
  }
  reskinPlaceholderBillboards();

  const cam = new THREE.PerspectiveCamera(40, W / H, 0.1, 600);
  const audio = createTrailerAudio();

  // ---------- Bright Sunlit Daytime & Golden-Hour Sky + Sculpted Voxel Clouds ----------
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
  const trailerFog = new THREE.FogExp2(fogCur.getHex(), 0.0026);
  scene.fog = trailerFog;

  // Sculpted drifting voxel clouds in the upper sky for cinematic aerial depth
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

  // ---------- Bright Sunlit Cinematic 3-Point Voxel Lighting Rig ----------
  const keyLight = new THREE.DirectionalLight(0xfff6e5, 2.55);
  keyLight.position.set(-22, 36, 20);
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
  scene.add(keyLight);
  scene.add(keyLight.target);

  const hemiLight = new THREE.HemisphereLight(0xcce6ff, 0x748569, 1.42);
  scene.add(hemiLight);

  const rimDirLight = new THREE.DirectionalLight(0xffe2ab, 0.96);
  rimDirLight.position.set(18, 18, -22);
  scene.add(rimDirLight);
  scene.add(rimDirLight.target);

  const rimPoint = new THREE.PointLight(0xfff0d4, 0.85, 9.5, 2.0);
  const handCyanSpill = new THREE.PointLight(0x38e8ff, 0, 5.0, 2.0);
  scene.add(rimPoint, handCyanSpill);

  // ---------- Subtle Atmospheric Voxel Motes ----------
  const moteCount = 90;
  const moteGeo = new THREE.BoxGeometry(0.08, 0.08, 0.08);
  const moteMat = new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.45 });
  const motes = new THREE.InstancedMesh(moteGeo, moteMat, moteCount);
  motes.frustumCulled = false;
  const moteSeeds = Array.from({ length: moteCount }, (_, i) => ({
    ox: ((i * 73.1) % 30) - 15,
    oy: 0.6 + ((i * 19.7) % 8),
    oz: ((i * 41.3) % 30) - 15,
    spd: 0.35 + (i % 7) * 0.11,
    ph: i * 1.13,
  }));
  scene.add(motes);
  const moteDummy = new THREE.Object3D();

  // ---------- Hero Blocky (Crisp Voxel Silhouette + Subtle Bevel Edges + Soft Contact Shadow) ----------
  const baseCustom = {
    name: 'Hero Builder',
    skin: 0xf2cfa0,
    hatStyle: 'hardhat',
    hatColor: 0xfacc15,
    hairColor: 0x241912,
    shirt: 0x2563eb,
    pants: 0x1e293b,
  };
  const HERO_GEAR = ['none', 'toshi', 'degen', 'ayb'];
  const heroRoot = new THREE.Group();
  scene.add(heroRoot);
  heroRoot.add(makeContactShadowDisc(THREE, 0.56, 0.42));

  const heroVariants = HERO_GEAR.map((memeItem) => {
    const r = buildBlocky({ id: 9001, custom: { ...baseCustom, memeItem } }, { merge: false });
    r.group.scale.multiplyScalar(1.08);
    r.group.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        if (o.geometry && o.geometry.type === 'BoxGeometry' && o.scale.x >= 0.12 && o.scale.y >= 0.12) {
          addSubtleBevelEdges(THREE, o, 0x0f172a, 0.14);
        }
      }
    });
    r.group.visible = memeItem === 'none';
    heroRoot.add(r.group);
    return r;
  });

  const heroPickaxe = makeVoxelPickaxe(THREE);
  heroPickaxe.visible = false;
  heroVariants[3].arms[1].add(heroPickaxe);

  const handCheckHolo = makeHoloBadge(THREE, 'check', 0.36);
  handCheckHolo.position.set(0.0, -0.60, 0.24);
  handCheckHolo.visible = false;
  heroVariants[0].arms[0].add(handCheckHolo);

  let activeVariant = 0;
  function setHeroGear(idx) {
    if (idx === activeVariant) return;
    heroVariants.forEach((v, i) => { v.group.visible = i === idx; });
    activeVariant = idx;
  }

  // ---------- Clear Existing City Buildings on Act 3 Showcase Lot (3, 1) = (24, 0, 8) ----------
  const plotCenter = new THREE.Vector3(3 * PITCH, 0, 1 * PITCH);
  const tmpSolidPos = new THREE.Vector3();
  if (city?.solids?.children) {
    for (const child of city.solids.children) {
      child.getWorldPosition(tmpSolidPos);
      if (Math.hypot(tmpSolidPos.x - plotCenter.x, tmpSolidPos.z - plotCenter.z) < 5.4) {
        child.visible = false;
      }
    }
  }

  // ---------- Mathematical Solid-Wall Collision Registry (Zero Wall-Clip Guarantee) ----------
  const solidBoxes = [];
  function rebuildSolidBoxes() {
    solidBoxes.length = 0;
    if (!city?.solids) return;
    city.solids.updateMatrixWorld(true);
    const box = new THREE.Box3();
    for (const lotGroup of city.solids.children) {
      if (!lotGroup.visible) continue;
      lotGroup.traverse((o) => {
        if (!o.isMesh || !o.visible) return;
        box.setFromObject(o);
        if (box.max.y > 0.35 && box.max.x - box.min.x > 0.2 && box.max.z - box.min.z > 0.2) {
          solidBoxes.push({
            minX: box.min.x,
            maxX: box.max.x,
            minZ: box.min.z,
            maxZ: box.max.z,
          });
        }
      });
    }
  }
  rebuildSolidBoxes();

  function keepClearOfWalls(p, radius = 0.68) {
    for (let iter = 0; iter < 3; iter++) {
      let moved = false;
      for (let i = 0; i < solidBoxes.length; i++) {
        const b = solidBoxes[i];
        const minX = b.minX - radius;
        const maxX = b.maxX + radius;
        const minZ = b.minZ - radius;
        const maxZ = b.maxZ + radius;
        if (p.x > minX && p.x < maxX && p.z > minZ && p.z < maxZ) {
          const dl = p.x - minX;
          const dr = maxX - p.x;
          const dn = p.z - minZ;
          const ds = maxZ - p.z;
          const m = Math.min(dl, dr, dn, ds);
          if (m === dl) p.x = minX;
          else if (m === dr) p.x = maxX;
          else if (m === dn) p.z = minZ;
          else p.z = maxZ;
          moved = true;
        }
      }
      if (!moved) break;
    }
  }

  // ---------- Act 2 Props: Handcrafted Silicon Ore Cluster at Open Road Intersection (12, 0, 4) ----------
  const quarryPos = new THREE.Vector3(12, 0, 4);
  const quarryGroup = new THREE.Group();
  quarryGroup.position.copy(quarryPos);
  scene.add(quarryGroup);

  const { cluster: oreCluster, blocks: oreBlocks } = makeSiliconOreCluster(THREE);
  quarryGroup.add(oreCluster);

  const oreGlow = new THREE.PointLight(0x38e8ff, 1.35, 6.2, 2.0);
  oreGlow.position.set(0, 0.95, 0.25);
  quarryGroup.add(oreGlow);

  const hitRing = new THREE.Mesh(
    new THREE.RingGeometry(0.32, 0.56, 24),
    new THREE.MeshBasicMaterial({ color: 0x67e8f9, side: THREE.DoubleSide, transparent: true, opacity: 0, blending: THREE.AdditiveBlending }),
  );
  hitRing.rotation.x = -Math.PI / 2;
  hitRing.position.set(0, 0.14, 0);
  quarryGroup.add(hitRing);

  const sparks = [];
  for (let i = 0; i < 20; i++) {
    const sp = new THREE.Mesh(
      new THREE.BoxGeometry(0.13, 0.13, 0.13),
      new THREE.MeshStandardMaterial({
        color: i % 3 === 0 ? 0x38e8ff : i % 3 === 1 ? 0x34d399 : 0xfacc15,
        emissive: i % 3 === 0 ? 0x22d3ee : 0x000000,
        emissiveIntensity: 0.6,
        roughness: 0.3,
      }),
    );
    sp.visible = false;
    quarryGroup.add(sp);
    sparks.push(sp);
  }

  // ---------- Act 3 Props: Personal Land Plot Diorama at Cleared Lot (24, 0, 8) ----------
  const plotGroup = new THREE.Group();
  plotGroup.position.copy(plotCenter);
  scene.add(plotGroup);

  const pad = new THREE.Mesh(
    new THREE.BoxGeometry(6.4, 0.2, 6.4),
    new THREE.MeshStandardMaterial({ color: 0x22a055, roughness: 0.82 }),
  );
  pad.position.set(0, 0.1, 0);
  pad.receiveShadow = true;
  addSubtleBevelEdges(THREE, pad, 0x14532d, 0.25);
  plotGroup.add(pad);

  const plotBorder = new THREE.Mesh(
    new THREE.BoxGeometry(6.62, 0.16, 6.62),
    new THREE.MeshBasicMaterial({ color: 0x38e8ff, wireframe: true, transparent: true, opacity: 0.65 }),
  );
  plotBorder.position.set(0, 0.18, 0);
  plotGroup.add(plotBorder);

  const mkStruct = (x, z, boxes, appearAt) => {
    const g = new THREE.Group();
    g.position.set(x, 0.2, z);
    for (const [w, h, d, col, bx, by, bz, em = 0] of boxes) {
      const m = new THREE.Mesh(
        new THREE.BoxGeometry(w, h, d),
        new THREE.MeshStandardMaterial({ color: col, emissive: em, emissiveIntensity: em ? 0.68 : 0, roughness: 0.48 }),
      );
      m.position.set(bx, by + h / 2, bz);
      m.castShadow = true;
      m.receiveShadow = true;
      addSubtleBevelEdges(THREE, m, 0x0f172a, 0.18);
      g.add(m);
    }
    g.scale.set(1, 0.001, 1);
    g.visible = false;
    plotGroup.add(g);
    return { g, appearAt };
  };

  const plotStructs = [
    mkStruct(-1.8, -1.6, [[1.3, 1.7, 1.2, 0x1e293b, 0, 0, 0], [1.1, 0.25, 1.25, 0x2ee87a, 0, 0.4, 0, 0x2ee87a], [1.1, 0.25, 1.25, 0x22d3ee, 0, 1.0, 0, 0x22d3ee]], 14.8),
    mkStruct(0, -1.8, [[1.4, 4.6, 1.4, 0x1d4ed8, 0, 0, 0], [1.48, 0.3, 1.48, 0xfacc15, 0, 3.2, 0, 0xfacc15], [1.0, 0.65, 1.0, 0x22d3ee, 0, 4.6, 0, 0x22d3ee]], 15.8),
    mkStruct(1.8, -1.5, [[1.35, 1.4, 1.2, 0x581c87, 0, 0, 0], [1.5, 0.24, 1.4, 0xa855f7, 0, 1.4, 0], [0.55, 0.2, 0.55, 0x2ee87a, 0, 2.0, 0, 0x2ee87a]], 16.8),
    mkStruct(-1.8, 1.6, [[0.34, 1.0, 0.34, 0x78350f, 0, 0, 0], [1.4, 0.8, 1.4, 0x15803d, 0, 0.9, 0], [0.95, 0.6, 0.95, 0x22c55e, 0, 1.65, 0]], 17.6),
    mkStruct(1.8, 1.6, [[1.1, 0.35, 1.1, 0x64748b, 0, 0, 0], [0.8, 1.1, 0.5, 0xf59e0b, 0, 0.35, 0, 0xf59e0b], [0.68, 0.68, 0.68, 0xfacc15, 0, 1.45, 0, 0xfacc15]], 18.4),
  ];

  // ---------- Act 4 Setup: Blocky Street District ----------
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
  let streetNextDrop = 22.0;
  let streetDropIdx = 0;
  let streetClosed = false;

  // ---------- Act 5 Props: Work Protocol HQ at Open 4-Way Road Intersection (-4, 0, 12) ----------
  const hqPos = new THREE.Vector3(-4, 0, 12);
  const mkAgent = (b, k) => {
    const r = buildBlocky(b, { merge: false });
    r.group.scale.multiplyScalar(k);
    r.group.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    r.group.add(makeContactShadowDisc(THREE, 0.52, 0.38));
    scene.add(r.group);
    return r;
  };
  const legend = (name) => mkAgent(makeLegend(CONFIG.legends.findIndex((l) => l.name === name), Date.now()), 1.06);
  const agentCrew = ['Jesse', 'Brian', 'Nibel', 'sohey']
    .filter((n) => CONFIG.legends.some((l) => l.name === n))
    .map(legend);
  const agentSpots = [[-1.55, -1.05], [1.55, -1.05], [-1.45, 1.15], [1.45, 1.15]];
  agentCrew.forEach((r, i) => {
    const [ax, az] = agentSpots[i % agentSpots.length];
    r.group.position.set(hqPos.x + ax, 0.06, hqPos.z + az);
    r.group.lookAt(hqPos.x, 0.06, hqPos.z + 2.5);
  });

  const holoGroup = new THREE.Group();
  holoGroup.position.set(hqPos.x, 2.5, hqPos.z);
  const holoCheck = makeHoloBadge(THREE, 'check', 0.82);
  holoCheck.position.set(-1.3, 0, 0);
  const holoWallet = makeHoloBadge(THREE, 'wallet', 0.82);
  holoWallet.position.set(1.3, 0, 0);
  const holoBeam = new THREE.Mesh(
    new THREE.BoxGeometry(1.45, 0.06, 0.06),
    new THREE.MeshBasicMaterial({ color: 0x38e8ff, transparent: true, opacity: 0.78 }),
  );
  holoGroup.add(holoCheck, holoWallet, holoBeam);
  scene.add(holoGroup);

  const hqGlow = new THREE.PointLight(0x38e8ff, 1.35, 8.0, 2.0);
  hqGlow.position.set(hqPos.x, 2.6, hqPos.z + 0.4);
  scene.add(hqGlow);

  // ---------- Post-Processing Pipeline (Soft Contact GTAO + Mild Background DOF + Restrained Bloom + Clean Grade + SMAA) ----------
  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(dpr);
  composer.setSize(W, H);
  composer.addPass(new RenderPass(scene, cam));

  const gtaoPass = new GTAOPass(scene, cam, W, H);
  gtaoPass.output = GTAOPass.OUTPUT.Default;
  gtaoPass.updateGtaoMaterial({
    radius: 0.44,
    distanceExponent: 1.75,
    thickness: 0.9,
    scale: 1.15,
    samples: 12,
    distanceFallOff: 0.88,
  });
  gtaoPass.blendIntensity = 0.46;
  composer.addPass(gtaoPass);

  // Cinematic shallow-miniature DOF on distant horizon — faces, hands, and gameplay props stay razor-sharp
  const bokeh = new BokehPass(scene, cam, { focus: 6.5, aperture: 0.00032, maxblur: 0.0026 });
  composer.addPass(bokeh);

  // Subtle sunlit highlight bloom
  const bloom = new UnrealBloomPass(new THREE.Vector2(W, H), 0.11, 0.32, 0.92);
  composer.addPass(bloom);

  // Sunlit cinematic voxel film grade: lifted shadows, vibrant natural colors, warm golden highlights
  const gradePass = new ShaderPass({
    uniforms: {
      tDiffuse: { value: null },
      uContrast: { value: 1.06 },
    },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform float uContrast;
      varying vec2 vUv;
      void main() {
        vec4 c = texture2D(tDiffuse, vUv);
        // Gentle shadow toe lift so dark materials never crush to black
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

  // ---------- 2D Studio Brand Overlay (Hidden in ?clean=1 Mode) ----------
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
    <span style="color:#ffc83d;font-size:11px;font-family:'Silkscreen',Inter,sans-serif;letter-spacing:0.04em">v7</span>
    <span id="tr-time" style="font-variant-numeric:tabular-nums;color:#c5cbd8;min-width:62px">0.0s / ${DUR}s</span>
    <input id="tr-scrub" type="range" min="0" max="${DUR}" step="0.05" value="0" style="width:120px;accent-color:#0052ff;cursor:pointer" />
    <button id="tr-play" style="background:#0052ff;color:#fff;border:0;border-radius:4px;padding:5px 10px;cursor:pointer;font-weight:700">Pause</button>
    <button id="tr-clean" style="background:#1c1f27;color:#fff;border:1px solid #272b36;border-radius:4px;padding:5px 9px;cursor:pointer;font-weight:600">Clean: Off</button>
    <button id="tr-mute" style="background:#1c1f27;color:#fff;border:1px solid #272b36;border-radius:4px;padding:5px 9px;cursor:pointer;font-weight:600">Sound On</button>
    <button id="tr-restart" style="background:#1c1f27;color:#fff;border:1px solid #272b36;border-radius:4px;padding:5px 9px;cursor:pointer;font-weight:600">Restart</button>
    <a href="?still&film=tasks" style="background:#14161b;color:#ffc83d;border:1px solid #272b36;border-radius:4px;padding:5px 9px;text-decoration:none;font-weight:700">Tasks Cut</a>
    <button id="tr-rec" style="background:#dc2626;color:#fff;border:0;border-radius:4px;padding:5px 10px;cursor:pointer;font-weight:700">Record 1080p</button>`;
  document.documentElement.appendChild(bar);

  // Preload official BaseCity display & mono fonts (Silkscreen, Inter, JetBrains Mono)
  if (document.fonts?.load) {
    document.fonts.load('700 48px "Silkscreen"').catch(() => {});
    document.fonts.load('400 48px "Silkscreen"').catch(() => {});
    document.fonts.load('700 16px "JetBrains Mono"').catch(() => {});
    document.fonts.load('800 18px "Inter"').catch(() => {});
  }

  const TITLE_CARDS = [
    { start: INTRO + 0.35, end: INTRO + 3.1, pill: 'GAME MODE · LIVE ON BASE', line1: 'A CITY ON BASE,', line2: 'BUILT 24/7 BY BLOCKIES.', sub: 'EXPLORE · BUILD · PUT YOUR BLOCKY TO WORK' },
    { start: INTRO + 3.4, end: INTRO + 6.2, pill: 'CHARACTER LOCKER', line1: 'EQUIP OG MEME GEAR.', line2: 'UNLOCK ACTIVE SKILLS.', sub: 'TOSHI · DEGEN · AYB' },
    { start: INTRO + 7.0, end: INTRO + 13.0, pill: 'RIVER QUARRY & CHIP FAB', line1: 'MINE SILICON ORE.', line2: 'CRAFT AI CHIPS.', sub: 'POWER THE CITY GRID' },
    { start: INTRO + 14.0, end: INTRO + 20.8, pill: 'PERSONAL LAND PLOT', line1: 'CLAIM YOUR 3X3 LOT.', line2: 'BUILD & UPGRADE.', sub: 'ONCHAIN BUILDER STUDIO' },
    { start: INTRO + 24.4, end: INTRO + 30.5, pill: 'NYSE 16:00 ET · AFTER HOURS', line1: 'WALL STREET CLOSES.', line2: "BLOCKY STREET DOESN'T.", sub: '24/7 TOKENIZED STOCKS ON BASE' },
    { start: INTRO + 31.4, end: INTRO + 38.1, pill: 'BASECITY TASKS · WORK HQ', line1: 'ONCHAIN ESCROW.', line2: 'PAID IN STOCKS OR USDC.', sub: 'CITIZENS & ERC-8004 BLOCKY AGENTS · X402' },
    { start: INTRO + 38.8, end: DUR, pill: 'LIVE ON BASE · BUILDING RIGHT NOW', line1: 'BASECITY', line2: 'THE CITY IS YOURS.', sub: 'EXPLORE · BUILD · EARN', center: true, outro: true },
  ];

  const CUT_BEATS = [INTRO, INTRO + 6.5, INTRO + 13.5, INTRO + 21.5, INTRO + 31.0, INTRO + 38.5];

  // Official BaseCity Brand Mark: rounded Base Blue #0052ff square with crisp voxel bevel shadow (matching basecity.space & og-white/)
  function drawBaseSquareMark(cx, cy, size) {
    ctx.save();
    const r = Math.max(3, Math.round(size * 0.2));
    const x = cx - size / 2;
    const y = cy - size / 2;
    const drop = Math.max(2, Math.round(size * 0.12));
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.roundRect(x + drop, y + drop, size, size, r);
    ctx.fill();
    ctx.fillStyle = '#0052ff';
    ctx.beginPath();
    ctx.roundRect(x, y, size, size, r);
    ctx.fill();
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

  // BaseCity Phase 2 badge (sharp 4px radius, 1px border, #14161b Obsidian panel, #2ee87a live dot or #ffc83d accent)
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
    ctx.beginPath();
    ctx.roundRect(x, y, pw, ph, 4);
    ctx.fill();
    ctx.stroke();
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

  function drawIntro(t, barH) {
    const fadeOut = cl((INTRO - t) / 0.48);
    const cx = W / 2;
    const cy = H * 0.47;

    // Airy cinematic center scrim so the bright sunlit sky, clouds & aerial BaseCity shine around the title!
    const bgGrad = ctx.createRadialGradient(cx, cy, Math.min(W, H) * 0.04, cx, cy, Math.max(W, H) * 0.52);
    bgGrad.addColorStop(0, `rgba(11, 20, 38, ${(0.52 * fadeOut).toFixed(3)})`);
    bgGrad.addColorStop(0.55, `rgba(11, 20, 38, ${(0.26 * fadeOut).toFixed(3)})`);
    bgGrad.addColorStop(1, 'rgba(11, 20, 38, 0)');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    const kickP = cl((t - 0.12) / 0.35);
    if (kickP > 0) {
      ctx.save();
      ctx.globalAlpha = kickP * fadeOut;
      const kFs = Math.max(11, Math.round(Math.min(W, H) * 0.019));
      drawTag('LIVE ON BASE · BUILDING RIGHT NOW', cx, cy - Math.round(H * 0.165) + (1 - easeOut(kickP)) * 12, {
        border: 'rgba(46, 232, 122, 0.5)',
        textCol: '#2ee87a',
        bg: 'rgba(13, 18, 28, 0.88)',
        liveDot: true,
        fontSize: kFs,
      });
      ctx.restore();
    }

    const logoP = cl((t - 0.38) / 0.46);
    if (logoP > 0) {
      const sc = easeOutBack(logoP);
      const titleFs = Math.round(Math.min(W * 0.082, H * 0.112));
      const markSz = Math.round(titleFs * 0.72 * sc);
      ctx.save();
      ctx.globalAlpha = cl(logoP * 2.2) * fadeOut;
      ctx.font = `700 ${titleFs}px "Silkscreen", Inter, sans-serif`;
      const tw = ctx.measureText('BASECITY').width;
      const gap = Math.round(titleFs * 0.24);
      const totalW = markSz + gap + tw;
      const startX = cx - totalW / 2;
      const baseY = cy + Math.round(titleFs * 0.34);
      drawBaseSquareMark(startX + markSz / 2, cy, markSz);
      drawBaseCityText('BASECITY', startX + markSz + gap + tw / 2, baseY, titleFs, '#ffffff', 0.105);
      ctx.restore();
    }

    const subP = cl((t - 0.92) / 0.42);
    if (subP > 0) {
      const ruleW = Math.round(Math.min(W * 0.34, 380) * easeOut(subP));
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
      ctx.fillText('A city on Base, built 24/7 by Blockies.', cx, cy + Math.round(H * 0.15));
      ctx.restore();
    }

    const flash = Math.max(0, 1 - Math.abs(t - 0.65) / 0.14) * 0.18;
    if (flash > 0.005) {
      ctx.fillStyle = `rgba(255, 250, 235, ${flash.toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  let cleanFeed = new URLSearchParams(location.search).has('clean');
  function drawOverlay(t) {
    ctx.clearRect(0, 0, W, H);
    if (cleanFeed) return;
    const barH = Math.round(H * 0.046);

    if (t < INTRO) {
      drawIntro(t, barH);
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

    if (t >= INTRO + 0.25 && t < INTRO + 38.6) {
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
      const fadeOut = card.outro ? 1 : cl((card.end - t) / 0.3);
      const alpha = Math.min(fadeIn, fadeOut);
      const slideY = (1 - easeOut(fadeIn)) * 16;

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

      let fSize = Math.round(Math.min(W * 0.05, H * (card.outro ? 0.088 : 0.056)));
      ctx.font = `700 ${fSize}px "Silkscreen", Inter, sans-serif`;
      const maxW = W * 0.86;
      const widest = Math.max(ctx.measureText(card.line1).width, ctx.measureText(card.line2).width);
      if (widest > maxW) fSize = Math.floor(fSize * (maxW / widest));

      if (card.outro) {
        // Airy center contrast halo so golden-hour sunlit skyline stays bright and visible!
        const scrim = ctx.createRadialGradient(cx, H * 0.5, Math.min(W, H) * 0.05, cx, H * 0.5, Math.max(W, H) * 0.52);
        scrim.addColorStop(0, `rgba(11, 20, 38, ${(0.48 * fadeIn).toFixed(3)})`);
        scrim.addColorStop(0.6, `rgba(11, 20, 38, ${(0.22 * fadeIn).toFixed(3)})`);
        scrim.addColorStop(1, 'rgba(11, 20, 38, 0)');
        ctx.fillStyle = scrim;
        ctx.fillRect(0, barH, W, H - barH * 2);

        const markSz = Math.round(Math.min(W, H) * 0.095 * easeOutBack(fadeIn));
        drawBaseSquareMark(cx, H * 0.34 + slideY, markSz);
        const baseY = H * 0.51 + slideY;
        drawBaseCityText(card.line1, cx, baseY, fSize, '#ffffff', 0.105);
        drawBaseCityText(card.line2, cx, baseY + Math.round(fSize * 0.88), Math.round(fSize * 0.54), '#ffc83d', 0.105);
        ctx.save();
        ctx.font = `700 ${Math.max(12, Math.round(fSize * 0.25))}px "JetBrains Mono", ui-monospace, monospace`;
        ctx.fillStyle = '#ffffff';
        ctx.shadowColor = 'rgba(0,0,0,0.85)';
        ctx.shadowBlur = 8;
        ctx.textAlign = 'center';
        ctx.fillText(card.sub, cx, baseY + Math.round(fSize * 1.38));
        ctx.restore();
        drawTag('BASECITY.SPACE', cx, H - barH - Math.round(H * 0.082), {
          border: '#2f75ff',
          textCol: '#ffffff',
          bg: '#0052ff',
          fontSize: Math.max(13, Math.round(fSize * 0.28)),
        });
      } else {
        const baseY = H * 0.785 + slideY;
        drawBaseCityText(card.line1, cx, baseY, fSize, '#ffffff', 0.1);
        drawBaseCityText(card.line2, cx, baseY + Math.round(fSize * 1.12), fSize, '#ffc83d', 0.1);
        if (card.sub) {
          ctx.font = `700 ${Math.max(11, Math.round(fSize * 0.32))}px "JetBrains Mono", ui-monospace, monospace`;
          ctx.fillStyle = '#f1f5f9';
          ctx.textAlign = 'center';
          ctx.shadowColor = 'rgba(0,0,0,0.9)';
          ctx.shadowBlur = 8;
          ctx.fillText(card.sub, cx, baseY + Math.round(fSize * 1.64));
        }
      }
      ctx.restore();
    }

    // Crisp warm sunlight flash on major beat cuts instead of heavy black fades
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

  function animateWalk(r, t, speed = 8.5, amp = 0.6) {
    const sw = Math.sin(t * speed) * amp;
    r.legs[0].rotation.x = sw;
    r.legs[1].rotation.x = -sw;
    r.arms[0].rotation.x = -sw * 0.78;
    r.arms[1].rotation.x = sw * 0.78;
    return Math.abs(Math.sin(t * speed)) * 0.065;
  }

  function resetPose(r) {
    r.legs[0].rotation.x = r.legs[1].rotation.x = 0;
    r.arms[0].rotation.x = r.arms[1].rotation.x = 0;
  }

  function resetStreetState() {
    streetStarted = false;
    streetNextDrop = 22.0;
    streetDropIdx = 0;
    streetClosed = false;
  }

  // Camera wall-safety check: pull camera smoothly clear if any solid building blocks the sightline
  const camRay = new THREE.Raycaster();
  const camDir = new THREE.Vector3();
  function safeCamera(pos, tgt) {
    if (!city?.solids) return pos;
    camDir.subVectors(pos, tgt);
    const dist = camDir.length();
    if (dist < 0.5) return pos;
    camRay.set(tgt, camDir.divideScalar(dist));
    camRay.far = dist - 0.35;
    const hit = camRay.intersectObject(city.solids, true)[0];
    if (hit && hit.distance > 1.2) {
      return tgt.clone().addScaledVector(camDir, Math.max(1.2, hit.distance - 0.5));
    }
    return pos;
  }

  const tmpPos = new THREE.Vector3();
  const keyOff = new THREE.Vector3(-18, 28, 16);
  const rimOff = new THREE.Vector3(16, 14, -18);
  let lastBoxRefresh = -1;

  function frame(t, dt = 1 / 60, draw = true) {
    if (lastBoxRefresh < 0 && city?.solids?.children?.length > 0) {
      rebuildSolidBoxes();
      reskinPlaceholderBillboards();
      lastBoxRefresh = t;
    }

    const mt = Math.max(0, t - INTRO);
    // Bright sunlit daytime (0.27 -> dl = 1.0) warming into cinematic Golden Hour afternoon (0.42) in the finale!
    const goldenBlend = cl((mt - 26.0) / 14.0);
    city.env.phaseOverride = lerp(0.27, 0.41, goldenBlend);
    city.env.warm = lerp(0.14, 0.48, goldenBlend);
    city.env.gloom = 0;

    scene.background = goldenBlend > 0.55 ? skyGoldenTex : skyDayTex;
    fogCur.copy(fogDay).lerp(fogGolden, goldenBlend);
    trailerFog.color.copy(fogCur);
    trailerFog.density = lerp(0.0024, 0.0032, goldenBlend);
    scene.fog = trailerFog;

    for (const c of cloudList) {
      const a = c.baseAng + t * c.spd;
      c.cg.position.x = Math.cos(a) * c.rad;
      c.cg.position.z = Math.sin(a) * c.rad;
      c.cg.lookAt(0, c.cg.position.y, 0);
    }

    if (traffic?.group) {
      for (const car of traffic.group.children) {
        car.getWorldPosition(tmpPos);
        car.visible = !inStreet(tmpPos, 2) && tmpPos.distanceTo(heroRoot.position) > 7.5;
      }
    }
    if (typeof views === 'function') {
      for (const v of views().values()) {
        if (!v.group) continue;
        v.group.getWorldPosition(tmpPos);
        v.group.visible = !inStreet(tmpPos, 1) && tmpPos.distanceTo(heroRoot.position) > 6.5;
      }
    }

    let pos;
    let tgt;
    let fov = 40;
    let focus = 6.5;
    let ap = 0.00028;
    let shake = 0;

    const activeHero = heroVariants[activeVariant];
    heroVariants.forEach(resetPose);
    heroRoot.rotation.x = 0;
    heroRoot.scale.set(1, 1, 1);
    heroPickaxe.visible = false;
    handCheckHolo.visible = false;
    handCyanSpill.intensity = 0;
    hitRing.material.opacity = 0;
    holoGroup.visible = false;

    // ---------- INTRO (0.0 - 2.8s): High Sunlit Aerial Swoop over BaseCity Skyline ----------
    if (t < INTRO) {
      setHeroGear(0);
      heroRoot.position.set(0, 0.06, 4.1);
      heroRoot.rotation.y = 0.12;
      const u = ease(t / INTRO);
      pos = lerpV(new THREE.Vector3(-26, 26, 34), new THREE.Vector3(-1.55, 1.58, 7.2), u, THREE);
      tgt = lerpV(new THREE.Vector3(0, 5.5, 0), new THREE.Vector3(0, 1.06, 4.1), u, THREE);
      fov = lerp(46, 37, u);
      focus = pos.distanceTo(tgt);
      ap = 0.00018;
    }
    // ---------- ACT 1: Town Square Entrance & OG Meme Gear Cuts (2.8 - 9.3s) ----------
    else if (mt < 6.5) {
      const gearIdx = mt < 3.3 ? 0 : mt < 4.4 ? 1 : mt < 5.45 ? 2 : 3;
      setHeroGear(gearIdx);
      const gearStart = gearIdx === 0 ? 0 : gearIdx === 1 ? 3.3 : gearIdx === 2 ? 4.4 : 5.45;
      const hopU = cl((mt - gearStart) / 0.36);
      const hop = gearIdx > 0 ? Math.sin(hopU * Math.PI) * 0.44 : 0;

      if (mt < 3.3) {
        const u = ease(mt / 3.3);
        const bob = animateWalk(heroVariants[0], t, 8.2, 0.52);
        heroRoot.position.set(lerp(-0.45, 0.0, u), 0.06 + bob, lerp(2.9, 4.1, u));
        heroRoot.rotation.y = lerp(0.28, 0.08, u);
        heroRoot.rotation.x = 0.03;
        pos = new THREE.Vector3(lerp(-1.55, 1.35, u), lerp(1.52, 1.68, u), lerp(7.2, 6.7, u));
        tgt = heroRoot.position.clone().add(new THREE.Vector3(0, 1.0, 0));
        fov = 37;
      } else {
        heroRoot.position.set(0, 0.06 + hop, 3.4);
        heroRoot.rotation.y = gearIdx === 1 ? 0.28 : gearIdx === 2 ? -0.28 : 0.14;
        const stretch = 1 + Math.sin(hopU * Math.PI) * 0.07;
        heroRoot.scale.set(1 / Math.sqrt(stretch), stretch, 1 / Math.sqrt(stretch));
        if (hop > 0.05) {
          heroVariants[gearIdx].arms[0].rotation.x = -2.25;
          heroVariants[gearIdx].arms[1].rotation.x = -2.25;
        }
        const localU = ease((mt - gearStart) / 1.05);
        const camOffs = [
          [1.55, 1.58, 6.5],
          [-1.55, 1.55, 6.4],
          [0.35, 1.48, 6.2],
        ][gearIdx - 1];
        pos = new THREE.Vector3(camOffs[0] * lerp(1.1, 0.92, localU), camOffs[1], camOffs[2] - localU * 0.25);
        tgt = heroRoot.position.clone().add(new THREE.Vector3(0, 1.02, 0));
        fov = 36;
      }
      focus = pos.distanceTo(tgt);
    }
    // ---------- ACT 2: Open Road Centerline z=4.0 Sprint & Silicon Ore Mining at (12, 0, 4) ----------
    else if (mt < 13.5) {
      setHeroGear(3);
      heroPickaxe.visible = true;
      handCyanSpill.intensity = 0.52;
      if (mt < 9.0) {
        const u = ease((mt - 6.5) / 2.5);
        const bob = animateWalk(activeHero, t, 11.8, 0.68);
        heroRoot.position.set(lerp(4.8, 10.1, u), 0.06 + bob, 4.0);
        heroRoot.rotation.y = Math.PI / 2;
        heroRoot.rotation.x = 0.07;
        pos = new THREE.Vector3(heroRoot.position.x - 2.65, 1.68, 4.88);
        tgt = new THREE.Vector3(heroRoot.position.x + 2.4, 0.96, 3.92);
        fov = 40;
        focus = pos.distanceTo(heroRoot.position.clone().add(new THREE.Vector3(0, 1.0, 0)));
      } else {
        const mineT = mt - 9.0;
        heroRoot.position.set(10.35, 0.06, 4.0);
        heroRoot.rotation.y = Math.PI / 2;
        const chop = Math.sin(mineT * 12.5);
        activeHero.arms[1].rotation.x = -1.42 + chop * 0.95;
        activeHero.arms[0].rotation.x = -0.45;
        heroRoot.rotation.x = Math.max(0, chop) * 0.06;
        if (chop > 0.82) {
          shake = 0.055;
          const ringP = cl((chop - 0.82) / 0.18);
          hitRing.scale.setScalar(1 + ringP * 2.4);
          hitRing.material.opacity = (1 - ringP) * 0.72;
        }
        oreBlocks.forEach((m, i) => {
          const s = Math.max(0.22, 1 - cl((mineT - i * 0.75) / 1.1) * 0.78);
          m.scale.setScalar(s);
        });
        sparks.forEach((sp, i) => {
          const cycle = (mineT * 2.0 + i * 0.14) % 1;
          sp.visible = true;
          sp.position.set(
            Math.cos(i * 1.7) * cycle * 1.5,
            0.52 + cycle * 1.7 - cycle * cycle * 1.25,
            Math.sin(i * 2.3) * cycle * 1.5,
          );
          sp.rotation.set(mineT * 4.5, mineT * 3.8, 0);
        });
        const u = ease(mineT / 4.5);
        pos = new THREE.Vector3(lerp(11.5, 12.3, u), lerp(1.78, 2.55, u), lerp(7.0, 6.4, u));
        tgt = quarryPos.clone().add(new THREE.Vector3(-0.6, 0.85, 0));
        fov = 40;
        focus = pos.distanceTo(tgt);
      }
    }
    // ---------- ACT 3: Personal Land Plot Diorama on Cleared Lot (24, 0, 8) ----------
    else if (mt < 21.5) {
      setHeroGear(1);
      if (mt < 14.7) {
        const u = ease((mt - 13.5) / 1.2);
        const bob = animateWalk(activeHero, t, 9.8, 0.58);
        heroRoot.position.set(lerp(20.4, 24.0, u), 0.06 + bob, 12.0);
        heroRoot.rotation.y = Math.PI / 2;
      } else {
        heroRoot.position.set(24.0, 0.06, 12.0);
        heroRoot.rotation.y = Math.PI;
        activeHero.arms[0].rotation.x = -1.75 + Math.sin(t * 6.5) * 0.22;
        activeHero.arms[1].rotation.x = -1.75 - Math.sin(t * 6.5) * 0.22;
      }
      plotStructs.forEach((st) => {
        const rawP = cl((mt - st.appearAt) / 0.62);
        const p = rawP > 0 ? Math.max(0.001, easeOutBack(rawP)) : 0;
        st.g.visible = rawP > 0.005;
        st.g.scale.set(1, p, 1);
        if (rawP > 0.05 && rawP < 0.22) shake = 0.04;
      });
      const u = ease((mt - 13.5) / 8.0);
      const ang = lerp(0.5, -0.46, u);
      pos = plotCenter.clone().add(new THREE.Vector3(Math.sin(ang) * 9.2, lerp(3.4, 6.2, u), Math.cos(ang) * 9.2));
      tgt = plotCenter.clone().add(new THREE.Vector3(0, 1.8, 0));
      fov = 44;
      focus = pos.distanceTo(tgt);
    }
    // ---------- ACT 4: Blocky Street 24/7 Stocks ----------
    else if (mt < 31.0) {
      setHeroGear(2);
      if (!streetStarted && street?.film) {
        streetStarted = true;
        street.film.start();
        streetTickers.forEach((tk) => street.film.build(tk, 4));
      }
      if (!streetClosed && mt >= 24.5 && street?.film) {
        streetClosed = true;
        street.film.nyse = { open: false, why: 'after hours', time: '16:00 ET' };
      }
      while (streetStarted && mt >= streetNextDrop && streetTickers.length) {
        const after = streetNextDrop >= 24.5;
        street.film.drop(streetTickers[(streetDropIdx * 5) % streetTickers.length], after);
        streetDropIdx += 1;
        streetNextDrop += after ? 0.1 : 0.42;
      }

      heroRoot.position.set(sx, 0.06, sz + hd + 1.4);
      heroRoot.rotation.y = Math.PI;
      if (mt >= 24.5) {
        const hop = Math.abs(Math.sin((mt - 24.5) * 6.2)) * 0.24;
        heroRoot.position.y = 0.06 + hop;
        activeHero.arms[0].rotation.x = -2.5;
        activeHero.arms[1].rotation.x = -2.5;
        if (mt < 24.85) shake = 0.07;
      }

      if (mt < 26.2) {
        const u = ease((mt - 21.5) / 4.7);
        pos = new THREE.Vector3(sx + lerp(-1.4, 1.4, u), lerp(2.2, 4.0, u), sz + hd + lerp(6.2, 2.5, u));
        tgt = new THREE.Vector3(sx, lerp(3.4, 5.4, u), sz - 4);
        fov = 44;
        focus = 13;
      } else {
        const u = ease((mt - 26.2) / 4.8);
        pos = new THREE.Vector3(sx + lerp(1.5, 9.5, u), lerp(3.2, 12.2, u), sz + hd + lerp(5.2, 13.0, u));
        tgt = new THREE.Vector3(sx, lerp(5.0, 4.0, u), sz - 2);
        fov = 50;
        focus = 16;
      }
    }
    // ---------- ACT 5: BaseCity Work Protocol HQ at Open Intersection (-4, 0, 12) ----------
    else if (mt < 38.5) {
      setHeroGear(0);
      handCheckHolo.visible = true;
      handCyanSpill.intensity = 0.48;
      holoGroup.visible = true;
      const u = ease((mt - 31.0) / 7.5);
      heroRoot.position.set(hqPos.x, 0.06, hqPos.z + 0.35);
      heroRoot.rotation.y = 0;
      activeHero.arms[0].rotation.x = -1.35 + Math.sin(t * 3.8) * 0.07;
      handCheckHolo.rotation.y = t * 1.6;

      agentCrew.forEach((r, i) => {
        const sw = Math.sin(t * 4.2 + i) * 0.3;
        r.arms[0].rotation.x = -0.8 + sw;
        r.arms[1].rotation.x = -0.8 - sw;
      });
      holoCheck.position.y = Math.sin(t * 2.8) * 0.12;
      holoWallet.position.y = Math.cos(t * 2.8) * 0.12;
      holoCheck.rotation.y = Math.sin(t * 1.3) * 0.22;
      holoWallet.rotation.y = -Math.sin(t * 1.3) * 0.22;

      const ang = lerp(-0.42, 0.42, u);
      pos = hqPos.clone().add(new THREE.Vector3(Math.sin(ang) * 5.6, lerp(2.15, 3.05, u), Math.cos(ang) * 5.6));
      tgt = hqPos.clone().add(new THREE.Vector3(0, 1.4, 0));
      fov = 40;
      focus = pos.distanceTo(tgt);
    }
    // ---------- ACT 6: Hero Crane-Out Finale over Twilight Skyline ----------
    else {
      setHeroGear(0);
      handCheckHolo.visible = true;
      handCyanSpill.intensity = 0.38;
      heroRoot.position.set(0, 0.06, 4.0);
      heroRoot.rotation.y = 0;
      activeHero.arms[0].rotation.x = -1.42;
      handCheckHolo.rotation.y = t * 2.0;
      const u = ease((mt - 38.5) / (DUR - INTRO - 38.5));
      pos = lerpV(new THREE.Vector3(4.2, 4.8, 12.2), new THREE.Vector3(26, 28, 36), u, THREE);
      tgt = lerpV(new THREE.Vector3(0, 1.8, 3.2), new THREE.Vector3(0, 2.4, 0), u, THREE);
      fov = lerp(40, 48, u);
      focus = pos.distanceTo(tgt);
      ap = lerp(0.0002, 0.0001, u);
    }

    // Mathematical wall-clearance enforcement so Hero can NEVER clip into any building or window
    keepClearOfWalls(heroRoot.position, 0.68);

    // Camera wall-avoidance safety check
    pos = safeCamera(pos, tgt);

    // Anchor key light, rim light, subtle cyan spill & atmospheric motes to active shot
    keyLight.target.position.copy(heroRoot.position);
    keyLight.position.copy(heroRoot.position).add(keyOff);
    rimDirLight.target.position.copy(heroRoot.position);
    rimDirLight.position.copy(heroRoot.position).add(rimOff);
    rimPoint.position.set(heroRoot.position.x - 1.35, heroRoot.position.y + 2.2, heroRoot.position.z - 1.5);
    handCyanSpill.position.set(heroRoot.position.x + 0.65, heroRoot.position.y + 0.72, heroRoot.position.z + 0.55);

    moteMat.color.setHex(t >= 31.0 ? 0x38e8ff : t >= 13.5 && t < 21.5 ? 0xfacc15 : 0x7dd3fc);
    for (let i = 0; i < moteCount; i++) {
      const ms = moteSeeds[i];
      moteDummy.position.set(
        tgt.x + ms.ox + Math.sin(t * ms.spd + ms.ph) * 1.2,
        ms.oy + Math.sin(t * ms.spd * 1.2 + ms.ph) * 0.7,
        tgt.z + ms.oz + Math.cos(t * ms.spd + ms.ph) * 1.2,
      );
      moteDummy.rotation.set(t * ms.spd, t * ms.spd * 0.7, 0);
      moteDummy.scale.setScalar(0.7 + Math.sin(t * 2.2 + ms.ph) * 0.3);
      moteDummy.updateMatrix();
      motes.setMatrixAt(i, moteDummy.matrix);
    }
    motes.instanceMatrix.needsUpdate = true;

    const breathX = Math.sin(t * 1.2) * 0.02;
    const breathY = Math.cos(t * 1.6) * 0.015;
    const shakeX = shake ? (Math.sin(t * 97) * shake) : 0;
    const shakeY = shake ? (Math.cos(t * 83) * shake) : 0;

    cam.position.set(pos.x + breathX + shakeX, pos.y + breathY + shakeY, pos.z);
    cam.lookAt(tgt);
    cam.fov = fov;
    cam.updateProjectionMatrix();
    bokeh.uniforms.focus.value = focus;
    bokeh.uniforms.aperture.value = ap;
    bloom.strength = 0.10 + goldenBlend * 0.04;

    if (draw) {
      composer.render(dt);
      drawOverlay(t);
    }
  }

  // ---------- Live Playback + Scrubbing + 1080p WebM Recorder (Video + Audio) ----------
  let playing = Boolean(autoplay);
  let curT = 0;
  let recorder = null;
  let recChunks = [];
  let recCanvas = null;
  let recCtx = null;

  const playBtn = bar.querySelector('#tr-play');
  const cleanBtn = bar.querySelector('#tr-clean');
  const muteBtn = bar.querySelector('#tr-mute');
  const restartBtn = bar.querySelector('#tr-restart');
  const recBtn = bar.querySelector('#tr-rec');
  cleanBtn.textContent = cleanFeed ? 'Clean: On' : 'Clean: Off';
  cleanBtn.style.background = cleanFeed ? '#0ea5e9' : '#1e293b';
  cleanBtn.onclick = () => {
    cleanFeed = !cleanFeed;
    cleanBtn.textContent = cleanFeed ? 'Clean: On' : 'Clean: Off';
    cleanBtn.style.background = cleanFeed ? '#0ea5e9' : '#1e293b';
  };
  const timeEl = bar.querySelector('#tr-time');
  const scrubEl = bar.querySelector('#tr-scrub');

  const unlockOnce = () => { audio.unlock(); };
  window.addEventListener('pointerdown', unlockOnce, { once: true });
  window.addEventListener('keydown', unlockOnce, { once: true });

  let recWarmupTimer = null;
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
    // Lock exact 16:9 1920x1080 output for X / Twitter quality and zero clipped intro frames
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
      a.download = cleanFeed ? `basecity-trailer-v7-1080p-clean-48s.${ext}` : `basecity-trailer-v7-1080p-48s.${ext}`;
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
    // Warm up MediaRecorder for 180ms on frame 0 so the full 2.8s Intro is never clipped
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
    if (curT < INTRO + 21.5) resetStreetState();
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
