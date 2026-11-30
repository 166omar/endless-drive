// Builds a low-poly car from one row of measurements. The body is a skin stretched
// over cross-sections placed along the car (nose, axle, windscreen base, roof, deck, tail).
// Local axes: +z forward, +y up, origin on the ground midway between the axles.
import * as THREE from 'three';
import { Geo, rgb, shade, lerp, clamp } from '../util.js';

const GLASS = rgb(0x22303f), DARK = rgb(0x121417), TYRE = rgb(0x17181b), LIGHT = rgb(0xf3f6ff), AMBER = rgb(0xffa733);
const RIMS = { silver: 0xc9ced6, dark: 0x2a2d33, gold: 0xc9a13a, white: 0xf0f0f0, bronze: 0x8a6a45, black: 0x16171a };

function profile(points, soft = 0) {
  const p = points.slice().sort((a, b) => a[0] - b[0]);
  const n = p.length;
  // slope at each point (zero at the ends keeps noses and tails from overshooting)
  const m = p.map((q, i) => (i === 0 || i === n - 1 ? (i === 0 ? (p[1][1] - q[1]) / Math.max(1e-6, p[1][0] - q[0]) : (q[1] - p[n - 2][1]) / Math.max(1e-6, q[0] - p[n - 2][0])) : (p[i + 1][1] - p[i - 1][1]) / Math.max(1e-6, p[i + 1][0] - p[i - 1][0])));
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

const bodyMat = new THREE.MeshLambertMaterial({ vertexColors: true });
const wheelCache = new Map();

function wheelGeo(r, w, rimHex) {
  const key = r.toFixed(3) + '|' + w.toFixed(3) + '|' + rimHex;
  if (wheelCache.has(key)) return wheelCache.get(key);
  const g = new Geo();
  const n = 15, rr = r * 0.68, rim = rgb(rimHex), rimD = shade(rim, 0.45);
  const xo = w / 2, xi = -w / 2, xf = w / 2 - 0.035;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
    const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
    const tread = shade(TYRE, i % 2 ? 1 : 1.25);
    g.quad([xi, r * c0, r * s0], [xi, r * c1, r * s1], [xo, r * c1, r * s1], [xo, r * c0, r * s0], tread);
    g.quad([xo, r * c0, r * s0], [xo, r * c1, r * s1], [xo, rr * c1, rr * s1], [xo, rr * c0, rr * s0], TYRE);
    g.quad([xo, rr * c0, rr * s0], [xo, rr * c1, rr * s1], [xf, rr * c1, rr * s1], [xf, rr * c0, rr * s0], rimD);
    g.tri([xf, 0, 0], [xf, rr * c0, rr * s0], [xf, rr * c1, rr * s1], i % 3 === 2 ? rimD : rim);
    g.tri([xi, 0, 0], [xi, r * c1, r * s1], [xi, r * c0, r * s0], DARK);
  }
  const geo = g.build();
  wheelCache.set(key, geo);
  return geo;
}

