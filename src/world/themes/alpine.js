// Alpine pass: a tight, winding mountain road with pines, chalets and the odd hotel.
import { noise2, hash2, rgb, shade, mix, smoothstep, clamp } from '../../util.js';
import { DS } from '../road.js';

const GRASS = rgb(0x6f9a45), GRASS2 = rgb(0x587f38), MEADOW = rgb(0x8fb257), ROCK = rgb(0x8b8d8f), ROCK2 = rgb(0x6f7275);
const SNOW = rgb(0xe6ecf3), VERGE = rgb(0x7c9150), PINE = rgb(0x2f5d3a), PINE2 = rgb(0x24492d), TRUNK = rgb(0x5a4332);
const WALL = rgb(0xefe6d2), WOOD = rgb(0x7a5234), WOOD2 = rgb(0x5f3f28), ROOF = rgb(0x4a3a33), WINDOW = rgb(0x2b3a4a);
const BUSH = rgb(0x4f7a35), LEAF = rgb(0x5d9140), LEAF2 = rgb(0x86a83f), FLOWER1 = rgb(0xf2d23c), FLOWER2 = rgb(0xe9e6f2), FLOWER3 = rgb(0xc65ab0), SIGN = rgb(0xc8202a), WHITE = rgb(0xf3f3f0);
const ASPH = rgb(0x3a3d42), RED = rgb(0xb5332e), STONE = rgb(0xa49f97);

const HOTEL_GAP = 21000, HOTEL_FIRST = 2600;
function hotelS(n) {
  return HOTEL_FIRST + n * HOTEL_GAP + (n === 0 ? 0 : (hash2(n, 91, 5) - 0.5) * 8000);
}
function nearestHotel(s) {
  const n = Math.round((s - HOTEL_FIRST) / HOTEL_GAP);
  let best = Infinity, bs = 0;
  for (let k = n - 1; k <= n + 1; k++) {
    const hs = hotelS(k);
    if (Math.abs(hs - s) < best) { best = Math.abs(hs - s); bs = hs; }
  }
  return [best, bs];
}

