// A field of boulders laid out on a grid, so the picture and the wheel physics agree
// on exactly where every rock is. mask(x, z) says how rocky the ground is (0 to 1).
import { hash2 } from '../util.js';

export function rockField(mask, salt = 0, density = 0.6) {
  const CELL = 2.4;
  // rock in cell (ix, iz): [centre x, centre z, radius, height] or null
  const at = (ix, iz) => {
    const cx = (ix + 0.25 + 0.5 * hash2(ix, iz, salt + 1)) * CELL, cz = (iz + 0.25 + 0.5 * hash2(ix, iz, salt + 2)) * CELL;
    if (hash2(ix, iz, salt) > density * mask(cx, cz)) return null;
    return [cx, cz, 0.55 + 0.6 * hash2(ix, iz, salt + 3), 0.18 + 0.42 * hash2(ix, iz, salt + 4)];
  };
  const height = (x, z) => {
    const ix = Math.floor(x / CELL), iz = Math.floor(z / CELL);
    let h = 0;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const r = at(ix + a, iz + b);
      if (!r) continue;
      const dx = x - r[0], dz = z - r[1], d2 = (dx * dx + dz * dz) / (r[2] * r[2]);
      if (d2 < 1) h = Math.max(h, r[3] * (1 - d2));
    }
    return h;
  };
  return { CELL, at, height };
}
