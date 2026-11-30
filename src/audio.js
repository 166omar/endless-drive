// Engine and wind sound made with oscillators (no audio files).
let ctx = null, engine = null, wind = null;
export let muted = false;
export function setMuted(m) {
  muted = m;
  if (ctx && m) { engine?.master.gain.setTargetAtTime(0, ctx.currentTime, 0.05); wind?.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.05); }
}

export function startEngine(au) {
  try {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    stopEngine();
    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1800;
    lp.connect(master);
    const mk = (type, gain) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type;
      g.gain.value = gain;
      o.connect(g);
      g.connect(lp);
      o.start();
      return o;
    };
    const o1 = mk(au.wave, 1), o2 = mk('square', 0.3), o3 = au.sub ? mk('triangle', 0.55) : null;
    engine = { master, lp, o1, o2, o3, au };
    if (!wind) {
      const len = ctx.sampleRate;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource();
      src.buffer = buf;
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
  try { engine.o1.stop(); engine.o2.stop(); engine.o3?.stop(); engine.master.disconnect(); } catch (e) { /* already stopped */ }
  engine = null;
  if (wind && ctx) wind.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
}

export function updateEngine(rpm, throttle, speedFrac) {
  if (!engine || !ctx) return;
  const t = ctx.currentTime, au = engine.au;
  const f = au.base + rpm * au.rpm;
  engine.o1.frequency.setTargetAtTime(f, t, 0.04);
  engine.o2.frequency.setTargetAtTime(f * 2, t, 0.04);
  engine.o3?.frequency.setTargetAtTime(f * 0.5, t, 0.04);
  engine.lp.frequency.setTargetAtTime(900 + rpm * 2200 + throttle * 600, t, 0.05);
  engine.master.gain.setTargetAtTime(muted ? 0 : 0.035 + throttle * 0.05 + rpm * 0.035, t, 0.06);
  if (wind) {
    wind.gain.gain.setTargetAtTime(muted ? 0 : speedFrac * speedFrac * 0.16, t, 0.1);
    wind.filter.frequency.setTargetAtTime(350 + speedFrac * 900, t, 0.1);
  }
}
