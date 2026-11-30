// The car list: categories, names and the driving figures worked out from each row.
import hyper from './data/hyper.js';
import supers from './data/super.js';
import rally from './data/rally.js';
import gt from './data/gt.js';
import racing from './data/racing.js';
import formula from './data/formula.js';
import { NAMES } from './names.js';
import { resolve } from './templates.js';

export const CATEGORIES = [
  { id: 'hyper', name: 'Hypercars', rows: hyper },
  { id: 'super', name: 'Supercars', rows: supers },
  { id: 'rally', name: 'Rally', rows: rally },
  { id: 'gt', name: 'GT', rows: gt },
  { id: 'racing', name: 'Racing', rows: racing },
  { id: 'formula', name: 'Formula', rows: formula },
];

const SOUNDS = {
  v12: { base: 105, rpm: 520, wave: 'sawtooth', sub: true },
  v10: { base: 100, rpm: 500, wave: 'sawtooth', sub: true },
  v8: { base: 80, rpm: 380, wave: 'sawtooth', sub: true },
  w16: { base: 70, rpm: 330, wave: 'sawtooth', sub: true },
  v6: { base: 90, rpm: 420, wave: 'square', sub: true },
  flat6: { base: 110, rpm: 520, wave: 'sawtooth', sub: false },
  flat4: { base: 75, rpm: 360, wave: 'square', sub: true },
  i5: { base: 95, rpm: 430, wave: 'square', sub: true },
  i4: { base: 95, rpm: 420, wave: 'sawtooth', sub: false },
  i3: { base: 85, rpm: 400, wave: 'square', sub: false },
  f12: { base: 170, rpm: 950, wave: 'sawtooth', sub: false },
  f10: { base: 190, rpm: 1100, wave: 'sawtooth', sub: false },
  f6: { base: 120, rpm: 640, wave: 'sawtooth', sub: true },
  ev: { base: 180, rpm: 900, wave: 'sine', sub: false },
};

// Turn real-world figures into the numbers the driving model uses.
export function specFrom(row, def) {
  const vt = row.v / 3.6;
  const pw = (row.hp * 745.7 * 0.85) / row.kg; // W per kg at the wheels
  const cd = Math.max(1e-6, (pw / vt - 0.25) / (vt * vt));
  // find the launch limit that gives the stated 0-100 time
  const time = (aMax) => {
    let v = 0, t = 0;
    while (v < 27.78 && t < 20) {
      const a = Math.min(aMax, pw / Math.max(v, 3)) - cd * v * v - 0.25;
      v += Math.max(a, 0.05) * 0.02;
      t += 0.02;
    }
    return t;
  };
  let lo = 3, hi = 22;
  for (let n = 0; n < 22; n++) {
    const mid = (lo + hi) / 2;
    if (time(mid) > row.t0) lo = mid; else hi = mid;
  }
  const g = row.g ?? 1.2;
  return {
    topSpeed: vt, pw, cd, aMax: hi, half: def.W / 2, wb: def.wb,
    grip: g * 9.81, dfK: (row.df ?? 1) * 0.00032,
    brake: 9.5 + g * 4.5,
    maxSteer: row.steer ?? 0.52, steerFall: 0.055,
    gears: row.gears ?? 6, drv: row.drv ?? 'rwd',
    audio: SOUNDS[row.snd] || SOUNDS.v8,
  };
}

export const CARS = [];
for (const cat of CATEGORIES) {
  for (const row of cat.rows) {
    const [brand, model] = NAMES[row.id] || ['', row.id];
    const def = resolve(row);
    CARS.push({ id: row.id, cat: cat.id, brand, model, name: (brand + ' ' + model).trim(), def, spec: specFrom(row, def), row });
  }
}
export const carById = (id) => CARS.find((c) => c.id === id) || CARS[0];
