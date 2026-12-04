// Builds a car from one row of measurements. The body is a smooth skin stretched
// over cross-sections placed along the car; lights, bumpers, door lines, mirrors,
// wings and detailed wheels are added on top.
// Local axes: +z forward, +y up, origin on the ground midway between the axles.
import * as THREE from 'three';
import { Geo, rgb, shade, lerp, clamp } from '../util.js';

const GLASS = rgb(0x1a2733), DARK = rgb(0x101214), TRIM = rgb(0x1c1f23), TYRE = rgb(0x151618), LIGHT = rgb(0xf6f8ff);
const AMBER = rgb(0xffa733), STEEL = rgb(0x8d9299), CHROME = rgb(0xc9ced6), PLATE = rgb(0xf1f1ee), LENS = rgb(0xdfe9f5);
const RIMS = { silver: 0xc9ced6, dark: 0x2c3036, gold: 0xc9a13a, white: 0xf0f0f0, bronze: 0x8a6a45, black: 0x17181b };

function profile(points, soft = 0) {
  const p = points.slice().sort((a, b) => a[0] - b[0]);
  const n = p.length;
  const m = p.map((q, i) => (i === 0 ? (p[1][1] - q[1]) / Math.max(1e-6, p[1][0] - q[0]) : i === n - 1 ? (q[1] - p[n - 2][1]) / Math.max(1e-6, q[0] - p[n - 2][0]) : (p[i + 1][1] - p[i - 1][1]) / Math.max(1e-6, p[i + 1][0] - p[i - 1][0])));
  return (f) => {
    if (f <= p[0][0]) return p[0][1];
    for (let i = 1; i < n; i++) {
      if (f <= p[i][0]) {
        const h = Math.max(1e-6, p[i][0] - p[i - 1][0]);
        const t = (f - p[i - 1][0]) / h;
        const lin = lerp(p[i - 1][1], p[i][1], t);
        if (!soft) return lin;
        const t2 = t * t, t3 = t2 * t;
        const cub = (2 * t3 - 3 * t2 + 1) * p[i - 1][1] + (t3 - 2 * t2 + t) * h * m[i - 1] + (-2 * t3 + 3 * t2) * p[i][1] + (t3 - t2) * h * m[i];
        return lerp(lin, cub, soft);
      }
    }
    return p[n - 1][1];
  };
}

// ---- materials: glossy paint with a soft sky reflection -------------------------
let paintMat = null, wheelMat = null, glassMat = null, quality = 'medium', lod = false, ultraEnv = null;
// Low: simple shiny paint, solid glass. Medium: see-through glass with an interior.
// High: metallic paint under a clear coat.
// Ultra passes a prefiltered (PMREM) sky texture for real reflections.
export function setCarQuality(q, env) {
  if (q === quality && paintMat && (env || null) === ultraEnv) return;
  quality = q;
  ultraEnv = env || null;
  for (const m of [paintMat, wheelMat, glassMat]) m?.dispose();
  paintMat = wheelMat = glassMat = null;
}
function materials() {
  if (paintMat) return;
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 128;
  const x = cv.getContext('2d'), gr = x.createLinearGradient(0, 0, 0, 128);
  gr.addColorStop(0, '#4f8fdc');
  gr.addColorStop(0.36, '#b9d6f2');
  gr.addColorStop(0.49, '#f6fafe');
  gr.addColorStop(0.52, '#8f9488');
  gr.addColorStop(0.62, '#565b52');
  gr.addColorStop(1, '#24282a');
  x.fillStyle = gr;
  x.fillRect(0, 0, 256, 128);
  // a few soft clouds and a sun patch give the paint something to reflect
  x.fillStyle = 'rgba(255,255,255,.55)';
  for (const [cx, cy, w, h] of [[30, 30, 46, 9], [96, 22, 60, 11], [170, 36, 52, 9], [226, 26, 40, 8]]) { x.beginPath(); x.ellipse(cx, cy, w / 2, h / 2, 0, 0, Math.PI * 2); x.fill(); }
  x.fillStyle = 'rgba(255,250,235,.9)';
  x.beginPath(); x.arc(140, 14, 7, 0, Math.PI * 2); x.fill();
  const env = new THREE.CanvasTexture(cv);
  env.mapping = THREE.EquirectangularReflectionMapping;
  env.colorSpace = THREE.SRGBColorSpace;
  if (quality === 'ultra' && ultraEnv) {
    paintMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 0.4, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.03, envMap: ultraEnv, envMapIntensity: 0.65 });
    wheelMat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.7, roughness: 0.35, envMap: ultraEnv, envMapIntensity: 0.9 });
    glassMat = new THREE.MeshPhysicalMaterial({ color: 0x0c1620, metalness: 0, roughness: 0.03, envMap: ultraEnv, envMapIntensity: 1.4, transparent: true, opacity: 0.55, depthWrite: false });
    return;
  }
  // Medium and High: glossy metallic paint lit by a photo-studio reflection (same look as the real 3D models)
  let studio = null;
  if (quality !== 'low') {
    const sc = document.createElement('canvas'); sc.width = 512; sc.height = 256;
    const y = sc.getContext('2d'), sg = y.createLinearGradient(0, 0, 0, 256);
    sg.addColorStop(0, '#ffffff'); sg.addColorStop(0.18, '#e9edf2'); sg.addColorStop(0.42, '#aab2bd'); sg.addColorStop(0.5, '#5a6068'); sg.addColorStop(0.56, '#2c2f33'); sg.addColorStop(1, '#111214');
    y.fillStyle = sg; y.fillRect(0, 0, 512, 256);
    y.fillStyle = '#ffffff';
    for (const [a, b, w, h] of [[60, 40, 90, 26], [220, 30, 120, 30], [400, 44, 80, 24]]) y.fillRect(a, b, w, h);
    studio = new THREE.CanvasTexture(sc);
    studio.mapping = THREE.EquirectangularReflectionMapping;
    studio.colorSpace = THREE.SRGBColorSpace;
  }
  if (quality === 'high' || quality === 'ultra') {
    paintMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.32, clearcoat: 0.45, clearcoatRoughness: 0.04, envMap: studio, envMapIntensity: 1.5 });
    wheelMat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.45, envMap: studio, envMapIntensity: 0.8 });
  } else if (quality === 'medium') {
    paintMat = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.34, envMap: studio, envMapIntensity: 1.5 });
    wheelMat = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 30, specular: 0x333333 });
  } else {
    paintMat = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 80, specular: 0x6a6a6a, envMap: env, reflectivity: 0.09, combine: THREE.MixOperation });
    wheelMat = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 30, specular: 0x333333 });
  }
  const clear = quality !== 'low';
  glassMat = new THREE.MeshPhongMaterial({ color: clear ? 0x070a0d : 0x1a2733, shininess: 120, specular: 0x9aa4b0, envMap: studio || env, reflectivity: clear ? 0.45 : 0.25, combine: THREE.MixOperation, transparent: clear, opacity: clear ? 0.75 : 1, depthWrite: !clear });
}

