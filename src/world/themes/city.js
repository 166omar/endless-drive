// Night City: a wet six-lane avenue between tall buildings, at night, in the rain.
// The road, kerbs and pavements are built here; buildings, lamps, signs and lights
// are instanced copies laid out by world/city.js.
import { hash2, rgb, shade } from '../../util.js';
import { CityFX } from '../city.js';

const PAVE = rgb(0x50545a), KERB = rgb(0x74777b), GROUND = rgb(0x16181b), WHITE = rgb(0xcfd0c8);

const theme = {
  id: 'city',
  name: 'Night City',
  blurb: 'Rain, neon and a wet road',
  night: true,
  road: {
    hw: 10.6,
    lanes: 3,
    waves: [{ a: 0.2, l: 2300 }, { a: 0.08, l: 800 }],
    modBase: 0.35,
    modLen: 4200,
    rails: false,
    runoff: 0.25,
  },
  traffic: { base: 17, spread: 4 },
  roadColors: { asphalt: 0x2a2d31, line: 0xd6d6cd, centre: 0xd8b03a, shoulder: 0x202225, rail: 0x555555, post: 0x333333 },
  sky: { top: 0x05080d, horizon: 0x2a3a36, fog: 0x2a3a36, cloud: [0.004, 0.006, 0.008] },
  sun: [-0.35, 0.8, 0.45],
  // dim blue night light; the street itself is lit by lamps, windows and headlights
  light: { hemi: [0x7890b4, 0x4a3f33, 1.7], sun: [0x9fb6dc, 0.7] },
  fogNear: 0.02,
  fogFar: 0.64,
  // colour grade: teal shadows, amber highlights, strong glow, dark corners, a little film grain
  look: { aces: true, exposure: 1.25, bloom: 1.0, threshold: 1.0, knee: 0.7, sat: 1.14, contrast: 1.1, shadow: [0.84, 1.03, 0.99], high: [1.09, 1.0, 0.85], vignette: 0.45, grain: 0.035 },
  carShine: 0.3, // car paint reflects far less of its studio lighting at night
  flatMax: 70,
  blend: 10,
  detailBlend: 10,

  land() { return 0; },
  detail() { return 0; },
  flatAt() { return 70; },
  groundColor(h, flat, dist, x, z, k) {
    return shade(GROUND, 0.85 + 0.3 * hash2(Math.floor(x / 8), Math.floor(z / 8) * 2 + k, 81));
  },
  makeFx(o) { return new CityFX(o); },

  roadside(g, road, i0, i1, ax, az) {
    const hw = road.hw, a = hw + 0.3, b = hw + 6.7;
    const P = (i, lat, y) => { const th = road.th(i); return [road.x(i) - ax + Math.sin(th) * lat, road.y(i) + y, road.z(i) - az - Math.cos(th) * lat]; };
    for (let i = i0; i < i1; i++) {
      for (const side of [-1, 1]) {
        // raised pavement in slabs, with a kerb face toward the road
        const p0 = P(i, side * a, 0.19), p1 = P(i + 1, side * a, 0.19), q0 = P(i, side * b, 0.19), q1 = P(i + 1, side * b, 0.19);
        const c = shade(PAVE, 0.9 + 0.2 * hash2(i, side + 5, 83));
        if (side > 0) g.quad(p0, p1, q1, q0, c); else g.quad(p1, p0, q0, q1, c);
        g.quad2(P(i, side * a, -0.05), P(i + 1, side * a, -0.05), p1, p0, KERB);
      }
      // zebra crossing under each signal mast
      const k = Math.floor(i / 6);
      if (((k % 14) + 14) % 14 === 5 && ((i % 6) + 6) % 6 === 0) {
        for (let lat = -hw + 0.9; lat < hw - 0.6; lat += 1.3) {
          g.quad2(P(i, lat, 0.045), P(i + 1, lat, 0.045), P(i + 1, lat + 0.62, 0.045), P(i, lat + 0.62, 0.045), WHITE);
        }
      }
    }
  },
};
export default theme;