const theme = {
  id: 'alpine',
  name: 'Alpine Pass',
  road: {
    hw: 4.6,
    waves: [{ a: 0.7, l: 640 }, { a: 0.42, l: 247 }, { a: 0.22, l: 139 }],
    modBase: 0.3,
    modLen: 2300,
  },
  blurb: 'Tight mountain bends',
  traffic: { base: 20, spread: 0 },
  roadColors: { asphalt: 0x3b3e44, line: 0xe9e9e4, centre: 0xe8c33a, shoulder: 0x8a8576, rail: 0xb9bec4, post: 0x6c7076 },
  sky: { top: 0x3a7fd0, horizon: 0xbcd6ec, fog: 0xb4cfe6 },
  sun: [0.45, 0.8, 0.35],
  flatMax: 80,
  blend: 70,
  detailBlend: 230,

  land(x, z) {
    return 170 * noise2(x / 2600, z / 2600, 11) + 42 * noise2(x / 1100, z / 1100, 12);
  },
  detail(x, z) {
    const m = noise2(x / 700, z / 700, 21);
    const ridge = 1 - Math.abs(noise2(x / 380, z / 380, 22));
    let h = 190 * m + 22 * noise2(x / 95, z / 95, 23);
    if (m > 0) h += 210 * m * ridge * ridge;
    return h;
  },
  // width of flat ground beside the road at distance s (wider at hotels)
  flatAt(s) {
    const [d] = nearestHotel(s);
    return 20 + 60 * (1 - smoothstep(55, 95, d));
  },
  groundColor(h, flat, dist, x, z, k) {
    const v = 0.93 + 0.14 * hash2(Math.floor(x / 8), Math.floor(z / 8) * 2 + k, 31);
    if (dist < 16) return shade(VERGE, v);
    const snowLine = 250 + 40 * noise2(x / 300, z / 300, 32);
    if (h > snowLine && flat > 0.55) return shade(SNOW, 0.96 + 0.05 * v);
    if (flat < 0.74) return shade(h > snowLine - 60 ? ROCK : ROCK2, v);
    if (h > snowLine - 45) return shade(mix(ROCK, SNOW, 0.45), v);
    const patch = noise2(x / 160, z / 160, 33);
    return shade(patch > 0.25 ? MEADOW : patch < -0.3 ? GRASS2 : GRASS, v);
  },

  // trees and boulders on a terrain tile
  scatter(g, t) {
    // low plants and stones close to the road
    const small = Math.round(46 * t.density);
    for (let n = 0; n < small; n++) {
      const lx = t.rnd() * t.TILE, lz = t.rnd() * t.TILE, r = t.rnd(), r2 = t.rnd();
      const d = t.distAt(lx, lz);
      if (d < 11 || d > 70) continue;
      const y = t.heightAt(lx, lz);
      if (r < 0.5) g.cone(lx, y - 0.15, lz, 0.7 + r2 * 0.9, 0.25, 0.7 + r2 * 0.8, 5, shade(BUSH, 0.85 + r2 * 0.4));
      else if (r < 0.72) g.cone(lx, y - 0.2, lz, 0.5 + r2 * 0.9, 0.2 + r2 * 0.3, 0.5 + r2 * 0.7, 5, shade(ROCK, 0.8 + r2 * 0.5));
      else g.cone(lx, y - 0.05, lz, 0.35, 0.3, 0.32, 4, r2 < 0.33 ? FLOWER1 : r2 < 0.66 ? FLOWER2 : FLOWER3);
    }
    const count = Math.round(64 * t.density);
    for (let n = 0; n < count; n++) {
      const lx = t.rnd() * t.TILE, lz = t.rnd() * t.TILE, r = t.rnd(), r2 = t.rnd();
      const d = t.distAt(lx, lz);
      if (d < 13) continue;
      const wx = t.ax + lx, wz = t.az + lz;
      const forest = noise2(wx / 210, wz / 210, 41);
      if (forest < -0.15 && r > 0.25) continue;
      const y = t.heightAt(lx, lz);
      if (y > 215) continue;
      const slope = Math.abs(t.heightAt(lx + 3, lz) - y) + Math.abs(t.heightAt(lx, lz + 3) - y);
      if (slope > 4.2) {
        if (r2 < 0.3) g.cone(lx, y - 0.6, lz, 1.6 + r * 2, 0.5 + r, 1.6 + r * 1.8, 5, shade(ROCK, 0.85 + r2));
        continue;
      }
      if (y < 40 && forest < 0.2 && r2 < 0.45) {
        // broadleaf tree in the valleys
        const th = 4 + r * 4, cr = 2.2 + r2 * 2.5, lc = r2 < 0.2 ? LEAF2 : LEAF;
        g.cone(lx, y - 0.4, lz, 0.32, 0.22, th * 0.5, 5, TRUNK);
        g.cone(lx, y + th * 0.35, lz, cr * 0.75, cr, th * 0.4, 6, shade(lc, 0.9));
        g.cone(lx, y + th * 0.75, lz, cr, cr * 0.35, th * 0.5, 6, lc);
        continue;
      }
      const hgt = 6 + r * 7, rad = 1.7 + r2 * 1.3;
      const c = r2 > 0.5 ? PINE : PINE2;
      g.cone(lx, y - 0.4, lz, 0.28, 0.2, hgt * 0.3, 4, TRUNK);
      g.cone(lx, y + hgt * 0.18, lz, rad, 0, hgt * 0.55, 5, c);
      g.cone(lx, y + hgt * 0.48, lz, rad * 0.68, 0, hgt * 0.52, 5, shade(c, 1.12));
    }
  },

  // buildings beside the road, added to the road mesh
  roadside(g, road, i0, i1, ax, az) {
    for (let i = i0; i < i1; i++) {
      const s = i * DS;
      const [hd, hs] = nearestHotel(s);
      const th = road.th(i), sx = Math.sin(th), sz = -Math.cos(th);
      const x = road.x(i) - ax, y = road.y(i) - 0.38, z = road.z(i) - az;
      if (Math.round(hs / DS) === i) {
        hotel(g, x + sx * 44, y, z + sz * 44, -th, x, z, sx, sz, road.hw);
        continue;
      }
      if (hd < 110) continue;
      // warning boards on the outside of sharp bends
      const turn = road.th(i + 1) - road.th(i - 1);
      if (Math.abs(turn) > 0.1 && i % 3 === 0) {
        const off = Math.sign(turn) * (road.hw + 2.1);
        const px = x + sx * off, pz = z + sz * off;
        g.box(px, y + 0.75, pz, 0.08, 1.5, 0.08, STONE, -th);
        g.box(px, y + 1.55, pz, 0.06, 0.6, 1.3, SIGN, -th);
        for (const k of [-0.4, 0, 0.4]) g.box(px - Math.sin(th) * k, y + 1.55, pz + Math.cos(th) * k, 0.08, 0.42, 0.14, WHITE, -th);
      }
      const h = hash2(i, 51, road.seed);
      if (h < 0.022) {
        const side = hash2(i, 52, road.seed) < 0.5 ? -1 : 1;
        const off = side * (road.hw + 9.5);
        chalet(g, x + sx * off, y, z + sz * off, -th + (side > 0 ? Math.PI : 0), hash2(i, 53, road.seed));
      } else if (h > 0.985) {
        // small stone marker
        const side = hash2(i, 54, road.seed) < 0.5 ? -1 : 1;
        const off = side * (road.hw + 2.2);
        g.box(x + sx * off, y + 0.5, z + sz * off, 0.35, 1.0, 0.35, STONE, -th, RED);
      }
    }
  },
};
export default theme;

