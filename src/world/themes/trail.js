// Forest Trail: a twisting dirt track through hilly woodland. No painted lines, no
// guard rails, a bumpy loose surface, and room to run wide onto the verge.
import { noise2, hash2, rgb, shade, clamp, smoothstep } from '../../util.js';

// Rock gardens: patches of boulders lying on the track. Each rock sits in a grid cell so
// the picture and the wheel physics agree on exactly where it is.
const CELL = 2.4;
function rockMask(x, z) {
  const d = Math.hypot(x, z);
  // the first rock garden is always about 300 m from the start, so it is easy to find
  const first = 1 - smoothstep(45, 75, Math.abs(d - 300));
  return Math.max(first, smoothstep(0.16, 0.4, noise2(x / 150, z / 150, 97)) * smoothstep(70, 120, d));
}
// rock in cell (ix, iz): [centre x, centre z, radius, height] or null
function rockIn(ix, iz) {
  const h1 = hash2(ix, iz, 98);
  const cx = (ix + 0.25 + 0.5 * hash2(ix, iz, 99)) * CELL, cz = (iz + 0.25 + 0.5 * hash2(ix, iz, 100)) * CELL;
  if (h1 > 0.6 * rockMask(cx, cz)) return null;
  const k = hash2(ix, iz, 101);
  return [cx, cz, 0.6 + 0.55 * k, 0.2 + 0.4 * hash2(ix, iz, 102)];
}
function rockHeight(x, z) {
  const ix = Math.floor(x / CELL), iz = Math.floor(z / CELL);
  let h = 0;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
    const r = rockIn(ix + a, iz + b);
    if (!r) continue;
    const dx = x - r[0], dz = z - r[1], d2 = (dx * dx + dz * dz) / (r[2] * r[2]);
    if (d2 < 1) h = Math.max(h, r[3] * (1 - d2));
  }
  return h;
}

const GRASS = rgb(0x5f8a3c), GRASS2 = rgb(0x4d7534), MOSS = rgb(0x6b8f45), EARTH = rgb(0x7a5f3e), ROCK = rgb(0x84847f), ROCK2 = rgb(0x6c6d6a);
const VERGE = rgb(0x6f7a45), PINE = rgb(0x2f5d3a), PINE2 = rgb(0x254a2f), TRUNK = rgb(0x5a4332), LEAF = rgb(0x4f8a3a), LEAF2 = rgb(0x7a9a3b);
const BUSH = rgb(0x4c7333), LOG = rgb(0x6a4c33), LOG2 = rgb(0x8a6a48), FLOWER = rgb(0xe9d24a);