// ---- wheels ---------------------------------------------------------------------
const wheelCache = new Map();
function wheelGeo(r, w, rimHex, style) {
  const key = r.toFixed(3) + '|' + w.toFixed(3) + '|' + rimHex + '|' + style + '|' + quality + '|' + lod;
  if (wheelCache.has(key)) return wheelCache.get(key);
  const g = new Geo();
  const n = lod ? 10 : quality === 'low' ? 20 : quality === 'ultra' ? 56 : 32, rim = rgb(rimHex), rimD = shade(rim, 0.55);
  const xo = w / 2, xi = -w / 2, xs = xo - 0.03, rs = r - 0.028, rr = r * 0.7, xb = xo - 0.085;
  const Q = (x, rad, a) => [x, rad * Math.cos(a), rad * Math.sin(a)];
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
    const tread = shade(TYRE, i % 2 ? 1 : 1.3);
    g.quad(Q(-xs, r, a0), Q(-xs, r, a1), Q(xs, r, a1), Q(xs, r, a0), tread); // tread
    g.quad(Q(xs, r, a0), Q(xs, r, a1), Q(xo, rs, a1), Q(xo, rs, a0), TYRE); // outer shoulder
    g.quad(Q(xi, rs, a0), Q(xi, rs, a1), Q(-xs, r, a1), Q(-xs, r, a0), TYRE); // inner shoulder
    g.quad(Q(xo, rs, a0), Q(xo, rs, a1), Q(xo, rr, a1), Q(xo, rr, a0), shade(TYRE, 1.15)); // sidewall
    g.quad(Q(xo, rr, a0), Q(xo, rr, a1), Q(xo, rr - 0.018, a1), Q(xo, rr - 0.018, a0), rim); // rim lip
    g.quad(Q(xo, rr - 0.018, a0), Q(xo, rr - 0.018, a1), Q(xb, rr - 0.03, a1), Q(xb, rr - 0.03, a0), rimD); // barrel
    g.tri([xb, 0, 0], Q(xb, rr - 0.03, a0), Q(xb, rr - 0.03, a1), i % 5 === 0 ? shade(STEEL, 0.8) : STEEL); // brake disc
    g.tri([xi, 0, 0], Q(xi, rs, a1), Q(xi, rs, a0), DARK);
  }
  // spokes
  const spokes = { five: [5, 0.34, 0.11], ten: [10, 0.15, 0.06], mesh: [14, 0.1, 0.05], six: [6, 0.28, 0.1], seven: [7, 0.22, 0.08], disc: [9, 0.345, 0.3], turbine: [18, 0.1, 0.11] }[style] || [5, 0.34, 0.11];
  const [ns, dIn, dOut] = spokes, rin = r * 0.13, rout = rr - 0.02, xf = xo - 0.022;
  for (let i = 0; i < ns; i++) {
    const a = (i / ns) * Math.PI * 2 + 0.2;
    g.quad(Q(xf, rout, a - dOut), Q(xf, rout, a + dOut), Q(xf, rin, a + dIn), Q(xf, rin, a - dIn), rim);
    // spoke sides give it thickness
    g.quad(Q(xf, rout, a + dOut), Q(xb, rout, a + dOut), Q(xb, rin, a + dIn), Q(xf, rin, a + dIn), rimD);
    g.quad(Q(xb, rout, a - dOut), Q(xf, rout, a - dOut), Q(xf, rin, a - dIn), Q(xb, rin, a - dIn), rimD);
  }
  const hn = 10, rh = r * 0.17;
  for (let i = 0; i < hn; i++) {
    const a0 = (i / hn) * Math.PI * 2, a1 = ((i + 1) / hn) * Math.PI * 2;
    g.tri([xf + 0.012, 0, 0], Q(xf + 0.006, rh, a0), Q(xf + 0.006, rh, a1), i % 2 ? rim : shade(rim, 0.8));
    g.quad(Q(xf + 0.006, rh, a0), Q(xf - 0.03, rh, a0), Q(xf - 0.03, rh, a1), Q(xf + 0.006, rh, a1), rimD);
  }
  const geo = g.build(35);
  wheelCache.set(key, geo);
  return geo;
}

