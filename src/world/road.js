// Endless road: a seeded centre line that can be asked for any distance, plus the
// mesh for each 100 m stretch. The heading stays within +-85 degrees, so the road
// always advances in +x and can never cross itself.
import { Geo, hash2, mulberry32, rgb, shade, mix, noise2 } from '../util.js';

export const DS = 4; // metres between samples
const BLOCK = 256; // samples per cached block
export const CHUNK = 25; // samples per road mesh (100 m)

export class Road {
  constructor(theme, seed) {
    this.theme = theme;
    this.seed = seed;
    this.hw = theme.road.hw;
    this.barrier = this.hw + (theme.road.runoff ?? 1.0);
    // lanes: positive side = left of travel (same direction as the player), negative = oncoming
    const n = theme.road.lanes || 1;
    this.lanesPerSide = n;
    this.laneWidth = (2 * this.hw - 0.5) / (2 * n);
    this.lanes = [];
    for (let k = 0; k < n; k++) this.lanes.push({ lat: this.laneWidth * (k + 0.5), dir: 1, k });
    for (let k = 0; k < n; k++) this.lanes.push({ lat: -this.laneWidth * (k + 0.5), dir: -1, k });
    const rnd = mulberry32(seed * 7919 + 13);
    this.waves = theme.road.waves.map((w) => ({ a: w.a, k: (Math.PI * 2) / w.l, ph: rnd() * Math.PI * 2 }));
    this.modK = (Math.PI * 2) / theme.road.modLen;
    this.modPh = rnd() * Math.PI * 2;
    this.modBase = theme.road.modBase;
    this.blocks = new Map();
    this.anchors = new Map([[0, [0, 0]]]);
    this._lastK = null;
    this._lastB = null;
  }

  heading(s) {
    let th = 0;
    for (const w of this.waves) th += w.a * Math.sin(s * w.k + w.ph);
    const m = this.modBase + (1 - this.modBase) * (0.5 + 0.5 * Math.sin(s * this.modK + this.modPh));
    return th * m;
  }

  _anchor(k) {
    let a = this.anchors.get(k);
    if (a) return a;
    // walk from the nearest known anchor
    let j = k;
    if (k > 0) {
      while (!this.anchors.has(j)) j--;
      for (; j < k; j++) this._block(j);
    } else {
      while (!this.anchors.has(j)) j++;
      for (; j > k; j--) {
        const [x1, z1] = this.anchors.get(j);
        let x = x1, z = z1;
        for (let i = j * BLOCK - 1; i >= (j - 1) * BLOCK; i--) {
          const th = this.heading((i + 0.5) * DS);
          x -= Math.cos(th) * DS;
          z -= Math.sin(th) * DS;
        }
        this.anchors.set(j - 1, [x, z]);
      }
    }
    return this.anchors.get(k);
  }

  _block(k) {
    if (k === this._lastK) return this._lastB;
    let b = this.blocks.get(k);
    if (!b) {
      const [ax, az] = this._anchor(k);
      b = new Float64Array(BLOCK * 4);
      let x = ax, z = az;
      for (let j = 0; j < BLOCK; j++) {
        const i = k * BLOCK + j;
        b[j * 4] = x;
        b[j * 4 + 1] = this.theme.land(x, z);
        b[j * 4 + 2] = z;
        b[j * 4 + 3] = this.heading(i * DS);
        const th = this.heading((i + 0.5) * DS);
        x += Math.cos(th) * DS;
        z += Math.sin(th) * DS;
      }
      if (!this.anchors.has(k + 1)) this.anchors.set(k + 1, [x, z]);
      this.blocks.set(k, b);
      if (this.blocks.size > 24) {
        for (const key of this.blocks.keys()) if (Math.abs(key - k) > 8) this.blocks.delete(key);
      }
    }
    this._lastK = k;
    this._lastB = b;
    return b;
  }