// yaw turns local +z toward the road
function chalet(g, x, y, z, yaw, r) {
  const w = 8 + r * 3, d = 6.5, h = 2.9;
  g.box(x, y + 0.5, z, w, 1.0, d, STONE, yaw);
  g.box(x, y + 1.0 + h / 2, z, w, h, d, r > 0.5 ? WALL : WOOD, yaw);
  g.box(x, y + 1.0 + h + 1.0, z, w, 2.0, d, WOOD2, yaw);
  g.gable(x, y + 1.0 + h + 2.0, z, w + 1.6, d + 2.2, 2.4, ROOF, yaw);
  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  const P = (lx, lz) => [x + lx * cs + lz * sn, z - lx * sn + lz * cs];
  // windows and balcony on the road side
  for (let k = -1; k <= 1; k++) {
    const [px, pz] = P(k * w * 0.3, d / 2 + 0.04);
    g.box(px, y + 2.5, pz, 1.1, 1.2, 0.1, WINDOW, yaw);
    g.box(px, y + 5.0, pz, 1.0, 1.0, 0.1, WINDOW, yaw);
  }
  const [bx, bz] = P(0, d / 2 + 0.55);
  g.box(bx, y + 4.0, bz, w * 0.9, 0.22, 1.1, WOOD, yaw);
  g.box(bx, y + 4.5, P(0, d / 2 + 1.05)[1], w * 0.9, 0.8, 0.08, WOOD2, yaw);
  g.box(P(w * 0.3, 0)[0], y + 1.0 + h + 4.2, P(w * 0.3, 0)[1], 0.7, 1.6, 0.7, STONE, yaw);
}