// def: template defaults merged with the car's row. paintHex overrides def.paint.
export function buildCar(def, paintHex) {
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

  const beltPts = [[0, d.noseH], [fa, d.hood], [d.cowlF, d.cowlH], [d.deckF, d.deckH], [1, d.tailH]];
  if (d.deckR != null && d.deckF < ra - 0.03) beltPts.push([ra, d.deckR]);
  const soft = d.soft ?? 0.85;
  const belt = profile(beltPts, soft);
  const roof = profile([[d.cowlF, d.cowlH], [d.roofF, H * (d.roofK ?? 1)], [d.roofR, H * (d.roofK2 ?? 0.97)], [d.deckF, d.deckH]], soft);
  const width = profile([[0, d.noseW], [0.07, lerp(d.noseW, front, 0.8)], [fa, front], [(d.cowlF + d.roofF) / 2, waist], [Math.min(d.roofR, ra - 0.08), waist], [ra, hips], [0.96, lerp(hips, d.tailW, 0.45)], [1, d.tailW]], soft);
  const bottom = profile([[0, d.ride + d.noseLift], [0.08, d.ride], [Math.min(0.97, ra + 0.05), d.ride], [1, d.ride + d.tailLift]]);
  const cab = d.cab ?? 0.68;
  const inCabin = (f) => f > d.cowlF + 1e-4 && f < d.deckF - 1e-4;

  // station positions
  let fs = [0, 0.07, fa, d.cowlF, d.roofF, d.roofR, d.deckF, ra, 0.96, 1, ...(d.extra || [])].sort((a, b) => a - b);
  const keep = [];
  const key = [d.cowlF, d.roofF, d.roofR, d.deckF];
  for (const f of fs) {
    const last = keep[keep.length - 1];
    if (last != null && f - last < 0.022) {
      if (key.includes(f) && !key.includes(last)) keep[keep.length - 1] = f;
      continue;
    }
    keep.push(f);
  }
  fs = keep;
  if (soft > 0) {
    const dense = [];
    for (let i = 0; i < fs.length; i++) {
      dense.push(fs[i]);
      if (i < fs.length - 1 && fs[i + 1] - fs[i] > 0.075) dense.push((fs[i] + fs[i + 1]) / 2);
    }
    fs = dense;
  }

  const archF = wr * 1.13, archR = wrR * 1.13;
  const fender = (f) => {
    const z = zOf(f);
    let top = 0;
    const dzF = z - wb / 2, dzR = z + wb / 2;
    if (Math.abs(dzF) < archF) top = Math.max(top, wr + Math.sqrt(archF * archF - dzF * dzF) + 0.04);
    if (Math.abs(dzR) < archR) top = Math.max(top, wrR + Math.sqrt(archR * archR - dzR * dzR) + 0.04);
    return top;
  };

  const ring = (f) => {
    const z = zOf(f), w = (W / 2) * width(f), bot = bottom(f);
    if (inCabin(f)) {
      const rf = roof(f), b = belt(f);
      const cw = w * cab;
      return [[0, rf, z], [cw * 0.3, rf, z], [cw, rf - 0.035, z], [w * 0.985, b, z], [w, bot + (b - bot) * 0.5, z], [w * 0.94, bot, z], [0, bot, z]];
    }
    const t = belt(f);
    const sh = Math.max(t - 0.09, fender(f));
    const crown = d.crown ?? 0.03;
    return [[0, t + crown, z], [w * 0.24, t + crown, z], [w * 0.8, Math.max(t, sh - 0.03), z], [w, sh, z], [w, bot + (sh - bot) * 0.45, z], [w * 0.94, bot, z], [0, bot, z]];
  };

  const g = new Geo();
  const mir = (p) => [-p[0], p[1], p[2]];
  const quadBoth = (a0, a1, b1, b0, col) => {
    g.quad(a0, a1, b1, b0, col);
    g.quad(mir(a0), mir(b0), mir(b1), mir(a1), col);
  };
  const rings = fs.map(ring);
  const stripe = d.stripe != null ? rgb(d.stripe) : null;
  for (let s = 0; s < fs.length - 1; s++) {
    const A = rings[s], B = rings[s + 1];
    const mid = (fs[s] + fs[s + 1]) / 2;
    const cabin = inCabin(mid);
    for (let k = 0; k < 6; k++) {
      let col = paint;
      if (cabin) {
        const screen = mid < d.roofF, rear = mid > d.roofR;
        const cover = d.engineCover != null ? rgb(d.engineCover) : DARK;
        if (k <= 1) {
          if (screen) col = GLASS;
          else if (rear) col = d.rearGlass === false ? (k === 0 ? cover : paint) : GLASS;
          else col = k === 0 && stripe ? stripe : roofC;
        } else if (k === 2) col = (d.open && !screen) || (rear && !d.quarter) ? paint : GLASS;
        else if (k === 3) col = paint;
      } else if (k === 0 && stripe) col = stripe;
      if (k === 4) col = lower;
      if (k === 5) col = DARK;
      if (!cabin && k <= 1 && d.hoodCol != null && mid < d.cowlF) col = rgb(d.hoodCol);
      if (!cabin && k <= 1 && d.deckCol != null && mid > d.deckF) col = rgb(d.deckCol);
      quadBoth(A[k], A[k + 1], B[k + 1], B[k], col);
    }
  }
  // nose and tail faces
  const cap = (R, frontFace) => {
    const c = [0, (R[0][1] + R[6][1]) / 2, R[0][2]];
    for (let k = 0; k < 6; k++) {
      const col = k >= 3 ? DARK : paint;
      if (frontFace) { g.tri(c, R[k + 1], R[k], col); g.tri(c, mir(R[k]), mir(R[k + 1]), col); }
      else { g.tri(c, R[k], R[k + 1], col); g.tri(c, mir(R[k + 1]), mir(R[k]), col); }
    }
  };
  cap(rings[0], true);
  cap(rings[rings.length - 1], false);

  const wAt = (f) => (W / 2) * width(f);
  const both = (fn) => { fn(1); fn(-1); };

  // wheel arches (dark discs just outside the body side)
  const arch = (zc, r, ar, side) => {
    const f = (zF - zc) / L;
    const x = side * (wAt(f) + 0.012), bot = bottom(f) + 0.02;
    const n = 12, c = [x, Math.max(r, bot), zc];
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
      const p0 = [x, Math.max(bot, r + Math.cos(a0) * ar), zc + Math.sin(a0) * ar], p1 = [x, Math.max(bot, r + Math.cos(a1) * ar), zc + Math.sin(a1) * ar];
      if (side > 0) g.tri(c, p0, p1, DARK); else g.tri(c, p1, p0, DARK);
    }
  };
  both((s) => { arch(wb / 2, wr, archF, s); arch(-wb / 2, wrR, archR, s); });

  // ---- details -----------------------------------------------------------------
  const zN = zOf(0), zT = zOf(1);
  const hl = d.lights || 'slit';
  both((s) => {
    const f = 0.085, w = wAt(f), y = belt(f);
    if (hl === 'slit') g.box(s * w * 0.62, y + 0.012, zOf(f), w * 0.5, 0.05, 0.2, LIGHT, s * -0.25);
    else if (hl === 'round') { g.box(s * w * 0.66, y + 0.03, zOf(0.1), 0.3, 0.1, 0.34, LIGHT); }
    else if (hl === 'quad') { g.box(s * w * 0.74, d.noseH - 0.07, zN + 0.012, 0.2, 0.13, 0.05, LIGHT); g.box(s * w * 0.42, d.noseH - 0.07, zN + 0.012, 0.2, 0.13, 0.05, LIGHT); }
    else if (hl === 'pop') g.box(s * w * 0.6, y + 0.02, zOf(0.11), 0.42, 0.05, 0.26, shade(paint, 0.8));
    else if (hl === 'tall') g.box(s * w * 0.72, y - 0.02, zOf(0.06), 0.26, 0.14, 0.3, LIGHT);
    // indicators + mirrors
    g.box(s * w * 0.8, bottom(0) + 0.2, zN + 0.01, 0.2, 0.05, 0.04, AMBER);
    const mf = d.cowlF + 0.03;
    g.box(s * (wAt(mf) + 0.09), belt(mf) + 0.1, zOf(mf), 0.2, 0.09, 0.12, d.mirrorCol != null ? rgb(d.mirrorCol) : paint);
  });
  // grille / intake at the nose
  const gH = Math.max(0.08, (d.noseH - bottom(0)) * (d.grille ?? 0.4));
  g.box(0, bottom(0) + gH / 2 + 0.03, zN + 0.008, W * d.noseW * (d.grilleW ?? 0.6), gH, 0.04, DARK);
  if (d.splitter) g.box(0, bottom(0) - 0.005, zN - 0.12, W * d.noseW * 1.06, 0.03, 0.5, DARK);
  if (d.diffuser !== false) g.box(0, bottom(1) + 0.08, zT - 0.012, W * d.tailW * 0.8, 0.15, 0.04, DARK);
  // exhausts
  const ex = d.exhaust || 'dual';
  const exY = d.exhaustY ?? bottom(1) + 0.2;
  const pipe = (x, y) => g.box(x, y, zT - 0.03, 0.1, 0.1, 0.08, rgb(0x8f949b));
  if (ex === 'centre') pipe(0, exY);
  else if (ex === 'dual') { pipe(-W * 0.26, exY); pipe(W * 0.26, exY); }
  else if (ex === 'quad') { for (const k of [-0.3, -0.2, 0.2, 0.3]) pipe(W * k, exY); }
  else if (ex === 'centre4') { for (const k of [-0.09, -0.03, 0.03, 0.09]) pipe(W * k * 1.6, exY); }
  else if (ex === 'top') { pipe(-0.09, d.tailH + 0.02); pipe(0.09, d.tailH + 0.02); }
  // side intakes ahead of the rear wheels
  if (d.intake) both((s) => {
    const f = ra - 0.115, w = wAt(f), b = bottom(f);
    g.box(s * (w + 0.008), b + (belt(f) - b) * 0.52, zOf(f), 0.03, (belt(f) - b) * 0.42, 0.42, DARK);
  });
  if (d.scoop) g.box(0, H * (d.roofK2 ?? 0.97) + 0.05, zOf((d.roofF + d.roofR) / 2 + 0.03), 0.3, 0.12, 0.6, d.scoop === true ? DARK : rgb(d.scoop));
  if (d.fin) g.box(0, d.deckH + 0.16, zOf((d.deckF + 1) / 2), 0.04, 0.34, L * (1 - d.deckF) * 0.8, paint);
  if (d.vents) both((s) => g.box(s * wAt(fa) * 0.55, belt(fa + 0.04) + 0.035, zOf(fa + 0.04), 0.3, 0.03, 0.32, DARK));
  // wing
  const wing = d.wing;
  if (wing && wing !== 'none') {
    const wz = zT + (d.wingZ ?? 0.24), base = belt(0.95);
    if (wing === 'lip') g.box(0, d.tailH + 0.04, zT + 0.08, W * d.tailW * 0.96, 0.05, 0.16, paint);
    else if (wing === 'duck') { g.box(0, d.tailH + 0.07, zT + 0.1, W * d.tailW * 0.98, 0.1, 0.2, paint); }
    else {
      const h = d.wingH ?? (wing === 'big' ? H + 0.02 : wing === 'hoop' ? H * 0.98 : d.tailH + 0.26);
      const span = W * (d.wingW ?? (wing === 'big' ? 0.98 : wing === 'hoop' ? 0.96 : 0.86));
      const wc = d.wingCol != null ? rgb(d.wingCol) : wing === 'hoop' ? paint : DARK;
      g.box(0, h, wz, span, 0.045, wing === 'big' ? 0.4 : 0.3, wc);
      if (wing === 'hoop') both((s) => g.box(s * (span / 2 - 0.03), (h + base - 0.1) / 2, wz, 0.06, h - base + 0.14, 0.42, paint));
      else {
        both((s) => g.box(s * span * 0.3, (h + base) / 2, wz, 0.05, h - base, 0.2, DARK));
        if (wing === 'big') both((s) => g.box(s * span / 2, h - 0.03, wz, 0.03, 0.24, 0.46, wc));
      }
    }
  }
  // rally equipment
  if (d.lightPod) { g.box(0, belt(0.1) + 0.12, zOf(0.09), 0.9, 0.2, 0.16, DARK); for (const k of [-0.33, -0.11, 0.11, 0.33]) g.box(k, belt(0.1) + 0.12, zOf(0.09) + 0.085, 0.19, 0.17, 0.03, LIGHT); }
  if (d.mudflaps) both((s) => { g.box(s * (wAt(ra) - 0.14), wrR * 0.62, -wb / 2 - wrR * 1.12, 0.26, wrR * 1.0, 0.03, rgb(d.mudflaps === true ? 0xb3261e : d.mudflaps)); });
  if (d.roofVent) g.box(0, H * (d.roofK ?? 1) + 0.035, zOf(d.roofF + 0.05), 0.34, 0.07, 0.3, DARK);
  if (d.plate) g.box(0, bottom(0) + 0.3, zN + 0.03, 0.42, 0.11, 0.02, rgb(0xf2f2f2));

  const group = new THREE.Group();
  const body = new THREE.Mesh(g.build(), bodyMat);
  group.add(body);

  // tail lights (separate so they can glow when braking)
  const bl = new Geo();
  const RED = [1, 1, 1];
  const tlY = d.tailLightY ?? d.tailH - 0.1, tlW = W * d.tailW;
  const tl = d.tail || 'bar';
  if (tl === 'bar') bl.box(0, tlY, zT - 0.02, tlW * 0.9, 0.045, 0.04, RED);
  else if (tl === 'slit') { for (const s of [-1, 1]) bl.box(s * tlW * 0.31, tlY, zT - 0.02, tlW * 0.3, 0.05, 0.04, RED); }
  else if (tl === 'round4') { for (const k of [-0.38, -0.2, 0.2, 0.38]) bl.box(tlW * k, tlY, zT - 0.02, 0.15, 0.15, 0.04, RED); }
  else if (tl === 'round2') { for (const k of [-0.34, 0.34]) bl.box(tlW * k, tlY, zT - 0.02, 0.17, 0.17, 0.04, RED); }
  else if (tl === 'block') { for (const s of [-1, 1]) bl.box(s * tlW * 0.36, tlY, zT - 0.02, tlW * 0.2, 0.14, 0.04, RED); }
  else if (tl === 'tall') { for (const s of [-1, 1]) bl.box(s * tlW * 0.44, tlY + 0.06, zT - 0.02, 0.09, 0.3, 0.04, RED); }
  const brakeMat = new THREE.MeshBasicMaterial({ color: 0x8a1010 });
  const brake = new THREE.Mesh(bl.build(), brakeMat);
  group.add(brake);

  // wheels
  const rimHex = RIMS[d.rim] ?? RIMS.silver;
  const wheels = [];
  const addWheel = (x, z, r, w, isFront) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, r, z);
    const spinner = new THREE.Mesh(wheelGeo(r, w, rimHex), bodyMat);
    if (x < 0) spinner.rotation.y = Math.PI;
    pivot.add(spinner);
    group.add(pivot);
    wheels.push({ pivot, spinner, front: isFront, r, left: x < 0 });
  };
  const xF = wAt(fa) - tw / 2 + 0.03, xR = wAt(ra) - twR / 2 + 0.03;
  addWheel(xF, wb / 2, wr, tw, true);
  addWheel(-xF, wb / 2, wr, tw, true);
  addWheel(xR, -wb / 2, wrR, twR, false);
  addWheel(-xR, -wb / 2, wrR, twR, false);

  group.userData = { wheels, brakeMat, body, half: W / 2, wb, length: L, zFront: zF, zRear: zT, height: H };
  return group;
}

export function disposeCar(group) {
  if (!group) return;
  group.userData.body.geometry.dispose();
  group.traverse((o) => {
    if (o.isMesh && o.material === group.userData.brakeMat) { o.geometry.dispose(); o.material.dispose(); }
  });
}

export { clamp };