  _o(i) {
    const k = Math.floor(i / BLOCK);
    this._b = this._block(k);
    return (i - k * BLOCK) * 4;
  }
  x(i) { const o = this._o(i); return this._b[o]; }
  y(i) { const o = this._o(i); return this._b[o + 1]; }
  z(i) { const o = this._o(i); return this._b[o + 2]; }
  th(i) { const o = this._o(i); return this._b[o + 3]; }

  // World position for a distance s (metres) and a sideways offset; out = {x,y,z,th}
  at(s, lat, out) {
    const i = Math.floor(s / DS), t = s / DS - i;
    const x0 = this.x(i), y0 = this.y(i), z0 = this.z(i), th0 = this.th(i);
    const x1 = this.x(i + 1), y1 = this.y(i + 1), z1 = this.z(i + 1), th1 = this.th(i + 1);
    const th = th0 + (th1 - th0) * t;
    out.x = x0 + (x1 - x0) * t + Math.sin(th) * lat;
    out.y = y0 + (y1 - y0) * t;
    out.z = z0 + (z1 - z0) * t - Math.cos(th) * lat;
    out.th = th;
    out.slope = (y1 - y0) / DS;
    return out;
  }

  // Closest sample to a point, searching outward from a hint index.
  nearestIndex(px, pz, hint) {
    let best = hint, bd = Infinity;
    for (let guard = 0; guard < 60; guard++) {
      const lo = best - 8, hi = best + 8;
      let nb = best;
      for (let i = lo; i <= hi; i++) {
        const o = this._o(i);
        const dx = px - this._b[o], dz = pz - this._b[o + 2];
        const d = dx * dx + dz * dz;
        if (d < bd) { bd = d; nb = i; }
      }
      if (nb === best) break;
      best = nb;
    }
    return best;
  }

  // Road-relative position: sample index, metres along from it, metres to the side,
  // road height and slope there.
  locate(px, pz, hint, out) {
    const i = this.nearestIndex(px, pz, hint);
    const o = this._o(i);
    const b = this._b;
    const th = b[o + 3];
    const cs = Math.cos(th), sn = Math.sin(th);
    const dx = px - b[o], dz = pz - b[o + 2];
    const y0 = b[o + 1];
    const along = dx * cs + dz * sn;
    const slope = (this.y(i + 1) - this.y(i - 1)) / (2 * DS);
    out.i = i;
    out.along = along;
    out.lat = dx * sn - dz * cs;
    // Height: exactly on the drawn road surface, which is flat between one sample and the next.
    // (A slope-based estimate jumps a little at every sample and drifts on crests and dips.)
    const j = along >= 0 ? i + 1 : i - 1;
    const x0 = b[o], z0 = b[o + 2]; // read before looking at the neighbour, which may sit in another cached block
    const ex = this.x(j) - x0, ez = this.z(j) - z0;
    const yj = this.y(j);
    const t = Math.min(1, Math.max(0, (dx * ex + dz * ez) / Math.max(ex * ex + ez * ez, 1e-6)));
    out.y = y0 + (yj - y0) * t;
    out.slope = slope;
    out.th = th;
    return out;
  }

  // Sample range whose x lies inside [xMin, xMax] (x always increases with index).
  rangeForX(xMin, xMax, hint) {
    let lo = hint, hi = hint;
    while (this.x(lo) > xMin) lo -= 8;
    while (this.x(hi) < xMax) hi += 8;
    return [lo, hi];
  }
}

