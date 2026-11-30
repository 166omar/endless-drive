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
  ev: { name: 'Electric', ev: true },
};

// Harmonic strengths for one engine cycle (used to build the oscillator's wave).
export function engineHarmonics(key, n = 64) {
  const e = ENGINES[key] || ENGINES.v8;
  const real = new Float32Array(n + 1), imag = new Float32Array(n + 1);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
  e.fire.forEach((bank, b) => {
    const bw = e.w ? e.w[b] : b === 0 ? 1 : 0.9;
    for (const t0 of bank) {
      // no two cylinders are quite alike: small differences fill in the in-between tones
      const w = bw * (1 + rnd() * 0.22), t = t0 + rnd() * 0.006;
      for (let k = 1; k <= n; k++) {
        const m = w / Math.sqrt(1 + (k / e.kc) * (k / e.kc));
        real[k] += m * Math.cos(2 * Math.PI * k * t);
        imag[k] += m * Math.sin(2 * Math.PI * k * t);
      }
    }
  });
  return { real, imag };
}

export function setMuted(m) {
  muted = m;
  if (ctx && m) { engine?.master.gain.setTargetAtTime(0, ctx.currentTime, 0.05); wind?.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.05); }
}

function noiseBuffer() {
  const len = ctx.sampleRate * 2;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

// Builds the sound chain on any audio context (the live one or an offline test one).
export function buildEngine(ac, key, noise) {
  const e = ENGINES[key] || ENGINES.v8;
  const master = ac.createGain();
  master.gain.value = 0;
  master.connect(ac.destination);
  if (e.ev) {
    const mk = (type, g) => { const o = ac.createOscillator(), gn = ac.createGain(); o.type = type; gn.gain.value = g; o.connect(gn); gn.connect(master); o.start(); return o; };
    return { e, master, ev: [mk('sine', 0.5), mk('triangle', 0.18), mk('sine', 0.12)], stop() { for (const o of this.ev) o.stop(); master.disconnect(); } };
  }
  const { real, imag } = engineHarmonics(key);
  const wave = ac.createPeriodicWave(real, imag);
  const drive = ac.createGain();
  const shaper = ac.createWaveShaper();
  const curve = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) { const x = (i / 1023) * 2 - 1; curve[i] = Math.tanh(x * (1.2 + e.rasp * 2.6)); }
  shaper.curve = curve;
  shaper.oversample = '2x';
  const oscs = [0, 1].map((n) => {
    const o = ac.createOscillator(), g = ac.createGain();
    o.setPeriodicWave(wave);
    g.gain.value = n ? 0.45 : 1;
    o.detune.value = n ? 9 : 0;
    o.connect(g);
    g.connect(drive);
    o.start();
    return o;
  });
  drive.connect(shaper);
  let node = shaper;
  for (const [hz, db] of e.f) {
    const p = ac.createBiquadFilter();
    p.type = 'peaking';
    p.frequency.value = hz;
    p.Q.value = 1.6;
    p.gain.value = db;
    node.connect(p);
    node = p;
  }
  const lp = ac.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = 0.6;
  node.connect(lp);
  lp.connect(master);
  // intake roar
  const roar = ac.createBufferSource(), rf = ac.createBiquadFilter(), rg = ac.createGain();
  roar.buffer = noise;
  roar.loop = true;
  rf.type = 'bandpass';
  rf.Q.value = 0.9;
  rg.gain.value = 0;
  roar.connect(rf);
  rf.connect(rg);
  rg.connect(master);
  roar.start();
  // turbo whistle
  let tw = null, tg = null;
  if (e.turbo > 0) {
    tw = ac.createOscillator();
    tg = ac.createGain();
    tw.type = 'sine';
    tg.gain.value = 0;
    tw.connect(tg);
    tg.connect(master);
    tw.start();
  }
  return { e, master, oscs, drive, lp, rf, rg, tw, tg, roar, stop() { for (const o of oscs) o.stop(); roar.stop(); tw?.stop(); master.disconnect(); } };
}

// rpm 0-1 within the rev range, throttle 0-1, speedFrac 0-1
export function setEngine(en, t, rpm, throttle, speedFrac, vol = 1) {
  const e = en.e;
  if (e.ev) {
    const f = 180 + speedFrac * 1900 + throttle * 60;
    en.ev[0].frequency.setTargetAtTime(f, t, 0.05);
    en.ev[1].frequency.setTargetAtTime(f * 2.01, t, 0.05);
    en.ev[2].frequency.setTargetAtTime(f * 3.3, t, 0.05);
    en.master.gain.setTargetAtTime(vol * (0.012 + throttle * 0.035 + speedFrac * 0.03), t, 0.06);
    return;
  }
  const revs = e.idle + rpm * (e.red - e.idle);
  const hz = revs / 120; // one engine cycle per two crank turns
  for (const o of en.oscs) o.frequency.setTargetAtTime(hz, t, 0.035);
  en.drive.gain.setTargetAtTime(0.16 + throttle * (0.3 + e.rasp * 0.35), t, 0.05);
  en.lp.frequency.setTargetAtTime(500 + revs * 0.42 + throttle * (1500 + e.rasp * 2500), t, 0.05);
  en.rf.frequency.setTargetAtTime(500 + rpm * 2200, t, 0.08);
  en.rg.gain.setTargetAtTime(throttle * (0.01 + rpm * 0.035), t, 0.08);
  if (en.tw) {
    en.tw.frequency.setTargetAtTime(2600 + rpm * 6200, t, 0.12);
    en.tg.gain.setTargetAtTime(e.turbo * throttle * rpm * rpm * 0.012, t, throttle > 0 ? 0.25 : 0.05);
  }
  en.master.gain.setTargetAtTime(vol * (e.quiet ?? 1) * (0.05 + throttle * 0.07 + rpm * 0.05), t, 0.06);
}

export function startEngine(key) {
  try {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    stopEngine();
    if (!startEngine.noise) startEngine.noise = noiseBuffer();
    engine = buildEngine(ctx, key, startEngine.noise);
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

export function stopEngine() {
  if (!engine) return;
  try { engine.stop(); } catch (e) { /* already stopped */ }
  engine = null;
  if (wind && ctx) wind.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
}

export function updateEngine(rpm, throttle, speedFrac) {
  if (!engine || !ctx) return;
  const t = ctx.currentTime;
  setEngine(engine, t, rpm, throttle, speedFrac, muted ? 0 : 1);
  if (wind) {
    wind.gain.gain.setTargetAtTime(muted ? 0 : speedFrac * speedFrac * 0.14, t, 0.1);
    wind.filter.frequency.setTargetAtTime(350 + speedFrac * 900, t, 0.1);
  }
}
