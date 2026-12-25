// The glow you play in: lamps, windows, Glitch eyes and every hit bleed a little light (bloom), soft by day and
// strong at night. Looks only. It costs a few extra passes a frame, so it stays off on phones and switches itself
// off for good on a machine that cannot hold the frame rate with it.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const KEY = 'basecity:glow'; // '0' = this machine was too slow for it (or the player turned it off)
const touchy = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
const stored = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const store = (v) => { try { localStorage.setItem(KEY, v); } catch { /* private mode */ } };

// By day the sun already pushes lit walls past white, so only the very brightest things glow; at night the
// threshold drops and the lamps carry the street.
const DAY = { strength: 0.16, threshold: 1.7 };
const NIGHT = { strength: 0.36, threshold: 0.85 };
const SLOW_MS = 30, SLOW_FOR = 4; // slower than ~33 fps for 4 s straight: turn it off

export function createGlow({ renderer, scene, camera }) {
  let on = !touchy && stored() !== '0';
  let composer = null, bloom = null, slowT = 0, avg = 16, w = 0, h = 0, pr = 0;

  function build() {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
    composer = new EffectComposer(renderer, target);
    composer.addPass(new RenderPass(scene, camera));
    bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), DAY.strength, 0.35, DAY.threshold);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
  }

  function fit() {
    const cw = renderer.domElement.width, ch = renderer.domElement.height, p = renderer.getPixelRatio();
    if (cw === w && ch === h && p === pr) return;
    w = cw; h = ch; pr = p;
    composer.setPixelRatio(p);
    composer.setSize(cw / p, ch / p);
  }

  function off(forGood) {
    on = false;
    if (forGood) store('0');
    composer?.dispose();
    composer = null; bloom = null;
  }

  // daylight 0..1 (city.env.daylight), heat 0..1 (a fight nearby)
  function render(dt, daylight = 1, heat = 0) {
    if (!on) { renderer.render(scene, camera); return; }
    try {
      if (!composer) build();
      fit();
      const night = 1 - THREE.MathUtils.clamp(daylight, 0, 1);
      bloom.strength = THREE.MathUtils.lerp(DAY.strength, NIGHT.strength, night) + heat * 0.1;
      bloom.threshold = THREE.MathUtils.lerp(DAY.threshold, NIGHT.threshold, night) - heat * 0.12;
      composer.render(dt);
    } catch (err) {
      console.warn('[glow] off:', err);
      off(true);
      renderer.render(scene, camera);
      return;
    }
    // a tab in the background reports huge frames: those say nothing about the machine
    if (dt > 0 && dt < 0.25) {
      avg += (dt * 1000 - avg) * 0.05;
      slowT = avg > SLOW_MS ? slowT + dt : 0;
      if (slowT > SLOW_FOR) off(true);
    }
  }

  return {
    render,
    get on() { return on; },
    set(v) { if (v) { store('1'); on = !touchy; slowT = 0; avg = 16; } else off(true); },
    pause() { slowT = 0; avg = 16; }, // leaving the game: start the frame-rate watch fresh next time
  };
}
