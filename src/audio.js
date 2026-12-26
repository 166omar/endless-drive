// Engine sound built from how each engine fires. One "wave" is a full engine cycle
// (two crank turns); every cylinder adds an exhaust pulse at its firing point, so the
// layout and firing order shape the tone. No audio files are used.
let ctx = null, engine = null, wind = null;
export let muted = false;

// Firing points as fractions of the cycle, split by exhaust bank [bankA, bankB].
const even = (n, off = 0) => Array.from({ length: n }, (_, i) => (i / n + off) % 1);
const banks = (n, gap) => [even(n / 2), even(n / 2, gap ?? 1 / n)];
// idle/red = real idle and rev limit (rpm). kc = how sharp the pulses are.
// f = exhaust resonances [Hz, dB]. turbo 0-1. rasp = how hard it distorts under load.
export const ENGINES = {
  i3t: { name: 'Inline 3 turbo', fire: [even(3)], idle: 1100, red: 8500, kc: 9, f: [[240, 7], [900, 4]], turbo: 0.8, rasp: 0.7 },
  i4t: { name: 'Inline 4 turbo', fire: [even(4)], idle: 1000, red: 7500, kc: 10, f: [[260, 6], [1100, 4]], turbo: 0.8, rasp: 0.6 },
  i4: { name: 'Inline 4', fire: [even(4)], idle: 950, red: 7800, kc: 13, f: [[300, 6], [1300, 5]], turbo: 0, rasp: 0.7 },
  i4d: { name: 'Inline 4 turbo diesel', fire: [even(4)], idle: 800, red: 4600, kc: 5, f: [[150, 7], [520, 3]], turbo: 0.8, rasp: 0.35 },
  i6t: { name: 'Inline 6 turbo', fire: [even(6)], idle: 950, red: 8000, kc: 11, f: [[280, 6], [1200, 5]], turbo: 0.9, rasp: 0.65 },
  r2t: { name: 'Twin-rotor rotary turbo', fire: [even(4)], idle: 1100, red: 9000, kc: 18, f: [[380, 6], [1800, 7]], turbo: 0.8, rasp: 0.9 },
  i5t: { name: 'Inline 5 turbo', fire: [even(5)], idle: 1000, red: 8000, kc: 11, f: [[300, 7], [1250, 5]], turbo: 0.9, rasp: 0.7 },
  flat4t: { name: 'Flat 4 turbo', fire: [[0, 0.5], [0.31, 0.81]], w: [1, 0.62], idle: 900, red: 7500, kc: 7, f: [[170, 9], [700, 3]], turbo: 0.7, rasp: 0.5 },
  v4t: { name: 'V4 turbo', fire: [[0, 0.5], [0.125, 0.625]], idle: 2000, red: 9000, kc: 10, f: [[280, 6], [1300, 4]], turbo: 0.9, rasp: 0.6 },
  v6: { name: 'V6', fire: banks(6), idle: 1000, red: 8000, kc: 12, f: [[330, 6], [1500, 5]], turbo: 0, rasp: 0.6 },
  v6t: { name: 'V6 twin turbo', fire: banks(6), idle: 900, red: 7500, kc: 9, f: [[250, 6], [1000, 3]], turbo: 0.8, rasp: 0.5 },
  v6d: { name: 'V6 turbo diesel', fire: banks(6), idle: 900, red: 5000, kc: 5, f: [[160, 5], [500, 2]], turbo: 1, rasp: 0.2, quiet: 0.6 },
  flat6: { name: 'Flat 6', fire: banks(6), idle: 950, red: 9000, kc: 16, f: [[420, 7], [1900, 7]], turbo: 0, rasp: 0.85 },
  flat6t: { name: 'Flat 6 turbo', fire: banks(6), idle: 1100, red: 8200, kc: 10, f: [[300, 7], [1200, 4]], turbo: 0.9, rasp: 0.6 },
  // cross-plane V8: uneven pulses in each bank give the burble
  v8: { name: 'V8 cross-plane', fire: [[0, 0.375, 0.625, 0.75], [0.125, 0.25, 0.5, 0.875]], w: [1, 0.5], idle: 800, red: 7400, kc: 8, f: [[150, 9], [620, 5]], turbo: 0, rasp: 0.6 },
  v8t: { name: 'V8 cross-plane twin turbo', fire: [[0, 0.375, 0.625, 0.75], [0.125, 0.25, 0.5, 0.875]], w: [1, 0.5], idle: 800, red: 7000, kc: 6, f: [[140, 8], [520, 4]], turbo: 0.7, rasp: 0.5 },
  // flat-plane V8: even pulses, sounds like two fours and revs higher
  v8f: { name: 'V8 flat-plane', fire: banks(8), idle: 1000, red: 9000, kc: 14, f: [[380, 7], [1700, 6]], turbo: 0, rasp: 0.85 },
  v8ft: { name: 'V8 flat-plane twin turbo', fire: banks(8), idle: 1000, red: 8500, kc: 10, f: [[300, 7], [1250, 4]], turbo: 0.85, rasp: 0.65 },
  v10: { name: 'V10', fire: banks(10), idle: 1000, red: 8400, kc: 15, f: [[430, 7], [2000, 7]], turbo: 0, rasp: 0.85 },
  v10u: { name: 'V10 uneven firing', fire: banks(10, 0.075), idle: 1000, red: 8500, kc: 14, f: [[380, 7], [1800, 6]], turbo: 0, rasp: 0.8 },
  v12: { name: 'V12', fire: banks(12), idle: 1000, red: 9000, kc: 16, f: [[460, 6], [2200, 7]], turbo: 0, rasp: 0.8 },
  v12t: { name: 'V12 twin turbo', fire: banks(12), idle: 900, red: 6700, kc: 9, f: [[300, 6], [1200, 3]], turbo: 0.8, rasp: 0.5 },
  w16: { name: 'W16 quad turbo', fire: banks(16), idle: 800, red: 6700, kc: 6, f: [[130, 9], [480, 4]], turbo: 1, rasp: 0.45 },
  r4: { name: 'Four-rotor rotary', fire: [even(12)], idle: 1800, red: 9000, kc: 22, f: [[600, 6], [2600, 9]], turbo: 0, rasp: 1 },
  f8: { name: 'Racing V8 flat-plane', fire: banks(8), idle: 1800, red: 9500, kc: 16, f: [[420, 7], [1900, 7]], turbo: 0, rasp: 0.9 },
  f12: { name: 'Racing 12 cylinder', fire: banks(12), idle: 2500, red: 13000, kc: 20, f: [[560, 6], [2700, 9]], turbo: 0, rasp: 1 },
  f10: { name: 'Racing V10', fire: banks(10), idle: 3500, red: 18500, kc: 22, f: [[650, 6], [3200, 10]], turbo: 0, rasp: 1 },
  f6: { name: 'Racing V6 turbo hybrid', fire: banks(6), idle: 3500, red: 12500, kc: 10, f: [[330, 6], [1400, 4]], turbo: 1, rasp: 0.55, quiet: 0.85 },
  jet: { name: 'Twin turbine', fire: [even(24)], idle: 3000, red: 16000, kc: 20, f: [[700, 6], [3000, 8]], turbo: 1, rasp: 0.6 },
  ev: { name: 'Electric', ev: true },
};

