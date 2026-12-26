// Small synthesized sounds keep the game independent of audio downloads.
export function createStreetAudio() {
  let context, master, engine, engineGain, noise;
  let enabled = true;
  try { enabled = localStorage.getItem('basecity:street-audio') !== 'off'; } catch { /* storage can be disabled */ }

  function unlock() {
    const Audio = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!enabled || !Audio) return;
    if (!context) {
      context = new Audio();
      master = context.createGain();
      master.gain.value = 0.55;
      master.connect(context.destination);

      noise = context.createBuffer(1, Math.ceil(context.sampleRate * 0.18), context.sampleRate);
      const samples = noise.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

      engine = context.createOscillator();
      engine.type = 'sawtooth';
      engine.frequency.value = 34;
      const tone = context.createBiquadFilter();
      tone.type = 'lowpass';
      tone.frequency.value = 146;
      engineGain = context.createGain();
      engineGain.gain.value = 0;
      engine.connect(tone).connect(engineGain).connect(master);
      engine.start();
    }
    if (context.state === 'suspended') context.resume().catch(() => {});
  }

  function drive(speed, running) {
    if (!engine) return;
    const t = context.currentTime;
    engine.frequency.setTargetAtTime(34 + Math.min(speed, 14) * 6, t, 0.09);
    engineGain.gain.setTargetAtTime(enabled && running ? 0.024 + Math.min(speed, 14) * 0.003 : 0, t, 0.07);
  }

  function step(surface, landing = false) {
    if (!enabled || context?.state !== 'running') return;
    const t = context.currentTime;
    const source = context.createBufferSource();
    source.buffer = noise;
    source.playbackRate.value = (landing ? 0.83 : 1) * (0.92 + Math.random() * 0.25);
    const filter = context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = landing ? 460 : surface === 'pavement' ? 780 : 1250;
    const gain = context.createGain();
    gain.gain.setValueAtTime(landing ? 0.26 : 0.16, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    source.connect(filter).connect(gain).connect(master);
    source.onended = () => { source.disconnect(); filter.disconnect(); gain.disconnect(); };
    source.start(t);
    source.stop(t + 0.11);
  }

  let grindOsc, grindGain;

  function ensureGrind() {
    if (!context || grindOsc) return;
    grindOsc = context.createOscillator();
    grindOsc.type = 'triangle';
    grindOsc.frequency.value = 185;
    const bp = context.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1400;
    bp.Q.value = 2.4;
    grindGain = context.createGain();
    grindGain.gain.value = 0;
    grindOsc.connect(bp).connect(grindGain).connect(master);
    grindOsc.start();
  }

  function toneBurst(freqStart, freqEnd, dur, type = 'triangle', vol = 0.16) {
    if (!enabled || context?.state !== 'running') return;
    const t = context.currentTime;
    const osc = context.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), t + dur);
    const g = context.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g).connect(master);
    osc.onended = () => { osc.disconnect(); g.disconnect(); };
    osc.start(t);
    osc.stop(t + dur + 0.01);
  }

  function skateOllie() {
    step('pavement', true);
    toneBurst(190, 420, 0.09, 'triangle', 0.14);
  }

  function skateTrick(kind) {
    if (kind === 'spin') toneBurst(440, 880, 0.14, 'sine', 0.15);
    else toneBurst(340, 680, 0.11, 'triangle', 0.14);
  }

  function skateCoin() {
    toneBurst(660, 1180, 0.11, 'sine', 0.15);
  }

  function skateBank(big = false) {
    toneBurst(520, big ? 1040 : 780, big ? 0.22 : 0.14, 'triangle', big ? 0.2 : 0.15);
  }

  function skateGrind(on) {
    if (!context || context.state !== 'running') return;
    ensureGrind();
    if (!grindGain) return;
    const t = context.currentTime;
    grindGain.gain.setTargetAtTime(enabled && on ? 0.075 : 0, t, 0.03);
    if (on) grindOsc.frequency.setTargetAtTime(175 + Math.random() * 45, t, 0.04);
  }

  const vary = () => 0.93 + Math.random() * 0.14; // a sound never plays twice at the same pitch
  function noiseHit(freq, dur, vol) {
    if (!enabled || context?.state !== 'running') return;
    const t = context.currentTime;
    const source = context.createBufferSource();
    source.buffer = noise;
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    const gain = context.createGain();
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    source.connect(filter).connect(gain).connect(master);
    source.onended = () => { source.disconnect(); filter.disconnect(); gain.disconnect(); };
    source.start(t);
    source.stop(t + dur + 0.01);
  }

  // combat (src/combat.js)
  const fx = {
    swing() { const p = vary(); noiseHit(1800 * p, 0.09, 0.18); toneBurst(320 * p, 140, 0.08, 'triangle', 0.06); },
    shot() { toneBurst(1400, 380, 0.09, 'square', 0.05); },
    zap() { toneBurst(900, 2400, 0.16, 'sawtooth', 0.06); noiseHit(4200, 0.14, 0.1); },
    // pitch moves a little every time, climbs with the combo, and a heavy hit has a low thud under it
    hit(crit, combo = 0, heavy = false) {
      const p = vary() * (1 + Math.min(6, combo) * 0.05);
      noiseHit((crit ? 900 : 650) * p, 0.07, 0.22); toneBurst((crit ? 260 : 200) * p, 90, 0.07, 'square', 0.07);
      if (heavy) toneBurst(120, 46, 0.16, 'sine', 0.16);
    },
    hurt() { const p = vary(); toneBurst(240 * p, 70, 0.22, 'sawtooth', 0.12); noiseHit(380 * p, 0.18, 0.2); },
    kill(big) { const p = vary(); toneBurst((big ? 300 : 520) * p, big ? 60 : 1300 * p, big ? 0.5 : 0.16, 'triangle', 0.12); noiseHit((big ? 300 : 2400) * p, big ? 0.4 : 0.12, 0.16); },
    loot() { toneBurst(880, 1320, 0.08, 'sine', 0.08); },
    dash() { noiseHit(2600, 0.16, 0.14); },
    wave() { toneBurst(220, 440, 0.35, 'triangle', 0.14); setTimeout(() => toneBurst(330, 660, 0.4, 'triangle', 0.12), 180); },
    warn() { toneBurst(140, 120, 0.4, 'sawtooth', 0.08); },
    boom() { toneBurst(110, 38, 0.38, 'sine', 0.2); noiseHit(240, 0.3, 0.22); },
  };

  return {
    fx,
    unlock,
    drive,
    step,
    skateOllie,
    skateTrick,
    skateCoin,
    skateBank,
    skateGrind,
    get enabled() { return enabled; },
    toggle() {
      enabled = !enabled;
      try { localStorage.setItem('basecity:street-audio', enabled ? 'on' : 'off'); } catch { /* optional persistence */ }
      if (enabled) unlock();
      else { drive(0, false); skateGrind(false); }
    },
  };
}