// ---- mesh for one 100 m stretch -------------------------------------------------
export function buildRoadChunk(road, c, theme) {
  const i0 = c * CHUNK;
  const ax = road.x(i0), az = road.z(i0);
  const g = new Geo();
  const hw = road.hw;
  const col = theme.roadColors;
  const asphalt = rgb(col.asphalt), line = rgb(col.line), centre = rgb(col.centre), shoulder = rgb(col.shoulder);
  // cross-section: shoulder, margin, then lanes separated by painted lines
  const n = road.lanesPerSide, lw = road.laneWidth;
  const lats = [-hw - 2.8, -hw], kinds = ['shoulder'];
  for (let j = 0; j <= 2 * n; j++) {
    const b = -hw + 0.25 + j * lw;
    kinds.push(j === 0 ? 'margin' : 'lane');
    lats.push(b - 0.08);
    kinds.push(j === 0 || j === 2 * n ? 'edge' : j === n ? 'centre' : 'dash');
    lats.push(b + 0.08);
  }
  kinds.push('margin');
  lats.push(hw);
  kinds.push('shoulder');
  lats.push(hw + 2.8);
  const N = lats.length;
  const bump = theme.bump || null, plain = theme.road.lines === false, paint = theme.trackColor || null;
  const row = (i) => {
    const x = road.x(i) - ax, y = road.y(i), z = road.z(i) - az, th = road.th(i);
    const sx = Math.sin(th), sz = -Math.cos(th);
    const pts = new Array(N);
    for (let k = 0; k < N; k++) {
      const edge = k === 0 || k === N - 1;
      const b = bump ? bump(road.x(i) + sx * lats[k], road.z(i) + sz * lats[k], false) * (edge ? 0.3 : 1) : 0;
      pts[k] = [x + sx * lats[k], y + (edge ? -0.42 : 0.03) + b, z + sz * lats[k]];
    }
    return pts;
  };
  let A = row(i0);
  const rail = rgb(col.rail), post = rgb(col.post);
  for (let i = i0; i < i0 + CHUNK; i++) {
    const B = row(i + 1);
    const jitter = 0.94 + 0.12 * hash2(i, 7, road.seed);
    const as = shade(asphalt, jitter);
    const dash = ((i % 3) + 3) % 3 !== 2;
    for (let k = 0; k < N - 1; k++) {
      const kind = kinds[k];
      let cc = as;
      if (paint) cc = paint((A[k][0] + B[k + 1][0]) / 2 + ax, (A[k][2] + B[k + 1][2]) / 2 + az, (lats[k] + lats[k + 1]) / 2);
      else if (kind === 'shoulder') cc = shade(shoulder, 0.9 + 0.2 * hash2(i, k, 3));
      else if (plain) cc = shade(as, (kind === 'lane' ? (k % 4 === 3 ? 0.86 : 1.04) : 0.95) + 0.1 * hash2(i, k, 9)); // wheel ruts and loose patches
      else if (kind === 'edge') cc = line;
      else if (kind === 'dash') cc = dash ? line : as;
      else if (kind === 'centre') cc = n > 1 || dash ? centre : as;
      else if (kind === 'lane') cc = shade(as, 0.97 + 0.06 * hash2(k, 11, 5)); // each lane wears a little differently
      g.quad(A[k], B[k], B[k + 1], A[k + 1], cc);
    }
    // guard rails on both sides
    for (const side of theme.road.rails === false ? [] : [-1, 1]) {
      const l = side * road.barrier;
      const P = (pts, h) => {
        const a = pts[side < 0 ? 1 : N - 2], b = pts[side < 0 ? 0 : N - 1];
        const t = (Math.abs(l) - hw) / 2.8;
        return [a[0] + (b[0] - a[0]) * t, a[1] + h, a[2] + (b[2] - a[2]) * t];
      };
      g.quad2(P(A, 0.42), P(B, 0.42), P(B, 0.74), P(A, 0.74), rail);
      if (i % 2 === 0) {
        const p = P(A, 0);
        g.box(p[0], p[1] + 0.3, p[2], 0.14, 0.75, 0.14, post, -road.th(i));
      }
    }
    A = B;
  }
  if (theme.roadside) theme.roadside(g, road, i0, i0 + CHUNK, ax, az);
  const geo = g.build();
  return { geo, ax, az, tris: g.count };
}

export { noise2, mix };