// A car's own voice: its engine type with that car's differences laid over it (src/cars/sounds.js).
export const voiceOf = (key, voice) => (voice ? { ...(ENGINES[key] || ENGINES.v8), ...voice } : ENGINES[key] || ENGINES.v8);

// Harmonic strengths for one engine cycle (used to build the oscillator's wave).
export function engineHarmonics(key, n = 64) {
  const e = typeof key === 'string' ? ENGINES[key] || ENGINES.v8 : key;
  const real = new Float32Array(n + 1), imag = new Float32Array(n + 1);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
  e.fire.forEach((bank, b) => {
    const bw = e.w ? e.w[b] : b === 0 ? 1 : 0.9;
    for (const t0 of bank) {
      // no two cylinders are quite alike: small differences fill in the in-between tones
      const w = bw * (1 + rnd() * 0.22), t = t0 + rnd() * 0.006;
      for (let k = 1; k <= n; k++) {
        const kc = e.kc * (e.red > 9400 ? 0.9 : 0.6); // road engines are mellower than racing ones
      const m = w / Math.sqrt(1 + (k / kc) * (k / kc));
        real[k] += m * Math.cos(2 * Math.PI * k * t);
        imag[k] += m * Math.sin(2 * Math.PI * k * t);
      }
    }
  });
  // `orders`: how loud each crank order is next to the firing order (measured from recordings of the
  // real car, or set by ear). `rest` scales every order that is not listed.
  if (e.orders) {
    const kf = e.fire.reduce((a, b) => a + b.length, 0), ref = Math.hypot(real[kf], imag[kf]) || 1;
    for (let k = 1; k <= n; k++) {
      if (k === kf) continue;
      const want = e.orders[k / 2], mag = Math.hypot(real[k], imag[k]);
      if (want == null) { real[k] *= e.rest ?? 1; imag[k] *= e.rest ?? 1; continue; }
      if (mag > ref * 1e-3) { real[k] *= (want * ref) / mag; imag[k] *= (want * ref) / mag; }
      else { const ph = rnd() * 6.283; real[k] = want * ref * Math.cos(ph); imag[k] = want * ref * Math.sin(ph); }
    }
  }
  return { real, imag };
}