// def: template defaults merged with the car's row. paintHex overrides def.paint.
export function buildCar(def, paintHex) {
  let steerAt = null;
  materials();
  const d = def;
  const paint = rgb(paintHex ?? d.paint);
  const lower = d.lower != null ? rgb(d.lower) : paint;
  const roofC = d.roofCol != null ? rgb(d.roofCol) : paint;
  const L = d.L, W = d.W, H = d.H, wb = d.wb, fo = d.fo;
  const zF = wb / 2 + fo;
  const zOf = (f) => zF - f * L;
  const fa = fo / L, ra = (fo + wb) / L;
  const wr = d.wr, wrR = d.wrR ?? d.wr, tw = d.tw, twR = d.twR ?? d.tw;
  const front = d.front ?? 0.98, hips = d.hips ?? 1.0, waist = d.waist ?? 0.94;
  const soft = d.soft ?? 0.85;
  const F1 = !!d.formula;

  const beltPts = [[0, d.noseH], [fa, d.hood], [d.cowlF, d.cowlH], [d.deckF, d.deckH], [1, d.tailH]];
  if (d.deckR != null && d.deckF < ra - 0.03) beltPts.push([ra, d.deckR]);
  const belt = profile(beltPts, soft);
  const roof = profile([[d.cowlF, d.cowlH], [d.roofF, H * (d.roofK ?? 1)], [d.roofR, H * (d.roofK2 ?? 0.97)], [d.deckF, d.deckH]], soft);
  const width = profile(d.widthPts || [[0, d.noseW], [0.07, lerp(d.noseW, front, 0.8)], [fa, front], [(d.cowlF + d.roofF) / 2, waist], [Math.min(d.roofR, ra - 0.08), waist], [ra, hips], [0.96, lerp(hips, d.tailW, 0.45)], [1, d.tailW]], soft);
  const bottom = profile([[0, d.ride + d.noseLift], [0.08, d.ride], [Math.min(0.97, ra + 0.05), d.ride], [1, d.ride + d.tailLift]]);
  const cab = d.cab ?? 0.68;
  const inCabin = (f) => f > d.cowlF + 1e-4 && f < d.deckF - 1e-4;
  const wAt = (f) => (W / 2) * width(f);

  // station positions: key points, then extra ones in between for smooth curves
  let fs = [0, 0.03, 0.07, fa, d.cowlF, d.roofF, d.roofR, d.deckF, ra, 0.96, 1, ...(d.extra || [])].sort((a, b) => a - b);
  const keep = [], keyF = [d.cowlF, d.roofF, d.roofR, d.deckF];
  for (const f of fs) {
    const last = keep[keep.length - 1];
    if (last != null && f - last < 0.022) {
      if (keyF.includes(f) && !keyF.includes(last)) keep[keep.length - 1] = f;
      continue;
    }
    keep.push(f);
  }
  fs = keep;
  const step = soft > 0 ? (lod ? 0.1 : quality === 'low' ? 0.045 : quality === 'ultra' ? 0.014 : 0.022) : 0.06;
  const dense = [];
  for (let i = 0; i < fs.length; i++) {
    dense.push(fs[i]);
    if (i < fs.length - 1) {
      const gap = fs[i + 1] - fs[i], parts = Math.max(1, Math.round(gap / step));
      for (let k = 1; k < parts; k++) dense.push(fs[i] + (gap * k) / parts);
    }
  }
  fs = dense;

  const archK = d.archK ?? 1.14;
  const archF = wr * archK, archR = wrR * archK;
  const fender = (f) => {
    if (F1) return 0;
    const z = zOf(f);
    let top = 0;
    const dzF = z - wb / 2, dzR = z + wb / 2;
    if (Math.abs(dzF) < archF) top = Math.max(top, wr + Math.sqrt(archF * archF - dzF * dzF) + 0.05);
    if (Math.abs(dzR) < archR) top = Math.max(top, wrR + Math.sqrt(archR * archR - dzR * dzR) + 0.05);
    return top;
  };

  // one half cross-section, 10 points from the roof centre down to the floor centre
  const ring = (f) => {
    const z = zOf(f), w = wAt(f), bot = bottom(f);
    if (inCabin(f)) {
      const rf = roof(f), b = belt(f), cw = w * cab;
      const mid = bot + (b - bot) * 0.5;
      return [[0, rf, z], [cw * 0.34, rf, z], [cw * 0.74, rf - 0.012, z], [cw, rf - 0.05, z], [w * 0.965, b + 0.01, z], [w, b - 0.06, z], [w, mid, z], [w * 0.985, bot + 0.1, z], [w * 0.93, bot, z], [0, bot, z]];
    }
    const t = belt(f), crown = d.crown ?? 0.03;
    const sh = Math.max(t - 0.07, fender(f));
    const mid = bot + (sh - bot) * 0.48;
    return [[0, t + crown, z], [w * 0.3, t + crown, z], [w * 0.62, t + crown * 0.5, z], [w * 0.84, Math.max(t - 0.01, sh - 0.015), z], [w * 0.965, sh, z], [w, sh - 0.06, z], [w, mid, z], [w * 0.985, bot + 0.1, z], [w * 0.93, bot, z], [0, bot, z]];
  };

  const g = new Geo(); // smooth body skin
  const gl = new Geo(); // glass
  const x = new Geo(); // crisp details
  const mir = (p) => [-p[0], p[1], p[2]];
  const quadBoth = (geo, a0, a1, b1, b0, col) => {
    geo.quad(a0, a1, b1, b0, col);
    geo.quad(mir(a0), mir(b0), mir(b1), mir(a1), col);
  };
  // rounder version of a cross-section: an extra point curved in between each pair
  // Rounder version of a cross-section: each pass adds a curved point between every
  // pair, so the wings, roof and sides are smooth curves instead of flat facets.
  // Low graphics and traffic use one pass, everything else two.
  const SUB = lod || quality === 'low' ? 2 : 4;
  const round = Math.max(soft, 0.4) * 0.9; // even boxy cars get softened edges
  const refine = (R, straightFrom) => {
    const n = R.length - 1, out = [];
    for (let i = 0; i < n; i++) {
      const p0 = R[Math.max(0, i - 1)], p1 = R[i], p2 = R[i + 1], p3 = R[Math.min(n, i + 2)];
      out.push(p1);
      const lx = (p1[0] + p2[0]) / 2, ly = (p1[1] + p2[1]) / 2;
      const cx = (-p0[0] + 9 * p1[0] + 9 * p2[0] - p3[0]) / 16, cy = (-p0[1] + 9 * p1[1] + 9 * p2[1] - p3[1]) / 16;
      const t = i >= straightFrom ? 0 : round;
      out.push([lx + (cx - lx) * t, ly + (cy - ly) * t, p1[2]]);
    }
    out.push(R[n]);
    return out;
  };
  const ringFine = (f) => {
    let R = refine(ring(f), 7);
    if (SUB === 4) R = refine(R, 14);
    return R;
  };
  const rings = fs.map(ringFine);
  const stripe = d.stripe != null ? rgb(d.stripe) : null;
  const cover = d.engineCover != null ? rgb(d.engineCover) : TRIM;
  for (let s = 0; s < fs.length - 1; s++) {
    const A = rings[s], B = rings[s + 1];
    const mid = (fs[s] + fs[s + 1]) / 2;
    const cabin = inCabin(mid);
    const screen = mid < d.roofF, rear = mid > d.roofR;
    for (let k = 0; k < 9; k++) {
      let col = paint;
      if (cabin && F1) {
        if (k === 0 && stripe) col = stripe;
      } else if (cabin) {
        if (k <= 2) {
          if (screen) col = GLASS;
          else if (rear) col = d.rearGlass === false ? (k <= 1 ? cover : paint) : GLASS;
          else col = k === 0 && stripe ? stripe : roofC;
        } else if (k === 3) col = (d.open && !screen) || (rear && !d.quarter) ? paint : GLASS;
      } else {
        if (k === 0 && stripe) col = stripe;
        if (k <= 2 && d.hoodCol != null && mid < d.cowlF) col = rgb(d.hoodCol);
        if (k <= 2 && d.deckCol != null && mid > d.deckF) col = rgb(d.deckCol);
      }
      if (k === 6 && d.lower != null) col = lower;
      if (k === 7) col = d.lower != null ? lower : shade(paint, 0.9);
      if (k === 8) col = DARK;
      for (let q = k * SUB; q < (k + 1) * SUB; q++) quadBoth(col === GLASS ? gl : g, A[q], A[q + 1], B[q + 1], B[q], col);
      // headlining under the roof so the sky does not show through it
      if (cabin && !F1 && !screen && !rear && k <= 2 && col !== GLASS && quality !== 'low' && !lod) {
        const dn = (q) => [q[0], q[1] - 0.025, q[2]];
        for (let q = k * SUB; q < (k + 1) * SUB; q++) quadBoth(x, dn(B[q]), dn(B[q + 1]), dn(A[q + 1]), dn(A[q]), DARK);
      }
    }
  }
  // nose and tail faces
  const cap = (R, frontFace) => {
    const c = [0, (R[0][1] + R[9 * SUB][1]) / 2, R[0][2]];
    for (let k = 0; k < 9 * SUB; k++) {
      const col = k >= 6 * SUB ? TRIM : paint;
      if (frontFace) { g.tri(c, R[k + 1], R[k], col); g.tri(c, mir(R[k]), mir(R[k + 1]), col); }
      else { g.tri(c, R[k], R[k + 1], col); g.tri(c, mir(R[k + 1]), mir(R[k]), col); }
    }
  };
  cap(rings[0], true);
  cap(rings[rings.length - 1], false);

  const both = (fn) => { fn(1); fn(-1); };
  const zN = zOf(0), zT = zOf(1);

  // a thin line across the side panels (door edges, pillars)
  const seam = (f, k0, k1, col, wide = 0.008, lift = 0.006) => {
    const A = ringFine(f), B = ringFine(f + (wide / L) * 1.6);
    for (let k = k0 * SUB; k < k1 * SUB; k++) {
      const o = (p) => [p[0] + lift, p[1], p[2]];
      quadBoth(x, o(A[k]), o(A[k + 1]), o(B[k + 1]), o(B[k]), col);
    }
  };
  if (!F1) {
  const doorF = d.cowlF + 0.035, doorR = Math.min(d.roofR + 0.02, ra - 0.1);
  seam(doorF, 4, 8, DARK);
  seam(doorR, 4, 8, DARK);
  if (d.doors === 4) seam((doorF + doorR) / 2, 4, 8, DARK);
  // pillar between the side windows
  if (!d.open && !d.canopy && d.roofR - d.roofF > 0.12) seam(d.quarter ? (d.roofF + d.roofR) / 2 + 0.04 : d.roofR - 0.005, 3, 4, d.quarter ? TRIM : paint, 0.05, 0.004);
  // door handles
  both((s) => { const f = doorR - 0.035, R = ring(f); x.box(s * (R[5][0] + 0.008), R[5][1] - 0.02, R[5][2], 0.02, 0.028, 0.13, TRIM); });

  // wheel arches: dark opening with a raised lip
  const arch = (zc, r, ar, side) => {
    const f = (zF - zc) / L;
    const ax = side * (wAt(f) + 0.014), bot = bottom(f) + 0.02;
    const n = lod ? 10 : quality === 'low' ? 16 : quality === 'ultra' ? 52 : 30, c = [ax, Math.max(r, bot), zc];
    const flare = d.flare != null ? rgb(d.flare) : paint;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
      const y0 = r + Math.cos(a0) * ar, y1 = r + Math.cos(a1) * ar;
      const p0 = [ax, Math.max(bot, y0), zc + Math.sin(a0) * ar], p1 = [ax, Math.max(bot, y1), zc + Math.sin(a1) * ar];
      if (side > 0) x.tri(c, p0, p1, DARK); else x.tri(c, p1, p0, DARK);
      if (y0 > bot + 0.03 && y1 > bot + 0.03) {
        const lr = ar + 0.045, lx = side * (wAt(f) + 0.03);
        const q0 = [lx, r + Math.cos(a0) * lr, zc + Math.sin(a0) * lr], q1 = [lx, r + Math.cos(a1) * lr, zc + Math.sin(a1) * lr];
        const i0 = [lx - side * 0.05, q0[1] + 0.012, q0[2]], i1 = [lx - side * 0.05, q1[1] + 0.012, q1[2]];
        x.quad2([lx, p0[1], p0[2]], [lx, p1[1], p1[2]], q1, q0, flare);
        x.quad2(q0, q1, i1, i0, shade(flare, 0.92));
      }
    }
  };
  both((s) => { arch(wb / 2, wr, archF, s); arch(-wb / 2, wrR, archR, s); });

  // ---- front end -----------------------------------------------------------------
  const hl = d.lights || 'slit';
  both((s) => {
    const f = 0.075, w = wAt(f), y = belt(f), z = zOf(f);
    if (hl === 'slit') {
      x.box(s * w * 0.6, y + 0.004, z, w * 0.56, 0.05, 0.24, TRIM, s * -0.3);
      x.box(s * w * 0.6, y + 0.014, z + 0.02, w * 0.48, 0.045, 0.1, LIGHT, s * -0.3);
      x.box(s * w * 0.62, y + 0.014, z - 0.07, w * 0.4, 0.04, 0.03, LENS, s * -0.3);
    } else if (hl === 'round') {
      x.tube(s * w * 0.66, y - 0.02, zOf(0.05), 0.15, 0.2, 12, TRIM, LIGHT);
      x.tube(s * w * 0.66, y - 0.02, zOf(0.05) + 0.012, 0.1, 0.2, 10, LENS, LIGHT);
    } else if (hl === 'quad') {
      for (const k of [0.74, 0.44]) {
        x.box(s * w * k, d.noseH - 0.09, zN - 0.005, 0.22, 0.12, 0.05, TRIM);
        x.box(s * w * k, d.noseH - 0.09, zN + 0.012, 0.17, 0.08, 0.03, LIGHT);
      }
    } else if (hl === 'pop') {
      x.box(s * w * 0.6, y + 0.012, zOf(0.11), 0.44, 0.03, 0.28, shade(paint, 0.78));
      x.box(s * w * 0.62, d.noseH - 0.1, zN + 0.02, 0.3, 0.06, 0.03, LENS);
    } else if (hl === 'tear') {
      // teardrop lamp set into the front of the wing, two stacked lenses
      const R = ring(0.1), lx = s * R[3][0] * 0.96, ly = R[3][1] + 0.004;
      x.box(lx, ly, zOf(0.105), 0.2, 0.05, 0.5, TRIM, s * -0.16);
      x.tube(lx + s * 0.01, ly + 0.012, zOf(0.075), 0.055, 0.1, 10, LENS, LIGHT);
      x.tube(lx - s * 0.015, ly + 0.02, zOf(0.125), 0.045, 0.1, 10, LENS, LIGHT);
      x.box(lx - s * 0.03, ly + 0.03, zOf(0.165), 0.1, 0.02, 0.12, LIGHT, s * -0.16);
    } else if (hl === 'round2x') {
      // two round lamps side by side
      x.tube(s * w * 0.72, y - 0.015, zOf(0.05), 0.085, 0.18, 10, TRIM, LIGHT);
      x.tube(s * w * 0.46, y - 0.005, zOf(0.04), 0.075, 0.18, 10, TRIM, LIGHT);
    } else if (hl === 'roundface') {
      // round lamps set in an upright nose
      const lw2 = wAt(0.01) * (d.lampX ?? 0.66), ly = d.noseH - (d.lampDrop ?? 0.17);
      x.tube(s * lw2, ly, zN + 0.012, 0.12, 0.08, 14, TRIM, LIGHT);
      x.tube(s * lw2, ly, zN + 0.03, 0.085, 0.07, 12, LENS, LIGHT);
    } else if (hl === 'tall') {
      // long lamp laid into the top of the wing, flush with the surface
      const R2 = ring(0.07), lx = s * R2[3][0] * 0.9, ly = R2[3][1];
      x.box(lx, ly - 0.022, zOf(0.08), 0.2, 0.06, 0.46, TRIM, s * -0.2);
      x.box(lx, ly - 0.014, zOf(0.062), 0.14, 0.055, 0.2, LIGHT, s * -0.2);
      x.box(lx - s * 0.012, ly - 0.014, zOf(0.105), 0.12, 0.05, 0.13, LENS, s * -0.2);
    }
    // side intake in the bumper, indicator, mirror on a stalk
    const bw = wAt(0.01), by = bottom(0);
    x.box(s * bw * 0.72, by + 0.16, zN + 0.012, bw * 0.36, 0.13, 0.05, DARK);
    x.box(s * bw * 0.72, by + 0.25, zN + 0.02, bw * 0.3, 0.025, 0.04, AMBER);
    const mf = d.cowlF + 0.035, mw = wAt(mf), my = belt(mf) + 0.1;
    x.box(s * (mw + 0.03), my - 0.03, zOf(mf), 0.1, 0.03, 0.05, TRIM);
    x.box(s * (mw + 0.12), my, zOf(mf) - 0.01, 0.17, 0.1, 0.09, d.mirrorCol != null ? rgb(d.mirrorCol) : paint);
    x.box(s * (mw + 0.12), my, zOf(mf) - 0.058, 0.14, 0.075, 0.01, LENS);
  });
  // centre grille, splitter, front plate
  const gH = Math.max(0.08, (d.noseH - bottom(0)) * (d.grille ?? 0.4));
  const gW = W * d.noseW * (d.grilleW ?? 0.5);
  x.box(0, bottom(0) + gH / 2 + 0.04, zN + 0.012, gW, gH, 0.05, DARK);
  for (let k = 1; k < 4; k++) x.box(0, bottom(0) + 0.04 + (gH * k) / 4, zN + 0.04, gW * 0.94, 0.012, 0.01, TRIM);
  if (d.splitter) { x.box(0, bottom(0) - 0.005, zN - 0.1, W * d.noseW * 1.08, 0.028, 0.52, DARK); both((s) => x.box(s * W * d.noseW * 0.52, bottom(0) + 0.05, zN - 0.02, 0.025, 0.12, 0.3, DARK)); }
  if (d.plate) x.box(0, bottom(0) + 0.3, zN + 0.045, 0.44, 0.11, 0.015, PLATE);
  // wipers
  if (!d.noWipers) both((s) => { const R = ring(d.cowlF + 0.012); x.box(s * R[2][0] * 0.55, R[1][1] + 0.022, R[1][2] - 0.02, R[2][0] * 0.75, 0.012, 0.02, DARK, s * 0.12); });

  // ---- interior, seen through the glass ----------------------------------------------
  if (quality !== 'low' && !lod) {
    const SEAT = d.seat != null ? rgb(d.seat) : rgb(0x2a2420), TUB = rgb(0x0c0d0f), DASH = rgb(0x17191c);
    const f0 = d.cowlF + 0.015, f1 = Math.min(d.deckF - 0.02, d.roofR + (d.quarter ? 0.2 : 0.07));
    const fm = (d.roofF + Math.min(d.roofR, f1)) / 2;
    const iw = wAt(fm) * 0.9, top = Math.min(belt(f0), belt(f1)) - 0.07, bot = d.ride + 0.04;
    const z0 = zOf(f0), z1 = zOf(f1);
    x.box(0, (top + bot) / 2, (z0 + z1) / 2, iw * 2, top - bot, z0 - z1, TUB);
    // dashboard, steering wheel on the right, two seats
    x.box(0, top + 0.05, z0 - 0.16, iw * 1.9, 0.12, 0.3, DASH);
    const sx = -iw * 0.46, sz = zOf(fm) + 0.12, headroom = roof(fm) - top - 0.12;
    steerAt = [sx, top + 0.14, z0 - 0.36]; // the wheel itself is a separate part (it turns), built below
    x.box(sx, top + 0.1, z0 - 0.3, 0.05, 0.05, 0.14, DASH);
    for (const side of [-1, 1]) {
      const cx = side * iw * 0.46;
      x.box(cx, top + 0.05, sz - 0.1, iw * 0.62, 0.12, 0.5, SEAT);
      x.box(cx, top + Math.max(0.2, headroom * 0.55), sz - 0.42, iw * 0.6, Math.max(0.3, headroom), 0.13, SEAT, 0);
      x.box(cx, top + Math.max(0.36, headroom) + 0.02, sz - 0.43, iw * 0.3, 0.14, 0.1, shade(SEAT, 1.25));
    }
    x.box(0, top + 0.06, sz - 0.05, iw * 0.2, 0.14, 0.8, DASH);
  }
  }
  // ---- rear end ------------------------------------------------------------------
  const tlY = d.tailLightY ?? d.tailH - 0.1, tlW = W * d.tailW;
  if (!F1) x.box(0, tlY, zT - 0.008, tlW * 0.96, 0.17, 0.03, TRIM); // light panel
  if (d.diffuser !== false && !F1) {
    x.box(0, bottom(1) + 0.07, zT - 0.02, tlW * 0.84, 0.15, 0.06, DARK);
    for (const k of [-0.3, -0.15, 0, 0.15, 0.3]) x.box(tlW * k, bottom(1) + 0.06, zT + 0.1, 0.018, 0.13, 0.34, TRIM);
  }
  if (!F1 && !d.noPlate) x.box(0, (tlY + bottom(1)) / 2 - 0.02, zT - 0.03, 0.46, 0.11, 0.012, PLATE);
  const ex = d.exhaust || 'dual';
  const exY = d.exhaustY ?? bottom(1) + 0.19;
  const pipe = (px, py, r = 0.055) => { x.tube(px, py, zT - 0.02, r, 0.14, 10, CHROME, DARK); };
  if (ex === 'centre') { pipe(-0.07, exY, 0.06); pipe(0.07, exY, 0.06); }
  else if (ex === 'dual') { pipe(-W * 0.27, exY); pipe(W * 0.27, exY); }
  else if (ex === 'quad') { for (const k of [-0.31, -0.23, 0.23, 0.31]) pipe(W * k, exY, 0.045); }
  else if (ex === 'centre4') { for (const k of [-0.15, -0.05, 0.05, 0.15]) pipe(k, exY, 0.045); }
  else if (ex === 'big') { x.tube(0, exY, zT - 0.03, 0.15, 0.12, 14, TRIM, DARK); pipe(0, exY, 0.1); }
  else if (ex === 'top') { pipe(-0.1, d.tailH - 0.02, 0.06); pipe(0.1, d.tailH - 0.02, 0.06); }
  // side intakes ahead of the rear wheels
  if (d.intake) both((s) => {
    const f = ra - 0.12, R = ring(f);
    const h = (R[5][1] - R[7][1]) * 0.62;
    x.box(s * (R[6][0] + 0.006), R[6][1] + 0.04, R[6][2], 0.03, h, 0.44, DARK);
    x.box(s * (R[6][0] + 0.012), R[6][1] + 0.04, R[6][2] + 0.24, 0.035, h * 1.08, 0.04, shade(paint, 0.85));
  });
  // engine cover louvres on mid-engine cars
  if (d.rearGlass === false && !d.open) {
    for (let k = 0; k < 4; k++) { const f = lerp(d.roofR + 0.05, d.deckF - 0.02, k / 3), R = ring(f); x.box(0, R[0][1] + 0.012, R[0][2], R[1][0] * 1.7, 0.014, 0.05, DARK); }
  }
  if (d.scoop) { const f = (d.roofF + d.roofR) / 2 + 0.03, sc = d.scoop === true ? TRIM : rgb(d.scoop); x.box(0, H * (d.roofK2 ?? 0.97) + 0.05, zOf(f), 0.3, 0.12, 0.6, sc); x.box(0, H * (d.roofK2 ?? 0.97) + 0.05, zOf(f) + 0.3, 0.24, 0.08, 0.02, DARK); }
  if (d.fin) x.box(0, d.deckH + 0.16, zOf((d.deckF + 1) / 2), 0.035, 0.34, L * (1 - d.deckF) * 0.8, paint);
  if (d.fins) both((s) => {
    // swept fins that rise toward the tail
    const f0 = d.deckF + 0.02, f1 = 0.985, fx = (W / 2) * (d.finX ?? 0.3), th = 0.03;
    const y0 = belt(f0) + 0.02, y1 = belt(f1) + 0.02, top = y1 + (d.finH ?? 0.3);
    const a = [s * fx, y0, zOf(f0)], b = [s * fx, y1, zOf(f1)], c = [s * fx, top, zOf(f1) + 0.02], e = [s * fx, y0 + 0.05, zOf(f0 + 0.1)];
    const o = (p) => [p[0] + s * th, p[1], p[2]];
    x.quad2(a, b, c, e, paint);
    x.quad2(o(a), o(b), o(c), o(e), paint);
    x.quad2(c, o(c), o(e), e, shade(paint, 0.9));
    x.quad2(b, o(b), o(c), c, TRIM);
  });
  if (d.hoodVent) { const R = ring(fa + 0.035); x.box(0, R[0][1] + 0.004, R[0][2], R[1][0] * 1.5, 0.014, 0.4, DARK); both((s) => x.box(s * R[1][0] * 0.78, R[0][1] + 0.012, R[0][2], 0.03, 0.02, 0.42, shade(paint, 0.85))); }
  if (d.bonnetScoop) { const R = ring(fa + 0.07); x.box(0, R[0][1] + 0.05, R[0][2], 0.5, 0.1, 0.5, paint); x.box(0, R[0][1] + 0.05, R[0][2] + 0.25, 0.42, 0.07, 0.02, DARK); }
  if (d.rearMesh) { const top = d.tailH - 0.2, bot = bottom(1) + 0.16; x.box(0, (top + bot) / 2, zT - 0.012, tlW * 0.92, top - bot, 0.03, DARK); for (let k = 1; k < 5; k++) x.box(0, bot + ((top - bot) * k) / 5, zT - 0.03, tlW * 0.9, 0.008, 0.01, TRIM); }
  if (d.vents) both((s) => { for (const k of [0, 0.07]) x.box(s * wAt(fa) * 0.55, belt(fa + 0.04) + 0.035, zOf(fa + 0.04) - k * 2, 0.3, 0.02, 0.09, DARK); });
  // wing
  const wing = d.wing;
  if (wing && wing !== 'none') {
    const wz = zT + (d.wingZ ?? 0.24), base = belt(0.95);
    if (wing === 'lip') x.box(0, d.tailH + 0.035, zT + 0.08, tlW * 0.98, 0.05, 0.16, paint);
    else if (wing === 'duck') { x.box(0, d.tailH + 0.05, zT + 0.12, tlW, 0.06, 0.22, paint); x.box(0, d.tailH + 0.1, zT + 0.04, tlW, 0.06, 0.1, paint); }
    else {
      const h = d.wingH ?? (wing === 'big' ? H + 0.02 : wing === 'hoop' ? H * 0.98 : d.tailH + 0.26);
      const span = W * (d.wingW ?? (wing === 'big' ? 0.98 : wing === 'hoop' ? 0.96 : 0.86));
      const wc = d.wingCol != null ? rgb(d.wingCol) : wing === 'hoop' ? paint : TRIM;
      const chord = wing === 'big' ? 0.4 : 0.3;
      x.box(0, h, wz, span, 0.04, chord, wc);
      x.box(0, h + 0.03, wz - chord * 0.42, span, 0.05, 0.05, wc); // raised trailing edge
      if (wing === 'hoop') both((s) => x.box(s * (span / 2 - 0.03), (h + base - 0.1) / 2, wz, 0.06, h - base + 0.14, 0.42, paint));
      else {
        both((s) => { x.box(s * span * 0.3, (h + base) / 2, wz + 0.02, 0.04, h - base, 0.22, TRIM); x.box((s * span) / 2, h + 0.005, wz, 0.025, wing === 'big' ? 0.26 : 0.14, chord + 0.06, wc); });
      }
    }
  }
  // off-road equipment
  if (d.bed) {
    const f0 = d.deckF + 0.03, f1 = 0.975, R0 = ring(f0), len = (f1 - f0) * L;
    x.box(0, R0[0][1] + 0.012, zOf((f0 + f1) / 2), R0[4][0] * 1.72, 0.02, len, DARK);
    if (d.rollbar) { both((s) => x.box(s * R0[4][0] * 0.8, R0[0][1] + 0.28, zOf(f0 + 0.03), 0.07, 0.56, 0.07, TRIM)); x.box(0, R0[0][1] + 0.55, zOf(f0 + 0.03), R0[4][0] * 1.66, 0.07, 0.07, TRIM); }
  }
  if (d.spare) { x.tube(d.spareX ?? 0, d.tailH - 0.34, zT - 0.13, wrR * 0.92, 0.22, 16, TYRE, TRIM); x.tube(d.spareX ?? 0, d.tailH - 0.34, zT - 0.25, wrR * 0.45, 0.02, 10, CHROME, CHROME); }
  if (d.rack) {
    const r0 = d.roofF + 0.06, r1 = d.roofR - 0.06, ry = H + 0.07, rw = wAt(r0) * cab * 0.9;
    both((s) => x.box(s * rw, ry, zOf((r0 + r1) / 2), 0.04, 0.04, (r1 - r0) * L, TRIM));
    for (let k = 0; k <= 4; k++) x.box(0, ry, zOf(r0 + ((r1 - r0) * k) / 4), rw * 2, 0.035, 0.04, TRIM);
  }
  if (d.snorkel) { const f = d.cowlF + 0.01, w = wAt(f); x.box(-(w + 0.06), belt(f) + 0.38, zOf(f) - 0.05, 0.09, 0.9, 0.1, TRIM); x.box(-(w + 0.06), belt(f) + 0.86, zOf(f) + 0.03, 0.12, 0.14, 0.2, TRIM); }
  if (d.bullbar) {
    const by = bottom(0), bw = W * d.noseW;
    x.box(0, by + 0.2, zN + 0.12, bw * 0.98, 0.14, 0.1, TRIM);
    both((s) => x.box(s * bw * 0.27, by + 0.5, zN + 0.12, 0.07, 0.62, 0.08, TRIM));
    x.box(0, by + 0.8, zN + 0.12, bw * 0.62, 0.07, 0.08, TRIM);
  }
  if (d.grilleSlots) for (let k = 0; k < d.grilleSlots; k++) x.box((k - (d.grilleSlots - 1) / 2) * 0.105, d.noseH - 0.2, zN + 0.035, 0.055, 0.32, 0.03, TRIM);
  if (d.steps) both((s) => { const f = (d.cowlF + d.roofR) / 2; x.box(s * (wAt(f) + 0.06), bottom(f) + 0.03, zOf(f), 0.16, 0.05, (d.roofR - d.cowlF) * L * 0.9, TRIM); });
  // rally equipment
  if (d.lightPod) { x.box(0, belt(0.1) + 0.12, zOf(0.09), 0.92, 0.2, 0.14, TRIM); for (const k of [-0.33, -0.11, 0.11, 0.33]) x.tube(k, belt(0.1) + 0.12, zOf(0.09) + 0.07, 0.085, 0.05, 10, CHROME, LIGHT); }
  if (d.mudflaps) both((s) => { for (const [zc, r] of [[wb / 2, wr], [-wb / 2, wrR]]) x.box(s * (wAt(ra) - 0.14), r * 0.6, zc - r * 1.14, 0.27, r * 1.0, 0.025, rgb(d.mudflaps === true ? 0xb3261e : d.mudflaps)); });
  if (d.roofVent) { x.box(0, H * (d.roofK ?? 1) + 0.03, zOf(d.roofF + 0.05), 0.34, 0.06, 0.3, TRIM); x.box(0.3, H + 0.2, zOf(d.roofR - 0.05), 0.012, 0.42, 0.012, DARK); }

  // race number board on the doors (blank)
  if (d.board && !F1) both((s) => { const R = ring((d.cowlF + d.roofR) / 2 + 0.03); x.box(s * (R[6][0] + 0.008), R[6][1] + 0.06, R[6][2], 0.012, 0.3, 0.4, PLATE); });
  // ---- open-wheel racing car parts ------------------------------------------------
  if (F1) {
    const wingC = d.wingCol != null ? rgb(d.wingCol) : paint, yr = d.year ?? 2000;
    // cockpit opening, helmet, mirrors
    const cz = zOf((d.cowlF + d.roofF) / 2), cy = d.cowlH;
    x.box(0, cy + 0.045, cz, 0.42, 0.1, L * (d.roofF - d.cowlF) * 0.9, DARK);
    x.cone(0, cy + 0.04, cz - 0.1, 0.13, 0.11, 0.25, 8, rgb(d.helmet ?? 0xf2c200));
    x.box(0, cy + 0.17, cz - 0.02, 0.2, 0.05, 0.08, DARK);
    both((s) => { x.box(s * 0.36, cy + 0.1, cz + 0.32, 0.14, 0.07, 0.05, paint); x.box(s * 0.28, cy + 0.06, cz + 0.32, 0.12, 0.02, 0.03, TRIM); });
    if (yr >= 2018) { both((s) => x.box(s * 0.24, cy + 0.26, cz - 0.02, 0.04, 0.04, 0.7, TRIM, s * 0.12)); x.box(0, cy + 0.17, cz + 0.36, 0.04, 0.2, 0.04, TRIM); x.box(0, cy + 0.27, cz + 0.33, 0.4, 0.04, 0.06, TRIM); }
    if (yr < 1970) x.box(0, cy + 0.2, cz - 0.42, 0.34, 0.3, 0.03, CHROME); // roll hoop
    // sidepod inlets
    if (d.wings !== false) both((s) => { const f = d.podF ?? 0.43, w = wAt(f); x.box(s * w * 0.66, belt(f) - 0.12, zOf(f) + 0.03, w * 0.5, 0.16, 0.05, DARK); });
    // wings
    if (d.wings !== false) {
      const fwY = d.fwY ?? 0.13, fwSpan = W * (d.fwSpan ?? 0.92);
      x.box(0, fwY, zN - 0.12, fwSpan, 0.03, 0.34, wingC);
      x.box(0, fwY + 0.07, zN - 0.24, fwSpan * 0.94, 0.03, 0.2, shade(wingC, 0.9));
      both((s) => x.box((s * fwSpan) / 2, fwY + 0.07, zN - 0.16, 0.025, 0.2, 0.46, wingC));
      const rwH = d.rwH ?? H * 0.93, rwSpan = d.rwSpan ?? 0.98, rz = zT + (d.rwZ ?? 0.16);
      x.box(0, rwH, rz, rwSpan, 0.035, 0.34, wingC);
      x.box(0, rwH - 0.2, rz + 0.02, rwSpan, 0.03, 0.26, shade(wingC, 0.9));
      both((s) => x.box((s * rwSpan) / 2, rwH - 0.22, rz, 0.025, 0.52, 0.5, wingC));
      x.box(0, (rwH + d.tailH) / 2 - 0.1, rz + 0.04, 0.05, rwH - d.tailH, 0.2, TRIM);
    }
    // suspension arms
    for (const [zc, r, wt] of [[wb / 2, wr, tw], [-wb / 2, wrR, twR]]) {
      const f = (zF - zc) / L, inner = wAt(f) * 0.9, outer = W / 2 - wt;
      both((s) => { for (const [yy, dz] of [[r * 0.62, 0.16], [r * 1.34, -0.14], [r * 1.0, 0]]) x.box((s * (inner + outer)) / 2, yy, zc + dz, outer - inner, 0.022, dz === 0 ? 0.03 : 0.07, TRIM); });
    }
  }

  const group = new THREE.Group();
  // merge the smooth skin and the crisp details into one mesh
  const gs = g.build(48), gx = x.build(0);
  const merged = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'color']) {
    const a = gs.attributes[name].array, b = gx.attributes[name].array, out = new Float32Array(a.length + b.length);
    out.set(a);
    out.set(b, a.length);
    merged.setAttribute(name, new THREE.BufferAttribute(out, 3));
  }
  merged.computeBoundingSphere();
  gs.dispose();
  gx.dispose();
  const body = new THREE.Mesh(merged, paintMat);
  group.add(body);
  const extraGeos = [];
  if (gl.count) { const glass = new THREE.Mesh(gl.build(48), glassMat); glass.renderOrder = 3; glass.userData.glass = true; group.add(glass); extraGeos.push(glass.geometry); }

  // tail lights (separate so they can glow when braking)
  const bl = new Geo();
  const ONE = [1, 1, 1];
  const tl = d.tail || 'bar';
  const zl = zT - 0.03;
  if (tl === 'bar') bl.box(0, tlY, zl, tlW * 0.9, 0.04, 0.03, ONE);
  else if (tl === 'slit') { for (const s of [-1, 1]) bl.box(s * tlW * 0.31, tlY, zl, tlW * 0.3, 0.05, 0.03, ONE); }
  else if (tl === 'round4') { for (const k of [-0.38, -0.21, 0.21, 0.38]) bl.tube(tlW * k, tlY, zl, 0.07, 0.04, 12, ONE); }
  else if (tl === 'round2') { for (const k of [-0.34, 0.34]) bl.tube(tlW * k, tlY, zl, 0.078, 0.04, 12, ONE); }
  else if (tl === 'block') { for (const s of [-1, 1]) bl.box(s * tlW * 0.36, tlY, zl, tlW * 0.2, 0.12, 0.03, ONE); }
  else if (tl === 'tri') { for (const s of [-1, 1]) for (let k = 0; k < 3; k++) bl.box(s * tlW * (0.24 + 0.085 * k), tlY, zl, 0.045, 0.13, 0.03, ONE); }
  else if (tl === 'tall') { for (const s of [-1, 1]) bl.box(s * tlW * 0.44, tlY + 0.06, zl, 0.08, 0.28, 0.03, ONE); }
  const brakeMat = new THREE.MeshBasicMaterial({ color: 0x8a1010 });
  const brake = new THREE.Mesh(bl.build(), brakeMat);
  group.add(brake);

  // wheels
  const rimHex = RIMS[d.rim] ?? RIMS.silver;
  const style = d.rimStyle || 'five';
  const wheels = [];
  const addWheel = (px, pz, r, w, isFront) => {
    const pivot = new THREE.Group();
    pivot.position.set(px, r, pz);
    const spinner = new THREE.Mesh(wheelGeo(r, w, rimHex, isFront ? style : d.rimStyleR || style), wheelMat);
    if (px < 0) spinner.rotation.y = Math.PI;
    pivot.add(spinner);
    group.add(pivot);
    wheels.push({ pivot, spinner, front: isFront, r, left: px < 0 });
  };
  const xF = F1 ? W / 2 - tw / 2 : wAt(fa) - tw / 2 + 0.035, xR = F1 ? W / 2 - twR / 2 : wAt(ra) - twR / 2 + 0.035;
  addWheel(xF, wb / 2, wr, tw, true);
  addWheel(-xF, wb / 2, wr, tw, true);
  addWheel(xR, -wb / 2, wrR, twR, false);
  addWheel(-xR, -wb / 2, wrR, twR, false);

  group.userData = { extraGeos, wheels, brakeMat, body, half: W / 2, wb, length: L, zFront: zF, zRear: zT, height: H, tris: merged.attributes.position.count / 3 };
  if (steerAt) {
    // steering wheel: tilted toward the driver, turns with the steering; the driver's-seat camera sits behind it
    const tilt = new THREE.Group(), spin = new THREE.Group(), sm = new THREE.MeshLambertMaterial({ color: 0x1a1c20 });
    tilt.position.set(steerAt[0], steerAt[1], steerAt[2]);
    tilt.rotation.x = 0.38;
    const geos = [new THREE.TorusGeometry(0.165, 0.017, 8, 28), new THREE.BoxGeometry(0.3, 0.035, 0.014), new THREE.BoxGeometry(0.035, 0.16, 0.014), new THREE.CylinderGeometry(0.045, 0.045, 0.03, 14)];
    const parts = geos.map((gg) => new THREE.Mesh(gg, sm));
    parts[2].position.y = -0.08; parts[3].rotation.x = Math.PI / 2;
    for (const pm of parts) spin.add(pm);
    tilt.add(spin); group.add(tilt);
    extraGeos.push(...geos);
    group.userData.steer = { obj: spin, axis: new THREE.Vector3(0, 0, -1), mat: sm };
    group.userData.eye = new THREE.Vector3(steerAt[0], Math.min(H - 0.12, steerAt[1] + 0.2), steerAt[2] - 0.5);
  }
  return group;
}

