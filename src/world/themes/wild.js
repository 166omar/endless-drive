// Wild Valley: open country with no made road. A wide strip of natural ground follows
// a faint worn path: rolling grass and earth, rock fields, mud, and shallow streams.
import { noise2, hash2, rgb, shade, mix, clamp, smoothstep } from '../../util.js';
import { rockField } from '../rocks.js';

const GRASS = rgb(0x6c8f41), GRASS2 = rgb(0x587a37), DRY = rgb(0x9a9150), MOSS = rgb(0x77954a), EARTH = rgb(0x7d6242), GRAVEL = rgb(0x8a8173);
const MUD = rgb(0x4d3a28), MUD2 = rgb(0x5d4631), WATER = rgb(0x4f7f8c), WATER2 = rgb(0x3f6d7c), ROCK = rgb(0x86867f), ROCK2 = rgb(0x6d6e6a);
const PINE = rgb(0x2f5d3a), PINE2 = rgb(0x254a2f), TRUNK = rgb(0x5a4332), LEAF = rgb(0x4f8a3a), LEAF2 = rgb(0x7a9a3b), BUSH = rgb(0x4c7333);
const TUFT = rgb(0x7fa34a), TUFT2 = rgb(0xa9a455), LOG = rgb(0x6a4c33), LOG2 = rgb(0x8a6a48), REED = rgb(0x5f7f3a);

// everything is calm near the start, so the first few seconds are easy
const calm = (x, z) => smoothstep(150, 260, Math.hypot(x, z));
const rockMask = (x, z) => {
  const d = Math.hypot(x, z);
  return Math.max(1 - smoothstep(40, 70, Math.abs(d - 420)), smoothstep(0.22, 0.46, noise2(x / 130, z / 130, 201)) * calm(x, z));
};
const mudMask = (x, z) => Math.max(1 - smoothstep(30, 55, Math.abs(Math.hypot(x, z) - 240)), smoothstep(0.3, 0.5, noise2(x / 95, z / 95, 202)) * calm(x, z)) * (1 - rockMask(x, z));
// streams follow the zero line of a slow noise field, so they wind across the valley
const waterMask = (x, z) => (1 - smoothstep(0.012, 0.04, Math.abs(noise2(x / 260, z / 260, 203)))) * calm(x, z);
const rocks = rockField(rockMask, 210, 0.62);
const HW = 26;