export function setMuted(m) {
  muted = m;
  if (ctx && m) { engine?.master.gain.setTargetAtTime(0, ctx.currentTime, 0.05); wind?.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.05); }
  if (ctx && music) music.out.gain.setTargetAtTime(m ? 0 : MUSIC_VOL, ctx.currentTime, 0.05);
}

function noiseBuffer() {
  const len = ctx.sampleRate * 2;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

// Builds the sound chain on any audio context (the live one or an offline test one).
// Two layers share the firing pattern: a tone, and exhaust "breath" (noise let through
// in a burst at every firing pulse). The breath is what stops it sounding like a buzzer.
export function buildEngine(ac, key, noise, voice) {
  const e = voiceOf(key, voice);
  const master = ac.createGain();
  master.gain.value = 0;
  master.connect(ac.destination);
  const loop = (rate = 1) => { const b = ac.createBufferSource(); b.buffer = noise; b.loop = true; b.playbackRate.value = rate; b.start(); return b; };
  if (e.ev) {
    // electric: a soft low hum with road rush, no piercing whine
    const o = ac.createOscillator(), og = ac.createGain(), lpf = ac.createBiquadFilter();
    o.type = 'triangle';
    og.gain.value = 0.35;
    lpf.type = 'lowpass';
    lpf.frequency.value = 900;
    o.connect(og); og.connect(lpf); lpf.connect(master);
    o.start();
    const n = loop(), nf = ac.createBiquadFilter(), ng = ac.createGain();
    nf.type = 'bandpass'; nf.Q.value = 0.7; ng.gain.value = 0;
    n.connect(nf); nf.connect(ng); ng.connect(master);
    return { e, master, evO: o, evNf: nf, evNg: ng, stop() { o.stop(); n.stop(); master.disconnect(); } };
  }
  const { real, imag } = engineHarmonics(e);
  const wave = ac.createPeriodicWave(real, imag);
  const osc = ac.createOscillator();
  osc.setPeriodicWave(wave);
  osc.start();
  // tone layer
  const drive = ac.createGain(), shaper = ac.createWaveShaper(), tone = ac.createGain();
  const curve = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) { const x = (i / 1023) * 2 - 1; curve[i] = Math.tanh(x * (1 + e.rasp * 1.3)); }
  shaper.curve = curve;
  shaper.oversample = '2x';
  osc.connect(drive); drive.connect(shaper); shaper.connect(tone);
  // breath layer: noise whose loudness follows the firing pulses
  const nz = loop(), nband = ac.createBiquadFilter(), am = ac.createGain(), depth = ac.createGain(), breath = ac.createGain();
  nband.type = 'bandpass';
  nband.Q.value = 0.5;
  am.gain.value = 0;
  nz.connect(nband); nband.connect(am); am.connect(breath);
  osc.connect(depth); depth.connect(am.gain);
  // shared exhaust resonances and tone control
  const mix = ac.createGain();
  tone.connect(mix); breath.connect(mix);
  let node = mix;
  for (const [hz, db] of e.f) {
    const pk = ac.createBiquadFilter();
    pk.type = 'peaking';
    pk.frequency.value = hz;
    pk.Q.value = e.q ?? 1.3;
    pk.gain.value = db * 0.8;
    node.connect(pk);
    node = pk;
  }
  const lp = ac.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = 0.5;
  node.connect(lp);
  lp.connect(master);
  // tiny random speed changes so no two engine cycles are identical
  const jn = loop(0.012), jf = ac.createBiquadFilter(), jg = ac.createGain();
  jf.type = 'lowpass';
  jf.frequency.value = 7;
  jg.gain.value = 0;
  jn.connect(jf); jf.connect(jg); jg.connect(osc.frequency);
  // turbo: an airy rush, not a whistle
  let tf = null, tg = null, tn = null;
  if (e.turbo > 0) {
    tn = loop();
    tf = ac.createBiquadFilter();
    tg = ac.createGain();
    tf.type = 'bandpass';
    tf.Q.value = 2.2;
    tg.gain.value = 0;
    tn.connect(tf); tf.connect(tg); tg.connect(master);
  }
  return { e, master, osc, drive, tone, nband, depth, breath, lp, jg, tf, tg, stop() { osc.stop(); nz.stop(); jn.stop(); tn?.stop(); master.disconnect(); } };
}

