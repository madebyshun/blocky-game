// How a hit feels, in one place. Each combat event has a profile: how long the world stops (hit stop, seconds),
// how much it shakes the camera (trauma, 0..1, the shake is trauma squared), how the camera is kicked along the
// hit, how long the phone buzzes (ms), how long the avatar blinks and, for the biggest moment only, a slow motion.
// Change the numbers here and play: nothing in this file changes who wins. The player's own switches
// (shake, flashes, vibration) scale or silence these, never the rules.
export const FEEL = {
  hitLight: { stop: 0.04, trauma: 0.12 }, //                         2 frames at 60 fps
  hitCrit: { stop: 0.07, trauma: 0.22, kick: 0.1, buzz: 10 },
  hitHeavy: { stop: 0.09, trauma: 0.3, kick: 0.16, buzz: 14 }, //    a spin, a skill, a charged shot
  kill: { stop: 0.05, trauma: 0.15 }, //                             many a minute: kept short
  killElite: { stop: 0.14, trauma: 0.5, buzz: 30 },
  killBoss: { stop: 0.25, trauma: 0.9, buzz: [50, 40, 90], slow: { scale: 0.3, time: 0.6 } },
  hurtLight: { stop: 0.04, trauma: 0.45, kick: 0.25, buzz: 22, blink: 0.5 },
  hurtHeavy: { stop: 0.09, trauma: 0.8, kick: 0.6, buzz: 50, blink: 0.9 }, // a boss, or 20 health and more
  blast: { trauma: 0.35 }, //                                        a pound, a mite, a volatile body
  slam: { stop: 0.07, trauma: 0.7, buzz: 35 }, //                    The Rugger hits the floor, whether it lands or not
};

const KEY = 'basecity:feel';
const DEFAULTS = { shake: 1, flash: true, buzz: true }; // shake: 1 full, 0.5 low, 0 off
function load() {
  try {
    const j = JSON.parse(localStorage.getItem(KEY) || '{}');
    return { shake: [0, 0.5, 1].includes(j.shake) ? j.shake : DEFAULTS.shake, flash: j.flash !== false, buzz: j.buzz !== false };
  } catch { return { ...DEFAULTS }; }
}
export const feelSettings = load();
// someone who asked their device for less motion starts with a low shake and no flashes
try {
  if (!localStorage.getItem(KEY) && typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) { feelSettings.shake = 0.5; feelSettings.flash = false; }
} catch { /* none */ }
export function setFeel(key, value) {
  feelSettings[key] = value;
  try { localStorage.setItem(KEY, JSON.stringify(feelSettings)); } catch { /* none */ }
}

// a phone's buzz: only where there is one, only when the player left it on
export function buzz(pattern) {
  if (!pattern || !feelSettings.buzz) return;
  try { if (typeof navigator !== 'undefined' && navigator.vibrate && matchMedia('(pointer: coarse)').matches) navigator.vibrate(pattern); } catch { /* none */ }
}

// smooth noise for the camera: a few sines that never line up. It reads as one shove, not as static
export const shakeNoise = (t, seed) => Math.sin(t * 31.7 + seed) * 0.55 + Math.sin(t * 53.3 + seed * 2.7) * 0.3 + Math.sin(t * 97.1 + seed * 5.1) * 0.15;
