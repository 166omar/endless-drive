// Shared maths, seeded noise and a small geometry builder (flat-shaded, vertex-coloured).
import * as THREE from 'three';

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Integer hash -> [0,1)
export function hash2(ix, iz, seed = 0) {
  let h = (Math.imul(ix | 0, 374761393) + Math.imul(iz | 0, 668265263) + Math.imul(seed | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// Smooth value noise in [-1,1]
export function noise2(x, z, seed = 0) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return (a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz) * 2 - 1;
}

const _c = new THREE.Color();
export function rgb(hex) {
  _c.setHex(hex);
  return [_c.r, _c.g, _c.b];
}
export function shade(col, k) {
  return [clamp(col[0] * k, 0, 1), clamp(col[1] * k, 0, 1), clamp(col[2] * k, 0, 1)];
}
export function mix(a, b, t) {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

// Collects coloured triangles; build() gives a non-indexed geometry with face normals.
export class Geo {
  constructor() {
    this.p = [];
    this.c = [];
  }
  tri(a, b, c, col) {
    this.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    this.c.push(col[0], col[1], col[2], col[0], col[1], col[2], col[0], col[1], col[2]);
  }
  // a,b,c,d in order around the quad (counter-clockwise seen from outside)
  quad(a, b, c, d, col) {
    this.tri(a, b, c, col);
    this.tri(a, c, d, col);
  }
  quad2(a, b, c, d, col) {
    this.quad(a, b, c, d, col);
    this.quad(d, c, b, a, col);
  }
  // Axis-aligned box centred at (cx,cy,cz), optionally turned by yaw about its centre.
  box(cx, cy, cz, sx, sy, sz, col, yaw = 0, topCol = null) {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const cs = Math.cos(yaw), sn = Math.sin(yaw);
    const P = (x, y, z) => [cx + x * cs + z * sn, cy + y, cz - x * sn + z * cs];
    const v = [P(-hx, -hy, -hz), P(hx, -hy, -hz), P(hx, hy, -hz), P(-hx, hy, -hz), P(-hx, -hy, hz), P(hx, -hy, hz), P(hx, hy, hz), P(-hx, hy, hz)];
    this.quad(v[4], v[5], v[6], v[7], col);
    this.quad(v[1], v[0], v[3], v[2], col);
    this.quad(v[5], v[1], v[2], v[6], shade(col, 0.92));
    this.quad(v[0], v[4], v[7], v[3], shade(col, 0.92));
    this.quad(v[7], v[6], v[2], v[3], topCol || col);
    this.quad(v[0], v[1], v[5], v[4], shade(col, 0.7));
  }
  // Gable roof (ridge along local x) sitting on a w x d footprint at height y.
  gable(cx, y, cz, w, d, h, col, yaw = 0) {
    const cs = Math.cos(yaw), sn = Math.sin(yaw);
    const P = (x, yy, z) => [cx + x * cs + z * sn, y + yy, cz - x * sn + z * cs];
    const a = P(-w / 2, 0, d / 2), b = P(w / 2, 0, d / 2), c = P(w / 2, 0, -d / 2), e = P(-w / 2, 0, -d / 2);
    const r1 = P(-w / 2, h, 0), r2 = P(w / 2, h, 0);
    this.quad(a, b, r2, r1, col);
    this.quad(c, e, r1, r2, shade(col, 0.85));
    this.tri(b, c, r2, shade(col, 0.75));
    this.tri(e, a, r1, shade(col, 0.75));
  }
  // Upright cone or cylinder with n sides.
  cone(cx, y, cz, r0, r1, h, n, col) {
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
      const x0 = Math.cos(a0), z0 = Math.sin(a0), x1 = Math.cos(a1), z1 = Math.sin(a1);
      const k = 0.82 + 0.18 * Math.cos(a0 - 0.8);
      const cc = shade(col, k);
      const b0 = [cx + x0 * r0, y, cz + z0 * r0], b1 = [cx + x1 * r0, y, cz + z1 * r0];
      if (r1 <= 0.001) this.tri(b1, b0, [cx, y + h, cz], cc);
      else this.quad(b1, b0, [cx + x0 * r1, y + h, cz + z0 * r1], [cx + x1 * r1, y + h, cz + z1 * r1], cc);
    }
  }
  // Cylinder lying along z (exhaust tips, lamps).
  tube(cx, cy, cz, r, len, n, col, capCol = null) {
    const z0 = cz - len / 2, z1 = cz + len / 2;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
      const x0 = Math.cos(a0) * r, y0 = Math.sin(a0) * r, x1 = Math.cos(a1) * r, y1 = Math.sin(a1) * r;
      this.quad([cx + x0, cy + y0, z0], [cx + x0, cy + y0, z1], [cx + x1, cy + y1, z1], [cx + x1, cy + y1, z0], col);
      this.tri([cx, cy, z1], [cx + x1, cy + y1, z1], [cx + x0, cy + y0, z1], capCol || col);
      this.tri([cx, cy, z0], [cx + x0, cy + y0, z0], [cx + x1, cy + y1, z0], capCol || col);
    }
  }
  get count() {
    return this.p.length / 9;
  }
  // crease = angle in degrees below which neighbouring faces are shaded as one smooth surface
  build(crease = 0) {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(this.p);
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.c), 3));
    g.computeVertexNormals();
    if (crease > 0) {
      const nrm = g.attributes.normal.array, out = new Float32Array(nrm.length);
      const cosC = Math.cos((crease * Math.PI) / 180), map = new Map(), nv = pos.length / 3;
      for (let v = 0; v < nv; v++) {
        const key = Math.round(pos[v * 3] * 400) + ',' + Math.round(pos[v * 3 + 1] * 400) + ',' + Math.round(pos[v * 3 + 2] * 400);
        let l = map.get(key);
        if (!l) map.set(key, (l = []));
        l.push(v);
      }
      for (const l of map.values()) {
        for (const v of l) {
          let x = 0, y = 0, z = 0;
          const ax = nrm[v * 3], ay = nrm[v * 3 + 1], az = nrm[v * 3 + 2];
          for (const u of l) {
            const bx = nrm[u * 3], by = nrm[u * 3 + 1], bz = nrm[u * 3 + 2];
            if (ax * bx + ay * by + az * bz >= cosC) { x += bx; y += by; z += bz; }
          }
          const len = Math.hypot(x, y, z) || 1;
          out[v * 3] = x / len; out[v * 3 + 1] = y / len; out[v * 3 + 2] = z / len;
        }
      }
      g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
    }
    g.computeBoundingSphere();
    return g;
  }
}