// rpm 0-1 within the rev range, throttle 0-1, speedFrac 0-1
export function setEngine(en, t, rpm, throttle, speedFrac, vol = 1) {
  const e = en.e;
  if (e.ev) {
    en.evO.frequency.setTargetAtTime(70 + speedFrac * 520 + throttle * 20, t, 0.08);
    en.evNf.frequency.setTargetAtTime(400 + speedFrac * 1400, t, 0.1);
    en.evNg.gain.setTargetAtTime(0.02 + speedFrac * 0.1 + throttle * 0.03, t, 0.1);
    en.master.gain.setTargetAtTime(vol * (0.03 + throttle * 0.05 + speedFrac * 0.05), t, 0.08);
    return;
  }
  const racing = e.red > 9400;
  const revs = e.idle + rpm * (e.red - e.idle);
  const hz = revs / 120; // one engine cycle per two crank turns
  en.osc.frequency.setTargetAtTime(hz, t, 0.035);
  en.jg.gain.setTargetAtTime(hz * (0.02 + (1 - rpm) * 0.03), t, 0.1);
  en.drive.gain.setTargetAtTime(0.2 + throttle * (0.25 + e.rasp * 0.25), t, 0.05);
  en.tone.gain.setTargetAtTime(racing ? 0.75 : 0.55, t, 0.05);
  en.nband.frequency.setTargetAtTime(300 + revs * 0.12 + throttle * 500, t, 0.06);
  en.depth.gain.setTargetAtTime(0.5 + throttle * 0.9, t, 0.05);
  en.breath.gain.setTargetAtTime((e.breath ?? 1) * (racing ? 0.5 : 0.9) * (0.35 + throttle * 0.65), t, 0.05);
  en.lp.frequency.setTargetAtTime((e.bright ?? 1) * (320 + revs * (racing ? 0.4 : 0.22) + throttle * (700 + e.rasp * (racing ? 2600 : 1100))), t, 0.05);
  if (en.tf) {
    en.tf.frequency.setTargetAtTime(1800 + rpm * 2600, t, 0.15);
    en.tg.gain.setTargetAtTime(e.turbo * throttle * rpm * 0.02, t, throttle > 0 ? 0.3 : 0.06);
  }
  en.master.gain.setTargetAtTime(vol * (e.quiet ?? 1) * (e.vol ?? 1) * (0.07 + throttle * 0.09 + rpm * 0.05), t, 0.06);
}

export function startEngine(key, voice) {
  try {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    stopEngine();
    if (!startEngine.noise) startEngine.noise = noiseBuffer();
    engine = buildEngine(ctx, key, startEngine.noise, voice);
    lastThr = 0;
    if (!wind) {
      const src = ctx.createBufferSource();
      src.buffer = startEngine.noise;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 500;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(f);
      f.connect(g);
      g.connect(ctx.destination);
      src.start();
      wind = { gain: g, filter: f };
    }
  } catch (e) {
    engine = null;
  }
}

