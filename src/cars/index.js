// The car list: categories, names and the driving figures worked out from each row.
import hyper from './data/hyper.js';
import supers from './data/super.js';
import rally from './data/rally.js';
import gt from './data/gt.js';
import racing from './data/racing.js';
import formula from './data/formula.js';
import drift from './data/drift.js';
import { NAMES } from './names.js';
import { resolve } from './templates.js';

export const CATEGORIES = [
  { id: 'hyper', name: 'Hypercars', rows: hyper },
  { id: 'super', name: 'Supercars', rows: supers },
  { id: 'rally', name: 'Rally', rows: rally },
  { id: 'gt', name: 'GT', rows: gt },
  { id: 'racing', name: 'Racing', rows: racing },
  { id: 'formula', name: 'Formula', rows: formula },
  { id: 'drift', name: 'Drift', rows: drift },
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
    topSpeed: vt, pw, cd, aMax: hi, half: def.W / 2, wb: def.wb, len: def.L,
    grip: g * 9.81, dfK: (row.df ?? 1) * 0.00032,
    brake: 9.5 + g * 4.5,
    maxSteer: row.steer ?? 0.52, steerFall: 0.055,
    gears: row.gears ?? 6, drv: row.drv ?? 'rwd',
    audio: ENGINE[row.id] || 'v8',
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
