// The car list: categories, names and the driving figures worked out from each row.
import hyper from './data/hyper.js';
import supers from './data/super.js';
import rally from './data/rally.js';
import gt from './data/gt.js';
import racing from './data/racing.js';
import formula from './data/formula.js';
import drift from './data/drift.js';
import offroad from './data/offroad.js';
import special from './data/special.js';
import { NAMES } from './names.js';
import { resolve } from './templates.js';
import { VOICE } from './sounds.js';

export const CATEGORIES = [
  { id: 'hyper', name: 'Hypercars', rows: hyper },
  { id: 'super', name: 'Supercars', rows: supers },
  { id: 'rally', name: 'Rally', rows: rally },
  { id: 'gt', name: 'GT', rows: gt },
  { id: 'racing', name: 'Racing', rows: racing },
  { id: 'formula', name: 'Formula', rows: formula },
  { id: 'drift', name: 'Drift', rows: drift },
  { id: 'offroad', name: 'Off-road', rows: offroad },
  { id: 'special', name: 'Special', rows: special },
];

// Which engine each car really has (keys are defined in src/audio.js).
const ENGINE = {
  h01: 'v8ft', h02: 'v8ft', h03: 'w16', h04: 'w16', h05: 'w16', h06: 'v12t', h07: 'v12t', h08: 'v12', h09: 'v8ft', h10: 'ev',
  s01: 'v8ft', s02: 'v8ft', s03: 'v12', s04: 'v12', s05: 'v10u', s06: 'v12', s07: 'flat6', s08: 'v10', s09: 'v8ft', s10: 'v6t',
  r01: 'flat4t', r02: 'i4t', r03: 'i3t', r04: 'i5t', r05: 'v6', r06: 'i4t', r07: 'i4t', r08: 'i4t', r09: 'i4t', r10: 'i4t',
  g01: 'flat6', g02: 'v8ft', g03: 'v8', g04: 'v8t', g05: 'v8f',
  c01: 'v4t', c02: 'v6t', c03: 'v6d', c04: 'r4', c05: 'flat6t',
  f01: 'f8', f02: 'f12', f03: 'f12', f04: 'f10', f05: 'f6',
  d01: 'i6t', d02: 'r2t', d03: 'i6t', d04: 'i4t', d05: 'i4', d06: 'v6',
  o01: 'i4d', o02: 'v8', o03: 'v6', o04: 'v6t', o05: 'v8t', o06: 'i4',
  x01: 'jet',
};

// Turn real-world figures into the numbers the driving model uses.
// Suspension by kind of car: [bounce rate Hz, damping, wheel travel m, centre-of-mass height m, off-road ability 0-1]
const SUS = {
  hyper: [2.5, 0.5, 0.05, 0.42, 0], super: [2.4, 0.5, 0.06, 0.44, 0], rally: [1.7, 0.42, 0.2, 0.52, 0.75], gt: [2.8, 0.55, 0.04, 0.4, 0],
  racing: [3.0, 0.6, 0.035, 0.34, 0], formula: [3.2, 0.6, 0.03, 0.3, 0], drift: [2.0, 0.45, 0.09, 0.48, 0.1], offroad: [1.5, 0.38, 0.28, 0.7, 1],
};
export function specFrom(row, def, cat) {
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
    topSpeed: vt, pw, cd, aMax: hi, half: def.W / 2, wb: def.wb, len: def.L,
    susF: row.susF ?? (SUS[cat] || SUS.super)[0], susZ: (SUS[cat] || SUS.super)[1], travel: row.travel ?? (SUS[cat] || SUS.super)[2], hcg: (SUS[cat] || SUS.super)[3], offroad: row.off ?? (SUS[cat] || SUS.super)[4], climb: (row.off ?? (SUS[cat] || SUS.super)[4]) * 0.6,
    grip: g * 9.81, dfK: (row.df ?? 1) * 0.00032,
    brake: 9.5 + g * 4.5,
    maxSteer: row.steer ?? 0.52, steerFall: 0.055,
    gears: row.gears ?? 6, drv: row.drv ?? 'rwd',
    audio: ENGINE[row.id] || 'v8',
    voice: VOICE[row.id] || null,
  };
}

// Upgrades bought with tokens, per car, levels 0 to MAX_LEVEL.
export const UPGRADES = [
  { id: 'engine', name: 'Engine', text: 'More power, quicker off the line, higher top speed' },
  { id: 'brakes', name: 'Brakes', text: 'Stops in a shorter distance' },
  { id: 'tyres', name: 'Tyres', text: 'More grip in corners' },
  { id: 'susp', name: 'Suspension', text: 'More wheel travel; copes with rough ground and climbs rocks' },
  { id: 'nos', name: 'NOS', text: 'Adds a boost button. Each level hits harder and lasts longer' },
];
export const MAX_LEVEL = 5;
export const upgradeCost = (level) => 250 * Math.pow(2, level);
// The driving figures for a car with its upgrades applied.
export function tunedSpec(c, u = {}) {
  const e = u.engine | 0, b = u.brakes | 0, t = u.tyres | 0, s = u.susp | 0;
  const row = e ? { ...c.row, hp: c.row.hp * (1 + 0.1 * e), v: c.row.v * (1 + 0.035 * e), t0: c.row.t0 * (1 - 0.05 * e) } : c.row;
  const sp = specFrom(row, c.def, c.cat);
  sp.brake *= 1 + 0.1 * b;
  sp.grip *= 1 + 0.05 * t;
  const baseOff = sp.offroad;
  sp.travel = sp.travel * (1 + 0.12 * s) + 0.012 * s;
  sp.offroad = Math.min(1.2, baseOff + 0.08 * s);
  sp.climb = Math.min(1.15, baseOff * 0.6 + 0.09 * s);
  sp.nos = u.nos | 0;
  return sp;
}

// What a car costs in tokens: faster cars cost more, and some classes carry a premium.
const CLASS_PRICE = { hyper: 1.5, super: 1, rally: 0.6, gt: 1, racing: 1.4, formula: 1.7, drift: 0.6, offroad: 0.6, special: 0 };
const FREE_CARS = ['d05', 'o06', 'r06']; // one starter each for road, dirt and rally
export function priceOf(row, cat) {
  if (FREE_CARS.includes(row.id) || row.lock) return 0;
  const p = 150 * Math.pow(row.v / 100, 3) * (CLASS_PRICE[cat] ?? 1);
  return Math.max(500, Math.round(p / 250) * 250);
}

export const CARS = [];
for (const cat of CATEGORIES) {
  for (const row of cat.rows) {
    const [brand, model] = NAMES[row.id] || ['', row.id];
    const def = resolve(row);
    CARS.push({ id: row.id, cat: cat.id, brand, model, name: (brand === 'Special' ? model : (brand + ' ' + model).trim()), lock: row.lock || null, price: priceOf(row, cat.id), def, spec: specFrom(row, def, cat.id), row });
  }
}
export const carById = (id) => CARS.find((c) => c.id === id) || CARS[0];