// tyre squeal when the car slides (level = how hard it is sliding)
let skid = null;
export function setSkid(level) {
  if (!ctx || !startEngine.noise) return;
  if (!skid) {
    const src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    src.buffer = startEngine.noise;
    src.loop = true;
    f.type = 'bandpass';
    f.frequency.value = 1500;
    f.Q.value = 5;
    g.gain.value = 0;
    src.connect(f); f.connect(g); g.connect(ctx.destination);
    src.start();
    skid = { gain: g, filter: f };
  }
  const t = ctx.currentTime;
  skid.gain.gain.setTargetAtTime(muted ? 0 : Math.min(0.07, level * 0.022), t, 0.07);
  skid.filter.frequency.setTargetAtTime(1300 + Math.min(level, 6) * 130, t, 0.1);
}

export function stopEngine() {
  if (!engine) return;
  try { engine.stop(); } catch (e) { /* already stopped */ }
  engine = null;
  if (wind && ctx) wind.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
  if (skid && ctx) skid.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
}

let lastThr = 0;
function crack(at, level, hz) {
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = startEngine.noise;
  f.type = 'bandpass';
  f.frequency.value = hz * (0.7 + Math.random() * 0.9);
  f.Q.value = 0.8;
  g.gain.setValueAtTime(0.0001, at);
  g.gain.linearRampToValueAtTime((0.1 + Math.random() * 0.12) * level, at + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, at + 0.05 + Math.random() * 0.06);
  s.connect(f); f.connect(g); g.connect(ctx.destination);
  s.start(at, Math.random());
  s.stop(at + 0.2);
}
export function updateEngine(rpm, throttle, speedFrac) {
  if (!engine || !ctx) return;
  const t = ctx.currentTime;
  setEngine(engine, t, rpm, throttle, speedFrac, muted ? 0 : 1);
  // lifting off at high revs: unburnt fuel cracks and pops in the exhaust (only cars whose voice has `pop`)
  const pop = engine.e.pop || 0;
  if (pop && !muted && lastThr > 0.6 && throttle < 0.08 && rpm > 0.45) {
    const n = 2 + Math.floor(Math.random() * (2 + pop * 5));
    for (let i = 0; i < n; i++) crack(t + 0.06 + i * (0.05 + Math.random() * 0.13), pop, engine.e.popHz || 260);
  }
  lastThr += (throttle - lastThr) * 0.25;
  if (wind) {
    wind.gain.gain.setTargetAtTime(muted ? 0 : speedFrac * speedFrac * 0.14, t, 0.1);
    wind.filter.frequency.setTargetAtTime(350 + speedFrac * 900, t, 0.1);
  }
}

// ---------- music ----------
// Three original tracks played by a small step sequencer (no audio files). Each bar is
// 16 steps; the chord changes every bar. Notes are MIDI numbers.
export const TRACKS = [
  { id: 'off', name: 'Off' },
  // steady synth-pop pulse in A minor
  { id: 'night', name: 'Night', bpm: 98, chords: [[45, 48, 52], [41, 45, 48], [48, 52, 55], [43, 47, 50]],
    kick: [0, 4, 8, 12], snare: [4, 12], hat: [2, 6, 10, 14], bass: [0, 2, 4, 6, 8, 10, 12, 14],
    arp: { steps: [0, 2, 3, 4, 6, 8, 10, 11, 12, 14], order: [0, 1, 2, 1], oct: 12, type: 'sawtooth', gain: 0.045, len: 1.6 }, pad: 0.03 },
  // fast and busy in E minor
  { id: 'fast', name: 'Fast', bpm: 134, chords: [[40, 43, 47], [36, 40, 43], [38, 42, 45], [35, 38, 42]],
    kick: [0, 4, 8, 12], snare: [4, 12], hat: [0, 2, 4, 6, 8, 10, 12, 14, 15], bass: [0, 3, 6, 8, 11, 14],
    arp: { steps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], order: [0, 2, 1, 2, 0, 1, 2, 1], oct: 24, type: 'square', gain: 0.028, len: 0.8 }, pad: 0 },
  // slow and open in C major
  { id: 'calm', name: 'Calm', bpm: 82, chords: [[48, 52, 55], [43, 47, 50], [45, 48, 52], [41, 45, 48]],
    kick: [0, 8], snare: [], hat: [4, 12], bass: [0, 6, 8],
    arp: { steps: [0, 2, 4, 6, 8, 10, 12, 14], order: [0, 1, 2, 1, 2, 1, 0, 1], oct: 12, type: 'triangle', gain: 0.07, len: 2.6 }, pad: 0.045 },
];
const hz = (n) => 440 * Math.pow(2, (n - 69) / 12);