const theme = {
  id: 'wild',
  name: 'Wild Valley',
  blurb: 'Open country: rocks, mud, streams',
  noTraffic: true,
  winch: true,
  road: {
    hw: HW, // the whole 52 m strip is natural ground you can drive on
    lanes: 6,
    lines: false,
    rails: false,
    runoff: 1,
    waves: [{ a: 0.55, l: 700 }, { a: 0.3, l: 260 }, { a: 0.15, l: 140 }],
    modBase: 0.4,
    modLen: 2600,
  },
  surface: { grip: 0.62, drag: 1.2, rough: 1 },
  roadColors: { asphalt: 0x6c8f41, line: 0x6c8f41, centre: 0x7d6242, shoulder: 0x6c8f41, rail: 0x6c8f41, post: 0x6a4c33 },
  sky: { top: 0x3a7fd0, horizon: 0xbcd6ec, fog: 0xb4cfe6 },
  sun: [0.45, 0.8, 0.35],
  flatMax: 36,
  blend: 60,
  detailBlend: 180,

  land(x, z) {
    return 150 * noise2(x / 2200, z / 2200, 211) + 40 * noise2(x / 700, z / 700, 212);
  },
  detail(x, z) {
    const m = noise2(x / 560, z / 560, 213);
    return 80 * m + 18 * noise2(x / 85, z / 85, 214) + (m > 0.15 ? 90 * (m - 0.15) : 0);
  },
  flatAt() {
    return 36;
  },
  // Height of the natural ground. It sits about a metre above the base level so the
  // dips (streams, mud) never fall below the terrain underneath.
  bump(x, z, fine) {
    let h = 1.0 + clamp(0.45 * noise2(x / 22, z / 22, 215) + 0.25 * noise2(x / 9, z / 31, 216), -0.6, 0.7);
    h -= 0.5 * waterMask(x, z) + 0.12 * mudMask(x, z);
    if (fine) h += 0.03 * noise2(x / 1.4, z / 1.4, 217) + rocks.height(x, z);
    return h;
  },
  // how hard the ground fights the car: rocks most, then mud, then water
  rock(x, z) {
    return Math.max(rockMask(x, z) * 0.8, mudMask(x, z) * 0.7, waterMask(x, z) * 0.4);
  },
  // colour of the drivable ground at a point (lat = metres from the worn path)
  trackColor(x, z, lat) {
    const v = 0.92 + 0.16 * hash2(Math.floor(x / 4), Math.floor(z / 4), 218);
    const w = waterMask(x, z);
    if (w > 0.55) return shade(noise2(x / 7, z / 7, 219) > 0 ? WATER : WATER2, v);
    const m = mudMask(x, z);
    if (m > 0.5) return shade(noise2(x / 6, z / 6, 220) > 0 ? MUD : MUD2, v);
    if (rockMask(x, z) > 0.55) return shade(mix(GRAVEL, EARTH, 0.35), v);
    const patch = noise2(x / 60, z / 60, 221);
    let c = patch > 0.3 ? DRY : patch < -0.3 ? GRASS2 : noise2(x / 23, z / 23, 222) > 0.2 ? MOSS : GRASS;
    // a faint worn path down the middle, clearer in some places than others
    const worn = (1 - smoothstep(1.5, 5, Math.abs(lat))) * (0.35 + 0.35 * noise2(x / 90, z / 90, 223));
    if (worn > 0.05) c = mix(c, EARTH, clamp(worn, 0, 0.75));
    if (w > 0.15 || m > 0.2) c = mix(c, w > 0.15 ? WATER2 : MUD2, 0.35);
    return shade(c, v);
  },
  groundColor(h, flat, dist, x, z, k) {
    const v = 0.92 + 0.16 * hash2(Math.floor(x / 8), Math.floor(z / 8) * 2 + k, 224);
    if (flat < 0.68) return shade(noise2(x / 60, z / 60, 225) > 0 ? ROCK : ROCK2, v);
    const patch = noise2(x / 60, z / 60, 221);
    return shade(patch > 0.3 ? DRY : patch < -0.3 ? GRASS2 : GRASS, v);
  },

  // woodland and boulders beyond the drivable strip
  scatter(g, t) {
    const count = Math.round(70 * t.density);
    for (let n = 0; n < count; n++) {
      const lx = t.rnd() * t.TILE, lz = t.rnd() * t.TILE, r = t.rnd(), r2 = t.rnd();
      const d = t.distAt(lx, lz);
      if (d < HW + 3) continue;
      const wx = t.ax + lx, wz = t.az + lz;
      const y = t.heightAt(lx, lz);
      const wood = noise2(wx / 230, wz / 230, 226);
      const slope = Math.abs(t.heightAt(lx + 3, lz) - y) + Math.abs(t.heightAt(lx, lz + 3) - y);
      if (slope > 5 || r < 0.1) { g.cone(lx, y - 0.6, lz, 1.4 + r2 * 2.6, 0.5 + r2, 1.3 + r2 * 2, 6, shade(r < 0.5 ? ROCK : ROCK2, 0.82 + r2 * 0.4)); continue; }
      if (wood < -0.1 && r > 0.3) { if (r2 < 0.5) g.cone(lx, y - 0.15, lz, 0.8 + r2, 0.3, 0.8 + r2, 5, shade(BUSH, 0.85 + r2 * 0.4)); continue; }
      if (r < 0.55) {
        const hgt = 7 + r * 10, rad = 1.9 + r2 * 1.5, c = r2 > 0.5 ? PINE : PINE2;
        g.cone(lx, y - 0.4, lz, 0.3, 0.2, hgt * 0.3, 4, TRUNK);
        g.cone(lx, y + hgt * 0.18, lz, rad, 0, hgt * 0.55, 5, c);
        g.cone(lx, y + hgt * 0.48, lz, rad * 0.68, 0, hgt * 0.52, 5, shade(c, 1.12));
      } else {
        const th = 5 + r * 6, cr = 2.4 + r2 * 2.6, lc = r2 < 0.3 ? LEAF2 : LEAF;
        g.cone(lx, y - 0.4, lz, 0.36, 0.25, th * 0.5, 5, TRUNK);
        g.cone(lx, y + th * 0.35, lz, cr * 0.75, cr, th * 0.4, 6, shade(lc, 0.9));
        g.cone(lx, y + th * 0.75, lz, cr, cr * 0.35, th * 0.5, 6, lc);
      }
    }
  },

  // things lying on the drivable ground: boulders, grass tufts, reeds by the water, logs
  roadside(g, road, i0, i1, ax, az) {
    const seen = new Set(), CELL = rocks.CELL;
    for (let i = i0; i < i1; i++) {
      const th = road.th(i), sx = Math.sin(th), sz = -Math.cos(th), cx = Math.cos(th), cz = Math.sin(th);
      const y0 = road.y(i);
      for (let l = -HW; l <= HW; l += CELL * 0.7) {
        for (const step of [0, 2]) {
          const wx = road.x(i) + sx * l + cx * step, wz = road.z(i) + sz * l + cz * step;
          const ix = Math.floor(wx / CELL), iz = Math.floor(wz / CELL), key = ix + ',' + iz;
          if (seen.has(key)) continue;
          seen.add(key);
          const r = rocks.at(ix, iz);
          if (!r) continue;
          const k = hash2(ix, iz, 230);
          g.cone(r[0] - ax, y0 + theme.bump(r[0], r[1], false) - 0.08, r[1] - az, r[2], r[2] * 0.42, r[3] + 0.08, 6, shade(k < 0.5 ? ROCK : ROCK2, 0.8 + k * 0.5));
        }
      }
      // grass tufts and reeds
      for (let n = 0; n < 7; n++) {
        const l = (hash2(i, n, 231) - 0.5) * 2 * (HW - 1), f = hash2(i, n, 232) * 4;
        const wx = road.x(i) + sx * l + cx * f, wz = road.z(i) + sz * l + cz * f;
        const w = waterMask(wx, wz);
        if (rockMask(wx, wz) > 0.5 || mudMask(wx, wz) > 0.5 || w > 0.6) continue;
        if (Math.abs(l) < 2.2 && hash2(i, n, 233) < 0.7) continue; // the worn path stays mostly clear
        const k = hash2(i, n, 234), y = y0 + theme.bump(wx, wz, false);
        if (w > 0.12) g.cone(wx - ax, y - 0.05, wz - az, 0.22, 0.05, 0.7 + k * 0.6, 4, shade(REED, 0.85 + k * 0.3));
        else g.cone(wx - ax, y - 0.05, wz - az, 0.3 + k * 0.3, 0.05, 0.25 + k * 0.35, 4, shade(k < 0.3 ? TUFT2 : TUFT, 0.85 + k * 0.3));
      }
      // the odd fallen log near the edge
      if (hash2(i, 235, road.seed) < 0.035) {
        const side = hash2(i, 236, road.seed) < 0.5 ? -1 : 1, l = side * (HW - 2 - hash2(i, 237, road.seed) * 6);
        const wx = road.x(i) + sx * l, wz = road.z(i) + sz * l;
        g.box(wx - ax, y0 + theme.bump(wx, wz, false) + 0.2, wz - az, 3 + hash2(i, 238, road.seed) * 3, 0.5, 0.5, LOG, -th + (hash2(i, 239, road.seed) - 0.5) * 1.6, LOG2);
      }
    }
  },
};
export default theme;