function hotel(g, x, y, z, yaw, rx, rz, sx, sz, hw) {
  const w = 40, d = 15, floors = 4, fh = 3.2;
  // parking area between road and hotel
  const cs = Math.cos(yaw), sn = Math.sin(yaw);
  const P = (lx, lz) => [x + lx * cs + lz * sn, z - lx * sn + lz * cs];
  const lot = (l0, l1, half, col, lift) => {
    const tx = -sz, tz = sx; // along the road
    const a = [rx + sx * l0 - tx * half, y + lift, rz + sz * l0 - tz * half], b = [rx + sx * l0 + tx * half, y + lift, rz + sz * l0 + tz * half];
    const c = [rx + sx * l1 + tx * half, y + lift, rz + sz * l1 + tz * half], e = [rx + sx * l1 - tx * half, y + lift, rz + sz * l1 - tz * half];
    g.quad2(a, b, c, e, col);
  };
  lot(hw + 2.9, 33, 30, ASPH, 0.06);
  for (let k = -5; k <= 5; k++) {
    const tx = -sz, tz = sx;
    const px = rx + sx * 28 + tx * k * 5, pz = rz + sz * 28 + tz * k * 5;
    g.box(px, y + 0.09, pz, 0.14, 0.04, 5, rgb(0xe9e9e4), yaw);
  }
  g.box(x, y + 0.6, z, w + 1, 1.2, d + 1, STONE, yaw);
  g.box(x, y + 1.2 + (floors * fh) / 2, z, w, floors * fh, d, WALL, yaw);
  g.gable(x, y + 1.2 + floors * fh, z, w + 2.5, d + 3.5, 5.2, ROOF, yaw);
  // centre block
  g.box(x, y + 1.2 + (floors * fh) / 2 + 1.6, z, 11, floors * fh + 3.2, d + 2, WOOD, yaw);
  g.gable(x, y + 1.2 + floors * fh + 3.2, z, 12.5, d + 5, 4.2, ROOF, yaw + Math.PI / 2);
  for (let f = 0; f < floors; f++) {
    const yy = y + 1.2 + f * fh;
    for (let k = -8; k <= 8; k++) {
      if (Math.abs(k) < 3) continue;
      const [px, pz] = P(k * 2.3, d / 2 + 0.05);
      g.box(px, yy + 1.7, pz, 1.2, 1.5, 0.1, WINDOW, yaw);
    }
    if (f > 0) {
      for (const sgn of [-1, 1]) {
        const [px, pz] = P(sgn * 13, d / 2 + 0.7);
        g.box(px, yy + 0.1, pz, 13.5, 0.2, 1.3, WOOD2, yaw);
        const [qx, qz] = P(sgn * 13, d / 2 + 1.3);
        g.box(qx, yy + 0.6, qz, 13.5, 0.8, 0.08, WOOD, yaw);
      }
    }
  }
  // entrance canopy and sign board (blank)
  const [ex, ez] = P(0, d / 2 + 2.6);
  g.box(ex, y + 4.4, ez, 9, 0.3, 4.5, RED, yaw);
  g.box(P(-4, d / 2 + 4.5)[0], y + 2.6, P(-4, d / 2 + 4.5)[1], 0.3, 3.6, 0.3, STONE, yaw);
  g.box(P(4, d / 2 + 4.5)[0], y + 2.6, P(4, d / 2 + 4.5)[1], 0.3, 3.6, 0.3, STONE, yaw);
  const [dx, dz] = P(0, d / 2 + 1.05);
  g.box(dx, y + 2.3, dz, 3.2, 2.6, 0.1, WINDOW, yaw);
  // flag poles
  for (const k of [-16, 16]) {
    const [fx, fz] = P(k, d / 2 + 6);
    g.box(fx, y + 4.5, fz, 0.14, 9, 0.14, STONE, yaw);
    g.box(fx + 0.7 * cs, y + 8.3, fz - 0.7 * sn, 1.4, 0.9, 0.05, k < 0 ? RED : rgb(0xf1f1f1), yaw);
  }
}

export { nearestHotel, clamp };