// Builds the instruments on any audio context (the live one, or an offline one for tests).
export function buildMusic(ac, noise) {
  const out = ac.createGain();
  out.gain.value = 0.3;
  out.connect(ac.destination);
  const bus = (freq, q = 0.7) => { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq; f.Q.value = q; f.connect(out); return f; };
  const tone = bus(2600), low = bus(420, 3), padF = bus(1100);
  const env = (g, t, peak, a, d) => { g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); };
  const voice = (type, f, t, peak, a, d, dest, detune = 0) => {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type;
    o.frequency.value = f;
    o.detune.value = detune;
    env(g, t, peak, a, d);
    o.connect(g); g.connect(dest);
    o.start(t);
    o.stop(t + a + d + 0.05);
  };
  const hit = (t, hp, peak, d) => {
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = noise;
    f.type = 'highpass';
    f.frequency.value = hp;
    env(g, t, peak, 0.002, d);
    s.connect(f); f.connect(g); g.connect(out);
    s.start(t, Math.random());
    s.stop(t + d + 0.05);
  };
  const kick = (t) => {
    const o = ac.createOscillator(), g = ac.createGain();
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.12);
    env(g, t, 0.8, 0.003, 0.24);
    o.connect(g); g.connect(out);
    o.start(t);
    o.stop(t + 0.3);
  };
  return {
    out,
    // play step n of a track at time t (sd = seconds per step)
    step(tr, n, t, sd) {
      const s = n % 16, ch = tr.chords[Math.floor(n / 16) % tr.chords.length];
      if (tr.kick.includes(s)) kick(t);
      if (tr.snare.includes(s)) hit(t, 1500, 0.3, 0.14);
      if (tr.hat.includes(s)) hit(t, 7000, 0.09, 0.04);
      if (tr.bass.includes(s)) voice('sawtooth', hz(ch[0] - 12), t, 0.3, 0.005, sd * 1.6, low);
      const k = tr.arp.steps.indexOf(s);
      if (k >= 0) voice(tr.arp.type, hz(ch[tr.arp.order[k % tr.arp.order.length]] + tr.arp.oct), t, tr.arp.gain, 0.004, sd * tr.arp.len, tone);
      if (s === 0 && tr.pad) for (const nn of ch) { voice('sawtooth', hz(nn + 12), t, tr.pad, 0.25, sd * 15, padF, -7); voice('sawtooth', hz(nn + 12), t, tr.pad, 0.25, sd * 15, padF, 7); }
    },
  };
}

let music = null, musicTimer = null, musicStep = 0, musicNext = 0;
const MUSIC_VOL = 0.3;
export function startMusic(id) {
  stopMusic();
  const tr = TRACKS.find((t) => t.id === id);
  if (!tr || !tr.bpm || !ctx || !startEngine.noise) return;
  if (!music) music = buildMusic(ctx, startEngine.noise);
  music.out.gain.setTargetAtTime(muted ? 0 : MUSIC_VOL, ctx.currentTime, 0.05);
  musicStep = 0;
  musicNext = ctx.currentTime + 0.1;
  const sd = 60 / tr.bpm / 4;
  musicTimer = setInterval(() => {
    if (musicNext < ctx.currentTime) musicNext = ctx.currentTime + 0.05; // fell behind (tab was asleep)
    while (musicNext < ctx.currentTime + 0.25) { music.step(tr, musicStep++, musicNext, sd); musicNext += sd; }
  }, 60);
}
export function stopMusic() {
  if (musicTimer) clearInterval(musicTimer);
  musicTimer = null;
}
export const musicPlaying = () => !!musicTimer;