const theme = {
  id: 'trail',
  name: 'Forest Trail',
  blurb: 'Rock crawling, no traffic',
  noTraffic: true,
  winch: true,
  road: {
    hw: 5,
    lanes: 2,
    lines: false,
    rails: false,
    runoff: 7.5, // how far past the track edge you can drive
    waves: [{ a: 0.6, l: 520 }, { a: 0.4, l: 211 }, { a: 0.2, l: 117 }],
    modBase: 0.35,
    modLen: 1900,
  },
  // loose surface: less grip, more drag, and bumps that punish stiff low cars
  surface: { grip: 0.66, drag: 1.3, rough: 1 },
  traffic: { base: 11, spread: 2 },
  roadColors: { asphalt: 0x8a6d4a, line: 0x8a6d4a, centre: 0x7a5f40, shoulder: 0x6f6a45, rail: 0x8a6d4a, post: 0x6a4c33 },
  sky: { top: 0x3a7fd0, horizon: 0xbcd6ec, fog: 0xb4cfe6 },
  sun: [0.45, 0.8, 0.35],
  flatMax: 26,
  blend: 55,
  detailBlend: 160,

  land(x, z) {
    return 120 * noise2(x / 1900, z / 1900, 81) + 36 * noise2(x / 620, z / 620, 82);
  },
  detail(x, z) {
    const m = noise2(x / 520, z / 520, 83);
    return 70 * m + 16 * noise2(x / 80, z / 80, 84) + (m > 0.2 ? 60 * (m - 0.2) : 0);
  },
  flatAt() {
    return 26;
  },
  // ground height on and beside the track; `fine` adds the small chatter the tyres feel
  bump(x, z, fine) {
    let h = 0.12 + clamp(0.24 * noise2(x / 16, z / 16, 85) + 0.13 * noise2(x / 31, z / 9, 86), -0.3, 0.32);
    if (fine) h += 0.03 * noise2(x / 1.4, z / 1.4, 87) + rockHeight(x, z);
    return h;
  },
  // how rocky the ground is at a point, 0 (clear) to 1 (solid boulders)
  rock(x, z) {
    return rockMask(x, z);
  },
  groundColor(h, flat, dist, x, z, k) {
    const v = 0.92 + 0.16 * hash2(Math.floor(x / 8), Math.floor(z / 8) * 2 + k, 88);
    if (dist < 14) return shade(noise2(x / 9, z / 9, 89) > 0.2 ? EARTH : VERGE, v);
    if (flat < 0.7) return shade(noise2(x / 60, z / 60, 90) > 0 ? ROCK : ROCK2, v);
    const patch = noise2(x / 140, z / 140, 91);
    return shade(patch > 0.3 ? MOSS : patch < -0.3 ? GRASS2 : GRASS, v);
  },

  scatter(g, t) {
    const count = Math.round(96 * t.density);
    for (let n = 0; n < count; n++) {
      const lx = t.rnd() * t.TILE, lz = t.rnd() * t.TILE, r = t.rnd(), r2 = t.rnd();
      const d = t.distAt(lx, lz);
      if (d < 13.5) continue;
      const y = t.heightAt(lx, lz);
      if (d < 22 && r < 0.45) {
        // undergrowth along the edge of the clearing
        if (r2 < 0.6) g.cone(lx, y - 0.15, lz, 0.8 + r2, 0.3, 0.8 + r2 * 0.8, 5, shade(BUSH, 0.85 + r2 * 0.4));
        else if (r2 < 0.85) g.cone(lx, y - 0.2, lz, 0.5 + r2, 0.25, 0.45 + r2 * 0.5, 5, shade(ROCK, 0.8 + r2 * 0.4));
        else g.cone(lx, y - 0.05, lz, 0.3, 0.26, 0.3, 4, FLOWER);
        continue;
      }
      const slope = Math.abs(t.heightAt(lx + 3, lz) - y) + Math.abs(t.heightAt(lx, lz + 3) - y);
      if (slope > 5) { if (r2 < 0.4) g.cone(lx, y - 0.6, lz, 1.5 + r * 2, 0.5 + r, 1.5 + r * 1.6, 5, shade(ROCK, 0.85 + r2 * 0.3)); continue; }
      if (r < 0.62) {
        const hgt = 7 + r * 9, rad = 1.8 + r2 * 1.4, c = r2 > 0.5 ? PINE : PINE2;
        g.cone(lx, y - 0.4, lz, 0.3, 0.2, hgt * 0.3, 4, TRUNK);
        g.cone(lx, y + hgt * 0.18, lz, rad, 0, hgt * 0.55, 5, c);
        g.cone(lx, y + hgt * 0.48, lz, rad * 0.68, 0, hgt * 0.52, 5, shade(c, 1.12));
      } else {
        const th = 5 + r * 5, cr = 2.3 + r2 * 2.4, lc = r2 < 0.3 ? LEAF2 : LEAF;
        g.cone(lx, y - 0.4, lz, 0.34, 0.24, th * 0.5, 5, TRUNK);
        g.cone(lx, y + th * 0.35, lz, cr * 0.75, cr, th * 0.4, 6, shade(lc, 0.9));
        g.cone(lx, y + th * 0.75, lz, cr, cr * 0.35, th * 0.5, 6, lc);
      }
    }
  },

  // fallen logs and boulders along the edge of the drivable verge
  roadside(g, road, i0, i1, ax, az) {
    // boulders on the track inside the rock gardens
    const seen = new Set(), reach = road.barrier;
    for (let i = i0; i < i1; i++) {
      const th0 = road.th(i), sx0 = Math.sin(th0), sz0 = -Math.cos(th0);
      for (let l = -reach; l <= reach; l += CELL * 0.7) {
        for (const step of [0, 2]) {
          const wx = road.x(i) + sx0 * l + Math.cos(th0) * step, wz = road.z(i) + sz0 * l + Math.sin(th0) * step;
          const ix = Math.floor(wx / CELL), iz = Math.floor(wz / CELL), key = ix + ',' + iz;
          if (seen.has(key)) continue;
          seen.add(key);
          const r = rockIn(ix, iz);
          if (!r) continue;
          const base = road.y(i) + theme.bump(r[0], r[1], false) - 0.08, k = hash2(ix, iz, 103);
          g.cone(r[0] - ax, base, r[1] - az, r[2], r[2] * 0.42, r[3] + 0.08, 6, shade(k < 0.5 ? ROCK : ROCK2, 0.8 + k * 0.5));
        }
      }
    }
    for (let i = i0; i < i1; i++) {
      const h = hash2(i, 92, road.seed);
      if (h > 0.16) continue;
      const th = road.th(i), sx = Math.sin(th), sz = -Math.cos(th);
      const side = hash2(i, 93, road.seed) < 0.5 ? -1 : 1;
      const off = side * (road.barrier + 0.9 + hash2(i, 94, road.seed) * 1.5);
      const x = road.x(i) - ax + sx * off, y = road.y(i) - 0.38, z = road.z(i) - az + sz * off;
      if (h < 0.07) {
        const len = 3 + hash2(i, 95, road.seed) * 3;
        g.box(x, y + 0.28, z, len, 0.5, 0.5, LOG, -th + (hash2(i, 96, road.seed) - 0.5) * 0.8, LOG2);
      } else g.cone(x, y - 0.3, z, 0.9 + h * 6, 0.4, 0.8 + h * 5, 6, shade(ROCK, 0.8 + h * 2));
    }
  },
};
export default theme;