// One low-detail mesh per car (body, glass, lights and wheels baked together) for traffic.
const trafficCache = new Map();
export function buildTrafficGeometry(def, paintHex, id) {
  const key = id + '|' + paintHex;
  if (trafficCache.has(key)) return trafficCache.get(key);
  let grp;
  lod = true;
  try { grp = buildCar(def, paintHex); } finally { lod = false; }
  grp.updateMatrixWorld(true);
  const parts = [];
  let total = 0;
  grp.traverse((o) => {
    if (!o.isMesh) return;
    const g2 = o.geometry.clone().applyMatrix4(o.matrixWorld);
    const red = o.material === grp.userData.brakeMat;
    parts.push([g2, red]);
    total += g2.attributes.position.count;
  });
  const P = new Float32Array(total * 3), N = new Float32Array(total * 3), C = new Float32Array(total * 3);
  let off = 0;
  for (const [g2, red] of parts) {
    P.set(g2.attributes.position.array, off);
    N.set(g2.attributes.normal.array, off);
    if (red) for (let i = 0; i < g2.attributes.position.count; i++) C.set([0.5, 0.04, 0.04], off + i * 3);
    else C.set(g2.attributes.color.array, off);
    off += g2.attributes.position.count * 3;
    g2.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(C, 3));
  geo.computeBoundingSphere();
  disposeCar(grp);
  trafficCache.set(key, geo);
  return geo;
}

export function disposeCar(group) {
  if (!group) return;
  group.userData.body.geometry.dispose();
  for (const eg of group.userData.extraGeos || []) eg.dispose();
  group.userData.steer?.mat?.dispose();
  group.traverse((o) => {
    if (o.isMesh && o.material === group.userData.brakeMat) { o.geometry.dispose(); o.material.dispose(); }
  });
}

export { clamp };
