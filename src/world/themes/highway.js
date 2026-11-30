// Open Highway: eight lanes (four each way) of long, fast bends across rolling country.
import { noise2, hash2, rgb, shade, smoothstep } from '../../util.js';
import { DS } from '../road.js';

const GRASS = rgb(0x7fa24a), GRASS2 = rgb(0x6a8f3f), DRY = rgb(0xb3a85f), FIELD = rgb(0x93b352), SOIL = rgb(0x8b7a55);
const VERGE = rgb(0x86995a), TRUNK = rgb(0x5a4332), LEAF = rgb(0x4f8a3a), LEAF2 = rgb(0x6fa13d), BUSH = rgb(0x577d36), ROCK = rgb(0x8f8f8a);
const STEEL = rgb(0x9aa1a8), DARK = rgb(0x2b2f35), LAMP = rgb(0xf4f1dc), BOARD = rgb(0x1f6b3e), WHITE = rgb(0xf1f1ee), CONC = rgb(0xb5b3ab);

const theme = {
  id: 'highway',
  name: 'Open Highway',
  blurb: '8 lanes, long fast bends',
  road: {
    hw: 15.2,
    lanes: 4,
    waves: [{ a: 0.5, l: 2100 }, { a: 0.22, l: 900 }, { a: 0.06, l: 400 }],
    modBase: 0.5,
    modLen: 5200,
  },
  traffic: { base: 27, spread: 6 }, // m/s in the slow lane, extra per lane toward the middle
  roadColors: { asphalt: 0x40434a, line: 0xf0f0ea, centre: 0xe8c33a, shoulder: 0x8d8a7c, rail: 0xb9bec4, post: 0x6c7076 },
  sky: { top: 0x3a7fd0, horizon: 0xc6dcee, fog: 0xbdd5ea },
  sun: [0.45, 0.8, 0.35],
  flatMax: 34,
  blend: 60,
  detailBlend: 200,

  land(x, z) {
    return 34 * noise2(x / 3200, z / 3200, 61) + 9 * noise2(x / 900, z / 900, 62);
  },
  detail(x, z) {
    const hills = Math.max(0, noise2(x / 1500, z / 1500, 63));
    return 20 * noise2(x / 520, z / 520, 64) + 70 * hills * hills + 4 * noise2(x / 90, z / 90, 65);
  },
  flatAt() {
    return 34;
  },
  groundColor(h, flat, dist, x, z, k) {
    const v = 0.94 + 0.12 * hash2(Math.floor(x / 8), Math.floor(z / 8) * 2 + k, 66);
    if (dist < 30) return shade(VERGE, v);
    if (flat < 0.8) return shade(SOIL, v);
    // big farm fields in different colours
    const f = hash2(Math.floor(x / 190), Math.floor(z / 150), 67);
    const patch = noise2(x / 260, z / 260, 68);
    if (patch > 0.2) return shade(f < 0.33 ? FIELD : f < 0.66 ? DRY : GRASS2, v);
    return shade(patch < -0.35 ? GRASS2 : GRASS, v);
  },

  scatter(g, t) {
    const count = Math.round(34 * t.density);
    for (let n = 0; n < count; n++) {
      const lx = t.rnd() * t.TILE, lz = t.rnd() * t.TILE, r = t.rnd(), r2 = t.rnd();
      const d = t.distAt(lx, lz);
      if (d < 38) continue;
      const wx = t.ax + lx, wz = t.az + lz;
      const y = t.heightAt(lx, lz);
      const wood = noise2(wx / 240, wz / 240, 69);
      if (wood > 0.1 || r < 0.12) {
        const th = 5 + r * 5, cr = 2.4 + r2 * 2.6, lc = r2 < 0.3 ? LEAF2 : LEAF;
        g.cone(lx, y - 0.4, lz, 0.34, 0.24, th * 0.5, 5, TRUNK);
        g.cone(lx, y + th * 0.35, lz, cr * 0.75, cr, th * 0.4, 6, shade(lc, 0.9));
        g.cone(lx, y + th * 0.75, lz, cr, cr * 0.35, th * 0.5, 6, lc);
      } else if (r < 0.5) g.cone(lx, y - 0.15, lz, 0.8 + r2, 0.3, 0.8 + r2 * 0.7, 5, shade(BUSH, 0.85 + r2 * 0.4));
      else if (r < 0.58) g.cone(lx, y - 0.2, lz, 0.6 + r2, 0.3, 0.5 + r2 * 0.6, 5, shade(ROCK, 0.8 + r2 * 0.4));
    }
  },

  roadside(g, road, i0, i1, ax, az) {
    const hw = road.hw;
    for (let i = i0; i < i1; i++) {
      const th = road.th(i), sx = Math.sin(th), sz = -Math.cos(th);
      const x = road.x(i) - ax, y = road.y(i), z = road.z(i) - az;
      // street lamps every 40 m, both sides, arm reaching over the road
      if (i % 10 === 0) {
        for (const side of [-1, 1]) {
          const off = side * (hw + 1.9);
          const px = x + sx * off, pz = z + sz * off;
          g.box(px, y + 4.5, pz, 0.16, 9, 0.16, STEEL, -th);
          g.box(px - sx * side * 1.5, y + 8.9, pz - sz * side * 1.5, 0.12, 0.12, 3.0, STEEL, -th);
          g.box(px - sx * side * 2.9, y + 8.8, pz - sz * side * 2.9, 0.3, 0.12, 0.7, LAMP, -th);
        }
      }
      // overhead sign gantry roughly every 1.4 km (boards are blank)
      if (((i % 350) + 350) % 350 === 120) {
        for (const side of [-1, 1]) {
          const off = side * (hw + 2.3);
          g.box(x + sx * off, y + 3.6, z + sz * off, 0.4, 7.2, 0.4, STEEL, -th);
        }
        g.box(x, y + 7.1, z, 0.35, 0.5, 2 * hw + 5, STEEL, -th);
        for (const k of [-0.5, 0.5]) {
          g.box(x + sx * hw * k, y + 6.2, z + sz * hw * k, 0.12, 2.2, hw * 0.8, BOARD, -th);
          g.box(x + sx * hw * k, y + 5.3, z + sz * hw * k, 0.14, 0.12, hw * 0.74, WHITE, -th);
        }
      }
      // blank roadside hoarding now and then
      const h = hash2(i, 71, road.seed);
      if (h < 0.006) {
        const side = hash2(i, 72, road.seed) < 0.5 ? -1 : 1;
        const off = side * (hw + 13);
        const px = x + sx * off, pz = z + sz * off;
        for (const k of [-3, 3]) g.box(px + k * sx, y + 2.5, pz + k * sz, 0.3, 5, 0.3, DARK, -th);
        g.box(px, y + 6.4, pz, 0.25, 3.6, 9, CONC, -th + 0.35 * side);
      }
    }
  },
};
export default theme;
export { smoothstep, DS };
